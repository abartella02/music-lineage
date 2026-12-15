import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { writeFileSync } from "node:fs";
import { join } from "node:path";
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
 * Precompute a deterministic whole-graph layout for the Explore map.
 *
 * The map renders all ~5,000 published artists as one pan-through web, so node
 * positions cannot be generated per focus. A force simulation groups connected
 * scenes into a single cloud; positions are then snapped to the nearest free
 * card-sized slot (plus a small deterministic jitter) so cards never overlap,
 * while keeping the force clusters intact.
 *
 *   npm run graph:layout
 */

const OUTPUT = join(process.cwd(), "src", "data", "explore-graph-layout.json");

// Keep in sync with the card size in ExploreMap.
const CARD_W = 190;
const CARD_H = 58;
const GAP_X = 18;
const GAP_Y = 14;
const CELL_W = CARD_W + GAP_X;
const CELL_H = CARD_H + GAP_Y;

const TICKS = 400;
const CHARGE = -2;
const LINK_DISTANCE = 35;
const LINK_STRENGTH = 4;
const COLLIDE_RADIUS = 44;

// More slots than artists keeps a little air in dense clusters; collisions are
// impossible because every artist gets its own cell.
const GRID_COLS = 56;
const GRID_ROWS = 144;

type LayNode = SimulationNodeDatum & {
  id: string;
  name: string;
  degree: number;
  fame: number;
};

type LayLink = SimulationLinkDatum<LayNode>;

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

function assignGridSlots(nodes: LayNode[]): void {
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

  // Hubs claim their ideal slots first; everyone else fills the nearby gaps.
  const order = [...nodes].sort(
    (a, b) =>
      b.degree - a.degree ||
      b.fame - a.fame ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
  const occupied = new Uint8Array(GRID_COLS * GRID_ROWS);
  const maxRing = Math.max(GRID_COLS, GRID_ROWS);

  for (const node of order) {
    const fx = ((node.x! - minX) / spanX) * (GRID_COLS - 1);
    const fy = ((node.y! - minY) / spanY) * (GRID_ROWS - 1);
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
          if (gx < 0 || gy < 0 || gx >= GRID_COLS || gy >= GRID_ROWS) continue;
          const slot = gy * GRID_COLS + gx;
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
    const gx = bestSlot % GRID_COLS;
    const gy = Math.floor(bestSlot / GRID_COLS);
    const jitterX = (hashUnit(node.id, 17) - 0.5) * (GAP_X - 4);
    const jitterY = (hashUnit(node.id, 91) - 0.5) * (GAP_Y - 4);
    node.x = Math.round((gx - (GRID_COLS - 1) / 2) * CELL_W + jitterX);
    node.y = Math.round((gy - (GRID_ROWS - 1) / 2) * CELL_H + jitterY);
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

  // Deterministic phyllotaxis seed: famous artists near the middle so the
  // opening view lands in the busy core of the web.
  const ordered = [...graph.artists].sort(
    (a, b) =>
      (b.fame ?? 0) - (a.fame ?? 0) ||
      (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
  const golden = Math.PI * (3 - Math.sqrt(5));
  const seedRadius = 2300;
  const nodes: LayNode[] = ordered.map((artist, index) => {
    const radius = seedRadius * Math.sqrt((index + 0.5) / ordered.length);
    const angle = index * golden;
    return {
      id: artist.id,
      name: artist.name,
      degree: degree.get(artist.id) ?? 0,
      fame: artist.fame ?? 0,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    };
  });
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const links: LayLink[] = edges
    .map((edge) => ({
      source: nodeById.get(edge.from)!,
      target: nodeById.get(edge.to)!,
    }))
    .filter((link) => link.source && link.target);

  console.log(
    `laying out ${nodes.length} artists and ${links.length} edges (ticks=${TICKS})...`,
  );
  const started = Date.now();
  const simulation = forceSimulation<LayNode>(nodes)
    .force(
      "link",
      forceLink<LayNode, LayLink>(links)
        .id((node) => node.id)
        .distance(LINK_DISTANCE)
        .strength((link) => {
          const source = link.source as LayNode;
          const target = link.target as LayNode;
          return Math.min(
            1,
            LINK_STRENGTH / Math.max(1, Math.min(source.degree, target.degree)),
          );
        }),
    )
    .force(
      "charge",
      forceManyBody<LayNode>().strength(CHARGE).theta(0.9).distanceMax(1800),
    )
    .force("collide", forceCollide<LayNode>(COLLIDE_RADIUS).iterations(1))
    .alphaDecay(1 - Math.pow(0.001, 1 / TICKS))
    .stop();
  simulation.tick(TICKS);

  assignGridSlots(nodes);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.x!);
    maxX = Math.max(maxX, node.x!);
    minY = Math.min(minY, node.y!);
    maxY = Math.max(maxY, node.y!);
  }

  const avgLink =
    links.reduce((total, link) => {
      const source = link.source as LayNode;
      const target = link.target as LayNode;
      return total + Math.hypot(source.x! - target.x!, source.y! - target.y!);
    }, 0) / Math.max(1, links.length);

  const payload = {
    version: 1,
    generator: "scripts/layout-explore-graph.ts",
    bounds: { minX, minY, maxX, maxY },
    nodes: nodes.map((node) => ({
      id: node.id,
      x: node.x!,
      y: node.y!,
    })),
  };
  writeFileSync(OUTPUT, JSON.stringify(payload));
  console.log(
    `done in ${((Date.now() - started) / 1000).toFixed(1)}s; bounds ${
      maxX - minX
    }x${maxY - minY}; avg edge length=${avgLink.toFixed(0)}`,
  );
  console.log(`wrote ${OUTPUT} (${(JSON.stringify(payload).length / 1024).toFixed(0)} KB)`);
  await closeDb();
}

void main();
