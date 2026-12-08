import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/index";
import { artistExternalIds, artists, bandMembers } from "../src/db/schema";
import { chunk } from "./lib/util";

/**
 * Reads band membership from Wikidata and stores it in `band_members`.
 *
 * Wikidata puts the relationship on the person (P463 "member of") and sometimes
 * only on the group (P527 "has part"), so both directions are queried and the
 * pairs are merged. Only pairs where both ends are artists in our database are
 * kept. `graph:inherit` turns these into carried influence edges.
 */

const SPARQL = "https://query.wikidata.org/sparql";
const USER_AGENT = `Lineage/0.1 (${process.env.MUSICBRAINZ_CONTACT ?? "lineage-dev@example.com"})`;
const BATCH_SIZE = 100;

type Binding = { member?: { value?: string }; band?: { value?: string } };

function flagValue(name: string): string | undefined {
  const flag = process.argv.find((value) => value.startsWith(`--${name}=`));
  return flag ? flag.slice(name.length + 3) : undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sparql(query: string): Promise<Binding[]> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(SPARQL, {
      method: "POST",
      headers: {
        "User-Agent": USER_AGENT,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/sparql-results+json",
      },
      body: new URLSearchParams({ query }).toString(),
      signal: AbortSignal.timeout(60_000),
    });
    if (response.ok) {
      const body = (await response.json()) as {
        results?: { bindings?: Binding[] };
      };
      return body.results?.bindings ?? [];
    }
    if (![429, 500, 502, 503, 504].includes(response.status)) {
      throw new Error(`SPARQL failed (${response.status})`);
    }
    await sleep(1500 * 2 ** attempt);
  }
  throw new Error("SPARQL failed after retries");
}

function qidFromUri(uri: string | undefined): string | null {
  if (!uri) return null;
  const match = uri.match(/\/entity\/(Q\d+)$/);
  return match ? match[1] : null;
}

async function main() {
  const limitRaw = Number(flagValue("limit") ?? "0");
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.floor(limitRaw) : 0;
  const db = getDb();

  const [artistRows, externalRows] = await Promise.all([
    db.select().from(artists).where(eq(artists.status, "published")),
    db
      .select({
        artistId: artistExternalIds.artistId,
        provider: artistExternalIds.provider,
        externalId: artistExternalIds.externalId,
      })
      .from(artistExternalIds)
      .where(eq(artistExternalIds.provider, "wikidata")),
  ]);

  const qidByArtist = new Map(externalRows.map((row) => [row.artistId, row.externalId]));
  const artistByQid = new Map(externalRows.map((row) => [row.externalId, row.artistId]));
  const byId = new Map(artistRows.map((artist) => [artist.id, artist]));

  const qids = [...new Set(qidByArtist.values())];
  const picked = limit ? qids.slice(0, limit) : qids;

  const pairs = new Map<string, { bandId: string; memberId: string; sourceUrl: string }>();
  const addPair = (memberQid: string | null, bandQid: string | null) => {
    if (!memberQid || !bandQid || memberQid === bandQid) return;
    const memberId = artistByQid.get(memberQid);
    const bandId = artistByQid.get(bandQid);
    if (!memberId || !bandId || memberId === bandId) return;
    if (!byId.has(memberId) || !byId.has(bandId)) return;
    pairs.set(`${bandId}::${memberId}`, {
      bandId,
      memberId,
      sourceUrl: `https://www.wikidata.org/wiki/${bandQid}`,
    });
  };

  console.log(`Reading memberships for ${picked.length} artists with Wikidata ids…`);
  for (const batch of chunk(picked, BATCH_SIZE)) {
    const values = batch.map((qid) => `wd:${qid}`).join(" ");
    const asMember = await sparql(`
SELECT ?member ?band WHERE {
  VALUES ?member { ${values} }
  ?member wdt:P463 ?band .
}`);
    for (const binding of asMember) {
      addPair(qidFromUri(binding.member?.value), qidFromUri(binding.band?.value));
    }

    const asBand = await sparql(`
SELECT ?band ?member WHERE {
  VALUES ?band { ${values} }
  ?band wdt:P527 ?member .
}`);
    for (const binding of asBand) {
      addPair(qidFromUri(binding.member?.value), qidFromUri(binding.band?.value));
    }
    await sleep(300);
  }

  const rows = [...pairs.values()];
  let inserted = 0;
  for (const batch of chunk(rows, 500)) {
    const result = await db
      .insert(bandMembers)
      .values(
        batch.map((row) => ({
          bandId: row.bandId,
          memberId: row.memberId,
          sourceUrl: row.sourceUrl,
        })),
      )
      .onConflictDoNothing()
      .returning({ bandId: bandMembers.bandId });
    inserted += result.length;
  }

  const bands = new Set(rows.map((row) => row.bandId));
  const members = new Set(rows.map((row) => row.memberId));
  console.log(
    `Memberships: ${rows.length} pairs across ${bands.size} bands and ${members.size} members ` +
      `(${inserted} new).`,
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
