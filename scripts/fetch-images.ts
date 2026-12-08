import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { and, eq, isNotNull } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/index";
import { artistExternalIds, artists } from "../src/db/schema";
import { chunk } from "./lib/util";

/**
 * Fills `artists.image_url` from the Wikidata P18 claim and points `image_page`
 * at the file's page for attribution.
 *
 * P18 files vary wildly in resolution, so this command also asks Commons for the
 * real size. Anything under MIN_WIDTH is first retried through the English
 * Wikipedia page image (often a sharper infobox photo); if it is still too soft
 * the image is dropped and the card falls back to a monogram rather than showing
 * a visibly pixelated portrait.
 *
 * Portraits are hotlinked as bounded-width thumbnails; nothing is downloaded.
 * Usage:
 *   npm run graph:images [-- --limit=200] [--refresh]
 */

const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const WIKIPEDIA_API = "https://en.wikipedia.org/w/api.php";
const USER_AGENT = `Lineage/0.1 (${process.env.MUSICBRAINZ_CONTACT ?? "lineage-dev@example.com"})`;

/** Requested thumbnail width; also the ceiling for stored images. */
const THUMB_WIDTH = 800;
/** Below this delivered width the card would upscale visibly. */
const MIN_WIDTH = 450;
const BATCH_SIZE = 50;

type Row = typeof artists.$inferSelect;
type Claim = { mainsnak?: { datavalue?: { value?: unknown } } };

type FileInfo = {
  /** Width of the original file (what the thumbnail is derived from). */
  originalWidth: number;
  thumbUrl: string;
  pageUrl: string;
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

function fileKey(name: string): string {
  return name.replace(/^File:/i, "").replace(/_/g, " ").trim().toLowerCase();
}

function commonsPage(name: string): string {
  return "https://commons.wikimedia.org/wiki/" + encodeURIComponent(`File:${name.replace(/ /g, "_")}`);
}

/** Derives the file page from an upload.wikimedia.org thumbnail URL. */
function pageFromThumb(url: string): string | null {
  const match = url.match(/\/wikipedia\/(commons|en)\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/([^/]+)\/\d+px-/);
  if (!match) return null;
  const [, project, file] = match;
  const name = decodeURIComponent(file ?? "");
  const host = project === "en" ? "en.wikipedia.org" : "commons.wikimedia.org";
  return `https://${host}/wiki/` + encodeURIComponent(`File:${name}`);
}

function thumbWidthFor(originalWidth: number): number {
  return Math.min(originalWidth, THUMB_WIDTH);
}

/** Wikidata P18 filenames for a batch of QIDs. */
async function fetchP18(qids: string[]): Promise<Map<string, string>> {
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
      const value = body.entities?.[qid]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
      if (typeof value === "string" && value.trim()) out.set(qid, value.trim());
    }
    await sleep(200);
  }
  return out;
}

/** Real dimensions and a thumbnail URL for each Commons file. */
async function fetchFileInfo(names: string[]): Promise<Map<string, FileInfo>> {
  const out = new Map<string, FileInfo>();
  for (const batch of chunk([...new Set(names)], BATCH_SIZE)) {
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      prop: "imageinfo",
      iiprop: "size|url",
      iiurlwidth: String(THUMB_WIDTH),
      titles: batch.map((name) => `File:${name}`).join("|"),
    });
    const response = await fetchWithRetry(`${COMMONS_API}?${params.toString()}`);
    const body = (await response.json()) as {
      query?: {
        pages?: {
          title: string;
          missing?: boolean;
          imageinfo?: { width?: number; url?: string; thumburl?: string }[];
        }[];
      };
    };
    for (const page of body.query?.pages ?? []) {
      const info = page.imageinfo?.[0];
      if (!info?.url || !info.width) continue;
      out.set(fileKey(page.title), {
        originalWidth: info.width,
        thumbUrl: info.thumburl ?? info.url,
        pageUrl: commonsPage(page.title.replace(/^File:/i, "")),
      });
    }
    await sleep(200);
  }
  return out;
}

type PageImage = { originalWidth: number; thumbUrl: string; pageUrl: string | null };

/** English Wikipedia's infobox image, used to upgrade soft P18 files. */
async function fetchPageImages(titles: string[]): Promise<Map<string, PageImage>> {
  const out = new Map<string, PageImage>();
  for (const batch of chunk([...new Set(titles)], BATCH_SIZE)) {
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      prop: "pageimages",
      piprop: "original|thumbnail",
      pithumbsize: String(THUMB_WIDTH),
      redirects: "1",
      titles: batch.join("|"),
    });
    const response = await fetchWithRetry(`${WIKIPEDIA_API}?${params.toString()}`);
    const body = (await response.json()) as {
      query?: {
        normalized?: { from: string; to: string }[];
        redirects?: { from: string; to: string }[];
        pages?: {
          title: string;
          missing?: boolean;
          original?: { source?: string; width?: number };
          thumbnail?: { source?: string };
        }[];
      };
    };

    const alias = new Map<string, string>();
    for (const step of body.query?.normalized ?? []) alias.set(step.from, step.to);
    for (const step of body.query?.redirects ?? []) alias.set(step.from, step.to);
    const pageByTitle = new Map(body.query?.pages?.map((page) => [page.title, page]) ?? []);

    for (const requested of batch) {
      let title = requested;
      for (let hop = 0; hop < 5 && alias.has(title); hop += 1) {
        title = alias.get(title) as string;
      }
      const page = pageByTitle.get(title);
      const source = page?.thumbnail?.source;
      const width = page?.original?.width;
      if (!source || !width) continue;
      out.set(requested, {
        originalWidth: width,
        thumbUrl: source,
        pageUrl: pageFromThumb(source),
      });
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

  const [artistRows, externalRows] = await Promise.all([
    db.select().from(artists).where(eq(artists.status, "published")).orderBy(artists.name),
    db
      .select({
        artistId: artistExternalIds.artistId,
        provider: artistExternalIds.provider,
        externalId: artistExternalIds.externalId,
      })
      .from(artistExternalIds),
  ]);

  const qidByArtist = new Map<string, string>();
  const wikiByArtist = new Map<string, string>();
  for (const row of externalRows) {
    if (row.provider === "wikidata") qidByArtist.set(row.artistId, row.externalId);
    if (row.provider === "wikipedia") wikiByArtist.set(row.artistId, row.externalId);
  }

  let todo: Row[] = artistRows.filter((artist) => qidByArtist.has(artist.id));
  if (!refresh) todo = todo.filter((artist) => !artist.imageUrl);
  if (limit) todo = todo.slice(0, limit);

  console.log(
    `Fetching portraits for ${todo.length} artists` +
      (refresh ? " (refresh)" : " without an image") +
      ` · ${artistRows.length} published`,
  );

  const p18 = await fetchP18(todo.map((artist) => qidByArtist.get(artist.id) as string));
  const files = await fetchFileInfo([...p18.values()]);

  // Artists whose P18 file is too soft get a second chance from Wikipedia.
  const upgrades = new Map<string, string>();
  for (const artist of todo) {
    const fileName = p18.get(qidByArtist.get(artist.id) as string);
    if (!fileName) continue;
    const info = files.get(fileKey(fileName));
    const width = info?.originalWidth ?? 0;
    if (width >= MIN_WIDTH) continue;
    const title = wikiByArtist.get(artist.id);
    if (title) upgrades.set(artist.id, title);
  }
  const pageImages = upgrades.size
    ? await fetchPageImages([...new Set(upgrades.values())])
    : new Map<string, PageImage>();

  let updated = 0;
  let upgraded = 0;
  let dropped = 0;
  let withImage = 0;

  for (const artist of todo) {
    const fileName = p18.get(qidByArtist.get(artist.id) as string);
    const info = fileName ? files.get(fileKey(fileName)) : undefined;

    let next: FileInfo | null = info ?? null;
    const pageImage = pageImages.get(upgrades.get(artist.id) ?? "");
    if (pageImage && (!info || pageImage.originalWidth > info.originalWidth)) {
      next = {
        originalWidth: pageImage.originalWidth,
        thumbUrl: pageImage.thumbUrl,
        pageUrl: pageImage.pageUrl ?? info?.pageUrl ?? "",
      };
      upgraded += 1;
    }

    const width = next ? thumbWidthFor(next.originalWidth) : 0;
    const accepted = next && width >= MIN_WIDTH ? next : null;
    if (next && !accepted) dropped += 1;

    const url = accepted?.thumbUrl ?? null;
    const page = accepted ? accepted.pageUrl || null : null;
    const imageWidth = accepted ? width : null;
    if (artist.imageUrl === url && artist.imagePage === page && artist.imageWidth === imageWidth) {
      if (url) withImage += 1;
      continue;
    }
    await db
      .update(artists)
      .set({ imageUrl: url, imagePage: page, imageWidth })
      .where(eq(artists.id, artist.id));
    updated += 1;
    if (url) withImage += 1;
  }

  const totalWithImage = await db
    .select({ id: artists.id })
    .from(artists)
    .where(and(eq(artists.status, "published"), isNotNull(artists.imageUrl)));

  console.log(
    `Done: ${updated} updated, ${upgraded} upgraded from Wikipedia, ` +
      `${dropped} too soft to use, ${totalWithImage.length}/${artistRows.length} published artists ` +
      `have a portrait at ≥${MIN_WIDTH}px.`,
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
