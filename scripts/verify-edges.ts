import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/index";
import {
  artistExternalIds,
  artists,
  influenceSources,
  influences,
  sources,
  wikipediaChecks,
} from "../src/db/schema";

/**
 * Attaches Wikipedia citations to edges whose direction the sentence supports.
 *
 * One article fetch can verify many edges, so the loop is artist-oriented:
 * fetch an article once, then scan it for direction cues ("was influenced by",
 * "influences include", "influenced X, Y and Z", "cited B as an influence").
 * Cues anchor a direction, so multi-name lists verify every listed artist.
 * Ambiguous sentences are ignored rather than guessed. Results are cached in
 * wikipedia_checks and the command is resumable.
 */

const API = "https://en.wikipedia.org/w/api.php";
const USER_AGENT = `Lineage/0.1 (${process.env.MUSICBRAINZ_CONTACT ?? "lineage-dev@example.com"})`;
const DELAY_MS = 550;

type Row = typeof artists.$inferSelect;
type Direction = "a-to-b" | "b-to-a";

function flagValue(name: string): string | undefined {
  const flag = process.argv.find((value) => value.startsWith(`--${name}=`));
  return flag ? flag.slice(name.length + 3) : undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function namePattern(value: string): string {
  return `(?<![A-Za-z0-9])${escapeRegExp(value)}(?![A-Za-z0-9])`;
}

type Cue = { direction: Direction; segment: string };

const SEGMENT_CHARS = 400;
const SUBJECT_CHARS = 120;

function mentions(text: string, aNames: string[]): boolean {
  return aNames.some((name) =>
    new RegExp(namePattern(name), name.length <= 4 ? "" : "i").test(text),
  );
}

/**
 * Influence cues anchor a direction to the text that follows them. Lists such as
 * "The Beatles' earliest influences include Elvis Presley, Carl Perkins and
 * Little Richard" then verify every listed artist at once, rather than only the
 * one that happens to sit right after the phrase.
 */
function influenceCues(sentence: string, aNames: string[]): Cue[] {
  const cues: Cue[] = [];
  const push = (direction: Direction, start: number) => {
    const segment = sentence.slice(start, start + SEGMENT_CHARS);
    if (segment.trim()) cues.push({ direction, segment });
  };

  // "was influenced by X", "inspired by X", "derived from X"
  for (const match of sentence.matchAll(/\b(?:influenced|inspired|shaped)\s+by\s+/gi)) {
    push("b-to-a", match.index + match[0].length);
  }
  for (const match of sentence.matchAll(
    /\b(?:drew|draws|drawing|borrowed|borrows|took|takes|derived|derives)\b[^.!?]{0,80}?\bfrom\s+/gi,
  )) {
    push("b-to-a", match.index + match[0].length);
  }

  // "their influences include/list X, Y and Z"
  for (const match of sentence.matchAll(
    /\binfluences?\b[^.!?]{0,160}?\b(?:include|includes|included|including)\b\s*/gi,
  )) {
    const zone = sentence.slice(Math.max(0, match.index - SUBJECT_CHARS), match.index);
    const aboutArticle =
      mentions(zone, aNames) ||
      /\b(?:their|his|her|its|the band'?s|the group'?s)\b/i.test(zone);
    if (aboutArticle) push("b-to-a", match.index + match[0].length);
  }

  // "A influenced B, C and D" — only when the article artist is the subject.
  for (const match of sentence.matchAll(/\b(?:influenced|inspired|shaped|mentored)\b(?!\s+by)\s+/gi)) {
    const zone = sentence.slice(Math.max(0, match.index - SUBJECT_CHARS), match.index);
    if (mentions(zone, aNames)) push("a-to-b", match.index + match[0].length);
  }

  // "A cited B as a major influence"
  for (const match of sentence.matchAll(/\b(?:cited|named|credited|described)\b\s+/gi)) {
    const zone = sentence.slice(Math.max(0, match.index - SUBJECT_CHARS), match.index);
    if (!mentions(zone, aNames)) continue;
    const rest = sentence.slice(match.index + match[0].length);
    const asMatch = /\bas\s+(?:an?\s+)?(?:major\s+|key\s+|important\s+|primary\s+|musical\s+|biggest\s+|greatest\s+)*(?:influence|inspiration)\b/i.exec(
      rest,
    );
    if (asMatch) cues.push({ direction: "b-to-a", segment: rest.slice(0, asMatch.index) });
  }

  return cues;
}

function supports(cues: Cue[], direction: Direction, names: string[]): boolean {
  return cues.some(
    (cue) =>
      cue.direction === direction &&
      names.some((name) =>
        new RegExp(namePattern(name), name.length <= 4 ? "" : "i").test(cue.segment),
      ),
  );
}

async function fetchArticle(
  title: string,
): Promise<{ title: string; revisionId: string; extract: string } | null> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    prop: "extracts|revisions",
    explaintext: "1",
    exlimit: "1",
    redirects: "1",
    rvprop: "ids",
    titles: title,
  });
  const response = await fetch(`${API}?${params.toString()}`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) throw new Error(`Wikipedia ${response.status} for ${title}`);
  const body = (await response.json()) as {
    query?: {
      pages?: {
        title?: string;
        missing?: boolean;
        extract?: string;
        revisions?: { revid?: number }[];
      }[];
    };
  };
  const page = body.query?.pages?.[0];
  if (!page || page.missing) return null;
  return {
    title: page.title ?? title,
    revisionId: String(page.revisions?.[0]?.revid ?? ""),
    extract: page.extract ?? "",
  };
}

async function main() {
  const limit = Number(flagValue("limit") ?? "200");
  const refresh = process.argv.includes("--refresh");
  const db = getDb();

  const [artistRows, externalRows, edgeRows, checkRows] = await Promise.all([
    db.select().from(artists),
    db.select().from(artistExternalIds),
    db.select().from(influences),
    db.select().from(wikipediaChecks),
  ]);

  const byId = new Map(artistRows.map((artist) => [artist.id, artist]));
  const wikiTitle = new Map<string, string>();
  for (const row of externalRows) {
    if (row.provider === "wikipedia") wikiTitle.set(row.artistId, row.externalId);
  }
  const checked = new Set(checkRows.map((row) => row.artistId));

  const degree = new Map<string, number>(artistRows.map((artist) => [artist.id, 0]));
  const edgesByArtist = new Map<string, (typeof edgeRows)[number][]>();
  for (const edge of edgeRows) {
    degree.set(edge.fromArtistId, (degree.get(edge.fromArtistId) ?? 0) + 1);
    degree.set(edge.toArtistId, (degree.get(edge.toArtistId) ?? 0) + 1);
    for (const id of [edge.fromArtistId, edge.toArtistId]) {
      const list = edgesByArtist.get(id) ?? [];
      list.push(edge);
      edgesByArtist.set(id, list);
    }
  }

  const todo = artistRows
    .filter(
      (artist) =>
        artist.status === "published" &&
        wikiTitle.has(artist.id) &&
        (refresh || !checked.has(artist.id)),
    )
    .sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))
    .slice(0, Number.isFinite(limit) && limit > 0 ? limit : 200);

  console.log(`Verifying ${todo.length} articles (${checked.size} already checked)`);
  let matchedEdges = 0;
  let verifiedArticles = 0;

  for (const [index, artist] of todo.entries()) {
    const title = wikiTitle.get(artist.id);
    if (!title) continue;

    let article: { title: string; revisionId: string; extract: string } | null = null;
    try {
      article = await fetchArticle(title);
    } catch (error) {
      console.warn(`\nWikipedia failed for ${title}: ${String(error)}`);
    }

    if (!article) {
      await db
        .insert(wikipediaChecks)
        .values({
          artistId: artist.id,
          title,
          revisionId: "missing",
          bytes: 0,
          matched: 0,
        })
        .onConflictDoUpdate({
          target: wikipediaChecks.artistId,
          set: { title, revisionId: "missing", bytes: 0, matched: 0, checkedAt: new Date() },
        });
      continue;
    }

    const sentences = article.extract
      .split(/\n+|(?<=[.!?])\s+/)
      .map((sentence) => sentence.trim())
      .filter((sentence) => sentence.length > 20);
    const sourceUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(
      article.title.replace(/ /g, "_"),
    )}${article.revisionId ? `?oldid=${article.revisionId}` : ""}`;
    const aNames = [artist.name, wikiTitle.get(artist.id)].filter(
      (value): value is string => Boolean(value),
    );
    const cuesBySentence = sentences.map((sentence) => influenceCues(sentence, aNames));
    let matchedThisArticle = 0;

    for (const edge of edgesByArtist.get(artist.id) ?? []) {
      const otherId = edge.fromArtistId === artist.id ? edge.toArtistId : edge.fromArtistId;
      const other = byId.get(otherId);
      if (!other || other.status !== "published" || other.id === artist.id) continue;

      const bNames = [other.name, wikiTitle.get(other.id)].filter(
        (value): value is string => Boolean(value),
      );
      const wanted: Direction = edge.fromArtistId === artist.id ? "a-to-b" : "b-to-a";
      const matchIndex = cuesBySentence.findIndex((cues) => supports(cues, wanted, bNames));
      if (matchIndex < 0) continue;
      const match = sentences[matchIndex];

      const quote = match.slice(0, 500);
      const existing = await db
        .select({ id: sources.id })
        .from(sources)
        .where(and(eq(sources.url, sourceUrl), eq(sources.quote, quote)))
        .limit(1);
      let sourceId = existing[0]?.id ?? 0;
      if (!sourceId) {
        const inserted = await db
          .insert(sources)
          .values({
            kind: "wikipedia",
            url: sourceUrl,
            title: `Wikipedia: ${article.title}`,
            quote,
            revisionId: article.revisionId || null,
          })
          .returning({ id: sources.id });
        sourceId = inserted[0]?.id ?? 0;
      }

      if (!sourceId) continue;
      await db
        .insert(influenceSources)
        .values({ influenceId: edge.id, sourceId })
        .onConflictDoNothing();
      if (edge.confidence !== "documented") {
        await db
          .update(influences)
          .set({ confidence: "verified" })
          .where(eq(influences.id, edge.id));
      }
      matchedThisArticle += 1;
      matchedEdges += 1;
    }

    await db
      .insert(wikipediaChecks)
      .values({
        artistId: artist.id,
        title: article.title,
        revisionId: article.revisionId || "unknown",
        bytes: Buffer.byteLength(article.extract, "utf8"),
        matched: matchedThisArticle,
      })
      .onConflictDoUpdate({
        target: wikipediaChecks.artistId,
        set: {
          title: article.title,
          revisionId: article.revisionId || "unknown",
          bytes: Buffer.byteLength(article.extract, "utf8"),
          matched: matchedThisArticle,
          checkedAt: new Date(),
        },
      });
    if (matchedThisArticle) verifiedArticles += 1;

    if (index < todo.length - 1) await sleep(DELAY_MS);
    process.stdout.write(
      `\rArticles: ${index + 1}/${todo.length} · edges verified: ${matchedEdges}`,
    );
  }
  process.stdout.write("\n");

  const [verifiedRows, sourceRows] = await Promise.all([
    db
      .select({ id: influences.id })
      .from(influences)
      .where(eq(influences.confidence, "verified")),
    db.select({ id: sources.id }).from(sources).where(eq(sources.kind, "wikipedia")),
  ]);
  console.log(
    `Verified ${verifiedRows.length} edges total, with ${sourceRows.length} Wikipedia citations. ` +
      `${verifiedArticles} articles contributed new evidence this run.`,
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
