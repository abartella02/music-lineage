import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { closeDb, getDb } from "../src/db/index";
import {
  artistExternalIds,
  artists,
  influenceSources,
  influences,
  puzzles,
  wikipediaSectionScans,
} from "../src/db/schema";
import { createGraphIndex, normalizeName, PRACTICE_MAX_OBSCURITY } from "../src/lib/engine/graph";
import type { Artist, GraphData } from "../src/lib/engine/types";

/**
 * Database-side integrity report. The JSON snapshots are only a curated
 * baseline; this checks what the game actually serves.
 */

async function main() {
  const db = getDb();
  const [artistRows, edgeRows, externalRows, linkRows, puzzleRows, scanRows] = await Promise.all([
    db.select().from(artists),
    db.select().from(influences),
    db.select().from(artistExternalIds),
    db.select({ influenceId: influenceSources.influenceId }).from(influenceSources),
    db.select().from(puzzles),
    db.select().from(wikipediaSectionScans),
  ]);

  const errors: string[] = [];
  const warnings: string[] = [];

  const byId = new Map(artistRows.map((artist) => [artist.id, artist]));
  const publishedArtists = artistRows.filter((artist) => artist.status === "published");
  const publishedEdges = edgeRows.filter((edge) => edge.status === "published");

  for (const edge of publishedEdges) {
    if (!byId.has(edge.fromArtistId) || !byId.has(edge.toArtistId)) {
      errors.push(`Published edge ${edge.id} points at a missing artist`);
    }
    if (edge.fromArtistId === edge.toArtistId) {
      errors.push(`Published self-loop on ${edge.fromArtistId}`);
    }
  }

  const adjacency = new Map<string, Set<string>>(
    publishedArtists.map((artist) => [artist.id, new Set<string>()]),
  );
  for (const edge of publishedEdges) {
    if (!adjacency.has(edge.fromArtistId) || !adjacency.has(edge.toArtistId)) continue;
    adjacency.get(edge.fromArtistId)?.add(edge.toArtistId);
    adjacency.get(edge.toArtistId)?.add(edge.fromArtistId);
  }

  const components: number[] = [];
  const seen = new Set<string>();
  for (const artist of publishedArtists) {
    if (seen.has(artist.id)) continue;
    let size = 0;
    const stack = [artist.id];
    seen.add(artist.id);
    while (stack.length) {
      const current = stack.pop() as string;
      size += 1;
      for (const next of adjacency.get(current) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    components.push(size);
  }
  components.sort((a, b) => b - a);

  const isolated = publishedArtists
    .filter((artist) => (adjacency.get(artist.id)?.size ?? 0) === 0)
    .map((artist) => artist.id);
  if (isolated.length) warnings.push(`${isolated.length} published artists are isolated`);

  const names = new Map<string, string[]>();
  for (const artist of publishedArtists) {
    const key = normalizeName(artist.name);
    const list = names.get(key) ?? [];
    list.push(artist.id);
    names.set(key, list);
  }
  for (const [key, ids] of names) {
    if (ids.length > 1) errors.push(`Published name collision "${key}": ${ids.join(", ")}`);
  }

  // Identity resolution matches names, so a published row can end up pointing at
  // the wrong namesake while the real artist sits hidden. Surface the clearest
  // cases for review instead of silently trusting the publish ranking.
  const allNames = new Map<string, (typeof artistRows)[number][]>();
  for (const artist of artistRows) {
    const key = normalizeName(artist.name);
    if (!key) continue;
    const list = allNames.get(key) ?? [];
    list.push(artist);
    allNames.set(key, list);
  }
  const fameMismatches: string[] = [];
  for (const group of allNames.values()) {
    const published = group.filter((artist) => artist.status === "published");
    const others = group.filter((artist) => artist.status !== "published");
    if (!published.length || !others.length) continue;
    const bestPublished = published.reduce((a, b) => (a.fame >= b.fame ? a : b));
    const bestOther = others.reduce((a, b) => (a.fame >= b.fame ? a : b));
    if (bestOther.fame >= Math.max(10, bestPublished.fame * 3)) {
      fameMismatches.push(
        `${bestPublished.name} (published, ${bestPublished.fame} sitelinks) vs ` +
          `${bestOther.status} namesake with ${bestOther.fame} sitelinks`,
      );
    }
  }
  if (fameMismatches.length) {
    warnings.push(
      `${fameMismatches.length} published artists have a better-known same-name namesake: ` +
        fameMismatches.slice(0, 8).join("; ") +
        (fameMismatches.length > 8 ? " …" : ""),
    );
  }

  // Curated edges are hand-authored; every imported or verified edge must
  // carry at least one evidence row.
  const cited = new Set(linkRows.map((row) => row.influenceId));
  const uncited = publishedEdges.filter(
    (edge) => edge.confidence !== "documented" && !cited.has(edge.id),
  );
  if (uncited.length) {
    warnings.push(`${uncited.length} imported edges have no source row`);
  }

  const confidence = new Map<string, number>();
  for (const edge of publishedEdges) {
    confidence.set(edge.confidence, (confidence.get(edge.confidence) ?? 0) + 1);
  }

  // Wikipedia section discovery (`graph:discover`) tags its rows with a
  // "Wikipedia: <heading>" note. Artists it introduced have no AllMusic
  // dataset id but do have a Wikipedia article.
  const wikiEdges = edgeRows.filter((edge) => edge.note?.startsWith("Wikipedia:"));
  const publishedWikiEdges = wikiEdges.filter((edge) => edge.status === "published");
  const allmusicArtists = new Set(
    externalRows.filter((row) => row.provider === "allmusic").map((row) => row.artistId),
  );
  const wikipediaArtists = new Set(
    externalRows.filter((row) => row.provider === "wikipedia").map((row) => row.artistId),
  );
  const discoveredArtists = artistRows.filter(
    (artist) => wikipediaArtists.has(artist.id) && !allmusicArtists.has(artist.id),
  );
  const scannedIds = new Set(scanRows.map((row) => row.artistId));
  const unscanned = publishedArtists.filter((artist) => !scannedIds.has(artist.id)).length;

  const providers = new Map<string, Set<string>>();
  for (const row of externalRows) {
    const set = providers.get(row.provider) ?? new Set<string>();
    set.add(row.artistId);
    providers.set(row.provider, set);
  }

  const artistList: Artist[] = publishedArtists.map((artist) => ({
    id: artist.id,
    name: artist.name,
    genres: [],
    era: artist.era,
    origin: artist.origin,
    fame: artist.fame,
    obscurity: artist.obscurity,
  }));
  const graph: GraphData = {
    artists: artistList,
    influences: publishedEdges.map((edge) => ({
      from: edge.fromArtistId,
      to: edge.toArtistId,
    })),
    puzzles: puzzleRows.map((puzzle) => ({
      start: puzzle.startArtistId,
      target: puzzle.targetArtistId,
    })),
  };
  const index = createGraphIndex(graph);

  let adjacentPuzzles = 0;
  for (const puzzle of puzzleRows) {
    const path = index.shortestPath(puzzle.startArtistId, puzzle.targetArtistId);
    if (!path) {
      errors.push(`Puzzle ${puzzle.cycleIndex + 1} is disconnected`);
      continue;
    }
    const par = Math.max(0, path.length - 2);
    if (par !== puzzle.par) {
      errors.push(
        `Puzzle ${puzzle.cycleIndex + 1} stored par ${puzzle.par}, graph says ${par}`,
      );
    }
    if (path.length < 3) adjacentPuzzles += 1;
  }
  if (adjacentPuzzles) {
    errors.push(`${adjacentPuzzles} puzzle pairs are directly linked (par 0)`);
  }

  const obscurities = publishedArtists
    .map((artist) => artist.obscurity)
    .sort((a, b) => a - b);
  const percentile = (p: number): number =>
    obscurities[Math.min(obscurities.length - 1, Math.floor(p * obscurities.length))] ?? 0;

  const report = {
    artists: {
      total: artistRows.length,
      published: publishedArtists.length,
      candidate: artistRows.filter((artist) => artist.status === "candidate").length,
      hidden: artistRows.filter((artist) => artist.status === "hidden").length,
    },
    edges: {
      total: edgeRows.length,
      published: publishedEdges.length,
      draft: edgeRows.filter((edge) => edge.status === "draft").length,
      confidence: Object.fromEntries([...confidence.entries()].sort()),
      uncited: uncited.length,
    },
    graph: {
      components: components.slice(0, 10),
      componentCount: components.length,
      avgDegree: +((publishedEdges.length * 2) / Math.max(1, publishedArtists.length)).toFixed(2),
      isolated: isolated.length,
    },
    discovery: {
      scannedArticles: scanRows.length,
      articlesWithSections: scanRows.filter((row) => row.sections > 0).length,
      publishedUnscanned: unscanned,
      /** Artists known from Wikipedia/Wikidata but not present in the AllMusic dataset. */
      offDatasetArtists: discoveredArtists.length,
      offDatasetPublished: discoveredArtists.filter((artist) => artist.status === "published")
        .length,
      edges: wikiEdges.length,
      publishedEdges: publishedWikiEdges.length,
      verifiedEdges: publishedWikiEdges.filter((edge) => edge.confidence === "verified").length,
    },
    obscurity: {
      median: percentile(0.5),
      p90: percentile(0.9),
      niche: publishedArtists.filter((artist) => artist.obscurity > 0.6).length,
      unknown: publishedArtists.filter((artist) => artist.obscurity >= 0.8).length,
      practicePool: publishedArtists.filter(
        (artist) => artist.obscurity <= PRACTICE_MAX_OBSCURITY,
      ).length,
    },
    identities: Object.fromEntries(
      [...providers.entries()].map(([provider, ids]) => [provider, ids.size]).sort(),
    ),
    puzzles: puzzleRows.length,
    errors,
    warnings,
  };

  console.log(JSON.stringify(report, null, 2));
  if (errors.length) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
