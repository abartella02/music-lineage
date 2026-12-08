import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { closeDb, getDb } from "../src/db/index";
import { artistExternalIds, artists } from "../src/db/schema";
import { and, eq, isNotNull } from "drizzle-orm";
import { chunk } from "./lib/util";

/**
 * Fills `artists.image_url` from the Wikidata P18 claim and points `image_page`
 * at the Commons file for attribution.
 *
 * Portraits are hotlinked as bounded-width thumbnails; nothing is downloaded
 * into the repo. The command is idempotent and only writes when a URL changes.
 * Usage:
 *   npm run graph:images [-- --limit=200] [--refresh]
 */

const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
const USER_AGENT = `Lineage/0.1 (${process.env.MUSICBRAINZ_CONTACT ?? "lineage-dev@example.com"})`;
const THUMB_WIDTH = 800;
const BATCH_SIZE = 50;

type Row = typeof artists.$inferSelect;
type Claim = { mainsnak?: { datavalue?: { value?: unknown } } };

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

function imageUrls(fileName: string): { url: string; page: string } {
  const name = fileName.replace(/^File:/i, "").trim();
  const underscored = name.replace(/ /g, "_");
  return {
    url:
      "https://commons.wikimedia.org/wiki/Special:FilePath/" +
      encodeURIComponent(name) +
      `?width=${THUMB_WIDTH}`,
    page: "https://commons.wikimedia.org/wiki/" + encodeURIComponent(`File:${underscored}`),
  };
}

async function fetchImages(qids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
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
      entities?: Record<string, { missing?: string; claims?: Record<string, Claim[]> }>;
    };
    for (const qid of batch) {
      const entity = body.entities?.[qid];
      if (!entity || entity.missing !== undefined) continue;
      const claim = entity.claims?.P18?.[0];
      const value = claim?.mainsnak?.datavalue?.value;
      if (typeof value === "string" && value.trim()) out.set(qid, value.trim());
    }
    await sleep(200);
  }
  return out;
}

async function main() {
  const limitRaw = Number(flagValue("limit") ?? "0");
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.floor(limitRaw) : 0;
  const refresh = process.argv.includes("--refresh");
  const db = getDb();

  const [artistRows, qidRows] = await Promise.all([
    db.select().from(artists).where(eq(artists.status, "published")).orderBy(artists.name),
    db
      .select({ artistId: artistExternalIds.artistId, qid: artistExternalIds.externalId })
      .from(artistExternalIds)
      .where(eq(artistExternalIds.provider, "wikidata")),
  ]);

  const qidByArtist = new Map(qidRows.map((row) => [row.artistId, row.qid]));
  let todo: Row[] = artistRows.filter((artist) => qidByArtist.has(artist.id));
  if (!refresh) todo = todo.filter((artist) => !artist.imageUrl);
  if (limit) todo = todo.slice(0, limit);

  console.log(
    `Fetching portraits for ${todo.length} artists` +
      (refresh ? " (refresh)" : " without an image") +
      ` · ${artistRows.length} published`,
  );

  const qids = todo.map((artist) => qidByArtist.get(artist.id) as string);
  const images = await fetchImages(qids);

  let updated = 0;
  for (const artist of todo) {
    const qid = qidByArtist.get(artist.id) as string;
    const fileName = images.get(qid);
    const next = fileName ? imageUrls(fileName) : null;
    const url = next?.url ?? null;
    const page = next?.page ?? null;
    if (artist.imageUrl === url && artist.imagePage === page) continue;
    await db.update(artists).set({ imageUrl: url, imagePage: page }).where(eq(artists.id, artist.id));
    updated += 1;
  }

  const withImage = await db
    .select({ id: artists.id })
    .from(artists)
    .where(and(eq(artists.status, "published"), isNotNull(artists.imageUrl)));
  console.log(
    `Done: ${updated} updated, ${images.size}/${todo.length} items have a P18 image, ` +
      `${withImage.length}/${artistRows.length} published artists have a portrait.`,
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
