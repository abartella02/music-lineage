import "server-only";

import layout from "@/data/explore-graph-layout.json";
import type { ExploreGraphBounds, ExploreMapOverview } from "@/lib/engine/explore-types";

type LayoutNode = { id: string; x: number; y: number; scale?: number };
const layoutNodes = layout.nodes as LayoutNode[];

/**
 * Static spatial index over the precomputed whole-graph layout.
 *
 * `scripts/layout-explore-graph.ts` writes one deterministic world position per
 * published artist. This module turns those positions into a grid so the
 * explorer can page in only the slice of the web it is looking at.
 */

export type LayoutPosition = { x: number; y: number; scale: number };

const GRID_CELL = 900;

const positions = new Map<string, LayoutPosition>();
const grid = new Map<string, string[]>();

let cachedBounds: ExploreGraphBounds | null = null;
let cachedOverview: ExploreMapOverview | null = null;

function cellKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

for (const node of layoutNodes) {
  const position = { x: node.x, y: node.y, scale: node.scale ?? 1 };
  positions.set(node.id, position);
  const cx = Math.floor(node.x / GRID_CELL);
  const cy = Math.floor(node.y / GRID_CELL);
  const key = cellKey(cx, cy);
  const bucket = grid.get(key);
  if (bucket) bucket.push(node.id);
  else grid.set(key, [node.id]);
}

export function getLayoutPosition(id: string): LayoutPosition | undefined {
  return positions.get(id);
}

export function getLayoutBounds(): ExploreGraphBounds {
  if (cachedBounds) return cachedBounds;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const position of positions.values()) {
    minX = Math.min(minX, position.x);
    minY = Math.min(minY, position.y);
    maxX = Math.max(maxX, position.x);
    maxY = Math.max(maxY, position.y);
  }
  cachedBounds = { minX, minY, maxX, maxY };
  return cachedBounds;
}

/** Compact positions for the minimap silhouette; no artist metadata. */
export function getLayoutOverview(): ExploreMapOverview {
  if (cachedOverview) return cachedOverview;
  cachedOverview = {
    bounds: getLayoutBounds(),
    points: layoutNodes.map(
      (node): [number, number, number] => [node.x, node.y, node.scale ?? 1],
    ),
  };
  return cachedOverview;
}

/** Paged query: artist ids whose precomputed position falls inside `bounds`. */
export function getLayoutIdsInBounds(bounds: ExploreGraphBounds): string[] {
  const minCx = Math.floor(bounds.minX / GRID_CELL);
  const maxCx = Math.floor(bounds.maxX / GRID_CELL);
  const minCy = Math.floor(bounds.minY / GRID_CELL);
  const maxCy = Math.floor(bounds.maxY / GRID_CELL);
  const ids: string[] = [];
  for (let cx = minCx; cx <= maxCx; cx += 1) {
    for (let cy = minCy; cy <= maxCy; cy += 1) {
      const bucket = grid.get(cellKey(cx, cy));
      if (!bucket) continue;
      for (const id of bucket) {
        const position = positions.get(id);
        if (
          position &&
          position.x >= bounds.minX &&
          position.x <= bounds.maxX &&
          position.y >= bounds.minY &&
          position.y <= bounds.maxY
        ) {
          ids.push(id);
        }
      }
    }
  }
  return ids;
}

export function getLayoutNodeCount(): number {
  return positions.size;
}
