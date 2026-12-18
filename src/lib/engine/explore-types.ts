import type { PracticeBucket } from "./types";

/** How many ancestors and descendants the map asks for per side. */
export const EXPLORE_SIDE_LIMIT = 40;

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
  | { status: "found"; id: string; name: string }
  | { status: "unknown"; suggestions: { id: string; name: string }[] };
