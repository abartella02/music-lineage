import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { closeDb } from "../src/db/index";
import { queryGraph } from "../src/db/queries";
import type { Artist } from "../src/lib/engine/types";

/**
 * Writes the live graph back to `exports/` as a private backup.
 *
 * The curated files in `src/data` remain the reviewable open baseline. Bulk
 * imports are AllMusic-derived, so they never land in the tracked snapshots.
 */

const OUT_DIR = join(process.cwd(), "exports");

function toJsonFile(items: unknown[]): string {
  if (!items.length) return "[]\n";
  return `[\n${items.map((item) => `  ${JSON.stringify(item)}`).join(",\n")}\n]\n`;
}

function toJsonArtist(artist: Artist): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: artist.id,
    name: artist.name,
    genres: artist.genres,
    era: artist.era,
    origin: artist.origin,
  };
  if (artist.aliases?.length) out.aliases = artist.aliases;
  if (artist.fame) out.fame = artist.fame;
  return out;
}

async function main() {
  const graph = await queryGraph();
  await mkdir(OUT_DIR, { recursive: true });

  const artists = [...graph.artists].sort((a, b) => a.name.localeCompare(b.name));
  const influences = [...graph.influences].sort(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
  );

  await writeFile(
    join(OUT_DIR, "artists.json"),
    toJsonFile(artists.map(toJsonArtist)),
    "utf8",
  );
  await writeFile(
    join(OUT_DIR, "influences.json"),
    toJsonFile(
      influences.map((edge) =>
        edge.note ? { from: edge.from, to: edge.to, note: edge.note } : { from: edge.from, to: edge.to },
      ),
    ),
    "utf8",
  );
  await writeFile(
    join(OUT_DIR, "puzzles.json"),
    toJsonFile(graph.puzzles.map((puzzle) => ({ start: puzzle.start, target: puzzle.target }))),
    "utf8",
  );

  console.log(
    `Exported ${artists.length} artists, ${influences.length} edges, ` +
      `${graph.puzzles.length} puzzles to ${OUT_DIR}.`,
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
