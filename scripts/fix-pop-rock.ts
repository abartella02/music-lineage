import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/index";
import { artistGenres, artists, genres } from "../src/db/schema";
import { chunk } from "./lib/util";

/**
 * AllMusic's "Pop/Rock" is a broad bucket, not a promise that the artist makes
 * rock. When a household/niche artist has that bucket but no actual rock genre,
 * drop it and put the specific pop/urban genres first.
 *
 * Usage:
 *   npm run graph:clean-pop-rock -- --dry-run
 *   npm run graph:clean-pop-rock
 */

type Row = {
  artistId: string;
  artistName: string;
  genreId: string;
  genreName: string;
  position: number;
};

const PRIORITY = [
  "pop",
  "dance-pop",
  "teen pop",
  "electropop",
  "synth-pop",
  "r&b",
  "soul",
  "disco",
  "funk",
  "latin",
  "latin music",
  "hip hop",
  "hip-hop",
  "electronic dance music",
  "rock",
];

function isPopRock(name: string): boolean {
  const key = name.toLowerCase();
  return key === "pop rock" || key === "pop/rock";
}

const ROCK_FAMILY = /rock|punk|metal|hardcore|grunge|emo|shoegaze|thrash|core/i;

function rank(name: string): number {
  const index = PRIORITY.indexOf(name.toLowerCase());
  return index === -1 ? 999 : index;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const db = getDb();

  const rows = await db
    .select({
      artistId: artists.id,
      artistName: artists.name,
      genreId: genres.id,
      genreName: genres.name,
      position: artistGenres.position,
    })
    .from(artists)
    .innerJoin(artistGenres, eq(artistGenres.artistId, artists.id))
    .innerJoin(genres, eq(genres.id, artistGenres.genreId))
    .where(eq(artists.status, "published"))
    .orderBy(artists.name, artistGenres.position);

  const byArtist = new Map<string, Row[]>();
  for (const row of rows) {
    const list = byArtist.get(row.artistId) ?? [];
    list.push(row);
    byArtist.set(row.artistId, list);
  }

  const updates: { artistId: string; artistName: string; genres: Row[] }[] = [];
  for (const [artistId, list] of byArtist) {
    const popRock = list.find((genre) => isPopRock(genre.genreName));
    if (!popRock) continue;
    const hasPopGenre = list.some(
      (genre) =>
        genre.genreName.toLowerCase().includes("pop") && !isPopRock(genre.genreName),
    );
    const hasSpecificRock = list.some(
      (genre) =>
        ROCK_FAMILY.test(genre.genreName) &&
        !isPopRock(genre.genreName) &&
        genre.genreName.toLowerCase() !== "rock",
    );
    if (!hasPopGenre || hasSpecificRock) continue;

    const remaining = list
      .filter((genre) => !isPopRock(genre.genreName))
      .sort((a, b) => rank(a.genreName) - rank(b.genreName) || a.position - b.position);
    if (!remaining.length) continue;
    updates.push({ artistId, artistName: list[0]?.artistName ?? artistId, genres: remaining });
  }

  const samples = updates.slice(0, 20).map((update) => {
    return `${update.artistName}: ${update.genres.map((genre) => genre.genreName).join(" / ")}`;
  });
  console.log(`${updates.length} artists would lose the Pop Rock bucket.`);
  if (samples.length) {
    console.log("Samples:");
    for (const sample of samples) console.log(`  ${sample}`);
  }
  for (const id of ["britney-spears", "jennifer-lopez", "justin-bieber"]) {
    const update = updates.find((row) => row.artistId === id);
    if (update) {
      console.log(
        `  ${id}: ${update.genres.map((genre) => genre.genreName).join(" / ")}`,
      );
    }
  }

  if (dryRun) {
    console.log("Dry run only; no genre links changed.");
    return;
  }

  if (!updates.length) return;

  await db.transaction(async (tx) => {
    for (const update of updates) {
      await tx.delete(artistGenres).where(eq(artistGenres.artistId, update.artistId));
    }
    const nextRows = updates.flatMap((update) =>
      update.genres.map((genre, position) => ({
        artistId: update.artistId,
        genreId: genre.genreId,
        position,
      })),
    );
    for (const batch of chunk(nextRows, 500)) {
      await tx.insert(artistGenres).values(batch);
    }
  });

  console.log(`Updated ${updates.length} artists.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
