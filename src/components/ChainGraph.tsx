"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { INFLUENCES, getArtist, getArtistName, type Artist } from "@/lib/graph";

type Move = { id: string };

type ChainGraphProps = {
  start: Artist;
  target: Artist;
  moves: Move[];
  solved: boolean;
  winPath: string[] | null;
};

type Role = "start" | "target" | "mid";

type LayoutNode = {
  id: string;
  artist: Artist;
  role: Role;
  detached: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
};

type LayoutEdge = {
  key: string;
  from: string;
  to: string;
  note?: string;
};

type Layout = {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
};

const PAD = 28;
const COL_GAP = 68;
const ROW_GAP = 32;
const BAND_GAP = 58;
const MIN_HEIGHT = 200;
const EDGE_PAD = 5;

const STROKE = {
  dim: "rgba(242, 234, 216, 0.20)",
  hot: "rgba(232, 163, 61, 0.85)",
  win: "rgba(182, 227, 107, 0.85)",
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function dimensionsFor(name: string, role: Role) {
  const endpoint = role !== "mid";
  const width = clamp(name.length * 8 + 40, endpoint ? 144 : 108, endpoint ? 224 : 184);
  const height = endpoint ? 64 : 46;
  return { width, height };
}

function bfs(source: string, adjacency: Map<string, string[]>): Map<string, number> {
  const distance = new Map<string, number>([[source, 0]]);
  const queue = [source];
  while (queue.length) {
    const current = queue.shift() as string;
    for (const next of adjacency.get(current) ?? []) {
      if (!distance.has(next)) {
        distance.set(next, (distance.get(current) ?? 0) + 1);
        queue.push(next);
      }
    }
  }
  return distance;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

/** Deterministic left/right choice so curved edges do not flip between renders. */
function bendDirection(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return hash % 2 === 0 ? 1 : -1;
}

function layersFor(
  members: string[],
  source: string,
  adjacency: Map<string, string[]>,
  orderIndex: Map<string, number>,
): string[][] {
  const distance = bfs(source, adjacency);
  const deepest = Math.max(0, ...members.map((id) => distance.get(id) ?? 0));
  const layers: string[][] = Array.from({ length: deepest + 1 }, () => []);
  const ordered = [...members].sort(
    (a, b) => (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0),
  );
  for (const id of ordered) {
    layers[distance.get(id) ?? 0]?.push(id);
  }
  return layers;
}

/** Barycentre sweeps keep edges short and crossings low. */
function orderLayers(
  input: string[][],
  adjacency: Map<string, string[]>,
): string[][] {
  const layers = input.map((layer) => [...layer]);

  const reorder = (layer: string[], neighbour: string[]): string[] => {
    const neighbourIndex = new Map(neighbour.map((id, index) => [id, index]));
    const currentIndex = new Map(layer.map((id, index) => [id, index]));
    const score = new Map<string, number>();
    for (const id of layer) {
      const connected = (adjacency.get(id) ?? []).filter((other) => neighbourIndex.has(other));
      score.set(
        id,
        connected.length
          ? connected.reduce((sum, other) => sum + (neighbourIndex.get(other) ?? 0), 0) /
              connected.length
          : currentIndex.get(id) ?? 0,
      );
    }
    return [...layer].sort(
      (a, b) =>
        (score.get(a) ?? 0) - (score.get(b) ?? 0) ||
        (currentIndex.get(a) ?? 0) - (currentIndex.get(b) ?? 0),
    );
  };

  for (let pass = 0; pass < 3; pass += 1) {
    for (let layer = 1; layer < layers.length; layer += 1) {
      layers[layer] = reorder(layers[layer] ?? [], layers[layer - 1] ?? []);
    }
    for (let layer = layers.length - 2; layer >= 0; layer -= 1) {
      layers[layer] = reorder(layers[layer] ?? [], layers[layer + 1] ?? []);
    }
  }
  return layers;
}

function placeGroup(
  layers: string[][],
  dims: Map<string, { width: number; height: number }>,
) {
  const x = new Map<string, number>();
  const y = new Map<string, number>();
  const columnCenters: number[] = [];

  let cursorX = 0;
  let height = 0;
  for (const layer of layers) {
    const widest = Math.max(...layer.map((id) => dims.get(id)?.width ?? 108));
    columnCenters.push(cursorX + widest / 2);
    cursorX += widest + COL_GAP;
    const columnHeight =
      layer.reduce((sum, id) => sum + (dims.get(id)?.height ?? 46), 0) +
      ROW_GAP * Math.max(0, layer.length - 1);
    height = Math.max(height, columnHeight);
  }

  layers.forEach((layer, index) => {
    const columnHeight =
      layer.reduce((sum, id) => sum + (dims.get(id)?.height ?? 46), 0) +
      ROW_GAP * Math.max(0, layer.length - 1);
    let cursorY = -columnHeight / 2;
    for (const id of layer) {
      const nodeHeight = dims.get(id)?.height ?? 46;
      x.set(id, columnCenters[index] ?? 0);
      y.set(id, cursorY + nodeHeight / 2);
      cursorY += nodeHeight + ROW_GAP;
    }
  });

  return { x, y, width: Math.max(0, cursorX - COL_GAP), height };
}

function buildLayout(start: Artist, target: Artist, moves: Move[]): Layout {
  const ids = [start.id, ...moves.map((move) => move.id), target.id];
  const idSet = new Set(ids);

  const adjacency = new Map<string, string[]>();
  for (const id of ids) adjacency.set(id, []);

  const edgeMap = new Map<string, LayoutEdge>();
  for (const influence of INFLUENCES) {
    if (!idSet.has(influence.from) || !idSet.has(influence.to)) continue;
    adjacency.get(influence.from)?.push(influence.to);
    adjacency.get(influence.to)?.push(influence.from);
    const key = `${influence.from}->${influence.to}`;
    edgeMap.set(key, {
      key,
      from: influence.from,
      to: influence.to,
      note: influence.note,
    });
  }
  const edges = [...edgeMap.values()];

  // --- Break the board into connected components -----------------------------
  const orderIndex = new Map(ids.map((id, index) => [id, index]));
  const componentOf = new Map<string, number>();
  const components: string[][] = [];
  for (const id of ids) {
    if (componentOf.has(id)) continue;
    const index = components.length;
    const queue = [id];
    const members: string[] = [];
    componentOf.set(id, index);
    while (queue.length) {
      const current = queue.shift() as string;
      members.push(current);
      for (const next of adjacency.get(current) ?? []) {
        if (!componentOf.has(next)) {
          componentOf.set(next, index);
          queue.push(next);
        }
      }
    }
    components.push(members);
  }

  const startComponent = componentOf.get(start.id) ?? 0;
  const targetComponent = componentOf.get(target.id) ?? 0;

  // Start and target own the main band; everything else is detached below it.
  const startMembers = ids.filter((id) => componentOf.get(id) === startComponent);
  const startLayers = layersFor(startMembers, start.id, adjacency, orderIndex);
  let mainLayers = startLayers;
  if (startComponent !== targetComponent) {
    const targetMembers = ids.filter((id) => componentOf.get(id) === targetComponent);
    const targetLayers = layersFor(targetMembers, target.id, adjacency, orderIndex);
    // Target sits at distance 0, so mirror its layers to put it on the right.
    const mirrored: string[][] = Array.from({ length: targetLayers.length }, () => []);
    targetLayers.forEach((layer, index) => {
      mirrored[targetLayers.length - 1 - index] = layer;
    });
    mainLayers = [...startLayers, ...mirrored];
  }
  mainLayers = orderLayers(mainLayers, adjacency);

  const dims = new Map<string, { width: number; height: number }>();
  for (const id of ids) {
    const role: Role = id === start.id ? "start" : id === target.id ? "target" : "mid";
    dims.set(id, dimensionsFor(getArtistName(id), role));
  }

  // --- Place the main band, then pack detached components beneath it ---------
  const mainGroup = placeGroup(mainLayers, dims);
  const xById = new Map<string, number>(mainGroup.x);
  const yById = new Map<string, number>(mainGroup.y);

  const detachedIds = new Set<string>();

  const detachedComponents = components.filter(
    (_, index) => index !== startComponent && index !== targetComponent,
  );

  if (detachedComponents.length) {
    const bandTop = mainGroup.height / 2 + BAND_GAP;
    let cursorX = 0;

    for (const members of detachedComponents) {
      const root = [...members].sort(
        (a, b) => (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0),
      )[0] as string;
      const layers = orderLayers(layersFor(members, root, adjacency, orderIndex), adjacency);
      const group = placeGroup(layers, dims);
      const offsetY = bandTop + group.height / 2;

      for (const id of members) {
        detachedIds.add(id);
        xById.set(id, (group.x.get(id) ?? 0) + cursorX);
        yById.set(id, (group.y.get(id) ?? 0) + offsetY);
      }

      cursorX += group.width + COL_GAP;
    }
  }

  // --- Normalise into a positive canvas --------------------------------------
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const id of ids) {
    const { width, height } = dims.get(id) ?? { width: 108, height: 46 };
    const x = xById.get(id) ?? 0;
    const y = yById.get(id) ?? 0;
    minX = Math.min(minX, x - width / 2);
    maxX = Math.max(maxX, x + width / 2);
    minY = Math.min(minY, y - height / 2);
    maxY = Math.max(maxY, y + height / 2);
  }

  const offsetX = PAD - minX;
  const offsetY = PAD - minY;
  const naturalHeight = maxY - minY + PAD * 2;
  const extraY = Math.max(0, MIN_HEIGHT - naturalHeight) / 2;

  const nodes: LayoutNode[] = [];
  for (const id of ids) {
    const role: Role = id === start.id ? "start" : id === target.id ? "target" : "mid";
    const { width, height } = dims.get(id) ?? { width: 108, height: 46 };
    nodes.push({
      id,
      artist: getArtist(id) ?? {
        id,
        name: getArtistName(id),
        genres: [],
        era: "",
        origin: "",
      },
      role,
      detached: detachedIds.has(id),
      x: (xById.get(id) ?? 0) + offsetX,
      y: (yById.get(id) ?? 0) + offsetY + extraY,
      width,
      height,
    });
  }

  return {
    nodes,
    edges,
    width: maxX - minX + PAD * 2,
    height: Math.max(MIN_HEIGHT, naturalHeight),
  };
}

function borderPoint(node: LayoutNode, towardX: number, towardY: number) {
  const dx = towardX - node.x;
  const dy = towardY - node.y;
  if (dx === 0 && dy === 0) return { x: node.x, y: node.y };
  const halfW = node.width / 2 + EDGE_PAD;
  const halfH = node.height / 2 + EDGE_PAD;
  const tx = dx === 0 ? Infinity : halfW / Math.abs(dx);
  const ty = dy === 0 ? Infinity : halfH / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: node.x + dx * t, y: node.y + dy * t };
}

function roleTag(role: Role): string {
  if (role === "start") return "start";
  if (role === "target") return "target";
  return "on the board";
}

export default function ChainGraph({
  start,
  target,
  moves,
  solved,
  winPath,
}: ChainGraphProps) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);

  const layout = useMemo(() => buildLayout(start, target, moves), [start, target, moves]);
  const nodeById = useMemo(
    () => new Map(layout.nodes.map((node) => [node.id, node])),
    [layout],
  );

  useEffect(() => {
    const element = wrapperRef.current;
    if (!element) return;
    const measure = () => setAvailable(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const scale =
    available > 0 && layout.width > available
      ? Math.max(0.6, available / layout.width)
      : 1;

  const activeId = hovered ?? selected;
  const activeNode = activeId ? nodeById.get(activeId) ?? null : null;

  const neighbours = useMemo(() => {
    if (!activeId) return null;
    const set = new Set<string>([activeId]);
    for (const edge of layout.edges) {
      if (edge.from === activeId) set.add(edge.to);
      if (edge.to === activeId) set.add(edge.from);
    }
    return set;
  }, [activeId, layout.edges]);

  const winPairs = useMemo(() => {
    const pairs = new Set<string>();
    if (!winPath) return pairs;
    for (let index = 1; index < winPath.length; index += 1) {
      pairs.add(pairKey(winPath[index - 1] as string, winPath[index] as string));
    }
    return pairs;
  }, [winPath]);

  const winIds = useMemo(() => new Set(winPath ?? []), [winPath]);

  const activeLinks = useMemo(() => {
    if (!activeId) return [];
    return layout.edges
      .filter((edge) => edge.from === activeId || edge.to === activeId)
      .map((edge) => ({
        key: edge.key,
        otherId: edge.from === activeId ? edge.to : edge.from,
        outgoing: edge.from === activeId,
        note: edge.note,
      }));
  }, [activeId, layout.edges]);

  const activeNote = activeLinks.find((link) => link.note)?.note;

  // Decorative hint when the board is still empty.
  const startNode = nodeById.get(start.id);
  const targetNode = nodeById.get(target.id);
  const hasDirectEdge = layout.edges.some(
    (edge) =>
      (edge.from === start.id && edge.to === target.id) ||
      (edge.from === target.id && edge.to === start.id),
  );
  let emptyHint: {
    from: { x: number; y: number };
    to: { x: number; y: number };
    mid: { x: number; y: number };
  } | null = null;
  if (moves.length === 0 && startNode && targetNode && !hasDirectEdge) {
    const from = borderPoint(startNode, targetNode.x, targetNode.y);
    const to = borderPoint(targetNode, startNode.x, startNode.y);
    emptyHint = {
      from,
      to,
      mid: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
    };
  }

  const detailText =
    moves.length === 0
      ? "Add an artist with a documented influence link to the start or the target, then keep building until the ends meet."
      : "Arrows point from the influencer to the influenced. Select a name to inspect its links.";

  return (
    <section aria-label="Influence web" className="mt-6">
      <div className="graph-paper overflow-hidden rounded-2xl border border-bone/12 bg-ink/40">
        <div ref={wrapperRef} className="scrollbar-thin w-full overflow-x-auto">
          <div
            className="relative mx-auto"
            style={{
              width: Math.round(layout.width * scale),
              height: Math.round(layout.height * scale),
            }}
          >
          <div
            className="absolute left-0 top-0"
            style={{
              width: layout.width,
              height: layout.height,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
            }}
            onClick={() => setSelected(null)}
          >
            <svg
              width={layout.width}
              height={layout.height}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              className="absolute inset-0 overflow-visible"
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="lineage-arrow"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="8"
                  markerHeight="8"
                  orient="auto-start-reverse"
                  markerUnits="userSpaceOnUse"
                >
                  <path d="M 0 0 L 9 5 L 0 10 Z" fill="#7a7363" />
                </marker>
                <marker
                  id="lineage-arrow-hot"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="9"
                  markerHeight="9"
                  orient="auto-start-reverse"
                  markerUnits="userSpaceOnUse"
                >
                  <path d="M 0 0 L 9 5 L 0 10 Z" fill="#e8a33d" />
                </marker>
                <marker
                  id="lineage-arrow-win"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="9"
                  markerHeight="9"
                  orient="auto-start-reverse"
                  markerUnits="userSpaceOnUse"
                >
                  <path d="M 0 0 L 9 5 L 0 10 Z" fill="#b6e36b" />
                </marker>
              </defs>

              {emptyHint ? (
                <g>
                  <line
                    x1={emptyHint.from.x}
                    y1={emptyHint.from.y}
                    x2={emptyHint.to.x}
                    y2={emptyHint.to.y}
                    stroke="rgba(242, 234, 216, 0.16)"
                    strokeWidth={1.2}
                    strokeDasharray="2 9"
                    strokeLinecap="round"
                  />
                  <circle
                    cx={emptyHint.mid.x}
                    cy={emptyHint.mid.y}
                    r={11}
                    fill="#141310"
                    stroke="rgba(242, 234, 216, 0.16)"
                  />
                  <text
                    x={emptyHint.mid.x}
                    y={emptyHint.mid.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={11}
                    fill="rgba(232, 163, 61, 0.75)"
                    fontFamily="ui-monospace, monospace"
                  >
                    ?
                  </text>
                </g>
              ) : null}

              {[...layout.edges]
                .sort(
                  (a, b) =>
                    Number(winPairs.has(pairKey(a.from, a.to))) -
                    Number(winPairs.has(pairKey(b.from, b.to))),
                )
                .map((edge) => {
                  const from = nodeById.get(edge.from);
                  const to = nodeById.get(edge.to);
                  if (!from || !to) return null;

                  const dx = to.x - from.x;
                  const dy = to.y - from.y;
                  const length = Math.hypot(dx, dy) || 1;
                  const bend =
                    Math.min(24, Math.max(5, length * 0.08)) * bendDirection(edge.key);
                  const controlX = (from.x + to.x) / 2 - (dy / length) * bend;
                  const controlY = (from.y + to.y) / 2 + (dx / length) * bend;
                  const source = borderPoint(from, controlX, controlY);
                  const sink = borderPoint(to, controlX, controlY);

                  const isWin = solved && winPairs.has(pairKey(edge.from, edge.to));
                  const isHot =
                    !isWin &&
                    !!activeId &&
                    (edge.from === activeId || edge.to === activeId);
                  const isMuted = !!activeId && !isHot && !isWin;

                  const stroke = isWin ? STROKE.win : isHot ? STROKE.hot : STROKE.dim;
                  const marker = isWin
                    ? "lineage-arrow-win"
                    : isHot
                      ? "lineage-arrow-hot"
                      : "lineage-arrow";

                  return (
                    <path
                      key={edge.key}
                      d={`M ${source.x} ${source.y} Q ${controlX} ${controlY} ${sink.x} ${sink.y}`}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={isWin ? 2.3 : isHot ? 1.7 : 1.1}
                      strokeLinecap="round"
                      markerEnd={`url(#${marker})`}
                      opacity={isMuted ? 0.3 : 1}
                      className="transition-[stroke,opacity] duration-200"
                    />
                  );
                })}
            </svg>

            {layout.nodes.map((node) => {
              const isActive = node.id === activeId;
              const isNeighbour = !neighbours || neighbours.has(node.id);
              const isWin = solved && winIds.has(node.id);

              const roleClass = node.detached
                ? "border-dashed border-bone/25 bg-coal/60"
                : node.role === "start"
                  ? "border-ember/45 bg-gradient-to-b from-ember/[0.12] to-coal"
                  : node.role === "target"
                    ? "border-acid/40 bg-gradient-to-b from-acid/[0.10] to-coal"
                    : "border-bone/15 bg-coal/95";

              const stateClass = isActive
                ? "border-ember/70 ring-1 ring-ember/30"
                : isWin
                  ? "border-acid/45"
                  : "";

              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setSelected((current) => (current === node.id ? null : node.id));
                  }}
                  onMouseEnter={() => setHovered(node.id)}
                  onMouseLeave={() => setHovered((current) => (current === node.id ? null : current))}
                  onFocus={() => setHovered(node.id)}
                  onBlur={() => setHovered((current) => (current === node.id ? null : current))}
                  aria-pressed={selected === node.id}
                  title={`${node.artist.name}${
                    node.artist.genres.length ? ` — ${node.artist.genres.join(", ")}` : ""
                  }`}
                  className={`animate-rise absolute flex items-center justify-center rounded-xl border px-2 text-center outline-none transition duration-200 focus-visible:ring-2 focus-visible:ring-ember/60 ${
                    isNeighbour ? "" : "opacity-45"
                  } ${isWin ? "shadow-[0_0_26px_rgba(182,227,107,0.13)]" : ""} ${roleClass} ${stateClass}`}
                  style={{
                    left: node.x - node.width / 2,
                    top: node.y - node.height / 2,
                    width: node.width,
                    height: node.height,
                  }}
                >
                  <span className="pointer-events-none flex h-full w-full flex-col items-center justify-center gap-0.5 px-1">
                    {node.role !== "mid" ? (
                      <span
                        className={`font-mono text-[8px] uppercase tracking-[0.26em] ${
                          node.role === "start" ? "text-ember/85" : "text-acid/80"
                        }`}
                      >
                        {roleTag(node.role)}
                      </span>
                    ) : null}
                    <span
                      className={`max-w-full truncate font-display leading-tight text-bone ${
                        node.role === "mid" ? "text-[14px]" : "text-[17px]"
                      }`}
                    >
                      {node.artist.name}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          </div>
        </div>
      </div>

      <div className="mt-3 min-h-[78px] rounded-xl border border-bone/10 bg-ash/40 px-4 py-3">
        {activeNode ? (
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="font-display text-lg leading-tight text-bone">
                {activeNode.artist.name}
              </p>
              <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-parchment/40">
                {roleTag(activeNode.role)}
              </span>
            </div>
            {activeNode.artist.genres.length || activeNode.artist.era ? (
              <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-parchment/40">
                {activeNode.artist.genres.join(" / ")}
                {activeNode.artist.era ? ` · ${activeNode.artist.era}` : ""}
                {activeNode.artist.origin ? ` · ${activeNode.artist.origin}` : ""}
              </p>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {activeLinks.length ? (
                activeLinks.map((link) => (
                  <button
                    key={link.key}
                    type="button"
                    onClick={() => setSelected(link.otherId)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-bone/10 bg-ink/40 px-2.5 py-1 text-[11px] text-parchment/70 transition hover:border-ember/40 hover:text-bone"
                  >
                    <span className="font-mono text-[10px] text-ember/90">
                      {link.outgoing ? "→" : "←"}
                    </span>
                    {link.outgoing ? "influenced" : "influenced by"}{" "}
                    <span className="text-bone/90">{getArtistName(link.otherId)}</span>
                  </button>
                ))
              ) : (
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-parchment/35">
                  No links placed yet
                </span>
              )}
            </div>
            {activeNote ? (
              <p className="mt-2 text-[11px] leading-relaxed text-parchment/40">↳ {activeNote}</p>
            ) : null}
          </div>
        ) : (
          <p className="font-mono text-[10px] uppercase leading-relaxed tracking-[0.16em] text-parchment/40">
            {detailText}
          </p>
        )}
      </div>
    </section>
  );
}
