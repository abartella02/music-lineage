import "server-only";

import type { GraphIndex } from "@/lib/engine/graph";
import { PRACTICE_BUCKETS } from "@/lib/engine/graph";
import type {
  BoardMove,
  BoardRequest,
  BoardState,
  DailySetup,
  GuessRequest,
  GuessResult,
  HintRequest,
  HintResult,
  PathStep,
  PracticeBucket,
  PracticeRequest,
  SolutionRequest,
} from "@/lib/engine/types";
import { loadGraphIndex } from "./graph";
import { playerStats, readPlayerId, recordDailySolve, shortestSolveMoves } from "./players";

/**
 * Server-side game rules. The client only ever sends ids and a typed name; the
 * authoritative graph stays here, and every board is rebuilt from ids before it
 * is returned. Nothing a client sends is trusted as a link.
 */

const MAX_BOARD_MOVES = 200;
const MAX_GUESS_LENGTH = 160;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_BOARD_MOVES) return null;
  const ids: string[] = [];
  for (const id of value) {
    if (typeof id !== "string") return null;
    ids.push(id);
  }
  return ids;
}

function readBoardRequest(input: unknown): BoardRequest | null {
  if (!isRecord(input)) return null;
  const { startId, targetId, boardIds } = input;
  if (typeof startId !== "string" || typeof targetId !== "string") return null;
  const ids = cleanIds(boardIds);
  if (!ids) return null;
  return { startId, targetId, boardIds: ids };
}

function readGuessRequest(input: unknown): GuessRequest | null {
  const board = readBoardRequest(input);
  if (!board || !isRecord(input) || typeof input.guess !== "string") return null;
  return { ...board, guess: input.guess };
}

function readHintRequest(input: unknown): HintRequest | null {
  const board = readBoardRequest(input);
  if (!board || !isRecord(input)) return null;
  const { excludeArtistIds } = input;
  if (excludeArtistIds === undefined) return { ...board, excludeArtistIds: [] };
  const ids = cleanIds(excludeArtistIds);
  if (!ids) return null;
  return { ...board, excludeArtistIds: ids };
}

function readSolutionRequest(input: unknown): SolutionRequest | null {
  if (!isRecord(input)) return null;
  const { startId, targetId } = input;
  if (typeof startId !== "string" || typeof targetId !== "string") return null;
  return { startId, targetId };
}

function readPracticeRequest(input: unknown): PracticeRequest | null {
  if (!isRecord(input)) return null;
  const { excludeStart, excludeTarget, bucket } = input;
  if (excludeStart !== undefined && typeof excludeStart !== "string") return null;
  if (excludeTarget !== undefined && typeof excludeTarget !== "string") return null;
  if (bucket !== undefined) {
    if (typeof bucket !== "string" || !(bucket in PRACTICE_BUCKETS)) return null;
  }
  return {
    excludeStart,
    excludeTarget,
    ...(typeof bucket === "string" ? { bucket: bucket as PracticeBucket } : {}),
  };
}

function endpoints(index: GraphIndex, startId: string, targetId: string) {
  if (startId === targetId) return null;
  const start = index.getArtist(startId);
  const target = index.getArtist(targetId);
  if (!start || !target) return null;
  return { start, target };
}

/** Rejects boards that are malformed, stale, or contain duplicates. */
function verifyIds(
  index: GraphIndex,
  startId: string,
  targetId: string,
  ids: string[],
): string | null {
  const seen = new Set([startId, targetId]);
  for (const id of ids) {
    if (!index.getArtist(id)) {
      return "The board references an unknown artist. Reload the page.";
    }
    if (seen.has(id)) {
      return "The board contains a duplicate artist. Reload the page.";
    }
    seen.add(id);
  }
  return null;
}

/** Saved boards are allowed to drop ids that no longer exist after a data edit. */
function salvageIds(index: GraphIndex, startId: string, targetId: string, ids: string[]): string[] {
  const seen = new Set([startId, targetId]);
  const kept: string[] = [];
  for (const id of ids) {
    if (seen.has(id) || !index.getArtist(id)) continue;
    seen.add(id);
    kept.push(id);
  }
  return kept;
}

function buildBoard(
  index: GraphIndex,
  startId: string,
  targetId: string,
  ids: string[],
  bucket?: PracticeBucket,
): BoardState {
  const pair = endpoints(index, startId, targetId);
  if (!pair) throw new Error("Board references an unknown artist");

  const boardIds = [startId, targetId];
  const moves: BoardMove[] = [];

  for (const id of ids) {
    if (boardIds.includes(id)) continue;
    const artist = index.getArtist(id);
    if (!artist) continue;
    moves.push({ artist });
    boardIds.push(id);
  }

  const edges = index.edgesAmong(boardIds);
  const winPath = index.findPathOnBoard(boardIds, startId, targetId);
  const shortest = index.shortestPath(startId, targetId);
  const par = shortest ? Math.max(0, shortest.length - 2) : 0;

  return {
    start: pair.start,
    target: pair.target,
    par,
    moves,
    edges,
    winPath,
    solved: winPath !== null,
    ...(bucket ? { bucket } : {}),
  };
}

export async function getDailySetup(date: Date = new Date()): Promise<DailySetup> {
  const index = await loadGraphIndex();
  const puzzle = index.dailyPuzzle(date);
  const playerId = await readPlayerId();
  const [stats, shortestSolveToday] = await Promise.all([
    playerStats(playerId, puzzle.number),
    shortestSolveMoves(puzzle.number),
  ]);

  return {
    number: puzzle.number,
    dateLabel: date.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }),
    artistCount: index.artists.length,
    shortestSolveToday,
    board: buildBoard(index, puzzle.start.id, puzzle.target.id, []),
    stats,
  };
}

export async function restoreBoard(input: unknown): Promise<BoardState | null> {
  const request = readBoardRequest(input);
  if (!request) return null;

  const index = await loadGraphIndex();
  if (!endpoints(index, request.startId, request.targetId)) return null;

  return buildBoard(
    index,
    request.startId,
    request.targetId,
    salvageIds(index, request.startId, request.targetId, request.boardIds),
  );
}

export async function submitGuess(input: unknown): Promise<GuessResult> {
  const request = readGuessRequest(input);
  if (!request) return { status: "invalid", message: "That guess could not be read." };

  const index = await loadGraphIndex();
  if (!endpoints(index, request.startId, request.targetId)) {
    return { status: "invalid", message: "This puzzle could not be found. Reload the page." };
  }

  const boardError = verifyIds(index, request.startId, request.targetId, request.boardIds);
  if (boardError) return { status: "invalid", message: boardError };

  const guess = request.guess.trim();
  if (!guess) return { status: "invalid", message: "Type an artist first." };
  if (guess.length > MAX_GUESS_LENGTH) {
    return { status: "invalid", message: "That name is too long." };
  }

  const artist = index.resolveArtist(guess);
  if (!artist) {
    return { status: "unknown", suggestions: index.suggestArtists(guess) };
  }

  if (request.boardIds.includes(artist.id)) {
    return { status: "duplicate", name: artist.name };
  }

  const board = buildBoard(index, request.startId, request.targetId, [
    ...request.boardIds,
    artist.id,
  ]);

  if (board.solved) {
    const today = index.dailyPuzzle(new Date());
    if (today.start.id === request.startId && today.target.id === request.targetId) {
      const playerId = await readPlayerId();
      if (playerId) {
        await recordDailySolve({
          playerId,
          number: today.number,
          moves: board.moves.length,
          par: board.par,
        });
      }
    }
  }

  return { status: "placed", board };
}

export async function requestHint(input: unknown): Promise<HintResult> {
  const request = readHintRequest(input);
  if (!request) return { status: "invalid", message: "That request could not be read." };

  const index = await loadGraphIndex();
  if (!endpoints(index, request.startId, request.targetId)) {
    return { status: "invalid", message: "This puzzle could not be found. Reload the page." };
  }

  const boardError = verifyIds(index, request.startId, request.targetId, request.boardIds);
  if (boardError) return { status: "invalid", message: boardError };

  const boardIds = [request.startId, ...request.boardIds, request.targetId];
  const artist = index.hintForBoard(
    boardIds,
    request.startId,
    request.targetId,
    request.excludeArtistIds,
  );
  if (!artist || boardIds.includes(artist.id)) return { status: "none" };

  return { status: "hint", artist };
}

export async function revealSolution(input: unknown): Promise<PathStep[]> {
  const request = readSolutionRequest(input);
  if (!request) return [];

  const index = await loadGraphIndex();
  if (!endpoints(index, request.startId, request.targetId)) return [];

  const path = index.shortestPath(request.startId, request.targetId);
  if (!path) return [];

  return path.map((id) => ({ id, name: index.getArtistName(id) }));
}

export async function newPracticeBoard(input: unknown): Promise<BoardState> {
  const request = readPracticeRequest(input) ?? {};
  const index = await loadGraphIndex();

  const exclude =
    request.excludeStart && request.excludeTarget
      ? { start: request.excludeStart, target: request.excludeTarget }
      : undefined;

  const pair = index.practicePuzzle(exclude, request.bucket);
  return buildBoard(index, pair.start.id, pair.target.id, [], request.bucket);
}
