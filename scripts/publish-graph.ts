import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { inArray } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/index";
import { artistExternalIds, artists, influences, puzzles } from "../src/db/schema";
import { queryGraph } from "../src/db/queries";
import { createGraphIndex, normalizeName } from "../src/lib/engine/graph";
import { PRACTICE_MAX_OBSCURITY, scoreObscurity } from "./lib/obscurity";
import { chunk } from "./lib/util";

/**
 * Promotes the playable core and rebuilds the published graph.
 *
 * Selection is deliberately conservative: one giant connected component, one
 * artist per normalized name, highest fame/degree first, curated artists kept.
 * Every other candidate stays in the database for later review.
 */

const DEFAULT_LIMIT = 5000;

function readLimit(): number {
  const flag = process.argv.find((value) => value.startsWith("--limit="));
  const raw = flag ? Number(flag.split("=")[1]) : NaN;
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_LIMIT;
}

type Row = typeof artists.$inferSelect;

function componentSizes(ids: Set<string>, adjacency: Map<string, Set<string>>): number[] {
  const seen = new Set<string>();
  const sizes: number[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    let size = 0;
    const stack = [id];
    seen.add(id);
    while (stack.length) {
      const current = stack.pop() as string;
      size += 1;
      for (const next of adjacency.get(current) ?? []) {
        if (!ids.has(next) || seen.has(next)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    sizes.push(size);
  }
  return sizes.sort((a, b) => b - a);
}

function largestComponent(ids: Set<string>, adjacency: Map<string, Set<string>>): Set<string> {
  const seen = new Set<string>();
  let best: string[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const stack = [id];
    const component: string[] = [];
    seen.add(id);
    while (stack.length) {
      const current = stack.pop() as string;
      component.push(current);
      for (const next of adjacency.get(current) ?? []) {
        if (!ids.has(next) || seen.has(next)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    if (component.length > best.length) best = component;
  }
  return new Set(best);
}

async function main() {
  const limit = readLimit();
  const db = getDb();

  const [artistRows, edgeRows, externalRows] = await Promise.all([
    db.select().from(artists),
    db.select().from(influences),
    db.select().from(artistExternalIds),
  ]);

  const byId = new Map(artistRows.map((artist) => [artist.id, artist]));
  const degree = new Map<string, number>(artistRows.map((artist) => [artist.id, 0]));
  const adjacency = new Map<string, Set<string>>(
    artistRows.map((artist) => [artist.id, new Set<string>()]),
  );

  for (const edge of edgeRows) {
    if (!byId.has(edge.fromArtistId) || !byId.has(edge.toArtistId)) continue;
    if (edge.fromArtistId === edge.toArtistId) continue;
    adjacency.get(edge.fromArtistId)?.add(edge.toArtistId);
    adjacency.get(edge.toArtistId)?.add(edge.fromArtistId);
    degree.set(edge.fromArtistId, (degree.get(edge.fromArtistId) ?? 0) + 1);
    degree.set(edge.toArtistId, (degree.get(edge.toArtistId) ?? 0) + 1);
  }

  // Keep the artist the game already knows when two rows share a name.
  const puzzlesRows = await db.select().from(puzzles);
  const protectedIds = new Set<string>();
  for (const puzzle of puzzlesRows) {
    protectedIds.add(puzzle.startArtistId);
    protectedIds.add(puzzle.targetArtistId);
  }

  const byNorm = new Map<string, Row[]>();
  for (const artist of artistRows) {
    const key = normalizeName(artist.name);
    if (!key) continue;
    const list = byNorm.get(key) ?? [];
    list.push(artist);
    byNorm.set(key, list);
  }

  const hidden = new Set<string>();
  for (const group of byNorm.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => {
      if (a.status !== b.status) return a.status === "published" ? -1 : 1;
      if (a.fame !== b.fame) return b.fame - a.fame;
      const degreeDelta = (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0);
      if (degreeDelta !== 0) return degreeDelta;
      return a.id.localeCompare(b.id);
    });
    const keeper = group[0] as Row;
    for (const artist of group.slice(1)) {
      if (protectedIds.has(artist.id)) continue;
      if (artist.id === keeper.id) continue;
      hidden.add(artist.id);
    }
  }

  const eligible = new Set(
    artistRows.map((artist) => artist.id).filter((id) => !hidden.has(id)),
  );

  // Select from the giant component only, then prune leaves created by the cut.
  let pool = largestComponent(eligible, adjacency);
  // Published artists keep a head start so the playable set only turns over
  // gradually: a candidate needs roughly 40 more sitelinks than the artist they
  // would replace. Without this, every publish run would reshuffle the graph;
  // with it, famous artists that only Wikipedia discovery knows about (acts
  // missing from the AllMusic import) still earn a place.
  const PUBLISHED_BONUS = 2000;
  const ranked = [...pool].sort((a, b) => {
    const artistA = byId.get(a) as Row;
    const artistB = byId.get(b) as Row;
    const scoreA =
      artistA.fame * 50 +
      (degree.get(a) ?? 0) * 10 +
      (artistA.status === "published" ? PUBLISHED_BONUS : 0);
    const scoreB =
      artistB.fame * 50 +
      (degree.get(b) ?? 0) * 10 +
      (artistB.status === "published" ? PUBLISHED_BONUS : 0);
    if (scoreA !== scoreB) return scoreB - scoreA;
    return a.localeCompare(b);
  });

  let selected = new Set(ranked.slice(0, limit));

  // Drop nodes that lost every neighbour in the cut.
  for (let pass = 0; pass < 3; pass += 1) {
    const drop: string[] = [];
    for (const id of selected) {
      let live = 0;
      for (const next of adjacency.get(id) ?? []) {
        if (selected.has(next)) live += 1;
      }
      if (live === 0) drop.push(id);
    }
    if (!drop.length) break;
    for (const id of drop) selected.delete(id);
  }
  selected = largestComponent(selected, adjacency);

  const publishedEdges = edgeRows.filter(
    (edge) =>
      selected.has(edge.fromArtistId) &&
      selected.has(edge.toArtistId) &&
      edge.fromArtistId !== edge.toArtistId,
  );
  const publishedEdgeIds = publishedEdges.map((edge) => edge.id);

  const selectedIds = [...selected];

  const components = componentSizes(selected, adjacency);
  console.log(
    `Selecting ${selected.size} artists from ${artistRows.length} ` +
      `(${hidden.size} hidden duplicate names).`,
  );
  console.log(
    `Components: ${components.slice(0, 5).join(", ")}` +
      (components.length > 5 ? ` … ${components.length} total` : ""),
  );
  console.log(
    `Edges: ${publishedEdges.length} published, ` +
      `${edgeRows.length - publishedEdges.length} left as drafts.`,
  );

  await db.transaction(async (tx) => {
    const hiddenIds = [...hidden];
    for (const batch of chunk(hiddenIds, 1000)) {
      if (batch.length) {
        await tx
          .update(artists)
          .set({ status: "hidden" })
          .where(inArray(artists.id, batch));
      }
    }

    for (const batch of chunk(selectedIds, 1000)) {
      if (batch.length) {
        await tx
          .update(artists)
          .set({ status: "published" })
          .where(inArray(artists.id, batch));
      }
    }

    const unselected = artistRows
      .map((artist) => artist.id)
      .filter((id) => !selected.has(id) && !hidden.has(id));
    for (const batch of chunk(unselected, 1000)) {
      if (batch.length) {
        await tx
          .update(artists)
          .set({ status: "candidate" })
          .where(inArray(artists.id, batch));
      }
    }

    const publishedSet = new Set(publishedEdgeIds);
    const draftEdgeIds = edgeRows
      .filter((edge) => !publishedSet.has(edge.id))
      .map((edge) => edge.id);
    for (const batch of chunk(draftEdgeIds, 1000)) {
      if (batch.length) {
        await tx
          .update(influences)
          .set({ status: "draft" })
          .where(inArray(influences.id, batch));
      }
    }
    for (const batch of chunk(publishedEdgeIds, 1000)) {
      if (batch.length) {
        await tx
          .update(influences)
          .set({ status: "published" })
          .where(inArray(influences.id, batch));
      }
    }
  });

  // Recompute par against the expanded graph; the old paths are now shortcuts.
  const graph = await queryGraph();
  const index = createGraphIndex(graph);
  const usedPairs = new Set<string>();
  const invalidPuzzles: (typeof puzzlesRows)[number][] = [];
  let updated = 0;

  const pairKey = (a: string, b: string): string => [a, b].sort().join("::");

  for (const puzzle of puzzlesRows) {
    const path = index.shortestPath(puzzle.startArtistId, puzzle.targetArtistId);
    if (!path || path.length < 3) {
      invalidPuzzles.push(puzzle);
      continue;
    }
    usedPairs.add(pairKey(puzzle.startArtistId, puzzle.targetArtistId));
    const par = path.length - 2;
    await db
      .update(puzzles)
      .set({ par, solutionPath: path })
      .where(inArray(puzzles.cycleIndex, [puzzle.cycleIndex]));
    updated += 1;
  }

  if (invalidPuzzles.length) {
    // The bulk graph can make a curated pair adjacent. Replace those days with
    // a nearby pair that still needs at least one intermediate artist.
    const top = [...selected]
      .sort((a, b) => {
        const artistA = byId.get(a) as Row;
        const artistB = byId.get(b) as Row;
        if (artistA.fame !== artistB.fame) return artistB.fame - artistA.fame;
        const degreeDelta = (degree.get(b) ?? 0) - (degree.get(a) ?? 0);
        if (degreeDelta !== 0) return degreeDelta;
        return a.localeCompare(b);
      })
      .slice(0, 220);

    const findReplacement = (
      seed: number,
    ): { start: string; target: string; path: string[] } | null => {
      const size = top.length;
      for (let step = 0; step < size; step += 1) {
        const start = top[(seed + step) % size] as string;
        for (let jump = 1; jump < size; jump += 1) {
          const target = top[(seed + step + jump * 7) % size] as string;
          if (start === target) continue;
          const key = pairKey(start, target);
          if (usedPairs.has(key)) continue;
          const path = index.shortestPath(start, target);
          if (!path) continue;
          if (path.length !== 3 && path.length !== 4) continue;
          return { start, target, path };
        }
      }
      return null;
    };

    for (const puzzle of invalidPuzzles) {
      const replacement = findReplacement(puzzle.cycleIndex + 1);
      if (!replacement) {
        console.warn(`Could not repair puzzle ${puzzle.cycleIndex + 1}`);
        continue;
      }
      usedPairs.add(pairKey(replacement.start, replacement.target));
      await db
        .update(puzzles)
        .set({
          startArtistId: replacement.start,
          targetArtistId: replacement.target,
          par: replacement.path.length - 2,
          solutionPath: replacement.path,
        })
        .where(inArray(puzzles.cycleIndex, [puzzle.cycleIndex]));
      updated += 1;
    }
    console.log(`Replaced ${invalidPuzzles.length} puzzle pairs that became adjacent.`);
  }

  const artistCount = new Set(selectedIds).size;
  console.log(
    `Published ${artistCount} artists, ${publishedEdges.length} edges. ` +
      `Average degree ${(publishedEdges.length * 2 / artistCount).toFixed(2)}.`,
  );
  console.log(`Recomputed ${updated} puzzle paths.`);
  console.log(
    `Identity coverage: ${externalRows.length} keys across ${new Set(externalRows.map((row) => row.artistId)).size} artists.`,
  );

  const summary = await scoreObscurity();
  console.log(
    `Obscurity scores refreshed. Practice pool: ${summary.practicePool} artists at ` +
      `≤ ${PRACTICE_MAX_OBSCURITY}.`,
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
