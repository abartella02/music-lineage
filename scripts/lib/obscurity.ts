import { sql } from "drizzle-orm";
import { getDb } from "../../src/db/index";
import { artistExternalIds, artists, influences } from "../../src/db/schema";
import { PRACTICE_MAX_OBSCURITY } from "../../src/lib/engine/graph";
import { chunk } from "./util";

/**
 * Scores every artist on an obscurity scale from 0 (household name) to 1
 * (effectively unknown).
 *
 * The signal is Wikidata sitelinks, i.e. how many language Wikipedias consider
 * the artist worth an article. That is a decent proxy for cultural footprint
 * and is already stored as `fame`. Graph degree adds a little weight so that
 * heavily documented but little-translated artists are not written off, and
 * artists with no Wikidata identity at all are capped near 1 because there is
 * no evidence anyone outside the source dataset has heard of them.
 *
 * Run after any import, identity resolution or publish.
 */

const SITELINK_SCALE = 150;
const DEGREE_SCALE = 80;
const SITELINK_WEIGHT = 0.8;
const DEGREE_WEIGHT = 0.2;
const UNIDENTIFIED_MIN_OBSCURITY = 0.85;

export { PRACTICE_MAX_OBSCURITY };

function saturating(value: number, scale: number): number {
  return Math.max(0, Math.min(1, Math.log1p(value) / Math.log1p(scale)));
}

export type ObscuritySummary = {
  scored: number;
  published: number;
  distribution: Record<string, number>;
  practicePool: number;
  unidentified: number;
  mostObscureByDegree: { name: string; obscurity: number; degree: number }[];
};

export async function scoreObscurity(): Promise<ObscuritySummary> {
  const db = getDb();
  const [artistRows, edgeRows, externalRows] = await Promise.all([
    db.select().from(artists),
    db
      .select({ from: influences.fromArtistId, to: influences.toArtistId })
      .from(influences)
      .where(sql`${influences.status} = 'published'`),
    db.select().from(artistExternalIds),
  ]);

  const degree = new Map<string, number>(artistRows.map((artist) => [artist.id, 0]));
  for (const edge of edgeRows) {
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  }

  const identified = new Set<string>();
  for (const row of externalRows) {
    if (row.provider === "wikidata") identified.add(row.artistId);
  }

  const scored = artistRows.map((artist) => {
    const sitelinks = saturating(artist.fame, SITELINK_SCALE);
    const reach = saturating(degree.get(artist.id) ?? 0, DEGREE_SCALE);
    let obscurity = 1 - (SITELINK_WEIGHT * sitelinks + DEGREE_WEIGHT * reach);
    if (!identified.has(artist.id)) {
      obscurity = Math.max(obscurity, UNIDENTIFIED_MIN_OBSCURITY);
    }
    return { id: artist.id, obscurity: Math.round(obscurity * 1000) / 1000 };
  });

  for (const batch of chunk(scored, 500)) {
    const values = sql.join(
      batch.map((row) => sql`(${row.id}, ${row.obscurity})`),
      sql`, `,
    );
    await db.execute(
      sql`update artists as a set obscurity = v.obscurity::real from (values ${values}) as v(id, obscurity) where a.id = v.id`,
    );
  }

  const byId = new Map(artistRows.map((artist) => [artist.id, artist]));
  const publishedScore = scored.filter((row) => byId.get(row.id)?.status === "published");
  const buckets = [0, 0, 0, 0, 0];
  for (const row of publishedScore) {
    buckets[Math.min(4, Math.floor(row.obscurity * 5))] += 1;
  }
  const obscure = publishedScore
    .filter(
      (row) =>
        identified.has(row.id) &&
        row.obscurity >= 0.75 &&
        (degree.get(row.id) ?? 0) >= 10,
    )
    .sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))
    .slice(0, 8);

  return {
    scored: scored.length,
    published: publishedScore.length,
    distribution: {
      "0.0-0.2 household": buckets[0],
      "0.2-0.4 known": buckets[1],
      "0.4-0.6 familiar": buckets[2],
      "0.6-0.8 niche": buckets[3],
      "0.8-1.0 unknown": buckets[4],
    },
    practicePool: publishedScore.filter((row) => row.obscurity <= PRACTICE_MAX_OBSCURITY).length,
    unidentified: publishedScore.filter((row) => !identified.has(row.id)).length,
    mostObscureByDegree: obscure.map((row) => ({
      name: byId.get(row.id)?.name ?? row.id,
      obscurity: row.obscurity,
      degree: degree.get(row.id) ?? 0,
    })),
  };
}
