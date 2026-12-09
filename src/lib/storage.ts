import {
  PRACTICE_BUCKET_IDS,
  type PracticeBucket,
  type Stats,
} from "@/lib/engine/types";

export type { Stats };

export type SavedDaily = {
  ids: string[];
  hints: number;
  solved: boolean;
  gaveUp: boolean;
};

const DAILY_KEY = "lineage:daily:";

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
