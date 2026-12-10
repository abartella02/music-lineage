"use client";

import {
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Tag } from "antd";
import type { Artist, BoardMove, Influence } from "@/lib/engine/types";

type ChainGraphProps = {
  start: Artist;
  target: Artist;
  moves: BoardMove[];
  edges: Influence[];
  solved: boolean;
  winPath: string[] | null;
};

type Role = "start" | "target" | "mid";

type GraphNode = {
  id: string;
  artist: Artist;
  role: Role;
  detached: boolean;
  width: number;
  height: number;
  /** Where the node prefers to sit on the start -> target axis, 0..1. */
  lane: number;
  phase: number;
};

type LayoutEdge = {
  key: string;
  from: string;
  to: string;
  note?: string;
};

type Graph = {
  nodes: GraphNode[];
  edges: LayoutEdge[];
};

type SimNode = GraphNode & {
  x: number;
  y: number;
  vx: number;
  vy: number;
  pinned: boolean;
  dragging: boolean;
  /** User-placed position: a soft tether keeps the node near where it was dropped. */
  anchor: { x: number; y: number } | null;
  /** Preferred point on the start -> target axis, derived from graph distance. */
  lane: number;
  phase: number;
};

const PAD = 32;
const EDGE_PAD = 5;
const NODE_GAP = 14;

// Force model. Values are tuned for a canvas a few hundred pixels wide.
const DAMPING = 0.9;
const REPULSION = 26000;
const SPRING = 0.012;
const GRAVITY = 0.0026;
const LANE_PULL = 0.0016;
const ANCHOR_PULL = 0.035;
const MAX_SPEED = 14;
const DRIFT_START = 90;
const DRIFT_RAMP = 90;
const DRIFT_FORCE = 0.018;

const STROKE = {
  dim: "rgba(125, 142, 169, 0.22)",
  hot: "rgba(56, 214, 208, 0.90)",
  win: "rgba(87, 217, 163, 0.90)",
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function heightFor(width: number): number {
  if (!width) return 350;
  return Math.round(clamp(width * 0.6, 330, 520));
}

function dimensionsFor(name: string, role: Role, compact = false) {
  const endpoint = role !== "mid";
  const width = clamp(
    name.length * (compact ? 6 : 8) + (compact ? 28 : 40),
    endpoint ? (compact ? 96 : 144) : (compact ? 72 : 108),
    endpoint ? (compact ? 150 : 224) : (compact ? 120 : 184),
  );
  const height = endpoint ? (compact ? 46 : 64) : (compact ? 34 : 46);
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

/** Deterministic left/right choice so curved edges do not flip between frames. */
function bendDirection(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return hash % 2 === 0 ? 1 : -1;
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Stable pseudo-random offset in [-spread/2, spread/2]. */
function jitter(seed: string, spread: number): number {
  return ((hashString(seed) % 1000) / 1000 - 0.5) * spread;
}

function buildGraph(
  start: Artist,
  target: Artist,
  moves: BoardMove[],
  edges: Influence[],
  compact = false,
): Graph {
  const artistById = new Map<string, Artist>([[start.id, start], [target.id, target]]);
  for (const move of moves) artistById.set(move.artist.id, move.artist);

  const ids = [start.id, ...moves.map((move) => move.artist.id), target.id];
  const idSet = new Set(ids);

  const adjacency = new Map<string, string[]>();
  for (const id of ids) adjacency.set(id, []);

  const edgeMap = new Map<string, LayoutEdge>();
  for (const influence of edges) {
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

  const fromStart = bfs(start.id, adjacency);
  const fromTarget = bfs(target.id, adjacency);

  const nodes: GraphNode[] = ids.map((id) => {
    const role: Role = id === start.id ? "start" : id === target.id ? "target" : "mid";
    const detached = role === "mid" && !fromStart.has(id) && !fromTarget.has(id);
    const dStart = fromStart.get(id);
    const dTarget = fromTarget.get(id);
    let lane = 0.5;
    if (role === "start") lane = 0;
    else if (role === "target") lane = 1;
    else if (dStart !== undefined && dTarget !== undefined) {
      lane = clamp(dStart / Math.max(1, dStart + dTarget), 0.16, 0.84);
    } else if (dStart !== undefined) lane = 0.28;
    else if (dTarget !== undefined) lane = 0.72;
    else lane = 0.2 + (hashString(`${id}:lane`) % 600) / 1000;

    const artist = artistById.get(id) ?? {
      id,
      name: id,
      genres: [],
      era: "",
      origin: "",
    };

    return {
      id,
      artist,
      role,
      detached,
      lane,
      phase: (hashString(`${id}:phase`) % 1000) / 1000 * Math.PI * 2,
      ...dimensionsFor(artist.name, role, compact),
    };
  });

  return { nodes, edges: [...edgeMap.values()] };
}

function clampToCanvas(node: SimNode, x: number, y: number, width: number, height: number) {
  return {
    x: clamp(x, PAD + node.width / 2, width - PAD - node.width / 2),
    y: clamp(y, PAD + node.height / 2, height - PAD - node.height / 2),
  };
}

function initNodes(
  previous: SimNode[],
  graph: Graph,
  width: number,
  height: number,
): SimNode[] {
  const prev = new Map(previous.map((node) => [node.id, node]));
  const nodes: SimNode[] = graph.nodes.map((meta) => {
    const old = prev.get(meta.id);
    if (old) {
      return {
        ...old,
        ...meta,
        pinned: meta.role !== "mid",
        dragging: false,
      };
    }
    return {
      ...meta,
      x: Number.NaN,
      y: Number.NaN,
      vx: 0,
      vy: 0,
      pinned: meta.role !== "mid",
      dragging: false,
      anchor: null,
    };
  });

  const startNode = nodes.find((node) => node.role === "start");
  const targetNode = nodes.find((node) => node.role === "target");
  // Endpoints sit in opposite corners so the chain reads as a diagonal.
  const startX = startNode ? PAD + startNode.width / 2 : PAD;
  const startY = startNode ? PAD + startNode.height / 2 : PAD;
  const targetX = targetNode ? width - PAD - targetNode.width / 2 : width - PAD;
  const targetY = targetNode ? height - PAD - targetNode.height / 2 : height - PAD;

  for (const node of nodes) {
    if (node.role === "start") {
      node.x = startX;
      node.y = startY;
      node.vx = 0;
      node.vy = 0;
      node.anchor = null;
    } else if (node.role === "target") {
      node.x = targetX;
      node.y = targetY;
      node.vx = 0;
      node.vy = 0;
      node.anchor = null;
    }
  }

  for (const node of nodes) {
    if (node.pinned) continue;

    if (node.anchor) {
      const anchor = clampToCanvas(node, node.anchor.x, node.anchor.y, width, height);
      node.anchor = anchor;
    }

    if (!Number.isNaN(node.x)) {
      const point = clampToCanvas(node, node.x, node.y, width, height);
      node.x = point.x;
      node.y = point.y;
      continue;
    }

    if (node.detached) {
      // A miss has no anchors: drop it somewhere free and let it drift.
      const hash = hashString(node.id);
      const point = clampToCanvas(
        node,
        PAD + node.width / 2 + ((hash % 997) / 997) * Math.max(1, width - PAD * 2 - node.width),
        PAD +
          node.height / 2 +
          ((Math.floor(hash / 997) % 991) / 991) *
            Math.max(1, height - PAD * 2 - node.height),
        width,
        height,
      );
      node.x = point.x;
      node.y = point.y;
      node.vx = jitter(`${node.id}:vx`, 1.2);
      node.vy = jitter(`${node.id}:vy`, 1.2);
      // Misses stay roughly where they landed instead of wandering into the web.
      node.anchor = { x: point.x, y: point.y };
      continue;
    }

    // Place the node on its lane along the start -> target diagonal.
    const laneX = startX + (targetX - startX) * node.lane;
    const laneY = startY + (targetY - startY) * node.lane;
    const point = clampToCanvas(
      node,
      laneX + jitter(`${node.id}:x`, 120),
      laneY + jitter(`${node.id}:y`, height * 0.28),
      width,
      height,
    );
    node.x = point.x;
    node.y = point.y;
    node.vx = jitter(`${node.id}:vx`, 0.8);
    node.vy = jitter(`${node.id}:vy`, 0.8);
  }

  return nodes;
}

/** Hard positional separation so bubbles never sit on top of each other. */
function resolveOverlaps(nodes: SimNode[], width: number, height: number) {
  for (let pass = 0; pass < 3; pass += 1) {
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i] as SimNode;
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j] as SimNode;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = (a.width + b.width) / 2 + NODE_GAP - Math.abs(dx);
        const overlapY = (a.height + b.height) / 2 + NODE_GAP - Math.abs(dy);
        if (overlapX <= 0 || overlapY <= 0) continue;

        const aFixed = a.pinned || a.dragging;
        const bFixed = b.pinned || b.dragging;
        if (aFixed && bFixed) continue;

        const axisX = overlapX < overlapY;
        const overlap = axisX ? overlapX : overlapY;
        const direction = axisX ? (dx >= 0 ? 1 : -1) : dy >= 0 ? 1 : -1;

        const aShare = aFixed ? 0 : bFixed ? 1 : 0.5;
        const bShare = bFixed ? 0 : aFixed ? 1 : 0.5;

        if (axisX) {
          a.x -= direction * overlap * aShare;
          b.x += direction * overlap * bShare;
          if (!aFixed && a.vx * direction > 0) a.vx *= 0.35;
          if (!bFixed && b.vx * direction < 0) b.vx *= 0.35;
        } else {
          a.y -= direction * overlap * aShare;
          b.y += direction * overlap * bShare;
          if (!aFixed && a.vy * direction > 0) a.vy *= 0.35;
          if (!bFixed && b.vy * direction < 0) b.vy *= 0.35;
        }
      }
    }

    for (const node of nodes) {
      if (node.pinned || node.dragging) continue;
      const point = clampToCanvas(node, node.x, node.y, width, height);
      node.x = point.x;
      node.y = point.y;
    }
  }
}

function step(
  nodes: SimNode[],
  edges: LayoutEdge[],
  width: number,
  height: number,
  restLength: number,
  time: number,
  drift: number,
  focusId: string | null,
): number {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const forceX = new Map<string, number>();
  const forceY = new Map<string, number>();
  for (const node of nodes) {
    forceX.set(node.id, 0);
    forceY.set(node.id, 0);
  }

  // Gentle long-range repulsion keeps the web open without tearing it apart.
  for (let i = 0; i < nodes.length; i += 1) {
    const a = nodes[i] as SimNode;
    for (let j = i + 1; j < nodes.length; j += 1) {
      const b = nodes[j] as SimNode;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let distanceSq = dx * dx + dy * dy;
      if (distanceSq < 0.01) {
        dx = 0.4;
        dy = 0.4;
        distanceSq = 0.32;
      }
      const distance = Math.sqrt(distanceSq);
      const push = REPULSION / distanceSq;
      const fx = (dx / distance) * push;
      const fy = (dy / distance) * push;
      forceX.set(a.id, (forceX.get(a.id) ?? 0) - fx);
      forceY.set(a.id, (forceY.get(a.id) ?? 0) - fy);
      forceX.set(b.id, (forceX.get(b.id) ?? 0) + fx);
      forceY.set(b.id, (forceY.get(b.id) ?? 0) + fy);
    }
  }

  // Springs along influence links.
  for (const edge of edges) {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const distance = Math.hypot(dx, dy) || 0.01;
    const force = SPRING * (distance - restLength);
    const fx = (dx / distance) * force;
    const fy = (dy / distance) * force;
    forceX.set(a.id, (forceX.get(a.id) ?? 0) + fx);
    forceY.set(a.id, (forceY.get(a.id) ?? 0) + fy);
    forceX.set(b.id, (forceX.get(b.id) ?? 0) - fx);
    forceY.set(b.id, (forceY.get(b.id) ?? 0) - fy);
  }

  const startNode = nodes.find((node) => node.role === "start");
  const targetNode = nodes.find((node) => node.role === "target");
  let energy = 0;

  for (const node of nodes) {
    if (node.pinned || node.dragging) {
      if (node.pinned) {
        node.x =
          node.role === "start" ? PAD + node.width / 2 : width - PAD - node.width / 2;
        node.y =
          node.role === "start" ? PAD + node.height / 2 : height - PAD - node.height / 2;
        node.vx = 0;
        node.vy = 0;
      }
      continue;
    }

    let fx = forceX.get(node.id) ?? 0;
    let fy = forceY.get(node.id) ?? 0;

    // Soft pull toward the node's natural place along the start -> target diagonal.
    if (!node.detached && startNode && targetNode) {
      const laneX = startNode.x + (targetNode.x - startNode.x) * node.lane;
      const laneY = startNode.y + (targetNode.y - startNode.y) * node.lane;
      fx += (laneX - node.x) * LANE_PULL;
      fy += (laneY - node.y) * GRAVITY;
    } else {
      fy += (height / 2 - node.y) * GRAVITY;
    }

    // A dropped bubble keeps a weak tether to where the player put it.
    if (node.anchor) {
      fx += (node.anchor.x - node.x) * ANCHOR_PULL;
      fy += (node.anchor.y - node.y) * ANCHOR_PULL;
    }

    // Slow, layered drift makes the settled web breathe like a living diagram.
    // A hovered node calms down so it is easy to read and click.
    const isFocused = node.id === focusId;
    if (drift > 0) {
      const phase = node.phase;
      const amount = drift * (isFocused ? 0.15 : 1);
      fx +=
        (Math.sin(time * 0.00052 + phase) * 0.6 +
          Math.sin(time * 0.00113 + phase * 1.7) * 0.4) *
        amount;
      fy +=
        (Math.cos(time * 0.00047 + phase * 1.3) * 0.6 +
          Math.cos(time * 0.00101 + phase * 2.1) * 0.4) *
        amount;
    }

    const damping = isFocused ? 0.94 : DAMPING;
    node.vx = (node.vx + fx) * damping;
    node.vy = (node.vy + fy) * damping;

    const speed = Math.hypot(node.vx, node.vy);
    if (speed > MAX_SPEED) {
      node.vx *= MAX_SPEED / speed;
      node.vy *= MAX_SPEED / speed;
    }

    node.x += node.vx;
    node.y += node.vy;

    const minX = PAD + node.width / 2;
    const maxX = width - PAD - node.width / 2;
    const minY = PAD + node.height / 2;
    const maxY = height - PAD - node.height / 2;

    if (node.x < minX) {
      node.x = minX;
      if (node.vx < 0) node.vx *= -0.3;
    } else if (node.x > maxX) {
      node.x = maxX;
      if (node.vx > 0) node.vx *= -0.3;
    }

    if (node.y < minY) {
      node.y = minY;
      if (node.vy < 0) node.vy *= -0.3;
    } else if (node.y > maxY) {
      node.y = maxY;
      if (node.vy > 0) node.vy *= -0.3;
    }

    energy += node.vx * node.vx + node.vy * node.vy;
  }

  resolveOverlaps(nodes, width, height);

  return energy;
}

function borderPoint(node: SimNode, towardX: number, towardY: number) {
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
  edges,
  solved,
  winPath,
}: ChainGraphProps) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<SimNode[]>([]);
  const dragRef = useRef<{
    id: string;
    offsetX: number;
    offsetY: number;
    moved: boolean;
  } | null>(null);
  const dragEndedAt = useRef(0);
  const hoveredRef = useRef<string | null>(null);
  const [, bump] = useReducer((count: number) => count + 1, 0);

  const height = heightFor(width);
  /** Narrow canvases get smaller nodes so the diagonal chain still fits. */
  const compact = width > 0 && width < 520;
  const graph = useMemo(
    () => buildGraph(start, target, moves, edges, compact),
    [start, target, moves, edges, compact],
  );

  // Track the available width; the canvas height follows it.
  useLayoutEffect(() => {
    const element = wrapperRef.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Reconcile the node set, then keep the force simulation alive so the web floats.
  useLayoutEffect(() => {
    if (!width) return;
    nodesRef.current = initNodes(nodesRef.current, graph, width, height);
    bump();

    let frame = 0;
    let frameId = 0;
    const restLength = clamp(width * 0.2, 120, 180);
    const reduceMotion =
      typeof window !== "undefined" &&
      !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const loop = (now: number) => {
      const drift = reduceMotion
        ? 0
        : clamp((frame - DRIFT_START) / DRIFT_RAMP, 0, 1) * DRIFT_FORCE;
      const energy = step(
        nodesRef.current,
        graph.edges,
        width,
        height,
        restLength,
        now,
        drift,
        hoveredRef.current,
      );
      bump();
      frame += 1;
      // With reduced motion, settle once and stop repainting the whole web.
      if (reduceMotion && frame > 45 && energy < 0.35) return;
      frameId = requestAnimationFrame(loop);
    };
    frameId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frameId);
  }, [graph, width, height]);

  const nodes = nodesRef.current;
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const nodeOrder = new Map(graph.nodes.map((node, index) => [node.id, index] as const));

  const indexLabel = (node: SimNode): string => {
    if (node.role !== "mid") return "";
    const position = String(nodeOrder.get(node.id) ?? 1).padStart(2, "0");
    return node.detached ? `X${position}` : `N${position}`;
  };

  const activeId = hovered ?? selected;
  const activeNode = activeId ? nodeById.get(activeId) ?? null : null;

  const neighbours = useMemo(() => {
    if (!activeId) return null;
    const set = new Set<string>([activeId]);
    for (const edge of graph.edges) {
      if (edge.from === activeId) set.add(edge.to);
      if (edge.to === activeId) set.add(edge.from);
    }
    return set;
  }, [activeId, graph.edges]);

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
    return graph.edges
      .filter((edge) => edge.from === activeId || edge.to === activeId)
      .map((edge) => ({
        key: edge.key,
        otherId: edge.from === activeId ? edge.to : edge.from,
        outgoing: edge.from === activeId,
        note: edge.note,
      }));
  }, [activeId, graph.edges]);

  const activeNote = activeLinks.find((link) => link.note)?.note;

  // Decorative hint when the board is still empty.
  const startNode = nodeById.get(start.id);
  const targetNode = nodeById.get(target.id);
  const hasDirectEdge = graph.edges.some(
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
      : "Arrows point from the influencer to the influenced. Select a name to inspect its links, or drag it to rearrange the web.";

  const beginDrag = (event: ReactPointerEvent<HTMLButtonElement>, node: SimNode) => {
    if (node.pinned) return;
    event.stopPropagation();
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      id: node.id,
      offsetX: event.clientX - rect.left - node.x,
      offsetY: event.clientY - rect.top - node.y,
      moved: false,
    };
    node.dragging = true;
    node.vx = 0;
    node.vy = 0;
    hoveredRef.current = node.id;
    setHovered(node.id);
    bump();
  };

  const moveDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = wrapperRef.current?.getBoundingClientRect();
    const node = nodesRef.current.find((item) => item.id === drag.id);
    if (!rect || !node) return;
    const point = clampToCanvas(
      node,
      event.clientX - rect.left - drag.offsetX,
      event.clientY - rect.top - drag.offsetY,
      width,
      height,
    );
    if (
      Math.abs(point.x - node.x) > 0.75 ||
      Math.abs(point.y - node.y) > 0.75
    ) {
      drag.moved = true;
      // Dragging overrides any earlier resting place.
      node.anchor = null;
    }
    node.x = point.x;
    node.y = point.y;
    node.vx = 0;
    node.vy = 0;
    bump();
  };

  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    const node = nodesRef.current.find((item) => item.id === drag.id);
    if (node) {
      node.dragging = false;
      // Only a real drag pins the bubble to its new spot; a click leaves it free.
      if (drag.moved) node.anchor = { x: node.x, y: node.y };
    }
    if (drag.moved) dragEndedAt.current = performance.now();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    bump();
  };

  return (
    <section aria-label="Influence web">
      <div className="relative overflow-hidden border border-smoke/80 bg-[#08101d]">
        <div className="flex items-center justify-between border-b border-smoke/60 px-2.5 py-1 font-mono text-[7px] uppercase tracking-[0.18em] text-steel/60">
          <span className="flex items-center gap-1.5">
            <span className="h-1 w-1 bg-cyan/70" />
            Node map / drag mids
          </span>
          <span className="metric">
            {nodes.length} N · {graph.edges.length} E
          </span>
        </div>

        <div ref={wrapperRef} className="console-grid relative w-full" style={{ height }}>
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-px bg-gradient-to-r from-transparent via-cyan/40 to-transparent" />
          <span className="pointer-events-none absolute left-1.5 top-1.5 z-10 h-2 w-2 border-l border-t border-cyan/30" />
          <span className="pointer-events-none absolute right-1.5 top-1.5 z-10 h-2 w-2 border-r border-t border-ember/30" />
          <span className="pointer-events-none absolute bottom-1.5 left-1.5 z-10 h-2 w-2 border-b border-l border-ember/30" />
          <span className="pointer-events-none absolute bottom-1.5 right-1.5 z-10 h-2 w-2 border-b border-r border-cyan/30" />

          {width ? (
            <>
              <svg
                width={width}
                height={height}
                viewBox={`0 0 ${width} ${height}`}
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
                    <path d="M 0 0 L 9 5 L 0 10 Z" fill="#586a86" />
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
                    <path d="M 0 0 L 9 5 L 0 10 Z" fill="#38d6d0" />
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
                    <path d="M 0 0 L 9 5 L 0 10 Z" fill="#57d9a3" />
                  </marker>
                </defs>

                {emptyHint ? (
                  <g>
                    <line
                      x1={emptyHint.from.x}
                      y1={emptyHint.from.y}
                      x2={emptyHint.to.x}
                      y2={emptyHint.to.y}
                      stroke="rgba(125, 142, 169, 0.28)"
                      strokeWidth={1.1}
                      strokeDasharray="2 9"
                      strokeLinecap="round"
                    />
                    <circle
                      cx={emptyHint.mid.x}
                      cy={emptyHint.mid.y}
                      r={11}
                      fill="#0b1220"
                      stroke="rgba(125, 142, 169, 0.28)"
                    />
                    <text
                      x={emptyHint.mid.x}
                      y={emptyHint.mid.y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={11}
                      fill="rgba(245, 165, 36, 0.8)"
                      fontFamily="ui-monospace, monospace"
                    >
                      ?
                    </text>
                  </g>
                ) : null}

                {[...graph.edges]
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
                        strokeWidth={isWin ? 2.2 : isHot ? 1.7 : 1}
                        strokeLinecap="round"
                        markerEnd={`url(#${marker})`}
                        opacity={isMuted ? 0.25 : 1}
                        className="transition-[stroke,opacity] duration-200"
                      />
                    );
                  })}
              </svg>

              {nodes.map((node) => {
                const isActive = node.id === activeId;
                const isNeighbour = !neighbours || neighbours.has(node.id);
                const isWin = solved && winIds.has(node.id);
                const index = indexLabel(node);

                const toneClass = isActive
                  ? "border-cyan/80 bg-[#0d2230] shadow-[0_0_20px_rgba(56,214,208,0.18)] ring-1 ring-cyan/30"
                  : isWin
                    ? "border-acid/70 bg-[#0d241f] shadow-[0_0_24px_rgba(87,217,163,0.16)]"
                    : node.detached
                      ? "border-dashed border-rust/50 bg-rust/[0.06]"
                      : node.role === "start"
                        ? "border-ember/70 bg-ember/[0.07] shadow-amber"
                        : node.role === "target"
                          ? "border-cyan/70 bg-cyan/[0.07] shadow-cyan"
                          : "border-smoke bg-coal/95 hover:border-steel/70";

                const indexTone = isActive
                  ? "text-cyan"
                  : isWin
                    ? "text-acid"
                    : node.detached
                      ? "text-rust/80"
                      : node.role === "start"
                        ? "text-ember"
                        : node.role === "target"
                          ? "text-cyan"
                          : "text-steel/70";

                return (
                  <button
                    key={node.id}
                    type="button"
                    onPointerDown={(event) => beginDrag(event, node)}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (performance.now() - dragEndedAt.current < 350) return;
                      setSelected((current) => (current === node.id ? null : node.id));
                    }}
                    onMouseEnter={() => {
                      if (!dragRef.current) {
                        hoveredRef.current = node.id;
                        setHovered(node.id);
                      }
                    }}
                    onMouseLeave={() => {
                      if (hoveredRef.current === node.id) hoveredRef.current = null;
                      setHovered((current) => (current === node.id ? null : current));
                    }}
                    onFocus={() => {
                      hoveredRef.current = node.id;
                      setHovered(node.id);
                    }}
                    onBlur={() => {
                      if (hoveredRef.current === node.id) hoveredRef.current = null;
                      setHovered((current) => (current === node.id ? null : current));
                    }}
                    aria-pressed={selected === node.id}
                    title={`${node.artist.name}${
                      node.artist.genres.length ? ` — ${node.artist.genres.join(", ")}` : ""
                    }${node.pinned ? "" : " · drag to reposition"}`}
                    className={`animate-rise absolute flex touch-none select-none items-center justify-center rounded-sm border px-1 text-center outline-none transition duration-200 focus-visible:ring-2 focus-visible:ring-cyan/60 ${
                      node.pinned ? "cursor-default" : "cursor-grab active:cursor-grabbing"
                    } ${isNeighbour ? "" : "opacity-40"} ${toneClass}`}
                    style={{
                      left: node.x - node.width / 2,
                      top: node.y - node.height / 2,
                      width: node.width,
                      height: node.height,
                    }}
                  >
                    <span className="pointer-events-none flex h-full w-full flex-col items-center justify-center gap-0.5 px-1">
                      {node.role !== "mid" ? (
                        <span className="sr-only">{roleTag(node.role)}</span>
                      ) : null}
                      {index ? (
                        <span
                          className={`font-mono text-[7px] uppercase leading-none tracking-[0.18em] ${indexTone}`}
                        >
                          {index}
                        </span>
                      ) : null}
                      <span
                        className={`max-w-full truncate font-display uppercase leading-tight tracking-[0.06em] ${
                          isWin && !isActive ? "text-acid" : "text-bone"
                        } ${
                          compact
                            ? node.role === "mid"
                              ? "text-[9px]"
                              : "text-[10px]"
                            : node.role === "mid"
                              ? "text-[11px]"
                              : "text-[13px]"
                        }`}
                      >
                        {node.artist.name}
                      </span>
                    </span>
                  </button>
                );
              })}
            </>
          ) : null}
        </div>
      </div>

      <div className="mt-2 border border-smoke bg-coal/55">
        <div className="flex items-center justify-between gap-2 border-b border-smoke/70 px-2.5 py-1.5">
          <span className="font-mono text-[8px] uppercase tracking-[0.22em] text-parchment/60">
            Inspector
          </span>
          <span className="font-mono text-[7px] uppercase tracking-[0.18em] text-steel/50">
            {activeNode ? "sel / linked node" : "idle / select a node"}
          </span>
        </div>
        <div className="min-h-[82px] px-2.5 py-2">
          {activeNode ? (
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="font-display text-[17px] uppercase leading-tight tracking-[0.05em] text-bone">
                  {activeNode.artist.name}
                </p>
                {activeNode.artist.era ? (
                  <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-steel/70">
                    {activeNode.artist.era}
                  </span>
                ) : null}
              </div>
              {activeNode.artist.genres.length || activeNode.artist.origin ? (
                <p className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.12em] text-steel/60">
                  {activeNode.artist.genres.join(" / ")}
                  {activeNode.artist.origin ? ` · ${activeNode.artist.origin}` : ""}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {activeLinks.length ? (
                  activeLinks.map((link) => {
                    const other = nodeById.get(link.otherId)?.artist.name ?? link.otherId;
                    return (
                      <Tag
                        key={link.key}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelected(link.otherId)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setSelected(link.otherId);
                          }
                        }}
                        className="!m-0 cursor-pointer !border-smoke !bg-night/70 !px-2 !py-0.5 !font-mono !text-[9px] !uppercase !tracking-[0.08em] !text-parchment/75 hover:!border-cyan/50 hover:!text-bone"
                      >
                        <span
                          className={`mr-1 ${
                            link.outgoing ? "text-cyan" : "text-ember"
                          }`}
                        >
                          {link.outgoing ? "→" : "←"}
                        </span>
                        <span className="text-steel/70">
                          {link.outgoing ? "influenced" : "influenced by"}
                        </span>{" "}
                        {other}
                      </Tag>
                    );
                  })
                ) : (
                  <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-steel/50">
                    No links placed yet
                  </span>
                )}
              </div>
              {activeNote ? (
                <p className="mt-1.5 font-mono text-[9px] leading-relaxed text-steel/55">
                  ↳ {activeNote}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="font-mono text-[8px] uppercase leading-relaxed tracking-[0.16em] text-steel/55">
              {detailText}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
