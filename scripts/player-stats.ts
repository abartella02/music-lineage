import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { eq, gte, sql } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/index";
import { dailySolves, playerDays, players } from "../src/db/schema";

/**
 * Aggregate player numbers without exposing anyone: total anonymous players,
 * daily active counts for the last week, and today's solve volume.
 *
 * Usage: npm run stats:players
 */

function utcDay(offsetDays = 0): string {
  const now = new Date();
  const date = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays),
  );
  return date.toISOString().slice(0, 10);
}

async function main() {
  const db = getDb();
  const today = utcDay();
  const weekAgo = utcDay(-6);
  const dayStart = new Date(`${today}T00:00:00Z`);

  const [[total], [activeToday], [activeWeek], [solvesToday], [solvesTotal], [solversToday]] =
    await Promise.all([
      db.select({ value: sql<number>`count(*)::int` }).from(players),
      db
        .select({ value: sql<number>`count(distinct ${playerDays.playerId})::int` })
        .from(playerDays)
        .where(eq(playerDays.day, today)),
      db
        .select({ value: sql<number>`count(distinct ${playerDays.playerId})::int` })
        .from(playerDays)
        .where(gte(playerDays.day, weekAgo)),
      db
        .select({ value: sql<number>`count(*)::int` })
        .from(dailySolves)
        .where(gte(dailySolves.solvedAt, dayStart)),
      db.select({ value: sql<number>`count(*)::int` }).from(dailySolves),
      db
        .select({ value: sql<number>`count(distinct ${dailySolves.playerId})::int` })
        .from(dailySolves)
        .where(gte(dailySolves.solvedAt, dayStart)),
    ]);

  const [average] = await db
    .select({ value: sql<number>`coalesce(avg(${dailySolves.moves}), 0)::float` })
    .from(dailySolves)
    .where(gte(dailySolves.solvedAt, dayStart));

  const daily = await db
    .select({
      day: playerDays.day,
      players: sql<number>`count(distinct ${playerDays.playerId})::int`,
    })
    .from(playerDays)
    .where(gte(playerDays.day, weekAgo))
    .groupBy(playerDays.day)
    .orderBy(playerDays.day);

  const moves = await db
    .select({
      moves: dailySolves.moves,
      solves: sql<number>`count(*)::int`,
    })
    .from(dailySolves)
    .where(gte(dailySolves.solvedAt, dayStart))
    .groupBy(dailySolves.moves)
    .orderBy(dailySolves.moves);

  const report = {
    players: {
      total: total?.value ?? 0,
      activeToday: activeToday?.value ?? 0,
      activeLast7Days: activeWeek?.value ?? 0,
    },
    solves: {
      today: solvesToday?.value ?? 0,
      allTime: solvesTotal?.value ?? 0,
      solversToday: solversToday?.value ?? 0,
      averageMovesToday: average ? +average.value.toFixed(2) : 0,
      byMovesToday: Object.fromEntries(moves.map((row) => [row.moves, row.solves])),
    },
    dailyActive: daily.map((row) => ({ day: row.day, players: row.players })),
  };

  console.log(JSON.stringify(report, null, 2));
  await closeDb();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
