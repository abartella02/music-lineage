import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, "..", "src", "data");

const artists = JSON.parse(readFileSync(join(dataDir, "artists.json"), "utf8"));
const influences = JSON.parse(readFileSync(join(dataDir, "influences.json"), "utf8"));
const puzzles = JSON.parse(readFileSync(join(dataDir, "puzzles.json"), "utf8"));

const errors = [];
const warnings = [];

// --- Artist integrity -------------------------------------------------------
const ids = new Map();
for (const artist of artists) {
  if (ids.has(artist.id)) errors.push(`Duplicate artist id: ${artist.id}`);
  ids.set(artist.id, artist);
  if (!/^[a-z0-9-]+$/.test(artist.id)) errors.push(`Bad id format: ${artist.id}`);
  if (!artist.name) errors.push(`Artist ${artist.id} has no name`);
}

// --- Edge integrity ---------------------------------------------------------
const seen = new Set();
const adjacency = new Map(artists.map((a) => [a.id, new Set()]));
for (const edge of influences) {
  if (!ids.has(edge.from)) errors.push(`Unknown from: ${edge.from}`);
  if (!ids.has(edge.to)) errors.push(`Unknown to: ${edge.to}`);
  if (edge.from === edge.to) errors.push(`Self-loop: ${edge.from}`);
  const key = `${edge.from}::${edge.to}`;
  if (seen.has(key)) errors.push(`Duplicate edge: ${key}`);
  seen.add(key);
  if (adjacency.has(edge.from) && adjacency.has(edge.to)) {
    adjacency.get(edge.from).add(edge.to);
    adjacency.get(edge.to).add(edge.from);
  }
}

// --- Connectivity -----------------------------------------------------------
const components = [];
const visited = new Set();
for (const id of adjacency.keys()) {
  if (visited.has(id)) continue;
  const stack = [id];
  const comp = [];
  visited.add(id);
  while (stack.length) {
    const cur = stack.pop();
    comp.push(cur);
    for (const next of adjacency.get(cur)) {
      if (!visited.has(next)) {
        visited.add(next);
        stack.push(next);
      }
    }
  }
  components.push(comp);
}
if (components.length > 1) {
  warnings.push(`Graph has ${components.length} components:`);
  for (const c of components.sort((a, b) => a.length - b.length)) {
    if (c.length < 20) warnings.push(`  - ${c.length} artists: ${c.join(", ")}`);
  }
}

// --- Degrees ----------------------------------------------------------------
const isolated = artists.filter((a) => adjacency.get(a.id).size === 0);
if (isolated.length) warnings.push(`Isolated artists: ${isolated.map((a) => a.id).join(", ")}`);

// --- All-pairs BFS ----------------------------------------------------------
function bfs(start) {
  const dist = new Map([[start, 0]]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    for (const next of adjacency.get(cur)) {
      if (!dist.has(next)) {
        dist.set(next, dist.get(cur) + 1);
        queue.push(next);
      }
    }
  }
  return dist;
}

const pairs = [];
const startIds = [...adjacency.keys()].sort();
for (const a of startIds) {
  const dist = bfs(a);
  for (const [b, d] of dist) {
    if (a < b && d >= 3 && d <= 4) pairs.push({ start: a, target: b, links: d });
  }
}

// Prefer pairs whose endpoints are not used too often, and mix link counts.
function pickPuzzles(count) {
  const shuffled = [...pairs].sort((x, y) => {
    const hx = (x.start + x.target).split("").reduce((n, c) => n + c.charCodeAt(0), 0);
    const hy = (y.start + y.target).split("").reduce((n, c) => n + c.charCodeAt(0), 0);
    return hx - hy;
  });
  const uses = new Map();
  const picked = [];
  for (const pair of shuffled) {
    if (picked.length >= count) break;
    const aUses = uses.get(pair.start) ?? 0;
    const bUses = uses.get(pair.target) ?? 0;
    if (aUses >= 2 || bUses >= 2) continue;
    uses.set(pair.start, aUses + 1);
    uses.set(pair.target, bUses + 1);
    picked.push({ start: pair.start, target: pair.target, links: pair.links });
  }
  return picked;
}

// --- Puzzle integrity -------------------------------------------------------
const puzzleKeys = new Set();
const puzzleDistances = [];
for (const [index, puzzle] of puzzles.entries()) {
  if (!ids.has(puzzle.start)) errors.push(`Puzzle ${index + 1}: unknown start ${puzzle.start}`);
  if (!ids.has(puzzle.target)) errors.push(`Puzzle ${index + 1}: unknown target ${puzzle.target}`);
  if (puzzle.start === puzzle.target) errors.push(`Puzzle ${index + 1}: start equals target`);
  const key = [puzzle.start, puzzle.target].sort().join("::");
  if (puzzleKeys.has(key)) errors.push(`Puzzle ${index + 1}: duplicate pair ${key}`);
  puzzleKeys.add(key);
  if (ids.has(puzzle.start) && ids.has(puzzle.target)) {
    const distance = bfs(puzzle.start).get(puzzle.target);
    if (distance === undefined) {
      errors.push(`Puzzle ${index + 1}: endpoints are disconnected`);
    } else {
      puzzleDistances.push(distance);
      if (distance < 2) {
        warnings.push(`Puzzle ${index + 1}: ${puzzle.start} -> ${puzzle.target} is only ${distance} link(s) apart`);
      }
    }
  }
}
if (new Set(puzzles.map((p) => p.start)).size !== puzzles.length) {
  // Not an error: repeats are fine, but a nudge toward variety.
  warnings.push("Some artists appear as the start of more than one puzzle");
}

// --- Report -----------------------------------------------------------------
const report = {
  artists: artists.length,
  influences: influences.length,
  components: components.map((c) => c.length).sort((a, b) => b - a),
  avgDegree: +(influences.length * 2 / artists.length).toFixed(2),
  puzzles: puzzles.length,
  puzzleDistances: {
    min: Math.min(...puzzleDistances),
    max: Math.max(...puzzleDistances),
  },
  candidatePairs: pairs.length,
  errors,
  warnings,
};
console.log(JSON.stringify(report, null, 2));

if (errors.length) process.exitCode = 1;

if (process.argv.includes("--write-puzzles")) {
  const picked = pickPuzzles(60);
  const outPath = join(dataDir, "puzzles.json");
  writeFileSync(
    outPath,
    JSON.stringify(
      picked.map(({ start, target }) => ({ start, target })),
      null,
      2,
    ) + "\n",
  );
  console.log(`\nWrote ${picked.length} puzzles to ${outPath}`);
  console.log(picked.map((p) => `${p.start} -> ${p.target} (${p.links} links)`).join("\n"));
}
