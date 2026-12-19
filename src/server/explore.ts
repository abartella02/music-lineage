import "server-only";

import { loadGraph, loadGraphIndex } from "./graph";
import { PRACTICE_BUCKETS } from "@/lib/engine/graph";
import {
  PRACTICE_BUCKET_IDS,
  PRACTICE_BUCKET_LABELS,
  type Artist,
  type GraphData,
  type PracticeBucket,
} from "@/lib/engine/types";
import {
  EXPLORE_SIDE_LIMIT,
  type ArtistLookup,
  type ExploreBranch,
  type ExploreCard,
  type ExploreNeighborhood,
  type ExploreView,
} from "@/lib/engine/explore-types";

/**
 * Read path for the explorer page. It never ships the whole graph: one focused
 * artist, the branches around it, and nothing else.
 */

export type { ExploreBranch, ExploreCard, ExploreNeighborhood, ExploreView };

const DEFAULT_FOCUS = "the-beatles";
const MAX_BRANCHES = 30;

type Adjacency = {
  influencedBy: Map<string, string[]>;
  influenced: Map<string, string[]>;
  degree: Map<string, number>;
};

let cached: { data: GraphData; adjacency: Adjacency } | null = null;

function buildAdjacency(data: GraphData): Adjacency {
  const influencedBy = new Map<string, string[]>();
  const influenced = new Map<string, string[]>();
  const degree = new Map<string, number>();

  const push = (map: Map<string, string[]>, key: string, value: string) => {
    const list = map.get(key) ?? [];
    if (!list.includes(value)) list.push(value);
    map.set(key, list);
  };

  for (const edge of data.influences) {
    if (edge.from === edge.to) continue;
    push(influenced, edge.from, edge.to);
    push(influencedBy, edge.to, edge.from);
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  }

  return { influencedBy, influenced, degree };
}

function bucketFor(obscurity: number): PracticeBucket {
  for (const id of PRACTICE_BUCKET_IDS) {
    const range = PRACTICE_BUCKETS[id];
    if (obscurity >= range.min && obscurity < range.max) return id;
  }
  return "impossible";
}

function toCard(artist: Artist, adjacency: Adjacency): ExploreCard {
  const obscurity = artist.obscurity ?? 0.5;
  const bucket = bucketFor(obscurity);
  const card: ExploreCard = {
    id: artist.id,
    name: artist.name,
    era: artist.era,
    origin: artist.origin,
    genres: artist.genres.slice(0, 7),
    obscurity,
    bucket,
    bucketLabel: PRACTICE_BUCKET_LABELS[bucket],
    fame: artist.fame ?? 0,
    degree: adjacency.degree.get(artist.id) ?? 0,
  };
  if (artist.imageUrl) card.imageUrl = artist.imageUrl;
  if (artist.imagePage) card.imagePage = artist.imagePage;
  return card;
}

function collectBranches(
  focusId: string,
  index: Awaited<ReturnType<typeof loadGraphIndex>>,
  adjacency: Adjacency,
): ExploreBranch[] {
  const seen = new Set<string>([focusId]);
  const branches: ExploreBranch[] = [];
  const collect = (ids: string[] | undefined, relation: ExploreBranch["relation"]) => {
    for (const id of ids ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const artist = index.getArtist(id);
      if (!artist) continue;
      branches.push({ card: toCard(artist, adjacency), relation });
    }
  };

  collect(adjacency.influencedBy.get(focusId), "influencedBy");
  collect(adjacency.influenced.get(focusId), "influenced");

  branches.sort(
    (a, b) =>
      b.card.fame - a.card.fame ||
      b.card.degree - a.card.degree ||
      a.card.name.localeCompare(b.card.name),
  );
  return branches;
}

/** Every neighbour of one artist, for the explorer's expandable list. */
export async function getExploreBranches(artistId: string): Promise<ExploreBranch[]> {
  const data = await loadGraph();
  const index = await loadGraphIndex();
  if (!cached || cached.data !== data) {
    cached = { data, adjacency: buildAdjacency(data) };
  }
  const focus = index.getArtist(artistId);
  if (!focus) return [];
  return collectBranches(focus.id, index, cached.adjacency);
}

/** Rank an artist's neighbours the same way the old Explore view did. */
function sortNeighborIds(
  ids: string[],
  index: Awaited<ReturnType<typeof loadGraphIndex>>,
  adjacency: Adjacency,
): string[] {
  return [...new Set(ids)].sort((a, b) => {
    const artistA = index.getArtist(a);
    const artistB = index.getArtist(b);
    const fame = (artistB?.fame ?? 0) - (artistA?.fame ?? 0);
    if (fame !== 0) return fame;
    const degree = (adjacency.degree.get(b) ?? 0) - (adjacency.degree.get(a) ?? 0);
    if (degree !== 0) return degree;
    return (artistA?.name ?? a).localeCompare(artistB?.name ?? b);
  });
}

/**
 * One bounded map neighbourhood. Counts cover the full neighbour sets, while
 * only the requested number of cards are built for each side.
 */
export async function getExploreNeighborhood(
  artistId?: string,
  limits: { ancestorLimit?: number; descendantLimit?: number } = {},
): Promise<ExploreNeighborhood> {
  const data = await loadGraph();
  const index = await loadGraphIndex();
  if (!cached || cached.data !== data) {
    cached = { data, adjacency: buildAdjacency(data) };
  }
  const adjacency = cached.adjacency;

  const requested = artistId ? index.getArtist(artistId) : undefined;
  const fallback =
    index.getArtist(DEFAULT_FOCUS) ??
    data.artists.reduce((best, artist) =>
      (artist.fame ?? 0) > (best.fame ?? 0) ? artist : best,
    );
  const focus = requested ?? fallback;

  const seen = new Set<string>([focus.id]);
  const ancestorIds = sortNeighborIds(
    adjacency.influencedBy.get(focus.id) ?? [],
    index,
    adjacency,
  ).filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const descendantIds = sortNeighborIds(
    adjacency.influenced.get(focus.id) ?? [],
    index,
    adjacency,
  ).filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  const ancestorLimit = limits.ancestorLimit ?? EXPLORE_SIDE_LIMIT;
  const descendantLimit = limits.descendantLimit ?? EXPLORE_SIDE_LIMIT;
  const toBranches = (
    ids: string[],
    relation: ExploreBranch["relation"],
    limit: number,
  ): ExploreBranch[] =>
    ids
      .slice(0, limit)
      .map((id) => {
        const artist = index.getArtist(id);
        return artist ? { card: toCard(artist, adjacency), relation } : null;
      })
      .filter((branch): branch is ExploreBranch => branch !== null);

  return {
    focus: toCard(focus, adjacency),
    ancestors: toBranches(ancestorIds, "influencedBy", ancestorLimit),
    descendants: toBranches(descendantIds, "influenced", descendantLimit),
    ancestorTotal: ancestorIds.length,
    descendantTotal: descendantIds.length,
    ...(artistId && !requested ? { missingArtistId: artistId } : {}),
  };
}

export async function getExploreView(artistId?: string): Promise<ExploreView> {
  const data = await loadGraph();
  const index = await loadGraphIndex();
  if (!cached || cached.data !== data) {
    cached = { data, adjacency: buildAdjacency(data) };
  }
  const adjacency = cached.adjacency;

  const requested = artistId ? index.getArtist(artistId) : undefined;
  const fallback =
    index.getArtist(DEFAULT_FOCUS) ??
    data.artists.reduce((best, artist) =>
      (artist.fame ?? 0) > (best.fame ?? 0) ? artist : best,
    );
  const focus = requested ?? fallback;

  const branches = collectBranches(focus.id, index, adjacency);
  const ancestorTotal = branches.reduce(
    (total, branch) => total + (branch.relation === "influencedBy" ? 1 : 0),
    0,
  );
  const descendantTotal = branches.length - ancestorTotal;

  const view: ExploreView = {
    focus: toCard(focus, adjacency),
    branches: branches.slice(0, MAX_BRANCHES),
    branchTotal: branches.length,
    ancestorTotal,
    descendantTotal,
  };
  if (artistId && !requested) view.missingArtistId = artistId;
  return view;
}

/**
 * Resolves a typed artist name for the explorer's search box. An empty query
 * returns the default focus, so submitting the blank field restarts at The
 * Beatles exactly like landing on /explore.
 */
export async function resolveArtistQuery(query: string): Promise<ArtistLookup> {
  const index = await loadGraphIndex();
  const cleaned = query.trim();
  const artist = cleaned
    ? index.resolveArtist(cleaned)
    : (index.getArtist(DEFAULT_FOCUS) ?? index.artists[0]);
  if (artist) return { status: "found", id: artist.id, name: artist.name };
  return {
    status: "unknown",
    suggestions: index
      .suggestArtists(cleaned, 4)
      .map((suggestion) => ({ id: suggestion.id, name: suggestion.name })),
  };
}
