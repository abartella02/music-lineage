import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import Graph from "graphology";
import louvain from "graphology-communities-louvain";
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import { closeDb } from "../src/db/index";
import { queryGraph } from "../src/db/queries";

/**
 * Precompute a deterministic, constellation-style layout for the Explore map.
 *
 * 1. Louvain groups the published graph into scenes/communities.
 * 2. Each community gets its own small force layout, snapped to non-overlapping
 *    card slots so its stars stay readable.
 * 3. Community boxes are arranged with a force layout + separation pass, leaving
 *    dark space between constellations.
 *
 * Output: src/data/explore-graph-layout.json  (npm run graph:layout)
 */

const OUTPUT = join(process.cwd(), "src", "data", "explore-graph-layout.json");

// Keep in sync with the card size in ExploreMap.
const CARD_W = 190;
const CARD_H = 58;
const GAP_X = 54;
const GAP_Y = 30;
const CELL_W = CARD_W + GAP_X;
const CELL_H = CARD_H + GAP_Y;
const COMMUNITY_GAP = 360;

const LOCAL_TICKS = 140;
const ARRANGE_TICKS = 260;
const RESOLUTION = 2.2;

type LayNode = SimulationNodeDatum & {
  id: string;
  name: string;
  degree: number;
  fame: number;
};

type LayLink = SimulationLinkDatum<LayNode>;

type Community = {
  key: number;
  nodes: LayNode[];
  width: number;
  height: number;
  cx: number;
  cy: number;
  radius: number;
  x?: number;
  y?: number;
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashUnit(value: string, salt: number): number {
  let hash = 2166136261 ^ salt;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 1274126177);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967295;
}

/** Snap force positions to the nearest free card slot, centred on the origin. */
function assignSlots(nodes: LayNode[], cols: number, rows: number): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.x ?? 0);
    maxX = Math.max(maxX, node.x ?? 0);
    minY = Math.min(minY, node.y ?? 0);
    maxY = Math.max(maxY, node.y ?? 0);
  }
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const order = [...nodes].sort(
    (a, b) =>
      b.degree - a.degree ||
      b.fame - a.fame ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
  const occupied = new Uint8Array(cols * rows);
  const maxRing = Math.max(cols, rows);
  for (const node of order) {
    const fx = ((node.x! - minX) / spanX) * (cols - 1);
    const fy = ((node.y! - minY) / spanY) * (rows - 1);
    let bestSlot = -1;
    let bestDist = Infinity;
    const baseX = Math.round(fx);
    const baseY = Math.round(fy);
    for (let ring = 0; ring <= maxRing; ring += 1) {
      if (ring > 0 && (ring - 1) * Math.min(CELL_W, CELL_H) > bestDist) break;
      for (let ox = -ring; ox <= ring; ox += 1) {
        for (let oy = -ring; oy <= ring; oy += 1) {
          if (ring > 0 && Math.max(Math.abs(ox), Math.abs(oy)) !== ring) continue;
          const gx = baseX + ox;
          const gy = baseY + oy;
          if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;
          const slot = gy * cols + gx;
          if (occupied[slot]) continue;
          const dx = (gx - fx) * CELL_W;
          const dy = (gy - fy) * CELL_H;
          const dist = dx * dx + dy * dy;
          if (dist < bestDist) {
            bestDist = dist;
            bestSlot = slot;
          }
        }
      }
    }
    if (bestSlot < 0) throw new Error(`grid ran out of slots for ${node.id}`);
    occupied[bestSlot] = 1;
    const gx = bestSlot % cols;
    const gy = Math.floor(bestSlot / cols);
    const jitterX = (hashUnit(node.id, 17) - 0.5) * (GAP_X - 8);
    const jitterY = (hashUnit(node.id, 91) - 0.5) * (GAP_Y - 8);
    node.x = Math.round((gx - (cols - 1) / 2) * CELL_W + jitterX);
    node.y = Math.round((gy - (rows - 1) / 2) * CELL_H + jitterY);
  }
}

function layoutCommunity(
  members: LayNode[],
  internalEdges: Array<{ from: string; to: string }>,
): { width: number; height: number } {
  const count = members.length;
  const cols = Math.max(1, Math.round(Math.sqrt((count * CELL_H) / CELL_W)));
  const rows = Math.max(1, Math.ceil(count / cols));
  if (count === 1) {
    members[0].x = 0;
    members[0].y = 0;
    return { width: CELL_W, height: CELL_H };
  }

  const byId = new Map(members.map((node) => [node.id, node]));
  const golden = Math.PI * (3 - Math.sqrt(5));
  const seedRadius = 24 * Math.sqrt(count) + 40;
  members.forEach((node, index) => {
    const radius = seedRadius * Math.sqrt((index + 0.5) / count);
    const angle = index * golden;
    node.x = Math.cos(angle) * radius;
    node.y = Math.sin(angle) * radius;
  });
  const links: LayLink[] = internalEdges
    .map((edge) => ({ source: byId.get(edge.from)!, target: byId.get(edge.to)! }))
    .filter((link) => link.source && link.target);

  const simulation = forceSimulation<LayNode>(members)
    .force(
      "link",
      forceLink<LayNode, LayLink>(links)
        .id((node) => node.id)
        .distance(46)
        .strength((link) => {
          const source = link.source as LayNode;
          const target = link.target as LayNode;
          return Math.min(1, 3 / Math.max(1, Math.min(source.degree, target.degree)));
        }),
    )
    .force("charge", forceManyBody<LayNode>().strength(-1.4).distanceMax(700))
    .force("collide", forceCollide<LayNode>(28).iterations(1))
    .alphaDecay(1 - Math.pow(0.001, 1 / LOCAL_TICKS))
    .stop();
  simulation.tick(LOCAL_TICKS);

  assignSlots(members, cols, rows);
  return { width: cols * CELL_W, height: rows * CELL_H };
}

function separateBoxes(communities: Community[]): void {
  const minX = CELL_W + COMMUNITY_GAP;
  const minY = CELL_H + COMMUNITY_GAP;
  for (let pass = 0; pass < 60; pass += 1) {
    let moved = 0;
    for (let i = 0; i < communities.length; i += 1) {
      for (let j = i + 1; j < communities.length; j += 1) {
        const a = communities[i];
        const b = communities[j];
        const dx = b.cx - a.cx;
        const dy = b.cy - a.cy;
        const needX = (a.width + b.width) / 2 + COMMUNITY_GAP;
        const needY = (a.height + b.height) / 2 + COMMUNITY_GAP;
        const overlapX = needX - Math.abs(dx);
        const overlapY = needY - Math.abs(dy);
        if (overlapX <= 0 || overlapY <= 0) continue;
        if (overlapX < overlapY) {
          const push = (overlapX / 2) * Math.sign(dx || 1);
          a.cx -= push;
          b.cx += push;
        } else {
          const push = (overlapY / 2) * Math.sign(dy || 1);
          a.cy -= push;
          b.cy += push;
        }
        moved += 1;
      }
    }
    if (moved === 0) break;
  }
}

async function main() {
  const graph = await queryGraph();
  const artistIds = new Set(graph.artists.map((artist) => artist.id));
  const edges = graph.influences.filter(
    (edge) =>
      edge.from !== edge.to && artistIds.has(edge.from) && artistIds.has(edge.to),
  );

  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  }

  const g = new Graph({ type: "undirected" });
  for (const artist of graph.artists) {
    g.addNode(artist.id, {
      name: artist.name,
      fame: artist.fame ?? 0,
      degree: degree.get(artist.id) ?? 0,
    });
  }
  for (const edge of edges) g.mergeEdge(edge.from, edge.to);

  const partition = louvain(g, {
    resolution: RESOLUTION,
    rng: mulberry32(20261215),
    getEdgeWeight: null,
  });

  const groups = new Map<number, LayNode[]>();
  for (const artist of graph.artists) {
    const key = partition[artist.id] ?? 0;
    const node: LayNode = {
      id: artist.id,
      name: artist.name,
      degree: degree.get(artist.id) ?? 0,
      fame: artist.fame ?? 0,
      x: 0,
      y: 0,
    };
    const bucket = groups.get(key);
    if (bucket) bucket.push(node);
    else groups.set(key, [node]);
  }

  const communities: Community[] = [];
  const communityOf = new Map<string, number>();
  const sortedKeys = [...groups.keys()].sort((a, b) => {
    const sizeDiff = (groups.get(b)?.length ?? 0) - (groups.get(a)?.length ?? 0);
    return sizeDiff || a - b;
  });
  for (const key of sortedKeys) {
    const members = groups.get(key)!;
    members.sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id));
    for (const member of members) communityOf.set(member.id, key);
    const internalEdges = edges.filter(
      (edge) => communityOf.get(edge.from) === key && communityOf.get(edge.to) === key,
    );
    const { width, height } = layoutCommunity(members, internalEdges);
    communities.push({
      key,
      nodes: members,
      width,
      height,
      cx: 0,
      cy: 0,
      radius: Math.hypot(width, height) / 2 + COMMUNITY_GAP / 2,
    });
  }

  // Arrange community boxes: cross-scene links pull related constellations
  // together, collision keeps dark space between them.
  const crossWeights = new Map<string, number>();
  for (const edge of edges) {
    const a = communityOf.get(edge.from)!;
    const b = communityOf.get(edge.to)!;
    if (a === b) continue;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    crossWeights.set(key, (crossWeights.get(key) ?? 0) + 1);
  }
  const byKey = new Map(communities.map((community) => [community.key, community]));
  const arrangeNodes = communities.map((community, index) => {
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    const radius = 900 * Math.sqrt(index + 1);
    return Object.assign(community, {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    });
  });
  const arrangeLinks = [...crossWeights.entries()].map(([key, weight]) => {
    const [a, b] = key.split("|").map(Number);
    return {
      source: byKey.get(a)!,
      target: byKey.get(b)!,
      weight,
    };
  });
  const maxWeight = Math.max(1, ...crossWeights.values());
  const arrangeSim = forceSimulation(arrangeNodes)
    .force(
      "link",
      forceLink(arrangeLinks)
        .distance((link: any) => {
          const a = link.source as Community;
          const b = link.target as Community;
          return a.radius + b.radius + 260;
        })
        .strength((link: any) => Math.min(0.5, 0.08 + (link.weight / maxWeight) * 0.4)),
    )
    .force("charge", forceManyBody().strength(-260).distanceMax(9000))
    .force(
      "collide",
      forceCollide((node: any) => (node as Community).radius)
        .iterations(3)
        .strength(1),
    )
    .alphaDecay(1 - Math.pow(0.001, 1 / ARRANGE_TICKS))
    .stop();
  arrangeSim.tick(ARRANGE_TICKS);
  for (const community of communities) {
    community.cx = community.x ?? 0;
    community.cy = community.y ?? 0;
  }
  separateBoxes(communities);

  const allNodes: LayNode[] = [];
  for (const community of communities) {
    for (const node of community.nodes) {
      node.x = Math.round((node.x ?? 0) + community.cx);
      node.y = Math.round((node.y ?? 0) + community.cy);
      allNodes.push(node);
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of allNodes) {
    minX = Math.min(minX, node.x!);
    maxX = Math.max(maxX, node.x!);
    minY = Math.min(minY, node.y!);
    maxY = Math.max(maxY, node.y!);
  }

  let internalTotal = 0;
  let internalCount = 0;
  let crossTotal = 0;
  let crossCount = 0;
  const pos = new Map(allNodes.map((node) => [node.id, node]));
  for (const edge of edges) {
    const a = pos.get(edge.from)!;
    const b = pos.get(edge.to)!;
    const length = Math.hypot(a.x! - b.x!, a.y! - b.y!);
    if (communityOf.get(edge.from) === communityOf.get(edge.to)) {
      internalTotal += length;
      internalCount += 1;
    } else {
      crossTotal += length;
      crossCount += 1;
    }
  }

  const payload = {
    version: 2,
    generator: "scripts/layout-explore-graph.ts",
    bounds: { minX, minY, maxX, maxY },
    nodes: allNodes.map((node) => ({ id: node.id, x: node.x!, y: node.y! })),
  };
  writeFileSync(OUTPUT, JSON.stringify(payload));
  console.log(
    `communities=${communities.length} largest=${communities
      .slice(0, 5)
      .map((c) => c.nodes.length)
      .join(",")}`,
  );
  console.log(
    `bounds ${maxX - minX}x${maxY - minY}; internal avg edge=${(
      internalTotal / Math.max(1, internalCount)
    ).toFixed(0)}; cross avg edge=${(crossTotal / Math.max(1, crossCount)).toFixed(0)}`,
  );
  console.log(`wrote ${OUTPUT} (${(JSON.stringify(payload).length / 1024).toFixed(0)} KB)`);
  await closeDb();
}

void main();
