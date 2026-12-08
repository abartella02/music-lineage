import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/index";
import {
  artists,
  bandMembers,
  influenceSources,
  influences,
  sources,
} from "../src/db/schema";
import { chunk } from "./lib/util";

/**
 * Carries a band member's own influences over to their band.
 *
 * An artist who shaped Freddie Mercury most likely shaped Queen too, even though
 * nothing states "X influenced Queen". For every (band, member) pair this copies
 * the member's *incoming* influence edges onto the band as `inferred` drafts:
 *
 *   X -> member   becomes   X -> band
 *
 * Only this direction is inferred. A member's influence on someone else says
 * nothing about the band, and influences that came from inside the same band are
 * skipped, as are pairs the band already connects to either way.
 *
 * Each new edge inherits the evidence rows of the member edge and adds a
 * Wikidata membership citation, so it is never uncited.
 *
 * Usage:
 *   npm run graph:inherit -- [--dry-run] [--max-per-band=30]
 */

type Row = typeof artists.$inferSelect;
type Edge = typeof influences.$inferSelect;
type Membership = typeof bandMembers.$inferSelect;

function flagValue(name: string): string | undefined {
  const flag = process.argv.find((value) => value.startsWith(`--${name}=`));
  return flag ? flag.slice(name.length + 3) : undefined;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const maxRaw = Number(flagValue("max-per-band") ?? "30");
  const maxPerBand = Number.isFinite(maxRaw) && maxRaw > 0 ? Math.floor(maxRaw) : 30;
  const db = getDb();

  const [artistRows, edgeRows, membershipRows] = await Promise.all([
    db.select().from(artists),
    db.select().from(influences),
    db.select().from(bandMembers),
  ]);

  const byId = new Map(artistRows.map((artist) => [artist.id, artist]));
  const edgeByKey = new Map(edgeRows.map((edge) => [`${edge.fromArtistId}::${edge.toArtistId}`, edge]));

  // Incoming edges per artist, so a member's influences are cheap to look up.
  const incoming = new Map<string, Edge[]>();
  for (const edge of edgeRows) {
    const list = incoming.get(edge.toArtistId) ?? [];
    list.push(edge);
    incoming.set(edge.toArtistId, list);
  }

  const membersByBand = new Map<string, Membership[]>();
  const bandIdsByArtist = new Map<string, Set<string>>();
  for (const row of membershipRows) {
    if (!byId.has(row.bandId) || !byId.has(row.memberId)) continue;
    const list = membersByBand.get(row.bandId) ?? [];
    list.push(row);
    membersByBand.set(row.bandId, list);
    const bands = bandIdsByArtist.get(row.memberId) ?? new Set<string>();
    bands.add(row.bandId);
    bandIdsByArtist.set(row.memberId, bands);
  }

  const connected = (a: string, b: string): boolean =>
    edgeByKey.has(`${a}::${b}`) || edgeByKey.has(`${b}::${a}`);

  type Candidate = {
    from: string;
    band: string;
    member: string;
    memberEdge: Edge;
    membershipUrl: string;
  };

  let skippedExisting = 0;
  let skippedInternal = 0;
  let skippedViaBand = 0;
  let candidates = 0;
  const samples: string[] = [];
  const created: Candidate[] = [];

  for (const [bandId, memberships] of membersByBand) {
    if (!byId.has(bandId)) continue;
    const band = byId.get(bandId) as Row;
    if (band.status !== "published") continue;
    const memberIds = new Set(memberships.map((row) => row.memberId));
    const bandCandidates: Candidate[] = [];

    for (const membership of memberships) {
      const member = byId.get(membership.memberId);
      if (!member || member.status !== "published") continue;
      for (const edge of incoming.get(member.id) ?? []) {
        const from = edge.fromArtistId;
        if (from === bandId || from === member.id) continue;
        // A bandmate influencing a member is internal chemistry, not an outside
        // influence the member brought in.
        if (memberIds.has(from)) {
          skippedInternal += 1;
          continue;
        }
        if (!byId.has(from) || byId.get(from)?.status !== "published") continue;
        if (connected(from, bandId)) {
          skippedExisting += 1;
          continue;
        }
        // If the influencer's own band already reaches this band, the influence
        // travelled with the band, not with the solo career. Lennon -> Queen is
        // redundant when the Beatles already connect to Queen.
        const fromBands = bandIdsByArtist.get(from);
        if (
          fromBands &&
          [...fromBands].some((otherBand) => otherBand !== bandId && connected(otherBand, bandId))
        ) {
          skippedViaBand += 1;
          continue;
        }
        if (bandCandidates.some((candidate) => candidate.from === from)) continue;
        bandCandidates.push({
          from,
          band: bandId,
          member: member.id,
          memberEdge: edge,
          membershipUrl:
            membership.sourceUrl ?? `https://www.wikidata.org/wiki/${membership.memberId}`,
        });
      }
    }

    bandCandidates.sort(
      (a, b) => (byId.get(b.from)?.fame ?? 0) - (byId.get(a.from)?.fame ?? 0),
    );
    for (const candidate of bandCandidates.slice(0, maxPerBand)) {
      created.push(candidate);
      candidates += 1;
      if (samples.length < 12) {
        samples.push(
          `${byId.get(candidate.from)?.name} → ${band.name} ` +
            `(via ${byId.get(candidate.member)?.name})`,
        );
      }
    }
  }

  if (samples.length) {
    console.log("Sample inherited edges:");
    for (const sample of samples) console.log(`  ${sample}`);
  }

  if (dryRun) {
    console.log(
      `Dry run: ${candidates} edges would be inferred ` +
        `(${skippedExisting} already connected, ${skippedInternal} internal, ` +
        `${skippedViaBand} via their own band).`,
    );
    return;
  }

  let inserted = 0;
  for (const batch of chunk(created, 200)) {
    const values = batch.map((candidate) => ({
      fromArtistId: candidate.from,
      toArtistId: candidate.band,
      note: `Member inheritance: ${byId.get(candidate.member)?.name ?? candidate.member}`,
      confidence: "inferred",
      status: "draft",
    }));
    const newEdges = await db
      .insert(influences)
      .values(values)
      .onConflictDoNothing()
      .returning({ id: influences.id, from: influences.fromArtistId, to: influences.toArtistId });

    for (const edge of newEdges) {
      inserted += 1;
      const candidate = batch.find(
        (item) => item.from === edge.from && item.band === edge.to,
      );
      if (!candidate) continue;
      await attachEvidence(
        edge.id,
        candidate.memberEdge.id,
        candidate.band,
        candidate.member,
        candidate.membershipUrl,
      );
    }
  }

  console.log(
    `Inherited ${inserted} edges (${skippedExisting} already connected, ` +
      `${skippedInternal} internal, ${skippedViaBand} via their own band, ` +
      `capped at ${maxPerBand} per band).`,
  );

  async function attachEvidence(
    edgeId: number,
    memberEdgeId: number,
    bandId: string,
    memberId: string,
    membershipUrl: string,
  ): Promise<void> {
    // Copy the evidence that the member was influenced by this artist.
    const memberSources = await db
      .select({ sourceId: influenceSources.sourceId })
      .from(influenceSources)
      .where(eq(influenceSources.influenceId, memberEdgeId));
    for (const row of memberSources) {
      await db
        .insert(influenceSources)
        .values({ influenceId: edgeId, sourceId: row.sourceId })
        .onConflictDoNothing();
    }

    // Plus the membership statement that justifies carrying it over.
    const band = byId.get(bandId);
    const member = byId.get(memberId);
    const url = membershipUrl;
    const quote = `${member?.name ?? memberId} is a member of ${band?.name ?? bandId}`;
    const existing = await db
      .select({ id: sources.id })
      .from(sources)
      .where(and(eq(sources.url, url), eq(sources.quote, quote)))
      .limit(1);
    let sourceId = existing[0]?.id;
    if (!sourceId) {
      const insertedSource = await db
        .insert(sources)
        .values({
          kind: "wikidata",
          url,
          title: `Wikidata membership: ${band?.name ?? bandId}`,
          quote,
        })
        .returning({ id: sources.id });
      sourceId = insertedSource[0]?.id;
    }
    if (sourceId) {
      await db
        .insert(influenceSources)
        .values({ influenceId: edgeId, sourceId })
        .onConflictDoNothing();
    }
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
