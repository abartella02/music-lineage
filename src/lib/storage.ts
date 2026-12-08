import {
  PRACTICE_BUCKET_IDS,
  type PracticeBucket,
} from "@/lib/engine/types";

export type SavedDaily = {
  ids: string[];
  hints: number;
  solved: boolean;
  gaveUp: boolean;
};

export type Stats = {
  solved: number;
  streak: number;
  maxStreak: number;
  lastSolvedPuzzle: number | null;
  distribution: Record<string, number>;
};

const DAILY_KEY = "lineage:daily:";
const STATS_KEY = "lineage:stats";

function canStore(): boolean {
  return typeof window !== "undefined" && !!window.localStorage;
}

export function loadDaily(puzzleNumber: number): SavedDaily | null {
  if (!canStore()) return null;
  try {
    const raw = window.localStorage.getItem(`${DAILY_KEY}${puzzleNumber}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDaily>;
    if (!Array.isArray(parsed.ids)) return null;
    return {
      ids: parsed.ids.filter((id): id is string => typeof id === "string"),
      hints: typeof parsed.hints === "number" ? parsed.hints : 0,
      solved: parsed.solved === true,
      gaveUp: parsed.gaveUp === true,
    };
  } catch {
    return null;
  }
}

export function saveDaily(puzzleNumber: number, state: SavedDaily): void {
  if (!canStore()) return;
  try {
    window.localStorage.setItem(`${DAILY_KEY}${puzzleNumber}`, JSON.stringify(state));
  } catch {
    // Storage may be full or blocked; the game still works in memory.
  }
}

export function emptyStats(): Stats {
  return {
    solved: 0,
    streak: 0,
    maxStreak: 0,
    lastSolvedPuzzle: null,
    distribution: {},
  };
}

export function loadStats(): Stats {
  if (!canStore()) return emptyStats();
  try {
    const raw = window.localStorage.getItem(STATS_KEY);
    if (!raw) return emptyStats();
    return { ...emptyStats(), ...(JSON.parse(raw) as Partial<Stats>) } as Stats;
  } catch {
    return emptyStats();
  }
}

export function saveStats(stats: Stats): void {
  if (!canStore()) return;
  try {
    window.localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore
  }
}

const PRACTICE_BUCKET_KEY = "lineage:practice-bucket";

export function loadPracticeBucket(): PracticeBucket {
  if (!canStore()) return "niche";
  try {
    const raw = window.localStorage.getItem(PRACTICE_BUCKET_KEY);
    if (raw && (PRACTICE_BUCKET_IDS as readonly string[]).includes(raw)) {
      return raw as PracticeBucket;
    }
  } catch {
    // ignore
  }
  return "niche";
}

export function savePracticeBucket(bucket: PracticeBucket): void {
  if (!canStore()) return;
  try {
    window.localStorage.setItem(PRACTICE_BUCKET_KEY, bucket);
  } catch {
    // ignore
  }
}

function bucket(moves: number): string {
  if (moves <= 1) return "1";
  if (moves <= 2) return "2";
  if (moves <= 3) return "3";
  if (moves <= 4) return "4";
  if (moves <= 5) return "5";
  if (moves <= 6) return "6";
  return "7+";
}

export function recordSolve(
  stats: Stats,
  puzzleNumber: number,
  moves: number,
): Stats {
  if (stats.lastSolvedPuzzle === puzzleNumber) return stats;
  const continuing = stats.lastSolvedPuzzle === puzzleNumber - 1;
  const streak = continuing ? stats.streak + 1 : 1;
  const key = bucket(moves);
  return {
    solved: stats.solved + 1,
    streak,
    maxStreak: Math.max(stats.maxStreak, streak),
    lastSolvedPuzzle: puzzleNumber,
    distribution: {
      ...stats.distribution,
      [key]: (stats.distribution[key] ?? 0) + 1,
    },
  };
}
