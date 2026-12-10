/**
 * Domain types for the influence graph.
 *
 * This module is deliberately dependency-free: it may be imported by server
 * components, client components, scripts and tests. Anything that needs a
 * database or the filesystem belongs in `src/server`.
 */

export type Artist = {
  id: string;
  name: string;
  genres: string[];
  era: string;
  origin: string;
  aliases?: string[];
  /** Rough public prominence (Wikidata sitelinks). 0 when unknown. */
  fame?: number;
  /** 0 = household name, 1 = effectively unknown. Set by `graph:score`. */
  obscurity?: number;
  /** Wikidata portrait, hotlinked from Wikimedia Commons at a bounded width. */
  imageUrl?: string;
  /** Commons file page, used for attribution. */
  imagePage?: string;
  /** Delivered thumbnail width; low values are treated as low quality. */
  imageWidth?: number;
};

/** A directed edge. `from` is the influencer, `to` is the influenced. */
export type Influence = {
  from: string;
  to: string;
  note?: string;
};

export type Puzzle = {
  start: string;
  target: string;
};

/** How a placed artist relates to the artist being described. */
export type Relation = "influenced" | "influencedBy";

export type Link = {
  artistId: string;
  relation: Relation;
  note?: string;
};

/** Everything needed to build a playable index. */
export type GraphData = {
  artists: Artist[];
  influences: Influence[];
  puzzles: Puzzle[];
};

/**
 * The client-facing slice of the graph: only the artists that have actually
 * been placed, the edges between them, and the winning path if one exists.
 * The full graph stays on the server.
 */
export type BoardMove = {
  artist: Artist;
};

export type BoardState = {
  start: Artist;
  target: Artist;
  par: number;
  moves: BoardMove[];
  /** Directed edges with both endpoints on the board. */
  edges: Influence[];
  winPath: string[] | null;
  solved: boolean;
  /** Practice only: the obscurity bucket the pair was drawn from. */
  bucket?: PracticeBucket;
};

export type PathStep = {
  id: string;
  name: string;
};

/** Streaks and solve distribution, authoritative on the server. */
export type Stats = {
  solved: number;
  streak: number;
  maxStreak: number;
  lastSolvedPuzzle: number | null;
  distribution: Record<string, number>;
};

/** One day's puzzle, already projected into the client-safe board shape. */
export type DailySetup = {
  number: number;
  dateLabel: string;
  artistCount: number;
  /** Fewest moves anyone has used on today's puzzle, or null if unsolved. */
  shortestSolveToday: number | null;
  board: BoardState;
  /** Server-side player stats; empty for a first visit. */
  stats: Stats;
};

export type BoardRequest = {
  startId: string;
  targetId: string;
  boardIds: string[];
};

export type GuessRequest = BoardRequest & {
  guess: string;
};

export type HintRequest = BoardRequest & {
  /** Unused hints already on screen, so another request returns a new artist. */
  excludeArtistIds?: string[];
};

export type SolutionRequest = {
  startId: string;
  targetId: string;
};

export type PracticeRequest = {
  excludeStart?: string;
  excludeTarget?: string;
  bucket?: PracticeBucket;
};

export const PRACTICE_BUCKET_IDS = [
  "household",
  "niche",
  "deepcut",
  "underground",
  "impossible",
] as const;

/** Practice difficulty, from least to most obscure. */
export type PracticeBucket = (typeof PRACTICE_BUCKET_IDS)[number];

export const PRACTICE_BUCKET_LABELS: Record<PracticeBucket, string> = {
  household: "Household",
  niche: "Niche",
  deepcut: "Deep cut",
  underground: "Underground",
  impossible: "Impossible",
};

export type GuessResult =
  | { status: "placed"; board: BoardState }
  | { status: "unknown"; suggestions: Artist[] }
  | { status: "duplicate"; name: string }
  | { status: "invalid"; message: string };

export type HintResult =
  | { status: "hint"; artist: Artist }
  | { status: "none" }
  | { status: "invalid"; message: string };
