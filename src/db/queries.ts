import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  artistAliases,
  artistGenres,
  artists,
  genres,
  influences,
  puzzles,
} from "@/db/schema";
import type { Artist, GraphData } from "@/lib/engine/types";

/**
 * Plain database reads, with no caching and no framework assumptions, so the
 * same queries back the app, the export script and the integrity checks.
 */

export async function queryGraph(): Promise<GraphData> {
  const db = getDb();

  const [artistRows, aliasRows, genreRows, edgeRows, puzzleRows] = await Promise.all([
    db
      .select()
      .from(artists)
      .where(eq(artists.status, "published"))
      .orderBy(artists.name),
    db.select().from(artistAliases).orderBy(artistAliases.artistId, artistAliases.alias),
    db
      .select({
        artistId: artistGenres.artistId,
        name: genres.name,
        position: artistGenres.position,
      })
      .from(artistGenres)
      .innerJoin(genres, eq(genres.id, artistGenres.genreId))
      .orderBy(artistGenres.artistId, artistGenres.position),
    db
      .select()
      .from(influences)
      .where(eq(influences.status, "published"))
      .orderBy(influences.id),
    db.select().from(puzzles).orderBy(puzzles.cycleIndex),
  ]);

  const aliasesByArtist = new Map<string, string[]>();
  for (const row of aliasRows) {
    const list = aliasesByArtist.get(row.artistId) ?? [];
    list.push(row.alias);
    aliasesByArtist.set(row.artistId, list);
  }

  const genresByArtist = new Map<string, string[]>();
  for (const row of genreRows) {
    const list = genresByArtist.get(row.artistId) ?? [];
    list.push(row.name);
    genresByArtist.set(row.artistId, list);
  }

  const artistList: Artist[] = artistRows.map((row) => {
    const aliases = aliasesByArtist.get(row.id);
    const artist: Artist = {
      id: row.id,
      name: row.name,
      genres: genresByArtist.get(row.id) ?? [],
      era: row.era,
      origin: row.origin,
      fame: row.fame,
      obscurity: row.obscurity,
    };
    if (aliases?.length) artist.aliases = aliases;
    if (row.imageUrl) artist.imageUrl = row.imageUrl;
    if (row.imagePage) artist.imagePage = row.imagePage;
    if (row.imageWidth) artist.imageWidth = row.imageWidth;
    return artist;
  });

  return {
    artists: artistList,
    influences: edgeRows.map((row) => ({
      from: row.fromArtistId,
      to: row.toArtistId,
      ...(row.note ? { note: row.note } : {}),
    })),
    puzzles: puzzleRows.map((row) => ({
      start: row.startArtistId,
      target: row.targetArtistId,
    })),
  };
}
