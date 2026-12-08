import "server-only";

import { queryGraph } from "@/db/queries";
import { createGraphIndex, type GraphIndex } from "@/lib/engine/graph";
import type { GraphData } from "@/lib/engine/types";

/**
 * Server-only read path for the graph. The database is the source of truth;
 * this module projects it into the plain `GraphData` shape the engine expects
 * and keeps a short-lived snapshot in memory.
 */

const TTL_MS = process.env.NODE_ENV === "production" ? 60_000 : 1_000;

let cached: { data: GraphData; at: number } | null = null;
let inflight: Promise<GraphData> | null = null;
let cachedIndex: { data: GraphData; index: GraphIndex } | null = null;

export function clearGraphCache(): void {
  cached = null;
  inflight = null;
  cachedIndex = null;
}

export async function loadGraph(): Promise<GraphData> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.data;
  if (inflight) return inflight;

  inflight = queryGraph()
    .then((data) => {
      cached = { data, at: Date.now() };
      return data;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

export async function loadGraphIndex(): Promise<GraphIndex> {
  const data = await loadGraph();
  if (cachedIndex?.data === data) return cachedIndex.index;
  const index = createGraphIndex(data);
  cachedIndex = { data, index };
  return index;
}
