import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { and, eq, inArray } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/index";
import {
  artistExternalIds,
  artists,
  influenceSources,
  influences,
  sources,
  wikipediaSectionScans,
} from "../src/db/schema";
import { normalizeName } from "../src/lib/engine/graph";
import { chunk, slugify } from "./lib/util";
import { classifyHeading, sectionCandidates, selfNameSet, splitSections } from "./lib/wiki-sections";

/**
 * Discovers new artists and influence edges from Wikipedia article sections.
 *
 * Editors keep influence claims in predictable places: "Musical style and
 * influences" / "Influences" sections list who shaped the artist, and "Legacy"
 * sections name the artists they went on to shape. This script reads wikitext
 * (not just the plaintext extract) so it can target those sections precisely,
 * follows wiki links to Wikidata, and only keeps links to real music artists
 * (items with a MusicBrainz artist id).
 *
 * New artists land as `candidate`, new edges as `draft` with a Wikipedia
 * citation, so a discovery run never leaks half-checked claims into the game.
 * `graph:publish` later promotes the connected core.
 *
 * Resumable: scanned articles are recorded in wikipedia_section_scans.
 * Usage:
 *   npm run graph:discover -- --limit=100 [--refresh] [--dry-run]
 */

const WIKI_API = "https://en.wikipedia.org/w/api.php";
const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
const USER_AGENT = `Lineage/0.1 (${process.env.MUSICBRAINZ_CONTACT ?? "lineage-dev@example.com"})`;
const ARTICLE_DELAY_MS = 550;
const META_DELAY_MS = 250;
const MAX_CANDIDATES_PER_ARTICLE = 250;

type ArtistRow = typeof artists.$inferSelect;
type EdgeRow = typeof influences.$inferSelect;

type Article = { title: string; revisionId: string; wikitext: string };

type ResolvedTitle = { qid: string; pageTitle: string };

type WikidataMeta = {
  qid: string;
  mbid: string;
  label: string;
  sitelinks: number;
};

function flagValue(name: string): string | undefined {
  const flag = process.argv.find((value) => value.startsWith(`--${name}=`));
  return flag ? flag.slice(name.length + 3) : undefined;
}

function readLimit(fallback: number): number {
  const raw = Number(flagValue("limit") ?? String(fallback));
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * "Cabaret Voltaire (band)" and Wikidata labels sometimes carry a
 * parenthetical; strip it so a discovered page can claim the artist row that
 * was imported under the plain name.
 */
function cleanArtistName(value: string): string {
  return (
    value
      .replace(
        /\s*\((?:band|musical group|group|duo|trio|singer|musician|rapper|dj|dj duo|producer|record producer|composer|songwriter|artist)\)\s*$/i,
        "",
      )
      .trim() || value.trim()
  );
}

async function fetchWithRetry(url: string, init: RequestInit, attempts = 4): Promise<Response> {
  let last: Response | null = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const response = await fetch(url, {
      ...init,
      headers: { "User-Agent": USER_AGENT, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(45_000),
    });
    if (response.ok) return response;
    last = response;
    if (![429, 500, 502, 503, 504].includes(response.status)) break;
    await sleep(1500 * 2 ** attempt);
  }
  throw new Error(`Request failed (${last?.status ?? "network"}): ${url}`);
}

async function fetchArticle(title: string): Promise<Article | null> {
  const params = new URLSearchParams({
    action: "parse",
    format: "json",
    formatversion: "2",
    page: title,
    prop: "wikitext",
    redirects: "1",
  });
  const response = await fetchWithRetry(`${WIKI_API}?${params.toString()}`, {
    headers: { Accept: "application/json" },
  });
  const body = (await response.json()) as {
    parse?: { title?: string; revid?: number; wikitext?: string };
    error?: { code?: string };
  };
  if (!body.parse || typeof body.parse.wikitext !== "string") return null;
  return {
    title: body.parse.title ?? title,
    revisionId: String(body.parse.revid ?? ""),
    wikitext: body.parse.wikitext,
  };
}

/** Article title -> Wikidata QID, following redirects and title normalisation. */
async function resolveTitles(titles: string[]): Promise<Map<string, ResolvedTitle>> {
  const out = new Map<string, ResolvedTitle>();
  for (const batch of chunk([...new Set(titles)], 50)) {
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      redirects: "1",
      prop: "pageprops",
      ppprop: "wikibase_item",
      titles: batch.join("|"),
    });
    const response = await fetchWithRetry(`${WIKI_API}?${params.toString()}`, {
      headers: { Accept: "application/json" },
    });
    const body = (await response.json()) as {
      query?: {
        normalized?: { from: string; to: string }[];
        redirects?: { from: string; to: string }[];
        pages?: {
          title: string;
          missing?: boolean;
          pageprops?: { wikibase_item?: string };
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
      const qid = page?.pageprops?.wikibase_item;
      if (!qid) continue;
      out.set(requested, { qid, pageTitle: page?.title ?? title });
    }
    if (batch.length < titles.length) await sleep(META_DELAY_MS);
  }
  return out;
}

const wikidataCache = new Map<string, WikidataMeta | null>();
const labelCache = new Map<string, string>();

/**
 * Wikidata occupation/instance-of labels decide whether a linked page is
 * actually a music act. Without this, "Legacy" prose drags in politicians,
 * writers and painters: they have MusicBrainz ids for spoken-word releases
 * (Ronald Reagan, Bill Clinton) but are not artists the game should accept.
 */
const GROUP_LABEL =
  /\b(band|musical group|musical duo|musical trio|musical ensemble|supergroup|orchestra|choir|big band|rock group|pop group|hip hop group|boy band|girl group|record label|record production team)\b/i;
const MUSIC_LABEL =
  /\b(singer|singer-songwriter|musician|rapper|emcee|composer|songwriter|lyricist|guitarist|drummer|bassist|pianist|keyboardist|organist|violinist|cellist|saxophonist|trumpeter|trombonist|flautist|clarinetist|harpist|percussionist|vocalist|conductor|bandleader|disc jockey|dj|record producer|music producer|arranger|multi-instrumentalist|instrumentalist|recording artist|lead vocalist|backing vocalist|opera singer|jazz musician|session musician)\b/i;

async function fetchLabels(qids: string[]): Promise<void> {
  const missing = [...new Set(qids.filter((qid) => !labelCache.has(qid)))];
  for (const batch of chunk(missing, 50)) {
    const params = new URLSearchParams({
      action: "wbgetentities",
      format: "json",
      ids: batch.join("|"),
      props: "labels",
      languages: "en",
    });
    const response = await fetchWithRetry(`${WIKIDATA_API}?${params.toString()}`, {
      headers: { Accept: "application/json" },
    });
    const body = (await response.json()) as {
      entities?: Record<string, { missing?: string; labels?: { en?: { value?: string } } }>;
    };
    for (const qid of batch) {
      const entity = body.entities?.[qid];
      const label =
        entity && entity.missing === undefined ? (entity.labels?.en?.value ?? "").trim() : "";
      labelCache.set(qid, label);
    }
    if (batch.length < missing.length) await sleep(META_DELAY_MS);
  }
}

function claimQids(claims: Record<string, Claim[]> | undefined, property: string): string[] {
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

/** String-valued claims such as P434 (MusicBrainz artist id). */
function claimStrings(claims: Record<string, Claim[]> | undefined, property: string): string[] {
  const out: string[] = [];
  for (const claim of claims?.[property] ?? []) {
    const value = claim.mainsnak?.datavalue?.value;
    if (typeof value === "string" && value.trim()) out.push(value.trim());
  }
  return out;
}

/** P136 values: only these count as evidence that an item is a music act. */
const MUSIC_GENRE =
  /\b(rock|pop|jazz|blues|hip hop|hip-hop|rap|soul|funk|metal|punk|classical|country|folk|reggae|electronic|disco|house music|techno|ambient|indie|grunge|ska|swing|gospel|r&b|rhythm and blues|dance|opera|chanson|k-pop|j-pop|jazz fusion|new wave|industrial|experimental|avant-garde|musique concrète|baroque|romantic music|serialism|electro|trip hop|dubstep|drum and bass|bluegrass|doo-wop|rockabilly|surf music|emo|hardcore|shoegaze|dream pop|synth-pop|synthpop|vocal music|big band|easy listening|show tune|traditional pop|art pop|electropop|teen pop|dance-pop|power pop|pop rock|pop-punk|alternative rock|indie folk|contemporary classical|chamber music|orchestra|progressive|psychedelic|garage rock|roots rock|soft rock|hard rock|heavy metal|thrash|death metal|black metal|nu metal|grindcore|post-punk|post-rock|math rock|noise rock|krautrock|world music|calypso|salsa|bossa nova|samba|tango|flamenco|cumbia|mambo|zydeco|cajun|gospel music|spiritual|música popular brasileira|mpb|city pop|enka|kayōkyoku|mandopop|cantopop)\b/i;

function looksMusical(occupations: string[], instances: string[], genres: string[]): boolean {
  const instanceLabels = instances.map((qid) => labelCache.get(qid) ?? "");
  if (instanceLabels.some((label) => GROUP_LABEL.test(label))) return true;
  const genreLabels = genres.map((qid) => labelCache.get(qid) ?? "");
  const musicGenres = genreLabels.filter((label) => MUSIC_GENRE.test(label)).length;
  const occupationLabels = occupations.map((qid) => labelCache.get(qid) ?? "");
  if (!occupationLabels.length) return musicGenres > 0;
  // One "saxophonist" among ten political and legal occupations does not make
  // Bill Clinton a music act, while a composer with a few side occupations
  // still clears the bar. Ratio beats a flag because occupations are noisy;
  // a music genre lets an actor-singer through when the ratio is borderline.
  const musical = occupationLabels.filter((label) => MUSIC_LABEL.test(label)).length;
  if (musical === 0) return false;
  const ratio = musical / occupationLabels.length;
  return ratio > 0.25 || (ratio > 0.15 && musicGenres > 0);
}

type Claim = { mainsnak?: { datavalue?: { value?: unknown } } };

/** QID -> MusicBrainz artist id, English label and sitelink count. */
async function fetchWikidata(qids: string[]): Promise<Map<string, WikidataMeta>> {
  const out = new Map<string, WikidataMeta>();
  const missing = qids.filter((qid) => !wikidataCache.has(qid));
  for (const batch of chunk(missing, 20)) {
    const params = new URLSearchParams({
      action: "wbgetentities",
      format: "json",
      ids: batch.join("|"),
      props: "claims|sitelinks|labels",
      languages: "en",
    });
    const response = await fetchWithRetry(`${WIKIDATA_API}?${params.toString()}`, {
      headers: { Accept: "application/json" },
    });
    const body = (await response.json()) as {
      entities?: Record<
        string,
        {
          missing?: string;
          labels?: { en?: { value?: string } };
          sitelinks?: Record<string, unknown>;
          claims?: Record<string, Claim[]>;
        }
      >;
    };

    const pending = batch
      .map((qid) => body.entities?.[qid])
      .filter(
        (entity): entity is NonNullable<typeof entity> =>
          entity !== undefined && entity.missing === undefined,
      );
    const labelQids = pending.flatMap((entity) => [
      ...claimQids(entity.claims, "P106"),
      ...claimQids(entity.claims, "P31"),
      ...claimQids(entity.claims, "P136"),
    ]);
    await fetchLabels(labelQids);

    for (const qid of batch) {
      const entity = body.entities?.[qid];
      if (!entity || entity.missing !== undefined) {
        wikidataCache.set(qid, null);
        continue;
      }
      const mbid = claimStrings(entity.claims, "P434")[0];
      if (!mbid) {
        wikidataCache.set(qid, null);
        continue;
      }
      const musical = looksMusical(
        claimQids(entity.claims, "P106"),
        claimQids(entity.claims, "P31"),
        claimQids(entity.claims, "P136"),
      );
      if (!musical) {
        wikidataCache.set(qid, null);
        continue;
      }
      const meta: WikidataMeta = {
        qid,
        mbid,
        label: entity.labels?.en?.value?.trim() || "",
        sitelinks: Object.keys(entity.sitelinks ?? {}).length,
      };
      wikidataCache.set(qid, meta);
      out.set(qid, meta);
    }
    if (batch.length < missing.length) await sleep(META_DELAY_MS);
  }
  for (const qid of qids) {
    const cached = wikidataCache.get(qid);
    if (cached) out.set(qid, cached);
  }
  return out;
}

async function main() {
  const limit = readLimit(100);
  const refresh = process.argv.includes("--refresh");
  const dryRun = process.argv.includes("--dry-run");
  const db = getDb();

  const [artistRows, externalRows, edgeRows, scanRows] = await Promise.all([
    db.select().from(artists),
    db.select().from(artistExternalIds),
    db.select().from(influences),
    db.select().from(wikipediaSectionScans),
  ]);

  const byId = new Map(artistRows.map((artist) => [artist.id, artist]));
  const statusById = new Map(artistRows.map((artist) => [artist.id, artist.status]));
  const wikiTitle = new Map<string, string>();
  const qidOwner = new Map<string, string>();
  const mbidOwner = new Map<string, string>();
  const titleOwner = new Map<string, string>();
  const artistExternal = new Map<string, Set<string>>();

  if (process.argv.includes("--audit")) {
    const allmusicIds = new Set(
      externalRows.filter((row) => row.provider === "allmusic").map((row) => row.artistId),
    );
    const qidByArtist = new Map(
      externalRows
        .filter((row) => row.provider === "wikidata")
        .map((row) => [row.artistId, row.externalId]),
    );
    const discovered = artistRows.filter(
      (artist) => !allmusicIds.has(artist.id) && qidByArtist.has(artist.id),
    );
    const musical = await fetchWikidata(
      discovered.map((artist) => qidByArtist.get(artist.id) as string),
    );
    const offType = discovered.filter(
      (artist) => !musical.has(qidByArtist.get(artist.id) as string),
    );
    console.log(
      `${discovered.length} discovered artists, ${offType.length} fail the music type check`,
    );
    for (const artist of offType.slice(0, 80)) {
      console.log(`  ${artist.name} (${artist.id}) · ${qidByArtist.get(artist.id)}`);
    }
    if (process.argv.includes("--delete") && offType.length) {
      for (const batch of chunk(
        offType.map((artist) => artist.id),
        200,
      )) {
        await db.delete(artists).where(inArray(artists.id, batch));
      }
      console.log(`Deleted ${offType.length} off-type artists and their edges.`);
    }
    return;
  }

  for (const row of externalRows) {
    const set = artistExternal.get(row.artistId) ?? new Set<string>();
    set.add(row.provider);
    artistExternal.set(row.artistId, set);
    if (row.provider === "wikipedia") {
      wikiTitle.set(row.artistId, row.externalId);
      titleOwner.set(row.externalId.toLowerCase(), row.artistId);
    } else if (row.provider === "wikidata") {
      qidOwner.set(row.externalId, row.artistId);
    } else if (row.provider === "musicbrainz") {
      mbidOwner.set(row.externalId, row.artistId);
    }
  }

  const nameOwners = new Map<string, string[]>();
  for (const artist of artistRows) {
    const key = normalizeName(artist.name);
    const list = nameOwners.get(key) ?? [];
    list.push(artist.id);
    nameOwners.set(key, list);
  }

  const scanned = new Set(scanRows.map((row) => row.artistId));
  const scannedAt = new Map(scanRows.map((row) => [row.artistId, row.discoveredAt.getTime()]));

  const degree = new Map<string, number>(artistRows.map((artist) => [artist.id, 0]));
  const edgeByKey = new Map<string, EdgeRow>();
  for (const edge of edgeRows) {
    degree.set(edge.fromArtistId, (degree.get(edge.fromArtistId) ?? 0) + 1);
    degree.set(edge.toArtistId, (degree.get(edge.toArtistId) ?? 0) + 1);
    edgeByKey.set(`${edge.fromArtistId}::${edge.toArtistId}`, edge);
  }

  const onlyArtist = flagValue("artist");
  const todo = artistRows
    .filter(
      (artist) =>
        artist.status === "published" &&
        wikiTitle.has(artist.id) &&
        (refresh || !scanned.has(artist.id)) &&
        (!onlyArtist || artist.id === onlyArtist),
    )
    .sort((a, b) => {
      // A refresh is long and may be interrupted; oldest scan first makes it
      // resume naturally because each processed article jumps to the back.
      if (refresh) {
        const delta = (scannedAt.get(a.id) ?? 0) - (scannedAt.get(b.id) ?? 0);
        if (delta !== 0) return delta;
      }
      return (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0);
    })
    .slice(0, limit);

  console.log(
    `Discovering from ${todo.length} articles (${scanned.size} already scanned)` +
      (dryRun ? " · dry run, no writes" : ""),
  );

  const usedIds = new Set(artistRows.map((artist) => artist.id));
  const createdArtists: { id: string; name: string; qid: string; sitelinks: number }[] = [];
  let candidatesSeen = 0;
  let linksResolved = 0;
  let edgesCreated = 0;
  let edgesMatched = 0;
  let articlesWithSections = 0;
  const samples: string[] = [];

  const canClaim = (qid: string, artist: ArtistRow): boolean => {
    const owner = qidOwner.get(qid);
    if (!owner || owner === artist.id) return true;
    return artist.status === "published" && statusById.get(owner) !== "published";
  };

  const attachIds = async (
    artistId: string,
    meta: WikidataMeta,
    title: string,
    articleUrl: string,
  ): Promise<boolean> => {
    const artist = byId.get(artistId);
    if (!artist) return false;
    const owned = qidOwner.get(meta.qid);
    if (owned && owned !== artistId) return false;
    if (artistExternal.get(artistId)?.has("wikidata")) {
      return owned === artistId;
    }

    if (!dryRun) {
      const rows: (typeof artistExternalIds.$inferInsert)[] = [
        {
          artistId,
          provider: "wikidata",
          externalId: meta.qid,
          url: `https://www.wikidata.org/wiki/${meta.qid}`,
        },
        {
          artistId,
          provider: "musicbrainz",
          externalId: meta.mbid,
          url: `https://musicbrainz.org/artist/${meta.mbid}`,
        },
        {
          artistId,
          provider: "wikipedia",
          externalId: title,
          url: articleUrl,
        },
      ];
      for (const row of rows) {
        await db.insert(artistExternalIds).values(row).onConflictDoNothing();
      }
      if (meta.sitelinks > artist.fame) {
        await db.update(artists).set({ fame: meta.sitelinks }).where(eq(artists.id, artistId));
        artist.fame = meta.sitelinks;
      }
    }

    qidOwner.set(meta.qid, artistId);
    mbidOwner.set(meta.mbid, artistId);
    titleOwner.set(title.toLowerCase(), artistId);
    const strippedTitle = title.replace(/\s*\([^)]*\)\s*$/, "");
    if (strippedTitle !== title) titleOwner.set(strippedTitle.toLowerCase(), artistId);
    const external = artistExternal.get(artistId) ?? new Set<string>();
    external.add("wikidata");
    external.add("musicbrainz");
    external.add("wikipedia");
    artistExternal.set(artistId, external);
    return true;
  };

  const createArtist = async (
    meta: WikidataMeta,
    title: string,
  ): Promise<string | null> => {
    const displayName = cleanArtistName(meta.label || title);
    if (!displayName) return null;
    const base = slugify(displayName);
    if (!base) return null;
    let id = base;
    if (usedIds.has(id)) {
      const occupant = byId.get(id);
      if (occupant && normalizeName(occupant.name) !== normalizeName(displayName)) {
        id = `${base}-${meta.qid.toLowerCase()}`;
      }
    }
    if (usedIds.has(id)) id = `${base}-${meta.qid.toLowerCase()}`;
    if (usedIds.has(id)) return null;

    usedIds.add(id);
    const row: ArtistRow = {
      id,
      name: displayName,
      era: "",
      origin: "",
      fame: meta.sitelinks,
      obscurity: 0.5,
      status: "candidate",
      imageUrl: null,
      imagePage: null,
      imageWidth: null,
      createdAt: new Date(),
    };
    byId.set(id, row);
    statusById.set(id, "candidate");
    createdArtists.push({ id, name: displayName, qid: meta.qid, sitelinks: meta.sitelinks });
    const owners = nameOwners.get(normalizeName(displayName)) ?? [];
    owners.push(id);
    nameOwners.set(normalizeName(displayName), owners);

    if (!dryRun) {
      await db.insert(artists).values({
        id,
        name: displayName,
        fame: meta.sitelinks,
        status: "candidate",
      });
      for (const external of [
        {
          provider: "wikidata",
          externalId: meta.qid,
          url: `https://www.wikidata.org/wiki/${meta.qid}`,
        },
        {
          provider: "musicbrainz",
          externalId: meta.mbid,
          url: `https://musicbrainz.org/artist/${meta.mbid}`,
        },
        {
          provider: "wikipedia",
          externalId: title,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
        },
      ]) {
        await db
          .insert(artistExternalIds)
          .values({ artistId: id, ...external })
          .onConflictDoNothing();
      }
    }

    qidOwner.set(meta.qid, id);
    mbidOwner.set(meta.mbid, id);
    titleOwner.set(title.toLowerCase(), id);
    const strippedTitle = title.replace(/\s*\([^)]*\)\s*$/, "");
    if (strippedTitle !== title) titleOwner.set(strippedTitle.toLowerCase(), id);
    return id;
  };

  for (const [index, artist] of todo.entries()) {
    const title = wikiTitle.get(artist.id);
    if (!title) continue;

    let article: Article | null = null;
    try {
      article = await fetchArticle(title);
    } catch (error) {
      console.warn(`\nWikipedia failed for ${title}: ${String(error)}`);
    }

    let newEdgesThisArticle = 0;
    let sectionsThisArticle = 0;
    let linksThisArticle = 0;

    if (!article) {
      if (!dryRun) {
        await db
          .insert(wikipediaSectionScans)
          .values({
            artistId: artist.id,
            title,
            revisionId: "missing",
            sections: 0,
            links: 0,
            edges: 0,
          })
          .onConflictDoUpdate({
            target: wikipediaSectionScans.artistId,
            set: { title, revisionId: "missing", sections: 0, links: 0, edges: 0, discoveredAt: new Date() },
          });
      }
    } else {
      const selfNames = selfNameSet(artist.name, article.title);
      const sections = splitSections(article.wikitext)
        .map((section) => ({ ...section, kind: classifyHeading(section.heading) }))
        .filter(
          (section): section is { heading: string; level: number; text: string; kind: "influences" | "legacy" } =>
            section.kind !== null,
        );
      sectionsThisArticle = sections.length;

      const seen = new Set<string>();
      const candidates = sections
        .flatMap((section) => sectionCandidates(section, selfNames))
        .filter((candidate) => {
          const key = `${candidate.direction}::${candidate.target.toLowerCase()}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, MAX_CANDIDATES_PER_ARTICLE);
      candidatesSeen += candidates.length;
      linksThisArticle = candidates.length;

      if (candidates.length) {
        const resolved = await resolveTitles(candidates.map((candidate) => candidate.target));
        linksResolved += resolved.size;
        const unknownQids = [...new Set([...resolved.values()].map((value) => value.qid))].filter(
          (qid) => !qidOwner.has(qid),
        );
        const wikidata = await fetchWikidata(unknownQids);

        const articleUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(
          article.title.replace(/ /g, "_"),
        )}${article.revisionId ? `?oldid=${article.revisionId}` : ""}`;

        const resolvedByTarget = new Map<string, { artistId: string; meta?: WikidataMeta }>();

        for (const candidate of candidates) {
          const match = resolved.get(candidate.target);
          if (!match) continue;

          let artistId = qidOwner.get(match.qid) ?? null;
          let meta: WikidataMeta | undefined;

          if (!artistId) {
            const existingByTitle = titleOwner.get(match.pageTitle.toLowerCase());
            const metaForClaim = wikidata.get(match.qid);
            if (existingByTitle && metaForClaim) {
              const owner = byId.get(existingByTitle);
              if (owner && canClaim(match.qid, owner)) {
                const attached = await attachIds(existingByTitle, metaForClaim, match.pageTitle, articleUrl);
                if (attached) artistId = existingByTitle;
              }
            }
          }

          if (!artistId) {
            meta = wikidata.get(match.qid);
            if (meta) {
              const byMbid = mbidOwner.get(meta.mbid);
              if (byMbid) {
                artistId = byMbid;
              } else {
                const sameName =
                  nameOwners.get(
                    normalizeName(cleanArtistName(meta.label || match.pageTitle)),
                  ) ?? [];
                const sole = sameName.length === 1 ? byId.get(sameName[0] as string) : undefined;
                if (
                  sole &&
                  sole.status !== "hidden" &&
                  !artistExternal.get(sole.id)?.has("wikidata") &&
                  canClaim(meta.qid, sole)
                ) {
                  const attached = await attachIds(sole.id, meta, match.pageTitle, articleUrl);
                  if (attached) artistId = sole.id;
                }
              }
              if (!artistId) {
                artistId = await createArtist(meta, match.pageTitle);
              }
            }
          }

          if (!artistId || artistId === artist.id) continue;
          resolvedByTarget.set(candidate.target, { artistId, meta });
        }

        for (const candidate of candidates) {
          const target = resolvedByTarget.get(candidate.target);
          if (!target) continue;
          const fromId =
            candidate.direction === "a-to-b" ? artist.id : target.artistId;
          const toId = candidate.direction === "a-to-b" ? target.artistId : artist.id;
          if (!fromId || !toId || fromId === toId) continue;
          if (!byId.has(fromId) || !byId.has(toId)) continue;

          const key = `${fromId}::${toId}`;
          const existing = edgeByKey.get(key);

          if (existing) {
            edgesMatched += 1;
            if (!dryRun) {
              const sourceId = await ensureSource(
                articleUrl,
                article.title,
                candidate.heading,
                candidate.quote,
                article.revisionId,
              );
              if (sourceId) {
                await db
                  .insert(influenceSources)
                  .values({ influenceId: existing.id, sourceId })
                  .onConflictDoNothing();
              }
              if (candidate.cue && existing.confidence !== "documented") {
                await db
                  .update(influences)
                  .set({ confidence: "verified" })
                  .where(eq(influences.id, existing.id));
                existing.confidence = "verified";
              }
            }
            continue;
          }

          if (samples.length < 12) {
            const fromName = byId.get(fromId)?.name ?? fromId;
            const toName = byId.get(toId)?.name ?? toId;
            samples.push(
              `${fromName} → ${toName} [${candidate.heading}]${candidate.cue ? "" : " (list)"}`,
            );
          }

          if (dryRun) {
            edgesCreated += 1;
            const stub: EdgeRow = {
              id: -1,
              fromArtistId: fromId,
              toArtistId: toId,
              note: null,
              confidence: candidate.cue ? "verified" : "dataset",
              obscurity: "playable",
              status: "draft",
              createdAt: new Date(),
            };
            edgeByKey.set(key, stub);
            newEdgesThisArticle += 1;
            continue;
          }

          const inserted = await db
            .insert(influences)
            .values({
              fromArtistId: fromId,
              toArtistId: toId,
              confidence: candidate.cue ? "verified" : "dataset",
              status: "draft",
              note: `Wikipedia: ${candidate.heading}`,
            })
            .onConflictDoNothing()
            .returning({
              id: influences.id,
              confidence: influences.confidence,
              status: influences.status,
            });
          let edgeId = inserted[0]?.id;
          if (!edgeId) {
            const found = await db
              .select({ id: influences.id })
              .from(influences)
              .where(and(eq(influences.fromArtistId, fromId), eq(influences.toArtistId, toId)))
              .limit(1);
            edgeId = found[0]?.id;
          }
          if (!edgeId) continue;

          const sourceId = await ensureSource(
            articleUrl,
            article.title,
            candidate.heading,
            candidate.quote,
            article.revisionId,
          );
          if (sourceId) {
            await db
              .insert(influenceSources)
              .values({ influenceId: edgeId, sourceId })
              .onConflictDoNothing();
          }
          edgesCreated += 1;
          newEdgesThisArticle += 1;
          edgeByKey.set(key, {
            id: edgeId,
            fromArtistId: fromId,
            toArtistId: toId,
            note: `Wikipedia: ${candidate.heading}`,
            confidence: candidate.cue ? "verified" : "dataset",
            obscurity: "playable",
            status: "draft",
            createdAt: new Date(),
          });
        }
      }

      if (sectionsThisArticle) articlesWithSections += 1;
      if (!dryRun) {
        await db
          .insert(wikipediaSectionScans)
          .values({
            artistId: artist.id,
            title: article.title,
            revisionId: article.revisionId || "unknown",
            sections: sectionsThisArticle,
            links: linksThisArticle,
            edges: newEdgesThisArticle,
          })
          .onConflictDoUpdate({
            target: wikipediaSectionScans.artistId,
            set: {
              title: article.title,
              revisionId: article.revisionId || "unknown",
              sections: sectionsThisArticle,
              links: linksThisArticle,
              edges: newEdgesThisArticle,
              discoveredAt: new Date(),
            },
          });
      }
    }

    if (index < todo.length - 1) await sleep(ARTICLE_DELAY_MS);
    process.stdout.write(
      `\rArticles: ${index + 1}/${todo.length} · new edges: ${edgesCreated} · new artists: ${createdArtists.length}`,
    );
  }
  process.stdout.write("\n");

  // `ensureSource` is declared below main for readability.
  if (samples.length) {
    console.log("Sample edges:");
    for (const sample of samples) console.log(`  ${sample}`);
  }

  console.log(
    JSON.stringify(
      {
        scannedThisRun: todo.length,
        articlesWithInfluenceSections: articlesWithSections,
        candidatesSeen,
        linksResolved,
        edgesCreated,
        edgesMatchedExisting: edgesMatched,
        newArtists: createdArtists.length,
        dryRun,
      },
      null,
      2,
    ),
  );
  if (createdArtists.length && !dryRun) {
    console.log(
      "New artists (sample): " +
        createdArtists
          .slice(0, 10)
          .map((artist) => artist.name)
          .join(", "),
    );
  }

  async function ensureSource(
    articleUrl: string,
    articleTitle: string,
    heading: string,
    quote: string,
    revisionId: string,
  ): Promise<number | null> {
    const existing = await db
      .select({ id: sources.id })
      .from(sources)
      .where(and(eq(sources.url, articleUrl), eq(sources.quote, quote)))
      .limit(1);
    if (existing[0]?.id) return existing[0].id;
    const inserted = await db
      .insert(sources)
      .values({
        kind: "wikipedia",
        url: articleUrl,
        title: `Wikipedia: ${articleTitle} (§ ${heading})`,
        quote,
        revisionId: revisionId || null,
      })
      .returning({ id: sources.id });
    return inserted[0]?.id ?? null;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
