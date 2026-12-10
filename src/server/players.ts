import "server-only";

import { cookies } from "next/headers";
import { desc, eq, min } from "drizzle-orm";
import { getDb } from "@/db";
import { dailySolves, playerDays, players } from "@/db/schema";
import type { Stats } from "@/lib/engine/types";
import { PLAYER_COOKIE } from "@/lib/player-cookie";
import { loadGraphIndex } from "./graph";

/**
 * Anonymous player identity and server-authoritative stats.
 *
 * The browser carries an opaque UUID in an HttpOnly cookie set by the proxy.
 * Nothing personal is stored: no email, no account, no IP. The row exists so
 * streaks survive clearing localStorage and so daily active counts are real.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function emptyStats(): Stats {
  return { solved: 0, streak: 0, maxStreak: 0, lastSolvedPuzzle: null, distribution: {} };
}

export async function readPlayerId(): Promise<string | null> {
  const store = await cookies();
  const value = store.get(PLAYER_COOKIE)?.value;
  return value && UUID.test(value) ? value : null;
}

/** Records that this player was active today. Failures must never block play. */
export async function touchPlayer(playerId: string): Promise<void> {
  try {
    const db = getDb();
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    await db
      .insert(players)
      .values({ id: playerId, lastSeenAt: now })
      .onConflictDoUpdate({ target: players.id, set: { lastSeenAt: now } });
    await db
      .insert(playerDays)
      .values({ playerId, day, lastSeenAt: now })
      .onConflictDoUpdate({
        target: [playerDays.playerId, playerDays.day],
        set: { lastSeenAt: now },
      });
  } catch (error) {
    console.warn(`Could not touch player ${playerId}: ${String(error)}`);
  }
}

/** First solve of a daily puzzle wins; later attempts do not overwrite it. */
export async function recordDailySolve(input: {
  playerId: string;
  number: number;
  moves: number;
  par: number;
  hints?: number;
}): Promise<void> {
  try {
    const db = getDb();
    await db
      .insert(dailySolves)
      .values({
        playerId: input.playerId,
        puzzleNumber: input.number,
        moves: input.moves,
        par: input.par,
        hints: input.hints ?? 0,
      })
      .onConflictDoNothing();
    await touchPlayer(input.playerId);
  } catch (error) {
    console.warn(`Could not record solve for ${input.playerId}: ${String(error)}`);
  }
}

/** The fewest moves anyone has used on a given daily puzzle. */
export async function shortestSolveMoves(number: number): Promise<number | null> {
  try {
    const db = getDb();
    const [row] = await db
      .select({ moves: min(dailySolves.moves) })
      .from(dailySolves)
      .where(eq(dailySolves.puzzleNumber, number));
    return row?.moves ?? null;
  } catch (error) {
    console.warn(`Could not read the shortest solve for puzzle ${number}: ${String(error)}`);
    return null;
  }
}

export async function playerStats(
  playerId: string | null,
  currentNumber: number,
): Promise<Stats> {
  if (!playerId) return emptyStats();

  let rows: { number: number; moves: number }[] = [];
  try {
    const db = getDb();
    rows = await db
      .select({ number: dailySolves.puzzleNumber, moves: dailySolves.moves })
      .from(dailySolves)
      .where(eq(dailySolves.playerId, playerId))
      .orderBy(desc(dailySolves.puzzleNumber));
  } catch (error) {
    console.warn(`Could not read stats for ${playerId}: ${String(error)}`);
    return emptyStats();
  }
  if (!rows.length) return emptyStats();

  const numbers = rows.map((row) => row.number);

  // A streak survives only while the latest solve is today's or yesterday's puzzle.
  let streak = 0;
  if ((numbers[0] as number) >= currentNumber - 1) {
    streak = 1;
    for (let index = 1; index < numbers.length; index += 1) {
      if (numbers[index] === (numbers[index - 1] as number) - 1) streak += 1;
      else break;
    }
  }

  let maxStreak = 0;
  let run = 0;
  let previous: number | null = null;
  for (const number of [...numbers].reverse()) {
    run = previous !== null && number === previous + 1 ? run + 1 : 1;
    if (run > maxStreak) maxStreak = run;
    previous = number;
  }

  const distribution: Record<string, number> = {};
  for (const row of rows) {
    const key = String(row.moves);
    distribution[key] = (distribution[key] ?? 0) + 1;
  }

  return {
    solved: rows.length,
    streak,
    maxStreak,
    lastSolvedPuzzle: numbers[0] as number,
    distribution,
  };
}

/** Stats for the player making this request, against today's puzzle. */
export async function currentPlayerStats(): Promise<Stats> {
  const playerId = await readPlayerId();
  const index = await loadGraphIndex();
  return playerStats(playerId, index.dailyPuzzle(new Date()).number);
}
