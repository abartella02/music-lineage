import type { PracticeBucket } from "./types";

/**
 * Client-safe shapes for the explorer. They live in the pure engine module so a
 * client component can import the types without touching the server module.
 */

export type ExploreCard = {
  id: string;
  name: string;
  era: string;
  origin: string;
  genres: string[];
  obscurity: number;
  bucket: PracticeBucket;
  bucketLabel: string;
  fame: number;
  degree: number;
  imageUrl?: string;
  imagePage?: string;
};

export type ExploreBranch = {
  card: ExploreCard;
  /** `influencedBy` means the neighbour shaped the focused artist. */
  relation: "influencedBy" | "influenced";
};

/** A bounded map neighbourhood: the focus plus a paged ring of neighbours. */
export type ExploreNeighborhood = {
  focus: ExploreCard;
  ancestors: ExploreBranch[];
  descendants: ExploreBranch[];
  ancestorTotal: number;
  descendantTotal: number;
  missingArtistId?: string;
};

export type ExploreView = {
  focus: ExploreCard;
  branches: ExploreBranch[];
  /** Neighbours that exist, before the display cap. */
  branchTotal: number;
  /** Full ancestor/descendant counts, before the display cap. */
  ancestorTotal: number;
  descendantTotal: number;
  /** True when the URL asked for an artist that is not in the published graph. */
  missingArtistId?: string;
};

/** Result of resolving a typed artist name from the explorer search box. */
export type ArtistLookup =
  | { status: "found"; id: string; name: string; x?: number; y?: number }
  | { status: "unknown"; suggestions: { id: string; name: string }[] };

/** World-space rectangle used to page the whole-graph map. */
export type ExploreGraphBounds = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

export type ExploreMapNode = {
  id: string;
  /** Centre of the card, in world coordinates. */
  x: number;
  y: number;
  /** Influence-driven size multiplier (1 = base card). */
  scale: number;
  card: ExploreCard;
};

export type ExploreMapPoint = {
  id: string;
  x: number;
  y: number;
  scale: number;
};

/**
 * One paged slice of the global map. `points` is the coordinate table for all
 * edge endpoints in the slice, and `edges` are pairs of indexes into it
 * (`from` -> `to`). `nodes` only carries full cards for the bounds, and only
 * when the client asked for detail; at overview zoom the points are enough.
 */
export type ExploreMapRegion = {
  nodes: ExploreMapNode[];
  points: ExploreMapPoint[];
  edges: [number, number][];
  totalNodes: number;
  truncated: boolean;
};

export type ExploreMapOverview = {
  bounds: ExploreGraphBounds;
  /** [x, y, scale] for every artist, used for the minimap silhouette. */
  points: [number, number, number][];
};

export type ExploreMapInitial = {
  focus: ExploreMapNode;
  region: ExploreMapRegion;
  overview: ExploreMapOverview;
  totals: { artists: number; edges: number };
};
