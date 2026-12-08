import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { eq } from "drizzle-orm";
import { join } from "node:path";
import { closeDb, getDb } from "../src/db/index";
import {
  artistExternalIds,
  artistGenres,
  artists,
  genres,
  influenceSources,
  influences,
  sources,
} from "../src/db/schema";
import { normalizeName } from "../src/lib/engine/graph";
import { readIcmCsv, type IcmArtist } from "./lib/icm";
import { chunk, eraFromYear, firstYear, progress, slugify, yearDistance } from "./lib/util";

/**
 * Imports the ICM/AllMusic candidate graph into Postgres.
 *
 * The import is additive and idempotent:
 *   - curated artists are matched by normalized name (best active-year fit wins)
 *   - every imported artist keeps its AllMusic id as an external identity
 *   - edges land as drafts, linked to a dataset source, until publish-graph runs
 *
 * The CSV is read from a local path and is never committed. See imports/README.md.
 */

const DEFAULT_CSV = join(process.cwd(), "imports", "influence_data.csv");
const DATASET_URL = "https://github.com/Wichaelian/ICM-2021";
const DATASET_TITLE = "2021 ICM Problem D influence_data (AllMusic-derived candidate set)";

type Assignment = {
  raw: IcmArtist;
  artistId: string;
  merged: boolean;
};

function csvPath(): string {
  const arg = process.argv.slice(2).find((value) => !value.startsWith("--"));
  return arg ? join(process.cwd(), arg) : DEFAULT_CSV;
}

function uniqueArtistId(
  base: string,
  allmusicId: string,
  used: Set<string>,
): string {
  const root = base || `artist-${allmusicId}`;
  if (!used.has(root)) return root;
  let candidate = `${root}-${allmusicId}`;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${root}-${allmusicId}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

async function ensureDatasetSource(db: ReturnType<typeof getDb>): Promise<number> {
  const rows = await db.select().from(sources).where(eq(sources.kind, "dataset"));
  const match = rows.find((row) => row.url === DATASET_URL);
  if (match) return match.id;
  const inserted = await db
    .insert(sources)
    .values({
      kind: "dataset",
      url: DATASET_URL,
      title: DATASET_TITLE,
      quote:
        "Directional influence pairs reported by artists, distributed for the 2021 ICM Problem D.",
    })
    .returning({ id: sources.id });
  const id = inserted[0]?.id;
  if (!id) throw new Error("Could not create the dataset source row");
  return id;
}

async function main() {
  const path = csvPath();
  console.log(`Reading ${path}`);
  const dataset = await readIcmCsv(path);
  console.log(
    `Parsed ${dataset.artists.length} artists and ${dataset.edges.length} edges` +
      (dataset.malformed ? ` (${dataset.malformed} malformed rows skipped)` : ""),
  );

  const db = getDb();
  const [existingArtists, existingExternal] = await Promise.all([
    db.select().from(artists),
    db.select().from(artistExternalIds),
  ]);

  const existingById = new Map(existingArtists.map((artist) => [artist.id, artist]));
  const allmusicToArtist = new Map(
    existingExternal
      .filter((row) => row.provider === "allmusic")
      .map((row) => [row.externalId, row.artistId]),
  );

  const existingByNorm = new Map<string, (typeof artists.$inferSelect)[]>();
  for (const artist of existingArtists) {
    const key = normalizeName(artist.name);
    if (!key) continue;
    const list = existingByNorm.get(key) ?? [];
    list.push(artist);
    existingByNorm.set(key, list);
  }
  for (const list of existingByNorm.values()) {
    list.sort((a, b) => {
      if (a.status !== b.status) return a.status === "published" ? -1 : 1;
      return a.id.localeCompare(b.id);
    });
  }

  const assigned = new Map<string, Assignment>();
  const claimedArtists = new Set<string>();
  const usedIds = new Set(existingArtists.map((artist) => artist.id));

  // 1. Any AllMusic id seen before resolves straight back to its artist.
  for (const raw of dataset.artists) {
    const artistId = allmusicToArtist.get(raw.allmusicId);
    if (!artistId || !existingById.has(artistId)) continue;
    assigned.set(raw.allmusicId, { raw, artistId, merged: true });
    claimedArtists.add(artistId);
  }

  // 2. Match remaining names onto existing artists, one import per artist.
  const unmatchedByNorm = new Map<string, IcmArtist[]>();
  for (const raw of dataset.artists) {
    if (assigned.has(raw.allmusicId)) continue;
    const key = normalizeName(raw.name);
    const list = unmatchedByNorm.get(key) ?? [];
    list.push(raw);
    unmatchedByNorm.set(key, list);
  }

  for (const [key, raws] of unmatchedByNorm) {
    const existing = (existingByNorm.get(key) ?? []).filter(
      (artist) => !claimedArtists.has(artist.id),
    );
    if (!existing.length) continue;

    const pool = [...raws];
    for (const artist of existing) {
      if (!pool.length) break;
      const eraStart = firstYear(artist.era);
      pool.sort(
        (a, b) =>
          yearDistance(a.startYear, eraStart) - yearDistance(b.startYear, eraStart) ||
          a.allmusicId.localeCompare(b.allmusicId, "en", { numeric: true }),
      );
      const raw = pool.shift();
      if (!raw) break;
      assigned.set(raw.allmusicId, { raw, artistId: artist.id, merged: true });
      claimedArtists.add(artist.id);
    }
  }

  // 3. New artists get stable slugs, with the AllMusic id as a collision suffix.
  const newArtists: (typeof artists.$inferInsert)[] = [];
  const newGenres = new Map<string, { id: string; name: string }>();
  const newArtistGenres: (typeof artistGenres.$inferInsert)[] = [];

  for (const raw of dataset.artists) {
    if (assigned.has(raw.allmusicId)) continue;
    const artistId = uniqueArtistId(slugify(raw.name), raw.allmusicId, usedIds);
    usedIds.add(artistId);
    assigned.set(raw.allmusicId, { raw, artistId, merged: false });

    newArtists.push({
      id: artistId,
      name: raw.name,
      era: eraFromYear(raw.startYear),
      origin: "",
      fame: 0,
      status: "candidate",
    });

    const genreName = raw.genre || "Unknown";
    const genreId = slugify(genreName) || "unknown";
    if (!newGenres.has(genreName)) newGenres.set(genreName, { id: genreId, name: genreName });
    newArtistGenres.push({ artistId, genreId, position: 0 });
  }

  // 4. Project every edge onto resolved ids.
  const edgePairs = new Map<string, { fromArtistId: string; toArtistId: string }>();
  let unresolvedEdges = 0;
  for (const edge of dataset.edges) {
    const from = assigned.get(edge.fromAllmusicId);
    const to = assigned.get(edge.toAllmusicId);
    if (!from || !to) {
      unresolvedEdges += 1;
      continue;
    }
    if (from.artistId === to.artistId) continue;
    edgePairs.set(`${from.artistId}::${to.artistId}`, {
      fromArtistId: from.artistId,
      toArtistId: to.artistId,
    });
  }

  const externalRows: (typeof artistExternalIds.$inferInsert)[] = [];
  for (const [allmusicId, assignment] of assigned) {
    externalRows.push({
      artistId: assignment.artistId,
      provider: "allmusic",
      externalId: allmusicId,
      url: `https://www.allmusic.com/artist/${allmusicId}`,
    });
  }

  const mergedCount = [...assigned.values()].filter((row) => row.merged).length;
  const createdCount = newArtists.length;
  console.log(
    `Resolved ${assigned.size}: ${mergedCount} onto existing artists, ${createdCount} new candidates`,
  );

  const sourceId = await ensureDatasetSource(db);

  await db.transaction(async (tx) => {
    for (const batch of chunk(newArtists, 500)) {
      if (batch.length) await tx.insert(artists).values(batch).onConflictDoNothing();
    }

    const genreRows = [...newGenres.values()].map((genre) => ({
      id: genre.id,
      name: genre.name,
    }));
    for (const batch of chunk(genreRows, 500)) {
      if (batch.length) await tx.insert(genres).values(batch).onConflictDoNothing();
    }

    for (const batch of chunk(externalRows, 500)) {
      if (batch.length) await tx.insert(artistExternalIds).values(batch).onConflictDoNothing();
    }

    for (const batch of chunk(newArtistGenres, 500)) {
      if (batch.length) await tx.insert(artistGenres).values(batch).onConflictDoNothing();
    }

    let insertedEdges = 0;
    let processedEdges = 0;
    const edgeRows = [...edgePairs.values()];
    for (const batch of chunk(edgeRows, 400)) {
      if (!batch.length) continue;
      const inserted = await tx
        .insert(influences)
        .values(
          batch.map((edge) => ({
            fromArtistId: edge.fromArtistId,
            toArtistId: edge.toArtistId,
            confidence: "dataset",
            obscurity: "playable",
            status: "draft",
            note: null,
          })),
        )
        .onConflictDoNothing()
        .returning({ id: influences.id });
      insertedEdges += inserted.length;

      if (inserted.length) {
        for (const linkBatch of chunk(inserted, 500)) {
          await tx
            .insert(influenceSources)
            .values(linkBatch.map((row) => ({ influenceId: row.id, sourceId })))
            .onConflictDoNothing();
        }
      }
      processedEdges += batch.length;
      progress("Edges", processedEdges, edgeRows.length);
    }
    if (!edgeRows.length) console.log("Edges: 0/0");

    console.log(
      `Inserted ${insertedEdges} new edges ` +
        `(${edgePairs.size - insertedEdges} already present).`,
    );
  });

  if (unresolvedEdges) {
    console.warn(`Skipped ${unresolvedEdges} edges with unresolved endpoints.`);
  }
  console.log(
    `Import complete. ${assigned.size - mergedCount} candidate artists await publish-graph.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
