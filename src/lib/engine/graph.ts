import type { Artist, GraphData, Influence, Link, PracticeBucket, Puzzle } from "./types";

/**
 * Pure graph engine. Build one index per graph snapshot and query it; it holds
 * no module-level state, so the same code runs on the server and in the browser.
 */

const DAY_MS = 86_400_000;

/**
 * Practice endpoints above this obscurity are treated as too niche to be fair
 * targets. 0.55 keeps about 80% of the published catalog, so the pool stays
 * large while the least-known names drop out.
 */
export const PRACTICE_MAX_OBSCURITY = 0.55;

/**
 * Obscurity buckets for practice mode, ordered from least to most obscure.
 * Ranges are half-open [min, max); the last one includes 1.
 */
export const PRACTICE_BUCKETS: Record<PracticeBucket, { min: number; max: number }> = {
  household: { min: 0, max: 0.15 },
  niche: { min: 0.15, max: 0.4 },
  deepcut: { min: 0.4, max: 0.6 },
  underground: { min: 0.6, max: 0.8 },
  impossible: { min: 0.8, max: 1.01 },
};

/** 2026-12-04, the day puzzle #1 ran. */
export const DEFAULT_EPOCH_UTC = Date.UTC(2026, 11, 4);

export type DailyPuzzle = {
  number: number;
  start: Artist;
  target: Artist;
  par: number;
  path: string[] | null;
};

export type PracticePuzzle = {
  start: Artist;
  target: Artist;
  par: number;
};

export type GraphIndex = {
  artists: Artist[];
  influences: Influence[];
  puzzles: Puzzle[];
  getArtist(id: string): Artist | undefined;
  getArtistName(id: string): string;
  /** Resolve a typed name (or alias) to an artist. */
  resolveArtist(input: string): Artist | null;
  /** Near-miss suggestions for a failed lookup. */
  suggestArtists(input: string, limit?: number): Artist[];
  /** Links between `artistId` and every artist already on the board. */
  linksToBoard(artistId: string, boardIds: string[]): Link[];
  hasLink(a: string, b: string): boolean;
  /** Edges with both endpoints on the board. */
  edgesAmong(ids: string[]): Influence[];
  /** Shortest path using only artists on the board. */
  findPathOnBoard(boardIds: string[], start: string, target: string): string[] | null;
  /** Shortest path through the whole graph. */
  shortestPath(start: string, target: string): string[] | null;
  hintForBoard(
    boardIds: string[],
    start: string,
    target: string,
    excludeIds?: string[],
  ): Artist | null;
  puzzleNumberFor(date?: Date): number;
  dailyPuzzle(date?: Date): DailyPuzzle;
  practicePuzzle(
    exclude?: { start: string; target: string },
    bucket?: PracticeBucket,
  ): PracticePuzzle;
};

// --- Name matching ----------------------------------------------------------

export function normalizeName(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the\s+/, "");
}

function compactName(input: string): string {
  return normalizeName(input).replace(/\s+/g, "");
}

function levenshtein(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  let prev = Array.from({ length: cols }, (_, i) => i);
  for (let i = 1; i < rows; i += 1) {
    const current = [i];
    for (let j = 1; j < cols; j += 1) {
      current[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = current;
  }
  return prev[cols - 1] ?? 0;
}

// --- Index ------------------------------------------------------------------

export function createGraphIndex(
  data: GraphData,
  epochUtc: number = DEFAULT_EPOCH_UTC,
): GraphIndex {
  const artists = data.artists;
  const influences = data.influences;
  const puzzles = data.puzzles;

  const artistById = new Map(artists.map((artist) => [artist.id, artist]));

  const edgeIndex = new Map<string, Influence>();
  for (const edge of influences) {
    edgeIndex.set(`${edge.from}::${edge.to}`, edge);
  }

  const adjacency = new Map<string, Set<string>>(
    artists.map((artist) => [artist.id, new Set<string>()]),
  );
  for (const edge of influences) {
    adjacency.get(edge.from)?.add(edge.to);
    adjacency.get(edge.to)?.add(edge.from);
  }

  // BFS assigns a parent the first time it reaches a node. Visiting famous
  // neighbours first makes shortest paths, hints and solutions favour artists a
  // player is more likely to guess, without changing path length.
  for (const [id, neighbours] of adjacency) {
    const ordered = [...neighbours].sort((a, b) => {
      const fameA = artistById.get(a)?.fame ?? 0;
      const fameB = artistById.get(b)?.fame ?? 0;
      if (fameA !== fameB) return fameB - fameA;
      return a.localeCompare(b);
    });
    adjacency.set(id, new Set(ordered));
  }

  const nameIndex = new Map<string, string>();
  for (const artist of artists) {
    const variants = [artist.name, ...(artist.aliases ?? []), artist.id.replace(/-/g, " ")];
    for (const variant of variants) {
      const normalized = normalizeName(variant);
      const compact = compactName(variant);
      if (normalized && !nameIndex.has(normalized)) nameIndex.set(normalized, artist.id);
      if (compact && !nameIndex.has(compact)) nameIndex.set(compact, artist.id);
    }
  }

  function getArtist(id: string): Artist | undefined {
    return artistById.get(id);
  }

  function getArtistName(id: string): string {
    return artistById.get(id)?.name ?? id;
  }

  function resolveArtist(input: string): Artist | null {
    const normalized = normalizeName(input);
    if (!normalized) return null;
    const id = nameIndex.get(normalized) ?? nameIndex.get(compactName(input));
    return id ? (artistById.get(id) ?? null) : null;
  }

  function suggestArtists(input: string, limit = 3): Artist[] {
    const normalized = normalizeName(input);
    if (normalized.length < 3) return [];
    return artists
      .map((artist) => ({
        artist,
        distance: levenshtein(normalized, normalizeName(artist.name)),
      }))
      .filter(
        ({ artist, distance }) =>
          distance <= 2 ||
          normalizeName(artist.name).startsWith(normalized) ||
          normalizeName(artist.name).includes(normalized),
      )
      .sort(
        (a, b) =>
          a.distance - b.distance ||
          (a.artist.obscurity ?? 0.5) - (b.artist.obscurity ?? 0.5) ||
          (b.artist.fame ?? 0) - (a.artist.fame ?? 0),
      )
      .slice(0, limit)
      .map(({ artist }) => artist);
  }

  function linksToBoard(artistId: string, boardIds: string[]): Link[] {
    const links: Link[] = [];
    for (const boardId of boardIds) {
      if (boardId === artistId) continue;
      const outgoing = edgeIndex.get(`${artistId}::${boardId}`);
      const incoming = edgeIndex.get(`${boardId}::${artistId}`);
      if (outgoing) {
        links.push({ artistId: boardId, relation: "influenced", note: outgoing.note });
      } else if (incoming) {
        links.push({ artistId: boardId, relation: "influencedBy", note: incoming.note });
      }
    }
    return links;
  }

  function hasLink(a: string, b: string): boolean {
    return edgeIndex.has(`${a}::${b}`) || edgeIndex.has(`${b}::${a}`);
  }

  function edgesAmong(ids: string[]): Influence[] {
    const allowed = new Set(ids);
    return influences.filter((edge) => allowed.has(edge.from) && allowed.has(edge.to));
  }

  function findPathOnBoard(
    boardIds: string[],
    start: string,
    target: string,
  ): string[] | null {
    const allowed = new Set(boardIds);
    if (!allowed.has(start) || !allowed.has(target)) return null;
    const previous = new Map<string, string | null>([[start, null]]);
    const queue = [start];
    while (queue.length) {
      const current = queue.shift() as string;
      if (current === target) break;
      for (const next of adjacency.get(current) ?? []) {
        if (allowed.has(next) && !previous.has(next)) {
          previous.set(next, current);
          queue.push(next);
        }
      }
    }
    return rebuildPath(previous, target);
  }

  function shortestPath(start: string, target: string): string[] | null {
    const previous = new Map<string, string | null>([[start, null]]);
    const queue = [start];
    while (queue.length) {
      const current = queue.shift() as string;
      if (current === target) break;
      for (const next of adjacency.get(current) ?? []) {
        if (!previous.has(next)) {
          previous.set(next, current);
          queue.push(next);
        }
      }
    }
    return rebuildPath(previous, target);
  }

  /**
   * Suggests a next artist on the side of the board that currently has fewer
   * user-placed nodes, extending that side toward the opposite endpoint.
   *
   * `root` is the endpoint we are moving toward. The BFS runs across the whole
   * influence graph, but the placed candidates are restricted to the chosen
   * side's board component.
   */
  function hintToward(
    root: string,
    boardIds: string[],
    excluded: Set<string>,
  ): Artist | null {
    const distance = new Map<string, number>([[root, 0]]);
    const queue = [root];
    while (queue.length) {
      const current = queue.shift() as string;
      for (const next of adjacency.get(current) ?? []) {
        if (!distance.has(next)) {
          distance.set(next, (distance.get(current) ?? 0) + 1);
          queue.push(next);
        }
      }
    }

    const placed = boardIds
      .filter((id) => id !== root && distance.has(id))
      .sort((a, b) => (distance.get(a) ?? 0) - (distance.get(b) ?? 0));

    for (const id of placed) {
      const d = distance.get(id) ?? 0;
      if (d === 0) continue;
      const candidates = [...(adjacency.get(id) ?? [])]
        .filter(
          (next) =>
            next !== root &&
            !excluded.has(next) &&
            (distance.get(next) ?? Infinity) <= d,
        )
        .sort((a, b) => {
          const da = distance.get(a) ?? Infinity;
          const db = distance.get(b) ?? Infinity;
          if (da !== db) return da - db;
          return (artistById.get(b)?.fame ?? 0) - (artistById.get(a)?.fame ?? 0);
        });
      if (candidates.length) return artistById.get(candidates[0]) ?? null;
    }
    return null;
  }

  /** Board nodes reachable from an endpoint using only edges on the board. */
  function boardComponent(source: string, boardSet: Set<string>): Set<string> {
    const seen = new Set([source]);
    const queue = [source];
    while (queue.length) {
      const current = queue.shift() as string;
      for (const next of adjacency.get(current) ?? []) {
        if (boardSet.has(next) && !seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return seen;
  }

  function hintForBoard(
    boardIds: string[],
    start: string,
    target: string,
    excludeIds: string[] = [],
  ): Artist | null {
    const boardSet = new Set(boardIds);
    const excluded = new Set([...excludeIds, ...boardIds]);
    const startComponent = boardComponent(start, boardSet);
    const targetComponent = boardComponent(target, boardSet);

    // The ends already meet; the puzzle is solved and needs no hint.
    if (startComponent.has(target)) return null;

    const startCount = [...startComponent].filter(
      (id) => id !== start && id !== target,
    ).length;
    const targetCount = [...targetComponent].filter(
      (id) => id !== target && id !== start,
    ).length;

    const preferStart = startCount <= targetCount;
    const primary = preferStart
      ? hintToward(target, [...startComponent], excluded)
      : hintToward(start, [...targetComponent], excluded);
    if (primary) return primary;

    return preferStart
      ? hintToward(start, [...targetComponent], excluded)
      : hintToward(target, [...startComponent], excluded);
  }

  function puzzleNumberFor(date: Date = new Date()): number {
    const today = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    return Math.floor((today - epochUtc) / DAY_MS) + 1;
  }

  function dailyPuzzle(date: Date = new Date()): DailyPuzzle {
    if (!puzzles.length) throw new Error("The dataset contains no puzzles");
    const number = puzzleNumberFor(date);
    const index = (((number - 1) % puzzles.length) + puzzles.length) % puzzles.length;
    const puzzle = puzzles[index] as Puzzle;
    const startArtist = getArtist(puzzle.start);
    const targetArtist = getArtist(puzzle.target);
    if (!startArtist || !targetArtist) {
      throw new Error(`Invalid puzzle at index ${index}: ${puzzle.start} -> ${puzzle.target}`);
    }
    const path = shortestPath(puzzle.start, puzzle.target);
    const par = path ? Math.max(0, path.length - 2) : 0;
    return { number, start: startArtist, target: targetArtist, par, path };
  }

  function practicePuzzle(
    exclude?: { start: string; target: string },
    bucket?: PracticeBucket,
  ): PracticePuzzle {
    // Endpoints should be artists a player has a realistic chance of knowing.
    // A bucket narrows that further, from household names to the deep end.
    const range = bucket ? PRACTICE_BUCKETS[bucket] : null;
    const inBucket = (artist: Artist, bucketRange: { min: number; max: number }) => {
      const obscurity = artist.obscurity ?? 0.5;
      return obscurity >= bucketRange.min && obscurity < bucketRange.max;
    };
    const bucketPool = range ? artists.filter((artist) => inBucket(artist, range)) : [];
    const defaultPool = artists.filter(
      (artist) => (artist.obscurity ?? 0.5) <= PRACTICE_MAX_OBSCURITY,
    );

    const pick = (pool: Artist[], minEdges: number): PracticePuzzle | null => {
      for (let attempt = 0; attempt < 300; attempt += 1) {
        const a = pool[Math.floor(Math.random() * pool.length)];
        const b = pool[Math.floor(Math.random() * pool.length)];
        if (!a || !b || a.id === b.id) continue;
        if (
          exclude &&
          ((a.id === exclude.start && b.id === exclude.target) ||
            (a.id === exclude.target && b.id === exclude.start))
        ) {
          continue;
        }
        const path = shortestPath(a.id, b.id);
        if (!path || path.length - 1 < minEdges) continue;
        return { start: a, target: b, par: Math.max(0, path.length - 2) };
      }
      return null;
    };

    // Prefer a real chain within the requested bucket. Small buckets (and the
    // rare disconnected deep cut) relax to a shorter chain, then to the
    // default practice pool, so a pair always comes back.
    if (bucketPool.length >= 2) {
      const pair = pick(bucketPool, 3) ?? pick(bucketPool, 2);
      if (pair) return pair;
    }
    if (defaultPool.length >= 2) {
      const pair = pick(defaultPool, 3) ?? pick(defaultPool, 2);
      if (pair) return pair;
    }

    const fallback = puzzles[0];
    const start = fallback ? getArtist(fallback.start) : undefined;
    const target = fallback ? getArtist(fallback.target) : undefined;
    if (!start || !target) throw new Error("The dataset is too small to build a practice pair");
    return { start, target, par: 1 };
  }

  return {
    artists,
    influences,
    puzzles,
    getArtist,
    getArtistName,
    resolveArtist,
    suggestArtists,
    linksToBoard,
    hasLink,
    edgesAmong,
    findPathOnBoard,
    shortestPath,
    hintForBoard,
    puzzleNumberFor,
    dailyPuzzle,
    practicePuzzle,
  };
}

function rebuildPath(
  previous: Map<string, string | null>,
  target: string,
): string[] | null {
  if (!previous.has(target)) return null;
  const path: string[] = [];
  let cursor: string | null = target;
  while (cursor) {
    path.unshift(cursor);
    cursor = previous.get(cursor) ?? null;
  }
  return path;
}
