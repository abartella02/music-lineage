import "server-only";

import { loadGraph, loadGraphIndex } from "./graph";
import {
  getLayoutBounds,
  getLayoutIdsInBounds,
  getLayoutOverview,
  getLayoutPosition,
} from "./explore-layout";
import { PRACTICE_BUCKETS } from "@/lib/engine/graph";
import {
  PRACTICE_BUCKET_IDS,
  PRACTICE_BUCKET_LABELS,
  type Artist,
  type GraphData,
  type PracticeBucket,
} from "@/lib/engine/types";
import type {
  ArtistLookup,
  ExploreBranch,
  ExploreCard,
  ExploreGraphBounds,
  ExploreMapInitial,
  ExploreMapNode,
  ExploreMapPoint,
  ExploreMapRegion,
  ExploreNeighborhood,
  ExploreView,
} from "@/lib/engine/explore-types";

/**
 * Read path for the explorer page. It never ships the whole graph at once:
 * the panning map pages in viewport-sized slices of the global layout, while
 * the focus view keeps its bounded neighbourhood API.
 */

export type { ExploreBranch, ExploreCard, ExploreNeighborhood, ExploreView };

const DEFAULT_FOCUS = "the-beatles";
const MAX_BRANCHES = 30;
const MAX_DETAIL_NODES = 480;
const INITIAL_HALF_WIDTH = 1000;
const INITIAL_HALF_HEIGHT = 650;

type Adjacency = {
  influencedBy: Map<string, string[]>;
  influenced: Map<string, string[]>;
  degree: Map<string, number>;
  /** Published edges with both endpoints in the published graph. */
  edgeList: Array<{ from: string; to: string }>;
  /** Edge indexes incident to each artist. */
  incident: Map<string, number[]>;
};

let cached: { data: GraphData; adjacency: Adjacency } | null = null;

function buildAdjacency(data: GraphData): Adjacency {
  const influencedBy = new Map<string, string[]>();
  const influenced = new Map<string, string[]>();
  const degree = new Map<string, number>();
  const edgeList: Adjacency["edgeList"] = [];
  const incident = new Map<string, number[]>();
  const published = new Set(data.artists.map((artist) => artist.id));

  const addTo = (map: Map<string, string[]>, key: string, value: string) => {
    const list = map.get(key) ?? [];
    if (!list.includes(value)) list.push(value);
    map.set(key, list);
  };
  const addIncident = (id: string, index: number) => {
    const list = incident.get(id);
    if (list) list.push(index);
    else incident.set(id, [index]);
  };

  for (const edge of data.influences) {
    if (edge.from === edge.to) continue;
    if (!published.has(edge.from) || !published.has(edge.to)) continue;
    addTo(influenced, edge.from, edge.to);
    addTo(influencedBy, edge.to, edge.from);
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
    const index = edgeList.length;
    edgeList.push({ from: edge.from, to: edge.to });
    addIncident(edge.from, index);
    addIncident(edge.to, index);
  }

  return { influencedBy, influenced, degree, edgeList, incident };
}

async function getAdjacency(): Promise<{
  data: GraphData;
  index: Awaited<ReturnType<typeof loadGraphIndex>>;
  adjacency: Adjacency;
}> {
  const data = await loadGraph();
  const index = await loadGraphIndex();
  if (!cached || cached.data !== data) {
    cached = { data, adjacency: buildAdjacency(data) };
  }
  return { data, index, adjacency: cached.adjacency };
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

  const ancestorLimit = limits.ancestorLimit ?? 8;
  const descendantLimit = limits.descendantLimit ?? 8;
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
 * One viewport slice of the whole-graph layout. `detail` returns full cards
 * for the nodes in bounds; without it only the coordinate table is sent, so
 * zoomed-out overview requests stay light.
 */
export async function getExploreGraphRegion(
  rawBounds: ExploreGraphBounds,
  detail: boolean,
): Promise<ExploreMapRegion> {
  const layoutBounds = getLayoutBounds();
  const requestedMinX = Math.min(rawBounds.minX, rawBounds.maxX);
  const requestedMaxX = Math.max(rawBounds.minX, rawBounds.maxX);
  const requestedMinY = Math.min(rawBounds.minY, rawBounds.maxY);
  const requestedMaxY = Math.max(rawBounds.minY, rawBounds.maxY);
  const bounds: ExploreGraphBounds = {
    minX: Math.max(layoutBounds.minX - 400, requestedMinX),
    maxX: Math.min(layoutBounds.maxX + 400, requestedMaxX),
    minY: Math.max(layoutBounds.minY - 400, requestedMinY),
    maxY: Math.min(layoutBounds.maxY + 400, requestedMaxY),
  };
  const empty: ExploreMapRegion = {
    nodes: [],
    points: [],
    edges: [],
    totalNodes: 0,
    truncated: false,
  };
  if (
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxY) ||
    bounds.minX > bounds.maxX ||
    bounds.minY > bounds.maxY
  ) {
    return empty;
  }

  const { index, adjacency } = await getAdjacency();
  const ids = getLayoutIdsInBounds(bounds).filter(
    (id) => index.getArtist(id) && getLayoutPosition(id),
  );
  if (ids.length === 0) return empty;

  let selected = ids;
  let truncated = false;
  if (detail && ids.length > MAX_DETAIL_NODES) {
    truncated = true;
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    selected = [...ids]
      .sort((a, b) => {
        const posA = getLayoutPosition(a)!;
        const posB = getLayoutPosition(b)!;
        const distA = (posA.x - centerX) ** 2 + (posA.y - centerY) ** 2;
        const distB = (posB.x - centerX) ** 2 + (posB.y - centerY) ** 2;
        return (
          distA - distB ||
          (index.getArtist(b)?.fame ?? 0) - (index.getArtist(a)?.fame ?? 0) ||
          a.localeCompare(b)
        );
      })
      .slice(0, MAX_DETAIL_NODES);
  }

  const pointIndex = new Map<string, number>();
  const points: ExploreMapPoint[] = [];
  const pointFor = (id: string): number => {
    const existing = pointIndex.get(id);
    if (existing !== undefined) return existing;
    const position = getLayoutPosition(id) ?? { x: 0, y: 0, scale: 1 };
    const indexInRegion = points.length;
    points.push({ id, x: position.x, y: position.y, scale: position.scale });
    pointIndex.set(id, indexInRegion);
    return indexInRegion;
  };

  const nodes: ExploreMapNode[] = [];
  if (detail) {
    for (const id of selected) {
      const artist = index.getArtist(id);
      const position = getLayoutPosition(id);
      if (!artist || !position) continue;
      pointFor(id);
      nodes.push({
        id,
        x: position.x,
        y: position.y,
        scale: position.scale,
        card: toCard(artist, adjacency),
      });
    }
  } else {
    for (const id of ids) pointFor(id);
  }

  const incidentIds = detail ? selected : ids;
  const edgeIndexes = new Set<number>();
  for (const id of incidentIds) {
    for (const edgeIndex of adjacency.incident.get(id) ?? []) {
      edgeIndexes.add(edgeIndex);
    }
  }
  const edges: [number, number][] = [];
  for (const edgeIndex of edgeIndexes) {
    const edge = adjacency.edgeList[edgeIndex];
    if (!edge) continue;
    edges.push([pointFor(edge.from), pointFor(edge.to)]);
  }

  return {
    nodes,
    points,
    edges,
    totalNodes: ids.length,
    truncated,
  };
}

/** Initial SSR slice for /explore: focus card, its local web and minimap. */
export async function getExploreMapInitial(artistId?: string): Promise<ExploreMapInitial> {
  const { data, index, adjacency } = await getAdjacency();
  const requested = artistId ? index.getArtist(artistId) : undefined;
  const fallback =
    index.getArtist(DEFAULT_FOCUS) ??
    data.artists.reduce((best, artist) =>
      (artist.fame ?? 0) > (best.fame ?? 0) ? artist : best,
    );
  const focusArtist = requested ?? fallback;
  const position = getLayoutPosition(focusArtist.id) ?? { x: 0, y: 0, scale: 1 };
  const bounds: ExploreGraphBounds = {
    minX: position.x - INITIAL_HALF_WIDTH,
    maxX: position.x + INITIAL_HALF_WIDTH,
    minY: position.y - INITIAL_HALF_HEIGHT,
    maxY: position.y + INITIAL_HALF_HEIGHT,
  };
  const region = await getExploreGraphRegion(bounds, true);
  const focus: ExploreMapNode = region.nodes.find((node) => node.id === focusArtist.id) ?? {
    id: focusArtist.id,
    x: position.x,
    y: position.y,
    scale: position.scale,
    card: toCard(focusArtist, adjacency),
  };
  return {
    focus,
    region,
    overview: getLayoutOverview(),
    totals: { artists: data.artists.length, edges: adjacency.edgeList.length },
  };
}

/** Locate one artist in the world layout (search jumps and drawer links). */
export async function getExploreArtistPosition(artistId: string): Promise<ExploreMapNode | null> {
  const { index, adjacency } = await getAdjacency();
  const artist = index.getArtist(artistId);
  const position = getLayoutPosition(artistId);
  if (!artist || !position) return null;
  return {
    id: artist.id,
    x: position.x,
    y: position.y,
    scale: position.scale,
    card: toCard(artist, adjacency),
  };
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
  if (artist) {
    const position = getLayoutPosition(artist.id);
    return {
      status: "found",
      id: artist.id,
      name: artist.name,
      ...(position ? { x: position.x, y: position.y } : {}),
    };
  }
  return {
    status: "unknown",
    suggestions: index
      .suggestArtists(cleaned, 4)
      .map((suggestion) => ({ id: suggestion.id, name: suggestion.name })),
  };
}
