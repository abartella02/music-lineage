import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/index";
import {
  artistExternalIds,
  artistGenres,
  artists,
  genres,
} from "../src/db/schema";
import { chunk, slugify } from "./lib/util";

/**
 * Fills the gaps that the AllMusic import leaves: artists discovered from
 * Wikipedia arrive with a name and identity but no era, genres or origin.
 *
 * Everything comes from Wikidata:
 *   - genres  <- P136
 *   - era     <- P569 (born) / P570 (died) or P571 (inception) / P576 (dissolved)
 *   - origin  <- P495 (country of origin), falling back to P27 (citizenship)
 *
 * Existing values are never overwritten unless --refresh is passed. Genres are
 * added alongside whatever is already there.
 *
 * Usage:
 *   npm run graph:enrich [-- --limit=200] [--dry-run] [--refresh] [--top]
 */

const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
const USER_AGENT = `Lineage/0.1 (${process.env.MUSICBRAINZ_CONTACT ?? "lineage-dev@example.com"})`;
const BATCH_SIZE = 50;
const MAX_GENRES = 4;
const MAX_GENRES_TOP = 7;
const TOP_OBSCURITY = 0.4;

const NON_MUSIC_GENRES = new Set([
  "comedy film",
  "drama film",
  "film",
  "cinema",
  "television",
  "television film",
  "silent film",
  "short film",
  "documentary film",
  "animated film",
  "action film",
  "horror film",
  "romance film",
  "thriller film",
  "musical film",
  "adventure film",
  "science fiction film",
  "fantasy film",
  "crime film",
  "war film",
  "western film",
]);

type Claim = { mainsnak?: { datavalue?: { value?: unknown } } };
type Claims = Record<string, Claim[]>;

type Entity = {
  claims: Claims;
  isHuman: boolean;
};

type Enrichment = {
  artistId: string;
  era: string | null;
  origin: string | null;
  genres: { id: string; name: string; position: number }[];
};

function flagValue(name: string): string | undefined {
  const flag = process.argv.find((value) => value.startsWith(`--${name}=`));
  return flag ? flag.slice(name.length + 3) : undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url: string, attempts = 4): Promise<Response> {
  let last: Response | null = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(45_000),
    });
    if (response.ok) return response;
    last = response;
    if (![429, 500, 502, 503, 504].includes(response.status)) break;
    await sleep(1200 * 2 ** attempt);
  }
  throw new Error(`Request failed (${last?.status ?? "network"}): ${url}`);
}

function claimEntities(claims: Claims | undefined, property: string): string[] {
  const out: string[] = [];
  for (const claim of claims?.[property] ?? []) {
    const value = claim.mainsnak?.datavalue?.value;
    if (value && typeof value === "object" && "id" in value) {
      const id = (value as { id?: unknown }).id;
      if (typeof id === "string") out.push(id);
    }
  }
  return out;
}

function claimYear(claims: Claims | undefined, property: string): number | null {
  const value = claims?.[property]?.[0]?.mainsnak?.datavalue?.value;
  if (!value || typeof value !== "object" || !("time" in value)) return null;
  const match = String((value as { time?: unknown }).time).match(/^[+-](\d{4})/);
  return match ? Number(match[1]) : null;
}

function decade(year: number): string {
  return `${Math.floor(year / 10) * 10}s`;
}

function eraFromClaims(claims: Claims, isHuman: boolean): string | null {
  const workStart = claimYear(claims, "P2031");
  const workEnd = claimYear(claims, "P2032");
  const born = claimYear(claims, "P569");
  const died = claimYear(claims, "P570");
  const founded = claimYear(claims, "P571");
  const dissolved = claimYear(claims, "P576");

  const start = isHuman ? workStart ?? born : founded ?? workStart ?? born;
  if (!start) return null;
  const end = isHuman ? workEnd ?? died : dissolved ?? workEnd ?? died;
  if (!end) return `${decade(start)}–present`;
  const startDecade = Math.floor(start / 10) * 10;
  const endDecade = Math.floor(end / 10) * 10;
  if (endDecade < startDecade) return decade(start);
  return startDecade === endDecade ? decade(start) : `${startDecade}s–${endDecade}s`;
}

const GENRE_ALIASES: Record<string, string> = {
  "r&b;": "R&B",
  "r&b": "R&B",
  "rhythm and blues": "R&B",
  "contemporary r&b": "R&B",
  "pop music": "Pop",
  "rock music": "Rock",
  "soul music": "Soul",
  "disco music": "Disco",
  "funk music": "Funk",
  "hard rock music": "Hard Rock",
  "pop rock music": "Pop Rock",
  "hip hop music": "Hip Hop",
  "country music": "Country",
  "folk music": "Folk",
  "jazz music": "Jazz",
  "electronic music": "Electronic",
  "dance music": "Dance",
  "classical music": "Classical",
  "blues music": "Blues",
  "reggae music": "Reggae",
};

/** Short, canonical display name so Wikidata and AllMusic don't form duplicates. */
function canonicalGenre(label: string): string {
  const cleaned = label
    .replace(/[;,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const alias = GENRE_ALIASES[cleaned.toLowerCase()];
  if (alias) return alias;
  return cleaned
    .split(" ")
    .map((word) => {
      const lower = word.toLowerCase();
      if (["and", "of", "the", "in", "for"].includes(lower)) return lower;
      if (lower === "r&b") return "R&B";
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

/** Keeps the curated US/UK shorthand; everything else stays as Wikidata names it. */
function normalizeCountry(label: string): string {
  const key = label.trim();
  const aliases: Record<string, string> = {
    "United States of America": "US",
    "United States": "US",
    "United Kingdom": "UK",
    "United Kingdom of Great Britain and Ireland": "UK",
    "Great Britain": "UK",
  };
  return aliases[key] ?? key;
}

async function fetchEntities(qids: string[]): Promise<Map<string, Entity>> {
  const out = new Map<string, Entity>();
  for (const batch of chunk(qids, BATCH_SIZE)) {
    const params = new URLSearchParams({
      action: "wbgetentities",
      format: "json",
      formatversion: "2",
      ids: batch.join("|"),
      props: "claims",
    });
    const response = await fetchWithRetry(`${WIKIDATA_API}?${params.toString()}`);
    const body = (await response.json()) as {
      entities?: Record<string, { missing?: string; claims?: Claims }>;
    };
    for (const qid of batch) {
      const entity = body.entities?.[qid];
      if (!entity || entity.missing !== undefined) continue;
      const claims = entity.claims ?? {};
      out.set(qid, {
        claims,
        isHuman: claimEntities(claims, "P31").includes("Q5"),
      });
    }
    await sleep(200);
  }
  return out;
}

async function fetchLabels(qids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const batch of chunk([...new Set(qids)], BATCH_SIZE)) {
    const params = new URLSearchParams({
      action: "wbgetentities",
      format: "json",
      formatversion: "2",
      ids: batch.join("|"),
      props: "labels",
      languages: "en",
    });
    const response = await fetchWithRetry(`${WIKIDATA_API}?${params.toString()}`);
    const body = (await response.json()) as {
      entities?: Record<string, { labels?: { en?: { value?: string } } }>;
    };
    for (const qid of batch) {
      const label = body.entities?.[qid]?.labels?.en?.value?.trim();
      if (label) out.set(qid, label);
    }
    await sleep(200);
  }
  return out;
}

async function main() {
  const limitRaw = Number(flagValue("limit") ?? "0");
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.floor(limitRaw) : 0;
  const refresh = process.argv.includes("--refresh");
  const topOnly = process.argv.includes("--top");
  const dryRun = process.argv.includes("--dry-run");
  const db = getDb();

  const [artistRows, externalRows, genreRows] = await Promise.all([
    db.select().from(artists).where(eq(artists.status, "published")),
    db
      .select({ artistId: artistExternalIds.artistId, externalId: artistExternalIds.externalId })
      .from(artistExternalIds)
      .where(eq(artistExternalIds.provider, "wikidata")),
    db
      .select({
        artistId: artistGenres.artistId,
        genreId: artistGenres.genreId,
        position: artistGenres.position,
        name: genres.name,
      })
      .from(artistGenres)
      .innerJoin(genres, eq(genres.id, artistGenres.genreId)),
  ]);

  const qidByArtist = new Map(externalRows.map((row) => [row.artistId, row.externalId]));
  const genresByArtist = new Map<
    string,
    { id: string; name: string; position: number }[]
  >();
  for (const row of genreRows) {
    const list = genresByArtist.get(row.artistId) ?? [];
    list.push({ id: row.genreId, name: row.name, position: row.position });
    genresByArtist.set(row.artistId, list);
  }
  const withGenres = new Set(genresByArtist.keys());

  let targets = artistRows.filter((artist) => {
    if (!qidByArtist.has(artist.id)) return false;
    if (topOnly && artist.obscurity >= TOP_OBSCURITY) return false;
    return topOnly || refresh || artist.era === "" || !withGenres.has(artist.id);
  });
  if (limit) targets = targets.slice(0, limit);

  console.log(
    `${targets.length} artists missing era, genres or both` +
      (topOnly ? " (top household/niche refresh)" : "") +
      (refresh ? " (refresh: existing values can be replaced)" : "") +
      (dryRun ? " · dry run" : ""),
  );

  const entities = await fetchEntities(targets.map((artist) => qidByArtist.get(artist.id) as string));

  const labelQids: string[] = [];
  for (const entity of entities.values()) {
    labelQids.push(
      ...claimEntities(entity.claims, "P136"),
      ...claimEntities(entity.claims, "P495"),
      ...claimEntities(entity.claims, "P27"),
    );
  }
  const labels = await fetchLabels(labelQids);

  const updates: Enrichment[] = [];
  for (const artist of targets) {
    const entity = entities.get(qidByArtist.get(artist.id) as string);
    if (!entity) continue;

    const shouldRefresh = refresh || topOnly;
    const era =
      shouldRefresh || artist.era === ""
        ? eraFromClaims(entity.claims, entity.isHuman)
        : null;

    let origin: string | null = null;
    if (shouldRefresh || artist.origin === "") {
      const countryQid =
        claimEntities(entity.claims, "P495")[0] ?? claimEntities(entity.claims, "P27")[0];
      const label = countryQid ? labels.get(countryQid) : undefined;
      if (label) origin = normalizeCountry(label);
    }

    const existing = genresByArtist.get(artist.id) ?? [];
    const existingIds = new Set(existing.map((genre) => genre.id));
    const seen = new Set(existingIds);
    let nextPosition =
      existing.reduce((max, genre) => Math.max(max, genre.position + 1), 0) || 0;
    const maxTotal = topOnly
      ? Math.max(MAX_GENRES_TOP, existing.length)
      : MAX_GENRES;
    const genres: { id: string; name: string; position: number }[] = [];
    if (shouldRefresh || !withGenres.has(artist.id)) {
      for (const qid of claimEntities(entity.claims, "P136")) {
        const rawName = labels.get(qid);
        if (!rawName) continue;
        const name = canonicalGenre(rawName);
        if (
          !name ||
          name.toLowerCase() === "music" ||
          NON_MUSIC_GENRES.has(name.toLowerCase())
        ) {
          continue;
        }
        const id = slugify(name);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        genres.push({ id, name, position: nextPosition });
        nextPosition += 1;
        if (seen.size >= maxTotal) break;
      }
    }

    if (era || origin || genres.length) {
      updates.push({ artistId: artist.id, era, origin, genres });
    }
  }

  const samples = updates.slice(0, 8).map((update) => {
    const artist = targets.find((row) => row.id === update.artistId);
    return `${artist?.name}: ${[update.era, update.origin, update.genres.map((g) => g.name).join("/")].filter(Boolean).join(" · ")}`;
  });
  if (samples.length) {
    console.log("Sample enrichments:");
    for (const sample of samples) console.log(`  ${sample}`);
  }

  const debugArtist = flagValue("artist");
  if (debugArtist) {
    const update = updates.find((row) => row.artistId === debugArtist);
    console.log(`Debug ${debugArtist}:`, update ?? "not in target set");
  }

  if (dryRun) {
    console.log(
      `Dry run: ${updates.length} artists would change, ` +
        `${updates.filter((u) => u.era).length} eras, ${updates.filter((u) => u.origin).length} origins, ` +
        `${updates.reduce((sum, u) => sum + u.genres.length, 0)} genres.`,
    );
    return;
  }

  const allGenres = new Map<string, string>();
  for (const update of updates) {
    for (const genre of update.genres) allGenres.set(genre.id, genre.name);
  }
  for (const batch of chunk([...allGenres].map(([id, name]) => ({ id, name })), 500)) {
    if (batch.length) {
      await db
        .insert(genres)
        .values(batch)
        .onConflictDoUpdate({
          target: genres.id,
          set: { name: sql`excluded.name` },
        });
    }
  }

  // Normalize legacy AllMusic names such as "R&B;".
  for (const genreRow of await db.select().from(genres)) {
    const cleaned = genreRow.name.replace(/[;,]+$/g, "").trim();
    if (cleaned && cleaned !== genreRow.name) {
      await db.update(genres).set({ name: cleaned }).where(eq(genres.id, genreRow.id));
    }
  }

  let updated = 0;
  let genreLinks = 0;
  for (const update of updates) {
    const patch: { era?: string; origin?: string } = {};
    if (update.era) patch.era = update.era;
    if (update.origin) patch.origin = update.origin;
    if (Object.keys(patch).length) {
      await db.update(artists).set(patch).where(eq(artists.id, update.artistId));
    }
    if (update.genres.length) {
      const rows = update.genres.map((genre) => ({
        artistId: update.artistId,
        genreId: genre.id,
        position: genre.position,
      }));
      const inserted = await db
        .insert(artistGenres)
        .values(rows)
        .onConflictDoNothing()
        .returning({ artistId: artistGenres.artistId });
      genreLinks += inserted.length;
    }
    updated += 1;
  }

  const remainingArtists = await db
    .select({ id: artists.id })
    .from(artists)
    .where(eq(artists.status, "published"));
  const missingGenreRows = await db
    .select({ artistId: artistGenres.artistId })
    .from(artistGenres)
    .groupBy(artistGenres.artistId);
  const covered = new Set(missingGenreRows.map((row) => row.artistId));
  const stillMissing = remainingArtists.filter((artist) => !covered.has(artist.id)).length;

  console.log(
    `Enriched ${updated} artists (${genreLinks} genre links added). ` +
      `${stillMissing} published artists still have no genre.`,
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
