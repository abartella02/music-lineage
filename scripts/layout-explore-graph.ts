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
 * Influential artists get much bigger cards, so a hub has real perimeter for its
 * ancestors/descendants to ring around it. Steps:
 * 1. Louvain groups the published graph into scenes/communities.
 * 2. Each scene gets a force layout where node radius scales with influence and
 *    link distance is the sum of the two card radii, so neighbours sit just
 *    outside a hub's perimeter. A rectangle separation pass removes overlaps.
 * 3. Scene boxes are arranged with dark space between constellations.
 *
 * Output: src/data/explore-graph-layout.json  (npm run graph:layout)
 */

const OUTPUT = join(process.cwd(), "src", "data", "explore-graph-layout.json");

// Keep in sync with the base card size in ExploreMap.
const BASE_W = 190;
const BASE_H = 58;
const CARD_GAP = 20;
const COMMUNITY_GAP = 420;

const LOCAL_TICKS = 220;
const ARRANGE_TICKS = 260;
const RESOLUTION = 2.2;
const SEPARATION_PASSES = 60;

type LayNode = SimulationNodeDatum & {
  id: string;
  name: string;
  degree: number;
  fame: number;
  scale: number;
  w: number;
  h: number;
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

/** Influence -> card size. Hubs grow ~sqrt(degree) so they gain perimeter. */
function scaleFor(degree: number): number {
  return Math.min(3.2, Math.max(0.66, 0.66 + Math.sqrt(degree) * 0.17));
}

function halfDiagonal(node: LayNode): number {
  return Math.hypot(node.w, node.h) / 2;
}

/** Push overlapping cards apart, moving small cards more than hubs. */
function separateCards(nodes: LayNode[]): void {
  const cell = 760;
  for (let pass = 0; pass < SEPARATION_PASSES; pass += 1) {
    const grid = new Map<string, LayNode[]>();
    for (const node of nodes) {
      const key = `${Math.floor((node.x ?? 0) / cell)},${Math.floor((node.y ?? 0) / cell)}`;
      const bucket = grid.get(key);
      if (bucket) bucket.push(node);
      else grid.set(key, [node]);
    }
    let moved = 0;
    for (const node of nodes) {
      const gx = Math.floor((node.x ?? 0) / cell);
      const gy = Math.floor((node.y ?? 0) / cell);
      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oy = -1; oy <= 1; oy += 1) {
          const bucket = grid.get(`${gx + ox},${gy + oy}`);
          if (!bucket) continue;
          for (const other of bucket) {
            if (other === node) continue;
            const dx = (other.x ?? 0) - (node.x ?? 0);
            const dy = (other.y ?? 0) - (node.y ?? 0);
            const needX = (node.w + other.w) / 2 + CARD_GAP;
            const needY = (node.h + other.h) / 2 + CARD_GAP;
            const overlapX = needX - Math.abs(dx);
            const overlapY = needY - Math.abs(dy);
            if (overlapX <= 0 || overlapY <= 0) continue;
            const wNode = 1 / node.scale;
            const wOther = 1 / other.scale;
            const total = wNode + wOther;
            if (overlapX < overlapY) {
              const push = overlapX * Math.sign(dx || 1);
              node.x = (node.x ?? 0) - push * (wNode / total);
              other.x = (other.x ?? 0) + push * (wOther / total);
            } else {
              const push = overlapY * Math.sign(dy || 1);
              node.y = (node.y ?? 0) - push * (wNode / total);
              other.y = (other.y ?? 0) + push * (wOther / total);
            }
            moved += 1;
          }
        }
      }
    }
    if (moved === 0) break;
  }
}

function layoutCommunity(
  members: LayNode[],
  internalEdges: Array<{ from: string; to: string }>,
): { width: number; height: number } {
  const count = members.length;
  if (count === 1) {
    members[0].x = 0;
    members[0].y = 0;
    return { width: members[0].w + CARD_GAP * 2, height: members[0].h + CARD_GAP * 2 };
  }

  const byId = new Map(members.map((node) => [node.id, node]));
  const golden = Math.PI * (3 - Math.sqrt(5));
  const seedRadius = 34 * Math.sqrt(count) + 80;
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
        .distance((link) => {
          const source = link.source as LayNode;
          const target = link.target as LayNode;
          return halfDiagonal(source) + halfDiagonal(target) + 30;
        })
        .strength((link) => {
          const source = link.source as LayNode;
          const target = link.target as LayNode;
          return Math.min(1, 3 / Math.max(1, Math.min(source.degree, target.degree)));
        }),
    )
    .force(
      "charge",
      forceManyBody<LayNode>()
        .strength((node) => -2.4 * (node as LayNode).scale)
        .distanceMax(1600),
    )
    .force(
      "collide",
      forceCollide<LayNode>((node) => halfDiagonal(node) + 16)
        .iterations(2)
        .strength(1),
    )
    .alphaDecay(1 - Math.pow(0.001, 1 / LOCAL_TICKS))
    .stop();
  simulation.tick(LOCAL_TICKS);

  separateCards(members);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of members) {
    minX = Math.min(minX, (node.x ?? 0) - node.w / 2);
    maxX = Math.max(maxX, (node.x ?? 0) + node.w / 2);
    minY = Math.min(minY, (node.y ?? 0) - node.h / 2);
    maxY = Math.max(maxY, (node.y ?? 0) + node.h / 2);
  }
  return {
    width: maxX - minX + CARD_GAP * 2,
    height: maxY - minY + CARD_GAP * 2,
  };
}

function separateBoxes(communities: Community[]): void {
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
    const d = degree.get(artist.id) ?? 0;
    const scale = scaleFor(d);
    const node: LayNode = {
      id: artist.id,
      name: artist.name,
      degree: d,
      fame: artist.fame ?? 0,
      scale,
      w: BASE_W * scale,
      h: BASE_H * scale,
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
    const radius = 1100 * Math.sqrt(index + 1);
    return Object.assign(community, {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    });
  });
  const arrangeLinks = [...crossWeights.entries()].map(([key, weight]) => {
    const [a, b] = key.split("|").map(Number);
    return { source: byKey.get(a)!, target: byKey.get(b)!, weight };
  });
  const maxWeight = Math.max(1, ...crossWeights.values());
  const arrangeSim = forceSimulation(arrangeNodes)
    .force(
      "link",
      forceLink(arrangeLinks)
        .distance((link: any) => {
          const a = link.source as Community;
          const b = link.target as Community;
          return a.radius + b.radius + 300;
        })
        .strength((link: any) => Math.min(0.5, 0.08 + (link.weight / maxWeight) * 0.4)),
    )
    .force("charge", forceManyBody().strength(-300).distanceMax(11000))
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
    minX = Math.min(minX, node.x! - node.w / 2);
    maxX = Math.max(maxX, node.x! + node.w / 2);
    minY = Math.min(minY, node.y! - node.h / 2);
    maxY = Math.max(maxY, node.y! + node.h / 2);
  }

  const payload = {
    version: 3,
    generator: "scripts/layout-explore-graph.ts",
    bounds: { minX, minY, maxX, maxY },
    nodes: allNodes.map((node) => ({
      id: node.id,
      x: node.x!,
      y: node.y!,
      scale: Number(node.scale.toFixed(3)),
    })),
  };
  writeFileSync(OUTPUT, JSON.stringify(payload));
  const biggest = [...allNodes].sort((a, b) => b.degree - a.degree).slice(0, 6);
  console.log(
    `communities=${communities.length}; biggest cards: ${biggest
      .map((n) => `${n.name}(${n.degree},x${n.scale.toFixed(2)})`)
      .join(", ")}`,
  );
  console.log(`bounds ${maxX - minX}x${maxY - minY}`);
  console.log(`wrote ${OUTPUT} (${(JSON.stringify(payload).length / 1024).toFixed(0)} KB)`);
  await closeDb();
}

void main();
