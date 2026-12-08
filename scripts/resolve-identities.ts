import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { and, eq, inArray } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/index";
import { artistExternalIds, artists, influences } from "../src/db/schema";
import { normalizeName } from "../src/lib/engine/graph";
import { chunk, firstYear, yearDistance } from "./lib/util";

/**
 * Resolves imported artists onto durable external identities.
 *
 *   1. Wikidata SPARQL by exact English label, in batches.
 *   2. English Wikipedia title lookup, for names whose Wikidata label is
 *      missing or ambiguous. This is the reliable fallback.
 *   3. MusicBrainz search (exact normalized name, ambiguous hits skipped).
 *
 * Each path stores a Wikidata QID, MusicBrainz id, English Wikipedia article
 * and sitelink count (`fame`). Everything is cached in artist_external_ids, so
 * this command is resumable. MusicBrainz allows roughly one request per
 * second; do not remove the delay.
 */

const MB_ENDPOINT = "https://musicbrainz.org/ws/2/artist/";
const WD_ENDPOINT = "https://query.wikidata.org/sparql";
const WIKI_API = "https://en.wikipedia.org/w/api.php";
const USER_AGENT = `Lineage/0.1 (${process.env.MUSICBRAINZ_CONTACT ?? "lineage-dev@example.com"})`;
const MB_DELAY_MS = 1100;
const WD_DELAY_MS = 900;
const WIKI_DELAY_MS = 400;

type Row = typeof artists.$inferSelect;

function flagValue(name: string): string | undefined {
  const flag = process.argv.find((value) => value.startsWith(`--${name}=`));
  return flag ? flag.slice(name.length + 3) : undefined;
}

function readLimit(): number {
  const raw = Number(flagValue("limit") ?? "100");
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 100;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url: string, init: RequestInit, attempts = 4): Promise<Response> {
  let last: Response | null = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const response = await fetch(url, {
      ...init,
      headers: { "User-Agent": USER_AGENT, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok) return response;
    last = response;
    const retryable = [429, 500, 502, 503, 504].includes(response.status);
    if (!retryable) break;
    await sleep(1500 * 2 ** attempt);
  }
  if (!last) throw new Error(`Request failed: ${url}`);
  throw new Error(`Request failed (${last.status}): ${url}`);
}

type MbArtist = {
  id: string;
  name: string;
  score?: number;
  type?: string;
  country?: string;
  disambiguation?: string;
  "life-span"?: { begin?: string | null };
};

async function searchMusicBrainz(artist: Row): Promise<{ mbid: string; mb: MbArtist } | null> {
  const escaped = artist.name.replace(/["\\]/g, " ");
  const url = `${MB_ENDPOINT}?query=${encodeURIComponent(`artist:"${escaped}"`)}&fmt=json&limit=10`;
  const response = await fetchWithRetry(url, { headers: { Accept: "application/json" } });
  const body = (await response.json()) as { artists?: MbArtist[] };
  const candidates = body.artists ?? [];

  const exact = candidates.filter(
    (candidate) => normalizeName(candidate.name) === normalizeName(artist.name),
  );
  if (!exact.length) return null;

  if (exact.length === 1) {
    const only = exact[0] as MbArtist;
    return { mbid: only.id, mb: only };
  }

  // Same name, different people or bands. Pick the active decade that matches
  // the imported start year; otherwise leave it unresolved rather than guess.
  const eraStart = firstYear(artist.era);
  const ranked = [...exact].sort((a, b) => {
    const yearA = firstYear(a["life-span"]?.begin ?? "");
    const yearB = firstYear(b["life-span"]?.begin ?? "");
    return yearDistance(yearA, eraStart) - yearDistance(yearB, eraStart);
  });
  const best = ranked[0] as MbArtist;
  const runnerUp = ranked[1] as MbArtist | undefined;
  const bestYear = firstYear(best["life-span"]?.begin ?? "");
  const runnerYear = runnerUp ? firstYear(runnerUp["life-span"]?.begin ?? "") : null;
  if (
    runnerUp &&
    (eraStart === null ||
      yearDistance(bestYear, eraStart) === yearDistance(runnerYear, eraStart))
  ) {
    return null;
  }
  return { mbid: best.id, mb: best };
}

type WikidataBinding = {
  label?: { value: string };
  mbid?: { value: string };
  item?: { value: string };
  sitelinks?: { value: string };
  article?: { value: string };
};

function qidFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  const match = url.match(/\/entity\/(Q\d+)$/);
  return match ? match[1] : null;
}

function titleFromArticleUrl(url: string | undefined): string | null {
  if (!url) return null;
  const marker = "/wiki/";
  const index = url.indexOf(marker);
  if (index < 0) return null;
  try {
    return decodeURIComponent(url.slice(index + marker.length)).replace(/_/g, " ");
  } catch {
    return null;
  }
}

async function queryWikidata(mbids: string[]): Promise<Map<string, WikidataBinding>> {
  const values = mbids.map((id) => `"${id}"`).join(" ");
  const query = `
SELECT ?mbid ?item ?sitelinks ?article WHERE {
  VALUES ?mbid { ${values} }
  ?item wdt:P434 ?mbid .
  OPTIONAL { ?item wikibase:sitelinks ?sitelinks }
  OPTIONAL {
    ?article schema:about ?item ;
             schema:isPartOf <https://en.wikipedia.org/> .
  }
}`;
  const response = await fetchWithRetry(WD_ENDPOINT, {
    method: "POST",
    headers: {
      Accept: "application/sparql-results+json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ query, format: "json" }),
  });
  const body = (await response.json()) as {
    results?: { bindings?: WikidataBinding[] };
  };
  const out = new Map<string, WikidataBinding>();
  for (const binding of body.results?.bindings ?? []) {
    const mbid = binding.mbid?.value;
    if (!mbid) continue;
    if (!out.has(mbid) || !out.get(mbid)?.article) out.set(mbid, binding);
  }
  return out;
}

/**
 * Batch-resolve by exact English label. This is the fast path: it turns thousands
 * of names into QIDs, MBIDs, English Wikipedia titles and sitelink counts in a
 * few dozen SPARQL requests. When two artists share a label (Nirvana, Prince),
 * the item with the most sitelinks wins and the duplicate stays unresolved.
 */
async function queryWikidataByNames(names: string[]): Promise<Map<string, WikidataBinding>> {
  const values = names
    .map((name) => `"${name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"@en`)
    .join(" ");
  const query = `
SELECT ?label ?item ?mbid ?sitelinks ?article WHERE {
  VALUES ?label { ${values} }
  ?item rdfs:label ?label .
  ?item wdt:P434 ?mbid .
  OPTIONAL { ?item wikibase:sitelinks ?sitelinks }
  OPTIONAL {
    ?article schema:about ?item ;
             schema:isPartOf <https://en.wikipedia.org/> .
  }
}`;
  const response = await fetchWithRetry(WD_ENDPOINT, {
    method: "POST",
    headers: {
      Accept: "application/sparql-results+json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ query, format: "json" }),
  });
  const body = (await response.json()) as {
    results?: { bindings?: WikidataBinding[] };
  };
  const best = new Map<string, WikidataBinding>();
  for (const binding of body.results?.bindings ?? []) {
    const label = binding.label?.value;
    if (!label) continue;
    const current = best.get(label);
    const sitelinks = Number(binding.sitelinks?.value ?? "0");
    const currentLinks = Number(current?.sitelinks?.value ?? "0");
    if (
      !current ||
      sitelinks > currentLinks ||
      (sitelinks === currentLinks && binding.article && !current.article)
    ) {
      best.set(label, binding);
    }
  }
  return best;
}

type WikiPage = {
  title: string;
  missing?: boolean;
  pageprops?: { wikibase_item?: string };
};

/**
 * Look names up as English Wikipedia article titles. Article titles track the
 * artist's common name even when the Wikidata item's English label is missing
 * or sorted oddly, which makes this a better fallback than another label scan.
 * A leading "The" is tried both ways, because imported names often drop it
 * ("Pretenders" for "The Pretenders"). Redirects and title normalisation are
 * followed back to the requested name.
 */
async function queryWikipediaTitles(
  names: string[],
): Promise<Map<string, { title: string; qid: string }[]>> {
  const owner = new Map<string, string>();
  for (const name of names) {
    owner.set(name, name);
    if (/^the /i.test(name)) {
      owner.set(name.replace(/^the /i, ""), name);
    } else {
      owner.set(`The ${name}`, name);
    }
  }

  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    redirects: "1",
    prop: "pageprops",
    ppprop: "wikibase_item",
    titles: [...owner.keys()].join("|"),
  });
  const response = await fetchWithRetry(`${WIKI_API}?${params.toString()}`, {
    headers: { Accept: "application/json" },
  });
  const body = (await response.json()) as {
    query?: {
      normalized?: { from: string; to: string }[];
      redirects?: { from: string; to: string }[];
      pages?: WikiPage[];
    };
  };

  const alias = new Map<string, string>();
  for (const step of body.query?.normalized ?? []) alias.set(step.from, step.to);
  for (const step of body.query?.redirects ?? []) alias.set(step.from, step.to);

  const pageByTitle = new Map<string, WikiPage>();
  for (const page of body.query?.pages ?? []) pageByTitle.set(page.title, page);

  const out = new Map<string, { title: string; qid: string }[]>();
  for (const [variant, name] of owner) {
    let title = variant;
    for (let hop = 0; hop < 5 && alias.has(title); hop += 1) {
      title = alias.get(title) as string;
    }
    const page = pageByTitle.get(title);
    const qid = page?.pageprops?.wikibase_item;
    if (!qid) continue;
    const list = out.get(name) ?? [];
    if (list.some((candidate) => candidate.qid === qid)) continue;
    list.push({ title: page?.title ?? title, qid });
    out.set(name, list);
  }
  return out;
}

type WikidataById = {
  item?: { value: string };
  mbid?: { value: string };
  sitelinks?: { value: string };
};

/** Resolves QIDs to MusicBrainz ids. Items without P434 are not music artists. */
async function queryWikidataByQids(qids: string[]): Promise<Map<string, WikidataById>> {
  const values = qids.map((qid) => `wd:${qid}`).join(" ");
  const query = `
SELECT ?item ?mbid ?sitelinks WHERE {
  VALUES ?item { ${values} }
  ?item wdt:P434 ?mbid .
  OPTIONAL { ?item wikibase:sitelinks ?sitelinks }
}`;
  const response = await fetchWithRetry(WD_ENDPOINT, {
    method: "POST",
    headers: {
      Accept: "application/sparql-results+json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ query, format: "json" }),
  });
  const body = (await response.json()) as {
    results?: { bindings?: WikidataById[] };
  };
  const out = new Map<string, WikidataById>();
  for (const binding of body.results?.bindings ?? []) {
    const qid = qidFromUrl(binding.item?.value);
    if (!qid) continue;
    out.set(qid, binding);
  }
  return out;
}

async function main() {
  const limit = readLimit();
  const provider = flagValue("provider") ?? "all";
  const refresh = process.argv.includes("--refresh");
  const db = getDb();

  const [artistRows, externalRows, edgeRows] = await Promise.all([
    db.select().from(artists),
    db.select().from(artistExternalIds),
    db.select({ from: influences.fromArtistId, to: influences.toArtistId }).from(influences),
  ]);

  const externalByArtist = new Map<string, Map<string, string>>();
  for (const row of externalRows) {
    const set = externalByArtist.get(row.artistId) ?? new Map<string, string>();
    set.set(row.provider, row.externalId);
    externalByArtist.set(row.artistId, set);
  }

  const degree = new Map<string, number>(artistRows.map((artist) => [artist.id, 0]));
  for (const edge of edgeRows) {
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  }

  const rank = (a: Row, b: Row): number => {
    if (a.status !== b.status) return a.status === "published" ? -1 : 1;
    const degreeDelta = (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0);
    if (degreeDelta !== 0) return degreeDelta;
    if (a.fame !== b.fame) return b.fame - a.fame;
    return a.name.localeCompare(b.name);
  };

  const qidOwner = new Map<string, string>();
  for (const row of externalRows) {
    if (row.provider === "wikidata") qidOwner.set(row.externalId, row.artistId);
  }
  const statusById = new Map(artistRows.map((artist) => [artist.id, artist.status]));

  /**
   * A published artist may claim a QID that currently belongs to a hidden or
   * candidate duplicate. The reverse is not allowed, so publishing stays stable.
   */
  const canClaim = (qid: string, artist: Row): boolean => {
    const owner = qidOwner.get(qid);
    if (!owner || owner === artist.id) return true;
    return artist.status === "published" && statusById.get(owner) !== "published";
  };

  if (provider === "names") {
    const todo = artistRows
      .filter((artist) => refresh || !externalByArtist.get(artist.id)?.has("wikidata"))
      .sort(rank)
      .slice(0, limit);
    const batches = chunk(todo, 25);
    console.log(`Wikidata names: ${todo.length} artists in ${batches.length} batches`);
    let resolved = 0;

    for (const [index, batch] of batches.entries()) {
      const names = [...new Set(batch.map((artist) => artist.name))];
      try {
        const bindings = await queryWikidataByNames(names);
        for (const artist of batch) {
          const binding = bindings.get(artist.name);
          if (!binding) continue;
          const qid = qidFromUrl(binding.item?.value);
          if (!qid) continue;
          if (!canClaim(qid, artist)) continue;

          const mbid = binding.mbid?.value;
          const title = titleFromArticleUrl(binding.article?.value);
          const sitelinks = Number(binding.sitelinks?.value ?? "0");
          const rows: (typeof artistExternalIds.$inferInsert)[] = [
            {
              artistId: artist.id,
              provider: "wikidata",
              externalId: qid,
              url: `https://www.wikidata.org/wiki/${qid}`,
            },
          ];
          if (mbid) {
            rows.push({
              artistId: artist.id,
              provider: "musicbrainz",
              externalId: mbid,
              url: `https://musicbrainz.org/artist/${mbid}`,
            });
          }
          if (title) {
            rows.push({
              artistId: artist.id,
              provider: "wikipedia",
              externalId: title,
              url: binding.article?.value,
            });
          }
          for (const row of rows) {
            await db.insert(artistExternalIds).values(row).onConflictDoNothing();
          }
          if (Number.isFinite(sitelinks) && sitelinks > 0) {
            await db
              .update(artists)
              .set({ fame: sitelinks })
              .where(eq(artists.id, artist.id));
            artist.fame = sitelinks;
          }
          const cached = externalByArtist.get(artist.id) ?? new Map<string, string>();
          cached.set("wikidata", qid);
          if (mbid) cached.set("musicbrainz", mbid);
          if (title) cached.set("wikipedia", title);
          externalByArtist.set(artist.id, cached);
          qidOwner.set(qid, artist.id);
          resolved += 1;
        }
      } catch (error) {
        console.warn(`\nWikidata name batch failed: ${String(error)}`);
      }
      if (index < batches.length - 1) await sleep(WD_DELAY_MS);
      process.stdout.write(`\rWikidata names: ${resolved}/${todo.length}`);
    }
    process.stdout.write("\n");
  }

  if (provider === "wikipedia") {
    const todo = artistRows
      .filter((artist) => refresh || !externalByArtist.get(artist.id)?.has("wikidata"))
      .sort(rank)
      .slice(0, limit);
    const batches = chunk(todo, 20);
    console.log(`Wikipedia titles: ${todo.length} artists in ${batches.length} batches`);
    let resolved = 0;

    for (const [index, batch] of batches.entries()) {
      const names = [...new Set(batch.map((artist) => artist.name))];
      try {
        const candidatesByArtist = await queryWikipediaTitles(names);
        const qids = [
          ...new Set([...candidatesByArtist.values()].flat().map((candidate) => candidate.qid)),
        ];
        const byQid = new Map<string, WikidataById>();
        for (const qidBatch of chunk(qids, 100)) {
          try {
            const found = await queryWikidataByQids(qidBatch);
            for (const [qid, binding] of found) byQid.set(qid, binding);
          } catch (error) {
            console.warn(`\nWikidata id batch failed: ${String(error)}`);
          }
          if (qidBatch.length < qids.length) await sleep(WD_DELAY_MS);
        }

        for (const artist of batch) {
          const candidates = candidatesByArtist.get(artist.name) ?? [];
          const best = candidates
            .map((candidate) => ({ candidate, binding: byQid.get(candidate.qid) }))
            .filter((entry) => Boolean(entry.binding?.mbid?.value))
            .sort(
              (a, b) =>
                Number(b.binding?.sitelinks?.value ?? 0) -
                Number(a.binding?.sitelinks?.value ?? 0),
            )[0];
          if (!best) continue;
          const match = best.candidate;
          const binding = best.binding;
          const mbid = binding?.mbid?.value;
          if (!mbid) continue;
          if (!canClaim(match.qid, artist)) continue;

          const sitelinks = Number(binding?.sitelinks?.value ?? "0");
          const rows: (typeof artistExternalIds.$inferInsert)[] = [
            {
              artistId: artist.id,
              provider: "wikidata",
              externalId: match.qid,
              url: `https://www.wikidata.org/wiki/${match.qid}`,
            },
            {
              artistId: artist.id,
              provider: "musicbrainz",
              externalId: mbid,
              url: `https://musicbrainz.org/artist/${mbid}`,
            },
            {
              artistId: artist.id,
              provider: "wikipedia",
              externalId: match.title,
              url: `https://en.wikipedia.org/wiki/${encodeURIComponent(
                match.title.replace(/ /g, "_"),
              )}`,
            },
          ];
          for (const row of rows) {
            await db.insert(artistExternalIds).values(row).onConflictDoNothing();
          }
          if (Number.isFinite(sitelinks) && sitelinks > 0) {
            await db
              .update(artists)
              .set({ fame: sitelinks })
              .where(eq(artists.id, artist.id));
            artist.fame = sitelinks;
          }
          const cached = externalByArtist.get(artist.id) ?? new Map<string, string>();
          cached.set("wikidata", match.qid);
          cached.set("musicbrainz", mbid);
          cached.set("wikipedia", match.title);
          externalByArtist.set(artist.id, cached);
          qidOwner.set(match.qid, artist.id);
          resolved += 1;
        }
      } catch (error) {
        console.warn(`\nWikipedia batch failed: ${String(error)}`);
      }
      if (index < batches.length - 1) await sleep(WIKI_DELAY_MS);
      process.stdout.write(`\rWikipedia titles: ${resolved}/${todo.length}`);
    }
    process.stdout.write("\n");
  }

  let musicbrainzCount = 0;
  if (provider === "all" || provider === "musicbrainz") {
    const todo = artistRows
      .filter((artist) => refresh || !externalByArtist.get(artist.id)?.has("musicbrainz"))
      .sort(rank)
      .slice(0, limit);

    console.log(`MusicBrainz: ${todo.length} artists to resolve (1 request/sec)`);
    for (const [index, artist] of todo.entries()) {
      try {
        const match = await searchMusicBrainz(artist);
        if (match) {
          await db
            .insert(artistExternalIds)
            .values({
              artistId: artist.id,
              provider: "musicbrainz",
              externalId: match.mbid,
              url: `https://musicbrainz.org/artist/${match.mbid}`,
            })
            .onConflictDoNothing();
          const cached = externalByArtist.get(artist.id) ?? new Map<string, string>();
          cached.set("musicbrainz", match.mbid);
          externalByArtist.set(artist.id, cached);
          musicbrainzCount += 1;
        }
      } catch (error) {
        console.warn(`\nMusicBrainz failed for ${artist.name}: ${String(error)}`);
      }
      if (index < todo.length - 1) await sleep(MB_DELAY_MS);
      if ((index + 1) % 20 === 0 || index + 1 === todo.length) {
        process.stdout.write(`\rMusicBrainz: ${index + 1}/${todo.length}`);
      }
    }
    process.stdout.write("\n");
  }

  if (provider === "all" || provider === "wikidata") {
    const candidates = artistRows
      .filter((artist) => {
        const ids = externalByArtist.get(artist.id);
        return (
          ids?.has("musicbrainz") &&
          (refresh || !ids.has("wikidata") || !ids.has("wikipedia"))
        );
      })
      .sort(rank)
      .slice(0, limit);

    console.log(`Wikidata: ${candidates.length} artists in batches of 50`);
    const batches = chunk(candidates, 50);
    let resolved = 0;
    for (const [index, batch] of batches.entries()) {
      const mbids = batch
        .map((artist) => externalByArtist.get(artist.id)?.get("musicbrainz"))
        .filter((value): value is string => Boolean(value));
      if (!mbids.length) continue;
      try {
        const bindings = await queryWikidata(mbids);
        for (const artist of batch) {
          const mbid = externalByArtist.get(artist.id)?.get("musicbrainz");
          if (!mbid) continue;
          const binding = bindings.get(mbid);
          if (!binding) continue;
          const qid = qidFromUrl(binding.item?.value);
          const title = titleFromArticleUrl(binding.article?.value);
          const sitelinks = Number(binding.sitelinks?.value ?? "0");

          const rows: (typeof artistExternalIds.$inferInsert)[] = [];
          if (qid) {
            rows.push({
              artistId: artist.id,
              provider: "wikidata",
              externalId: qid,
              url: `https://www.wikidata.org/wiki/${qid}`,
            });
          }
          if (title) {
            rows.push({
              artistId: artist.id,
              provider: "wikipedia",
              externalId: title,
              url: binding.article?.value,
            });
          }
          for (const row of rows) {
            await db
              .insert(artistExternalIds)
              .values(row)
              .onConflictDoNothing();
          }
          if (Number.isFinite(sitelinks) && sitelinks > 0) {
            await db
              .update(artists)
              .set({ fame: sitelinks })
              .where(eq(artists.id, artist.id));
            artist.fame = sitelinks;
          }
          const cached = externalByArtist.get(artist.id) ?? new Map<string, string>();
          if (qid) cached.set("wikidata", qid);
          if (title) cached.set("wikipedia", title);
          externalByArtist.set(artist.id, cached);
          resolved += 1;
        }
      } catch (error) {
        console.warn(`\nWikidata batch failed: ${String(error)}`);
      }
      if (index < batches.length - 1) await sleep(WD_DELAY_MS);
      process.stdout.write(`\rWikidata: ${resolved}/${candidates.length}`);
    }
    process.stdout.write("\n");
  }

  const withMb = await db
    .select({ count: artistExternalIds.artistId })
    .from(artistExternalIds)
    .where(eq(artistExternalIds.provider, "musicbrainz"));
  const withWd = await db
    .select({ count: artistExternalIds.artistId })
    .from(artistExternalIds)
    .where(eq(artistExternalIds.provider, "wikidata"));
  const withWp = await db
    .select({ count: artistExternalIds.artistId })
    .from(artistExternalIds)
    .where(eq(artistExternalIds.provider, "wikipedia"));
  const unseen = await db
    .select({ id: artists.id, mbid: artistExternalIds.externalId })
    .from(artists)
    .leftJoin(
      artistExternalIds,
      and(
        eq(artistExternalIds.artistId, artists.id),
        inArray(artistExternalIds.provider, ["musicbrainz"]),
      ),
    )
    .where(eq(artists.status, "published"));

  console.log(
    `Resolved ${musicbrainzCount} new MusicBrainz ids. ` +
      `Coverage: ${withMb.length} MB, ${withWd.length} Wikidata, ${withWp.length} Wikipedia.`,
  );
  const missing = unseen.filter((row) => !row.mbid).length;
  if (missing) console.log(`${missing} published artists still lack a MusicBrainz id.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
