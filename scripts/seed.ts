import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { closeDb, getDb } from "../src/db/index";
import {
  artistAliases,
  artistGenres,
  artists,
  genres,
  influenceSources,
  influences,
  puzzles,
  sources,
} from "../src/db/schema";
import { createGraphIndex, normalizeName } from "../src/lib/engine/graph";
import type { Artist, Influence, Puzzle } from "../src/lib/engine/types";

/**
 * One-time (and repeatable) import of the curated JSON files into Postgres.
 * Destructive: it replaces the whole graph in a single transaction.
 */

const DATA_DIR = join(process.cwd(), "src", "data");

function slug(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(join(DATA_DIR, file), "utf8")) as T;
}

async function main() {
  const artistList = await readJson<Artist[]>("artists.json");
  const influenceList = await readJson<Influence[]>("influences.json");
  const puzzleList = await readJson<Puzzle[]>("puzzles.json");

  const genreNames = new Set<string>();
  for (const artist of artistList) {
    for (const genre of artist.genres) genreNames.add(genre);
  }

  const genreRows = [...genreNames].map((name) => ({ id: slug(name), name }));
  const genreIdByName = new Map(genreRows.map((row) => [row.name, row.id]));

  const aliasRows: { artistId: string; alias: string; normalized: string }[] = [];
  for (const artist of artistList) {
    const seen = new Set<string>();
    for (const alias of artist.aliases ?? []) {
      const normalized = normalizeName(alias);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      aliasRows.push({ artistId: artist.id, alias, normalized });
    }
  }

  const artistGenreRows: { artistId: string; genreId: string; position: number }[] = [];
  for (const artist of artistList) {
    artist.genres.forEach((name, position) => {
      const genreId = genreIdByName.get(name);
      if (genreId) artistGenreRows.push({ artistId: artist.id, genreId, position });
    });
  }

  const index = createGraphIndex({
    artists: artistList,
    influences: influenceList,
    puzzles: [],
  });

  const puzzleRows = puzzleList.map((puzzle, cycleIndex) => {
    const path = index.shortestPath(puzzle.start, puzzle.target);
    if (!path) {
      throw new Error(`Puzzle ${cycleIndex + 1} has no path: ${puzzle.start} -> ${puzzle.target}`);
    }
    return {
      cycleIndex,
      startArtistId: puzzle.start,
      targetArtistId: puzzle.target,
      par: Math.max(0, path.length - 2),
      solutionPath: path,
    };
  });

  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.delete(influenceSources);
    await tx.delete(sources);
    await tx.delete(influences);
    await tx.delete(puzzles);
    await tx.delete(artistGenres);
    await tx.delete(genres);
    await tx.delete(artistAliases);
    await tx.delete(artists);

    for (const batch of chunk(artistList, 500)) {
      await tx.insert(artists).values(
        batch.map((artist) => ({
          id: artist.id,
          name: artist.name,
          era: artist.era ?? "",
          origin: artist.origin ?? "",
          fame: artist.fame ?? 0,
        })),
      );
    }

    for (const batch of chunk(genreRows, 500)) {
      await tx.insert(genres).values(batch);
    }

    for (const batch of chunk(aliasRows, 500)) {
      await tx.insert(artistAliases).values(batch);
    }

    for (const batch of chunk(artistGenreRows, 500)) {
      await tx.insert(artistGenres).values(batch);
    }

    for (const batch of chunk(influenceList, 500)) {
      await tx.insert(influences).values(
        batch.map((edge) => ({
          fromArtistId: edge.from,
          toArtistId: edge.to,
          note: edge.note ?? null,
        })),
      );
    }

    for (const batch of chunk(puzzleRows, 200)) {
      await tx.insert(puzzles).values(batch);
    }
  });

  const byStatus = puzzleRows.map((row) => row.par);
  console.log(
    `Seeded ${artistList.length} artists, ${influenceList.length} edges, ` +
      `${genreRows.length} genres, ${aliasRows.length} aliases, ${puzzleRows.length} puzzles.`,
  );
  console.log(
    `Par range ${Math.min(...byStatus)}–${Math.max(...byStatus)}.`,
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
