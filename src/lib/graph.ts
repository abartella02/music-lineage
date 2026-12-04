import artistsData from "@/data/artists.json";
import influencesData from "@/data/influences.json";
import puzzlesData from "@/data/puzzles.json";

export type Artist = {
  id: string;
  name: string;
  genres: string[];
  era: string;
  origin: string;
  aliases?: string[];
};

export type Influence = {
  from: string;
  to: string;
  note?: string;
};

export type Puzzle = {
  start: string;
  target: string;
};

export type Relation = "influenced" | "influencedBy";

export type Link = {
  artistId: string;
  relation: Relation;
  note?: string;
};

export const ARTISTS = artistsData as Artist[];
export const INFLUENCES = influencesData as Influence[];
export const PUZZLES = puzzlesData as Puzzle[];

export const ARTIST_BY_ID = new Map(ARTISTS.map((artist) => [artist.id, artist]));

const edgeIndex = new Map<string, Influence>();
for (const edge of INFLUENCES) {
  edgeIndex.set(`${edge.from}::${edge.to}`, edge);
}

const adjacency = new Map<string, Set<string>>(
  ARTISTS.map((artist) => [artist.id, new Set<string>()]),
);
for (const edge of INFLUENCES) {
  adjacency.get(edge.from)?.add(edge.to);
  adjacency.get(edge.to)?.add(edge.from);
}

export function getArtist(id: string): Artist | undefined {
  return ARTIST_BY_ID.get(id);
}

export function getArtistName(id: string): string {
  return ARTIST_BY_ID.get(id)?.name ?? id;
}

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

const nameIndex = new Map<string, string>();
for (const artist of ARTISTS) {
  const variants = [artist.name, ...(artist.aliases ?? []), artist.id.replace(/-/g, " ")];
  for (const variant of variants) {
    const normalized = normalizeName(variant);
    const compact = compactName(variant);
    if (normalized && !nameIndex.has(normalized)) nameIndex.set(normalized, artist.id);
    if (compact && !nameIndex.has(compact)) nameIndex.set(compact, artist.id);
  }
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

export function resolveArtist(input: string): Artist | null {
  const normalized = normalizeName(input);
  if (!normalized) return null;
  const id = nameIndex.get(normalized) ?? nameIndex.get(compactName(input));
  return id ? (ARTIST_BY_ID.get(id) ?? null) : null;
}

export function suggestArtists(input: string, limit = 3): Artist[] {
  const normalized = normalizeName(input);
  if (normalized.length < 3) return [];
  return ARTISTS.map((artist) => {
    const distance = levenshtein(normalized, normalizeName(artist.name));
    return { artist, distance };
  })
    .filter(
      ({ artist, distance }) =>
        distance <= 2 ||
        normalizeName(artist.name).startsWith(normalized) ||
        normalizeName(artist.name).includes(normalized),
    )
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit)
    .map(({ artist }) => artist);
}

// --- Links ------------------------------------------------------------------

export function linksToBoard(artistId: string, boardIds: string[]): Link[] {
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

export function hasLink(a: string, b: string): boolean {
  return edgeIndex.has(`${a}::${b}`) || edgeIndex.has(`${b}::${a}`);
}

// --- Paths ------------------------------------------------------------------

export function findPathOnBoard(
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
  if (!previous.has(target)) return null;
  const path: string[] = [];
  let cursor: string | null = target;
  while (cursor) {
    path.unshift(cursor);
    cursor = previous.get(cursor) ?? null;
  }
  return path;
}

export function shortestPath(start: string, target: string): string[] | null {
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
  if (!previous.has(target)) return null;
  const path: string[] = [];
  let cursor: string | null = target;
  while (cursor) {
    path.unshift(cursor);
    cursor = previous.get(cursor) ?? null;
  }
  return path;
}

/**
 * Returns the next artist to add, based on the closest artist already on the
 * board. The suggestion always sits on a real path toward the target.
 */
export function hintForBoard(boardIds: string[], target: string): Artist | null {
  const parent = new Map<string, string | null>([[target, null]]);
  const distance = new Map<string, number>([[target, 0]]);
  const queue = [target];
  while (queue.length) {
    const current = queue.shift() as string;
    for (const next of adjacency.get(current) ?? []) {
      if (!distance.has(next)) {
        distance.set(next, (distance.get(current) ?? 0) + 1);
        parent.set(next, current);
        queue.push(next);
      }
    }
  }

  let best: { id: string; distance: number } | null = null;
  for (const id of boardIds) {
    if (id === target) continue;
    const d = distance.get(id);
    if (d === undefined) continue;
    if (!best || d < best.distance) best = { id, distance: d };
  }
  if (!best) return null;
  const nextId = parent.get(best.id);
  if (!nextId || nextId === target) return null;
  return ARTIST_BY_ID.get(nextId) ?? null;
}

// --- Daily puzzle -----------------------------------------------------------

const EPOCH_UTC = Date.UTC(2026, 11, 4); // launch day: 2026-12-04
const DAY_MS = 86_400_000;

export function puzzleNumberFor(date: Date = new Date()): number {
  const today = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return Math.floor((today - EPOCH_UTC) / DAY_MS) + 1;
}

export function dailyPuzzle(date: Date = new Date()) {
  const number = puzzleNumberFor(date);
  const index = ((number - 1) % PUZZLES.length + PUZZLES.length) % PUZZLES.length;
  const puzzle = PUZZLES[index] as Puzzle;
  const startArtist = getArtist(puzzle.start);
  const targetArtist = getArtist(puzzle.target);
  if (!startArtist || !targetArtist) {
    throw new Error(`Invalid puzzle at index ${index}: ${puzzle.start} -> ${puzzle.target}`);
  }
  const path = shortestPath(puzzle.start, puzzle.target);
  const par = path ? Math.max(0, path.length - 2) : 0;
  return { number, start: startArtist, target: targetArtist, par, path };
}

export function practicePuzzle(exclude?: { start: string; target: string }): {
  start: Artist;
  target: Artist;
  par: number;
} {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const a = ARTISTS[Math.floor(Math.random() * ARTISTS.length)];
    const b = ARTISTS[Math.floor(Math.random() * ARTISTS.length)];
    if (!a || !b || a.id === b.id) continue;
    if (exclude && ((a.id === exclude.start && b.id === exclude.target) || (a.id === exclude.target && b.id === exclude.start))) {
      continue;
    }
    const path = shortestPath(a.id, b.id);
    if (!path || path.length - 1 < 3) continue;
    return { start: a, target: b, par: Math.max(0, path.length - 2) };
  }
  const fallback = PUZZLES[0] as Puzzle;
  return {
    start: getArtist(fallback.start) as Artist,
    target: getArtist(fallback.target) as Artist,
    par: 1,
  };
}
