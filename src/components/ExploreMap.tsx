"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Alert, Breadcrumb, Button, Drawer, FloatButton, Input, List, Spin, Tag } from "antd";
import { exploreNeighborhoodAction, resolveArtistAction } from "@/app/actions";
import Logo from "./Logo";
import {
  EXPLORE_SIDE_LIMIT,
  type ExploreBranch,
  type ExploreCard,
  type ExploreNeighborhood,
} from "@/lib/engine/explore-types";

type Camera = { x: number; y: number; zoom: number };

type WorldNode = {
  id: string;
  card: ExploreCard;
  /** Centre of the card, in world coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Transition state while a focus change is settling. */
  phase?: "entering" | "leaving";
};

type WorldEdge = {
  key: string;
  from: string;
  to: string;
  relation: ExploreBranch["relation"];
  phase?: "entering" | "leaving";
};

type World = {
  nodes: Record<string, WorldNode>;
  edges: Record<string, WorldEdge>;
};

const NODE_WIDTH = 238;
const NODE_HEIGHT = 72;
/** Minimum gaps between card edges inside the map. */
const NODE_GAP_X = 18;
const NODE_GAP_Y = 20;
/** Radius of the innermost ring: focus half-width + gap + neighbour half-width. */
const RING_START = NODE_WIDTH + NODE_GAP_X;
/** Radial distance between concentric rings of neighbours. */
const RING_STEP = 230;
/** Keep each side's cards inside its own half-plane. */
const SIDE_MARGIN = 8;
/** Pill text metrics: keep these in sync with the card classes below. */
const NAME_MAX_WIDTH = 200;
const NAME_LINE_HEIGHT = 19;
const META_LINE_HEIGHT = 13;
const META_GAP = 4;
const CARD_GAP_X = 10;
const CARD_PAD_RIGHT = 12;
const CARD_BORDER = 2;
/** Horizontal space beside the text: avatar gap + right padding (border and avatar cancel out). */
const CARD_CHROME_X = CARD_GAP_X + CARD_PAD_RIGHT;
const NAME_FONT =
  '400 15px "Bahnschrift", "DIN Alternate", "Segoe UI", system-ui, -apple-system, sans-serif';
const META_FONT =
  '400 9px "Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace';
const NAME_TRACKING = 0.6;
const META_TRACKING = 0.9;
const MIN_ZOOM = 0.55;
const MAX_ZOOM = 2.5;
const FOCUS_ZOOM_MAX = 0.82;
/** Breathing room between the outermost framed card and the viewport edge. */
const FRAME_MARGIN = 14;
/** How long cards take to glide into their next slots. */
const LAYOUT_MS = 560;
/** How long the previous tree takes to dissolve before it is pruned. */
const DISSOLVE_MS = 600;
const DISSOLVE_CLEANUP_MS = 700;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function initials(name: string): string {
  const words = name.replace(/^the\s+/i, "").trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "?";
  const second = words[1]?.[0] ?? "";
  return (first + second).toUpperCase();
}

function NodeAvatar({ card, size = 36 }: { card: ExploreCard; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (!card.imageUrl || failed) {
    return (
      <span
        className="flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-smoke bg-night font-mono text-steel/70"
        style={{ width: size, height: size, fontSize: Math.max(8, size * 0.26) }}
        aria-hidden="true"
      >
        {initials(card.name)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={card.imageUrl}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  );
}

function edgeKey(from: string, to: string): string {
  return `${from}->${to}`;
}

function edgeFor(focusId: string, branch: ExploreBranch): WorldEdge {
  const from = branch.relation === "influencedBy" ? branch.card.id : focusId;
  const to = branch.relation === "influencedBy" ? focusId : branch.card.id;
  return { key: edgeKey(from, to), from, to, relation: branch.relation };
}

type CardMetrics = { width: number; height: number };
type CardSize = CardMetrics & { textWidth: number };
type Slot = CardMetrics & { x: number; y: number };

/** Deterministic fallback used during SSR before the browser can measure text. */
const FALLBACK_CARD_SIZE: CardSize = {
  width: NODE_WIDTH,
  height: NODE_HEIGHT,
  textWidth: NODE_WIDTH - NODE_HEIGHT - CARD_CHROME_X,
};

let measureCanvas: HTMLCanvasElement | null = null;

function metaLine(card: ExploreCard): string {
  return (
    [card.era, card.genres[0]].filter(Boolean).join(" · ") || card.bucketLabel
  );
}

function measureTextWidth(
  text: string,
  font: string,
  letterSpacing: number,
): number {
  if (typeof document === "undefined") return 0;
  measureCanvas ??= document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d");
  if (!ctx) return 0;
  ctx.font = font;
  const spacingCtx = ctx as CanvasRenderingContext2D & {
    letterSpacing?: string;
  };
  if ("letterSpacing" in spacingCtx) {
    spacingCtx.letterSpacing = `${letterSpacing}px`;
    return ctx.measureText(text).width;
  }
  return (
    ctx.measureText(text).width + Math.max(0, text.length - 1) * letterSpacing
  );
}

function countNameLines(
  name: string,
  font: string,
  letterSpacing: number,
  maxWidth: number,
): number {
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 1;
  let lines = 1;
  let current = "";
  const widthOf = (value: string) =>
    measureTextWidth(value, font, letterSpacing);

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (widthOf(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines += 1;
      current = "";
    }
    if (widthOf(word) <= maxWidth) {
      current = word;
      continue;
    }
    // A single word wider than the text box breaks character by character.
    for (const character of word) {
      if (!current || widthOf(current + character) <= maxWidth) {
        current += character;
      } else {
        lines += 1;
        current = character;
      }
    }
  }
  return lines;
}

/** Size a pill so the full name and primary genre fit without truncation. */
function measureCard(card: ExploreCard): CardSize {
  if (typeof document === "undefined") return FALLBACK_CARD_SIZE;
  const name = card.name.toUpperCase();
  const meta = metaLine(card).toUpperCase();
  const nameWidth = measureTextWidth(name, NAME_FONT, NAME_TRACKING);
  const metaWidth = measureTextWidth(meta, META_FONT, META_TRACKING);
  const textWidth = Math.ceil(
    Math.max(metaWidth, Math.min(nameWidth, NAME_MAX_WIDTH)),
  );
  const lines = countNameLines(name, NAME_FONT, NAME_TRACKING, textWidth);
  const textHeight =
    lines * NAME_LINE_HEIGHT + META_GAP + META_LINE_HEIGHT;
  const minInnerHeight = NODE_HEIGHT - CARD_BORDER;
  const innerHeight = Math.max(
    minInnerHeight,
    textHeight <= minInnerHeight ? textHeight : textHeight + 20,
  );
  const height = innerHeight + CARD_BORDER;
  // Avatar diameter tracks the pill height, so the photo stays concentric
  // with the rounded end cap even when a long name wraps.
  const avatar = height - CARD_BORDER;
  const width = CARD_BORDER + avatar + CARD_GAP_X + textWidth + CARD_PAD_RIGHT;
  return { width, height, textWidth };
}

function cardTextWidth(node: CardMetrics): number {
  return Math.max(0, node.width - node.height - CARD_CHROME_X);
}

/** Fit zoom so the innermost ring stays inside the viewport; outer rings pan in. */
function focusZoomFor(width: number, height: number): number {
  const fitX = (width / 2 - FRAME_MARGIN) / (RING_START + NODE_WIDTH / 2);
  const fitY = (height / 2 - FRAME_MARGIN) / (RING_START + NODE_HEIGHT / 2);
  return clamp(Math.min(fitX, fitY, FOCUS_ZOOM_MAX), MIN_ZOOM, FOCUS_ZOOM_MAX);
}

function cardsOverlap(a: Slot, b: Slot): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 + NODE_GAP_X &&
    Math.abs(a.y - b.y) < (a.height + b.height) / 2 + NODE_GAP_Y
  );
}

/**
 * Lay one side of the map out as concentric semicircular rings around the
 * focus. Descendants arc across the right half, ancestors across the left.
 *
 * Branches are placed in significance order: each takes the nearest free
 * slot, scanning rings from the centre outward and angles from the horizontal
 * axis toward the edge. Wider or wrapped pills therefore still pack cleanly.
 */
function layoutSide(
  items: CardMetrics[],
  direction: -1 | 1,
  originX: number,
  originY: number,
  focusSize: CardMetrics,
): Slot[] {
  if (items.length === 0) return [];
  const maxWidth = Math.max(...items.map((item) => item.width));
  const ringStart = Math.max(
    RING_START,
    (focusSize.width + maxWidth) / 2 + NODE_GAP_X,
  );
  const focusSlot: Slot = {
    x: originX,
    y: originY,
    width: focusSize.width,
    height: focusSize.height,
  };
  const placed: Slot[] = [];
  const step = (0.5 * Math.PI) / 180;

  for (const item of items) {
    let found: Slot | null = null;
    for (let ring = 0; ring < 64 && !found; ring += 1) {
      const radius = ringStart + ring * RING_STEP;
      const maxAngle = Math.acos(
        Math.min(1, (item.width / 2 + SIDE_MARGIN) / radius),
      );
      const tryAngle = (angle: number): Slot | null => {
        if (Math.abs(angle) > maxAngle + 1e-9) return null;
        const slot: Slot = {
          x: originX + direction * radius * Math.cos(angle),
          y: originY + radius * Math.sin(angle),
          width: item.width,
          height: item.height,
        };
        if (cardsOverlap(slot, focusSlot)) return null;
        if (placed.some((other) => cardsOverlap(other, slot))) return null;
        return slot;
      };

      let candidate = tryAngle(0);
      for (
        let angle = step;
        !candidate && angle <= maxAngle + 1e-9;
        angle += step
      ) {
        candidate = tryAngle(angle) ?? tryAngle(-angle);
      }
      found = candidate;
    }
    if (!found) {
      const radius = ringStart + 64 * RING_STEP;
      found = {
        x: originX + direction * radius,
        y: originY,
        width: item.width,
        height: item.height,
      };
    }
    placed.push(found);
  }

  return placed;
}

/** Push a new card down/up until it no longer overlaps existing cards. */
function resolveCollision(node: WorldNode, others: WorldNode[]) {
  for (let pass = 0; pass < 12; pass += 1) {
    let moved = false;
    for (const other of others) {
      if (other.id === node.id) continue;
      const dx = Math.abs(other.x - node.x);
      const dy = Math.abs(other.y - node.y);
      const minX = (other.width + node.width) / 2 + NODE_GAP_X;
      const minY = (other.height + node.height) / 2 + NODE_GAP_Y;
      if (dx < minX && dy < minY) {
        const push = minY - dy;
        node.y += node.y >= other.y ? push : -push;
        moved = true;
      }
    }
    if (!moved) break;
  }
}

function buildInitialWorld(
  initial: ExploreNeighborhood,
  measure: (card: ExploreCard) => CardSize,
): World {
  const focusSize = measure(initial.focus);
  const focusNode: WorldNode = {
    id: initial.focus.id,
    card: initial.focus,
    x: 0,
    y: 0,
    width: focusSize.width,
    height: focusSize.height,
  };
  const nodes: Record<string, WorldNode> = { [focusNode.id]: focusNode };
  const edges: Record<string, WorldEdge> = {};
  const all: WorldNode[] = [focusNode];

  const addSide = (branches: ExploreBranch[], direction: -1 | 1) => {
    const usable = branches.filter(
      (branch) => branch.card.id !== focusNode.id && !nodes[branch.card.id],
    );
    const sizes = usable.map((branch) => measure(branch.card));
    const slots = layoutSide(
      sizes,
      direction,
      focusNode.x,
      focusNode.y,
      focusNode,
    );
    usable.forEach((branch, index) => {
      const slot = slots[index];
      const node: WorldNode = {
        id: branch.card.id,
        card: branch.card,
        x: slot.x,
        y: slot.y,
        width: slot.width,
        height: slot.height,
      };
      resolveCollision(node, all);
      nodes[node.id] = node;
      all.push(node);
      const edge = edgeFor(focusNode.id, branch);
      if (edge.from !== edge.to) edges[edge.key] = edge;
    });
  };

  addSide(initial.ancestors, -1);
  addSide(initial.descendants, 1);
  return { nodes, edges };
}

/**
 * Build the next focus world.
 *
 * The clicked card becomes the new focus and keeps its world position. Its
 * neighbourhood is placed around it; the previous focus is retained and moved
 * into its new ancestor/descendant slot. Everything else from the previous
 * tree is marked as leaving so it can dissolve.
 */
function buildFocusWorld(
  current: World,
  nextFocus: WorldNode,
  previousFocusId: string,
  neighborhood: ExploreNeighborhood,
): World {
  const oldNodes = Object.values(current.nodes).filter((node) => node.phase !== "leaving");
  const oldEdges = Object.values(current.edges).filter((edge) => edge.phase !== "leaving");
  const oldById = new Map(oldNodes.map((node) => [node.id, node]));
  const previousFocus = oldById.get(previousFocusId);

  const ancestors = [...neighborhood.ancestors];
  const descendants = [...neighborhood.descendants];

  if (previousFocus && previousFocus.id !== nextFocus.id) {
    const inAncestors = ancestors.some((branch) => branch.card.id === previousFocus.id);
    const inDescendants = descendants.some((branch) => branch.card.id === previousFocus.id);
    if (!inAncestors && !inDescendants) {
      const oldEdge = oldEdges.find(
        (edge) =>
          (edge.from === previousFocus.id && edge.to === nextFocus.id) ||
          (edge.from === nextFocus.id && edge.to === previousFocus.id),
      );
      if (oldEdge) {
        if (oldEdge.from === previousFocus.id) {
          ancestors.push({ card: previousFocus.card, relation: "influencedBy" });
        } else {
          descendants.push({ card: previousFocus.card, relation: "influenced" });
        }
      }
    }
  }

  const nextNodes = new Map<string, WorldNode>();
  const nextEdges = new Map<string, WorldEdge>();
  nextNodes.set(nextFocus.id, { ...nextFocus, phase: undefined });

  const placeSide = (branches: ExploreBranch[], direction: -1 | 1) => {
    const usable = branches.filter((branch) => branch.card.id !== nextFocus.id);
    const sizes = usable.map((branch) => measureCard(branch.card));
    const slots = layoutSide(
      sizes,
      direction,
      nextFocus.x,
      nextFocus.y,
      nextFocus,
    );
    usable.forEach((branch, index) => {
      const slot = slots[index];
      const existing = oldById.get(branch.card.id);
      const node: WorldNode = existing
        ? {
            ...existing,
            x: slot.x,
            y: slot.y,
            width: slot.width,
            height: slot.height,
            phase: undefined,
          }
        : {
            id: branch.card.id,
            card: branch.card,
            x: slot.x,
            y: slot.y,
            width: slot.width,
            height: slot.height,
            phase: "entering",
          };
      resolveCollision(node, [nextFocus, ...nextNodes.values()]);
      nextNodes.set(node.id, node);

      const edge = edgeFor(nextFocus.id, branch);
      if (edge.from !== edge.to) {
        const existingEdge = oldEdges.find((item) => item.key === edge.key);
        nextEdges.set(edge.key, { ...edge, phase: existingEdge ? undefined : "entering" });
      }
    });
  };

  placeSide(ancestors, -1);
  placeSide(descendants, 1);

  // An older visited node that is not a direct neighbour stays as a context
  // card, but we do not invent an edge for it.
  if (
    previousFocus &&
    previousFocus.id !== nextFocus.id &&
    !nextNodes.has(previousFocus.id)
  ) {
    const direction = nextFocus.x < previousFocus.x ? 1 : -1;
    const node: WorldNode = {
      ...previousFocus,
      x:
        nextFocus.x +
        direction * ((nextFocus.width + previousFocus.width) / 2 + NODE_GAP_X),
      y: nextFocus.y,
      phase: undefined,
    };
    resolveCollision(node, [nextFocus, ...nextNodes.values()]);
    nextNodes.set(node.id, node);
  }

  for (const edge of oldEdges) {
    if (nextEdges.has(edge.key)) continue;
    if (nextNodes.has(edge.from) && nextNodes.has(edge.to)) {
      nextEdges.set(edge.key, { ...edge, phase: undefined });
    } else {
      nextEdges.set(edge.key, { ...edge, phase: "leaving" });
    }
  }

  for (const node of oldNodes) {
    if (!nextNodes.has(node.id)) nextNodes.set(node.id, { ...node, phase: "leaving" });
  }

  return {
    nodes: Object.fromEntries(nextNodes),
    edges: Object.fromEntries(nextEdges),
  };
}

/** Remove everything that finished dissolving and clear the entering markers. */
function finishTransition(world: World): World {
  const nodes = Object.values(world.nodes)
    .filter((node) => node.phase !== "leaving")
    .map((node) => ({ ...node, phase: undefined }));
  const nodeMap = Object.fromEntries(nodes.map((node) => [node.id, node]));
  const edges = Object.values(world.edges)
    .filter(
      (edge) =>
        edge.phase !== "leaving" && nodeMap[edge.from] !== undefined && nodeMap[edge.to] !== undefined,
    )
    .map((edge) => ({ ...edge, phase: undefined }));
  return { nodes: nodeMap, edges: Object.fromEntries(edges.map((edge) => [edge.key, edge])) };
}

function borderPoint(
  point: { x: number; y: number },
  towardX: number,
  towardY: number,
  width: number,
  height: number,
) {
  const dx = towardX - point.x;
  const dy = towardY - point.y;
  if (dx === 0 && dy === 0) return { x: point.x, y: point.y };
  const tx = dx === 0 ? Infinity : width / 2 / Math.abs(dx);
  const ty = dy === 0 ? Infinity : height / 2 / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: point.x + dx * t, y: point.y + dy * t };
}

/** Curved connector between two live positions, used while cards glide. */
function edgePath(
  from: { x: number; y: number },
  to: { x: number; y: number },
  fromNode: WorldNode,
  toNode: WorldNode,
) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const bend =
    Math.min(44, Math.max(10, length * 0.06)) *
    (fromNode.id < toNode.id ? 1 : -1);
  const controlX = (from.x + to.x) / 2 - (dy / length) * bend;
  const controlY = (from.y + to.y) / 2 + (dx / length) * bend;
  const source = borderPoint(
    from,
    controlX,
    controlY,
    fromNode.width,
    fromNode.height,
  );
  const sink = borderPoint(
    to,
    controlX,
    controlY,
    toNode.width,
    toNode.height,
  );
  return `M ${source.x} ${source.y} Q ${controlX} ${controlY} ${sink.x} ${sink.y}`;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

export default function ExploreMap({ initial }: { initial: ExploreNeighborhood }) {
  const router = useRouter();
  const [world, setWorld] = useState<World>(() =>
    buildInitialWorld(initial, () => FALLBACK_CARD_SIZE),
  );
  const [focusId, setFocusId] = useState(initial.focus.id);
  const [visited, setVisited] = useState<Set<string>>(() => new Set([initial.focus.id]));
  const [trail, setTrail] = useState([{ id: initial.focus.id, name: initial.focus.name }]);
  const [neighborhoods, setNeighborhoods] = useState<Record<string, ExploreNeighborhood>>({
    [initial.focus.id]: initial,
  });
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const focusIdRef = useRef(focusId);
  focusIdRef.current = focusId;
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const nodeElRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const edgeElRef = useRef<Map<string, SVGPathElement>>(new Map());
  const displayPosRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: 0.78 });
  const initializedRef = useRef(false);
  const measuredRef = useRef(false);
  const animRef = useRef<number | null>(null);
  const layoutAnimRef = useRef<number | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const focusRequestRef = useRef(0);
  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    camX: number;
    camY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const appliedCamera = useCallback(() => {
    const viewport = viewportRef.current;
    const worldElement = worldRef.current;
    if (!viewport || !worldElement) return;
    const { width, height } = viewport.getBoundingClientRect();
    const { x, y, zoom } = cameraRef.current;
    worldElement.style.transform = `translate3d(${width / 2 - x * zoom}px, ${
      height / 2 - y * zoom
    }px, 0) scale(${zoom})`;
  }, []);

  const animateCameraTo = useCallback(
    (x: number, y: number, zoom?: number) => {
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
      const start = { ...cameraRef.current };
      const target = { x, y, zoom: zoom ?? start.zoom };
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduceMotion) {
        cameraRef.current = target;
        appliedCamera();
        return;
      }
      const started = performance.now();
      const duration = 420;
      const step = (now: number) => {
        const t = Math.min(1, (now - started) / duration);
        const eased = easeInOutCubic(t);
        cameraRef.current = {
          x: start.x + (target.x - start.x) * eased,
          y: start.y + (target.y - start.y) * eased,
          zoom: start.zoom + (target.zoom - start.zoom) * eased,
        };
        appliedCamera();
        if (t < 1) animRef.current = requestAnimationFrame(step);
        else animRef.current = null;
      };
      animRef.current = requestAnimationFrame(step);
    },
    [appliedCamera],
  );

  useLayoutEffect(() => {
    appliedCamera();
    const viewport = viewportRef.current;
    if (!viewport) return;
    const measure = () => {
      if (!initializedRef.current) {
        cameraRef.current.zoom = focusZoomFor(
          viewport.clientWidth,
          viewport.clientHeight,
        );
        initializedRef.current = true;
      }
      appliedCamera();
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [appliedCamera]);

  // The first render uses deterministic fallback sizes so server HTML and
  // hydration match; once mounted, measure the real text and rebuild before paint.
  useLayoutEffect(() => {
    if (measuredRef.current) return;
    measuredRef.current = true;
    displayPosRef.current = new Map();
    setWorld(buildInitialWorld(initial, measureCard));
  }, [initial]);

  /**
   * Glide every card from where it is on screen to its new slot, and keep the
   * edges attached to the moving cards. Positions are written straight to the
   * DOM so the tween never re-renders React.
   */
  useLayoutEffect(() => {
    if (layoutAnimRef.current !== null) {
      cancelAnimationFrame(layoutAnimRef.current);
      layoutAnimRef.current = null;
    }

    const targets = new Map<string, { x: number; y: number }>();
    for (const node of Object.values(world.nodes)) {
      targets.set(node.id, { x: node.x, y: node.y });
    }

    const activeFocusId = focusIdRef.current;
    const focusTarget = targets.get(activeFocusId);
    const starts = new Map<string, { x: number; y: number }>();
    let moving = false;
    for (const [id, target] of targets) {
      const previous = displayPosRef.current.get(id);
      if (previous) {
        starts.set(id, { ...previous });
        if (Math.hypot(previous.x - target.x, previous.y - target.y) > 0.5) {
          moving = true;
        }
        continue;
      }
      const node = world.nodes[id];
      if (node?.phase === "entering" && focusTarget && id !== activeFocusId) {
        // New neighbours grow out of the focused star instead of popping in.
        starts.set(id, {
          x: focusTarget.x + (target.x - focusTarget.x) * 0.18,
          y: focusTarget.y + (target.y - focusTarget.y) * 0.18,
        });
        moving = true;
        continue;
      }
      starts.set(id, { ...target });
    }

    const apply = (positions: Map<string, { x: number; y: number }>) => {
      for (const [id, position] of positions) {
        const element = nodeElRef.current.get(id);
        const node = world.nodes[id];
        if (element && node) {
          element.style.transform = `translate3d(${position.x - node.width / 2}px, ${
            position.y - node.height / 2
          }px, 0)`;
        }
      }
      for (const edge of Object.values(world.edges)) {
        const from = positions.get(edge.from);
        const to = positions.get(edge.to);
        const fromNode = world.nodes[edge.from];
        const toNode = world.nodes[edge.to];
        if (!from || !to || !fromNode || !toNode) continue;
        edgeElRef.current
          .get(edge.key)
          ?.setAttribute("d", edgePath(from, to, fromNode, toNode));
      }
    };

    const settle = () => {
      displayPosRef.current = new Map(targets);
      apply(targets);
    };

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!moving || reduceMotion) {
      settle();
      return;
    }

    displayPosRef.current = new Map(starts);
    apply(starts);

    const started = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - started) / LAYOUT_MS);
      const eased = easeInOutCubic(t);
      const positions = new Map<string, { x: number; y: number }>();
      for (const [id, start] of starts) {
        const target = targets.get(id);
        if (!target) continue;
        positions.set(id, {
          x: start.x + (target.x - start.x) * eased,
          y: start.y + (target.y - start.y) * eased,
        });
      }
      displayPosRef.current = positions;
      apply(positions);
      if (t < 1) layoutAnimRef.current = requestAnimationFrame(step);
      else layoutAnimRef.current = null;
    };
    layoutAnimRef.current = requestAnimationFrame(step);
  }, [world]);

  useEffect(() => {
    return () => {
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
      if (layoutAnimRef.current !== null) cancelAnimationFrame(layoutAnimRef.current);
      if (transitionTimerRef.current !== null) window.clearTimeout(transitionTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const camera = cameraRef.current;
      const worldX = camera.x + (pointerX - rect.width / 2) / camera.zoom;
      const worldY = camera.y + (pointerY - rect.height / 2) / camera.zoom;
      const nextZoom = clamp(
        camera.zoom * Math.exp(-event.deltaY * 0.0015),
        MIN_ZOOM,
        MAX_ZOOM,
      );
      cameraRef.current = {
        x: worldX - (pointerX - rect.width / 2) / nextZoom,
        y: worldY - (pointerY - rect.height / 2) / nextZoom,
        zoom: nextZoom,
      };
      appliedCamera();
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [appliedCamera]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const pan = panRef.current;
      if (!pan || pan.pointerId !== event.pointerId) return;
      const dx = event.clientX - pan.startX;
      const dy = event.clientY - pan.startY;
      if (!pan.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        pan.moved = true;
      }
      cameraRef.current = {
        ...cameraRef.current,
        x: pan.camX - dx / cameraRef.current.zoom,
        y: pan.camY - dy / cameraRef.current.zoom,
      };
      appliedCamera();
    };
    const onUp = (event: PointerEvent) => {
      const pan = panRef.current;
      if (!pan || pan.pointerId !== event.pointerId) return;
      panRef.current = null;
      if (pan.moved) {
        // Swallow the click that the drag gesture is about to emit.
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [appliedCamera]);

  const onViewportPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (animRef.current !== null) {
      cancelAnimationFrame(animRef.current);
      animRef.current = null;
    }
    panRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      camX: cameraRef.current.x,
      camY: cameraRef.current.y,
      moved: false,
    };
  };

  const zoomBy = (factor: number) => {
    const camera = cameraRef.current;
    cameraRef.current = {
      ...camera,
      zoom: clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM),
    };
    appliedCamera();
  };

  const focusById = (id: string, openDetails = false) => {
    const node = world.nodes[id];
    if (!node || node.phase === "leaving") {
      if (!node) router.push(`/explore?artist=${encodeURIComponent(id)}`);
      return;
    }
    const previousFocusId = focusId;
    if (id === previousFocusId) {
      animateCameraTo(node.x, node.y);
      if (openDetails) setDetailsOpen(true);
      return;
    }

    setFocusId(id);
    setVisited((current) => new Set(current).add(id));
    setTrail((current) => {
      // Navigating back to an earlier step trims the trail to that point.
      const index = current.findIndex((step) => step.id === id);
      if (index >= 0) return current.slice(0, index + 1);
      return [...current, { id, name: node.card.name }].slice(-8);
    });
    if (openDetails) setDetailsOpen(true);

    const viewportWidth =
      viewportRef.current?.clientWidth ?? (typeof window === "undefined" ? 1280 : window.innerWidth);
    const viewportHeight =
      viewportRef.current?.clientHeight ??
      (typeof window === "undefined" ? 720 : Math.max(360, window.innerHeight - 125));
    const frameZoom = focusZoomFor(viewportWidth, viewportHeight);
    animateCameraTo(node.x, node.y, frameZoom);

    const requestId = ++focusRequestRef.current;
    const transition = (neighborhood: ExploreNeighborhood) => {
      if (focusRequestRef.current !== requestId) return;
      setWorld((current) =>
        buildFocusWorld(current, node, previousFocusId, neighborhood),
      );
      setNeighborhoods((current) => ({ ...current, [id]: neighborhood }));
      if (transitionTimerRef.current !== null) window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = window.setTimeout(() => {
        transitionTimerRef.current = null;
        setWorld((current) => finishTransition(current));
      }, DISSOLVE_CLEANUP_MS);
    };

    const cached = neighborhoods[id];
    if (cached) {
      transition(cached);
      return;
    }

    setLoading(true);
    exploreNeighborhoodAction(id, {
      ancestorLimit: EXPLORE_SIDE_LIMIT,
      descendantLimit: EXPLORE_SIDE_LIMIT,
    })
      .then(transition)
      .catch(() => {
        if (focusRequestRef.current === requestId) {
          setMessage("Could not load this neighbourhood.");
        }
      })
      .finally(() => {
        if (focusRequestRef.current === requestId) setLoading(false);
      });
  };

  const recenter = () => {
    const node = world.nodes[focusId];
    if (node) animateCameraTo(node.x, node.y);
  };

  const handleSearch = async (value: string) => {
    setSearching(true);
    setMessage(null);
    try {
      const result = await resolveArtistAction(value);
      if (result.status === "found") {
        if (world.nodes[result.id]) {
          focusById(result.id, true);
        } else {
          router.push(`/explore?artist=${encodeURIComponent(result.id)}`);
        }
      } else {
        setMessage(
          result.suggestions.length
            ? "No exact match — try a different spelling."
            : "No artist matches that name.",
        );
      }
    } catch {
      setMessage("Search failed — try again.");
    } finally {
      setSearching(false);
    }
  };

  const focusCard = world.nodes[focusId]?.card ?? initial.focus;
  const selectedNeighborhood = neighborhoods[focusId];
  const nodes = Object.values(world.nodes);
  const edges = Object.values(world.edges);
  const activeNodeId = hoveredId ?? focusId;

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <header className="shrink-0 border-b border-smoke bg-night/90">
        <div className="mx-auto flex w-full max-w-[1500px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-3">
            <Logo />
            <span>
              <span className="block font-display text-2xl uppercase leading-none tracking-[0.16em] text-bone">
                Lineage
              </span>
              <span className="mt-1 block font-mono text-[9px] uppercase tracking-[0.3em] text-steel/70">
                Influence map
              </span>
            </span>
          </Link>
          <div className="flex items-center gap-1.5">
            <Button
              type="text"
              href="/"
              className="!font-mono !text-[9px] !uppercase !tracking-[0.16em] !text-parchment/70 hover:!text-bone"
            >
              Play
            </Button>
            <Button
              type="primary"
              href="/explore"
              className="!font-mono !text-[9px] !uppercase !tracking-[0.16em]"
            >
              Explore
            </Button>
          </div>
        </div>
      </header>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-smoke bg-night/80 px-3 py-2">
        <Input.Search
          size="small"
          placeholder="Jump to an artist"
          allowClear
          loading={searching}
          onSearch={(value) => void handleSearch(value)}
          className="!w-[220px]"
        />
        <Button
          size="small"
          type="text"
          disabled={!focusCard}
          onClick={() => setDetailsOpen(true)}
          className="!font-mono !text-[8px] !uppercase !tracking-[0.14em] !text-parchment/70 hover:!text-bone"
        >
          Details
        </Button>
        <Button
          size="small"
          type="text"
          onClick={recenter}
          className="!font-mono !text-[8px] !uppercase !tracking-[0.14em] !text-parchment/70 hover:!text-bone"
        >
          Recenter
        </Button>
        <div className="ml-auto min-w-0 max-w-[55%] overflow-x-auto whitespace-nowrap [&_.ant-breadcrumb-list]:!flex-nowrap">
          <Breadcrumb
            items={trail.map((step) => ({
              title: (
                <button
                  type="button"
                  onClick={() => focusById(step.id)}
                  className="font-mono text-[8px] uppercase tracking-[0.14em] text-steel/70 transition hover:text-bone"
                >
                  {step.name}
                </button>
              ),
            }))}
          />
        </div>
      </div>

      <main className="relative min-h-0 flex-1 overflow-hidden">
        <div
          ref={viewportRef}
          className="absolute inset-0 cursor-grab touch-none select-none bg-[#08101d] active:cursor-grabbing"
          onPointerDown={onViewportPointerDown}
          onDragStart={(event) => event.preventDefault()}
          onMouseOver={(event) => {
            const card = (event.target as HTMLElement).closest<HTMLElement>(
              "button[data-node-id]",
            );
            setHoveredId(card?.dataset.nodeId ?? null);
          }}
          onMouseLeave={() => setHoveredId(null)}
        >
          <div
            ref={worldRef}
            className="absolute left-0 top-0 origin-top-left will-change-transform"
          >
            <svg
              className="pointer-events-none absolute left-0 top-0 overflow-visible"
              width={1}
              height={1}
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="map-arrow-ancestor"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto"
                  markerUnits="userSpaceOnUse"
                >
                  <path d="M 0 0 L 9 5 L 0 10 Z" fill="#f5a524" />
                </marker>
                <marker
                  id="map-arrow-descendant"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto"
                  markerUnits="userSpaceOnUse"
                >
                  <path d="M 0 0 L 9 5 L 0 10 Z" fill="#38d6d0" />
                </marker>
                <marker
                  id="map-arrow-muted"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto"
                  markerUnits="userSpaceOnUse"
                >
                  <path d="M 0 0 L 9 5 L 0 10 Z" fill="rgba(125,142,169,0.5)" />
                </marker>
              </defs>
              {edges.map((edge) => {
                const from = world.nodes[edge.from];
                const to = world.nodes[edge.to];
                if (!from || !to) return null;
                const active =
                  edge.from === activeNodeId || edge.to === activeNodeId;
                const ancestor = edge.relation === "influencedBy";
                const leaving = edge.phase === "leaving";
                const entering = edge.phase === "entering";
                return (
                  <g
                    key={edge.key}
                    className={entering ? "map-edge-entering" : undefined}
                    style={{
                      opacity: leaving ? 0 : 1,
                      transition: `opacity ${DISSOLVE_MS}ms ease`,
                    }}
                  >
                    <path
                      ref={(element) => {
                        if (element) edgeElRef.current.set(edge.key, element);
                        else edgeElRef.current.delete(edge.key);
                      }}
                      fill="none"
                      strokeWidth={active ? 1.6 : 1}
                      strokeDasharray={ancestor ? "5 5" : undefined}
                      strokeLinecap="round"
                      markerEnd={
                        active
                          ? `url(#map-arrow-${ancestor ? "ancestor" : "descendant"})`
                          : "url(#map-arrow-muted)"
                      }
                      style={{
                        stroke: active
                          ? ancestor
                            ? "rgba(245,165,36,0.82)"
                            : "rgba(56,214,208,0.82)"
                          : "rgba(125,142,169,0.5)",
                        opacity: active ? 1 : 0.45,
                        transition:
                          "stroke 280ms ease, opacity 280ms ease, stroke-width 280ms ease",
                      }}
                    />
                  </g>
                );
              })}
            </svg>

            {nodes.map((node) => {
              const isFocus = node.id === focusId;
              const isVisited = visited.has(node.id);
              const leaving = node.phase === "leaving";
              const entering = node.phase === "entering" && !leaving;
              return (
                <button
                  key={node.id}
                  type="button"
                  ref={(element) => {
                    if (element) nodeElRef.current.set(node.id, element);
                    else nodeElRef.current.delete(node.id);
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (suppressClickRef.current) return;
                    focusById(node.id);
                  }}
                  data-node-id={node.id}
                  aria-label={`Explore ${node.card.name}`}
                  title={`${node.card.name}${
                    node.card.era ? ` · ${node.card.era}` : ""
                  }`}
                  className={`absolute flex items-center gap-2.5 rounded-full border py-0 pl-0 pr-3 text-left shadow-card outline-none focus-visible:ring-2 focus-visible:ring-cyan/60 ${
                    leaving ? "pointer-events-none" : ""
                  } ${entering ? "map-node-entering" : ""} ${
                    isFocus
                      ? "border-cyan bg-cyan/[0.08] shadow-[0_0_28px_rgba(56,214,208,0.2)]"
                      : isVisited
                        ? "border-cyan/40 bg-coal/95 hover:border-cyan/70"
                        : "border-smoke bg-coal/95 hover:border-steel/70"
                  }`}
                  style={{
                    width: node.width,
                    height: node.height,
                    opacity: leaving ? 0 : 1,
                    transition: `opacity ${DISSOLVE_MS}ms ease, border-color 200ms ease, background-color 200ms ease`,
                    willChange: "transform",
                  }}
                >
                  <NodeAvatar card={node.card} size={node.height - CARD_BORDER} />
                  <span
                    className="flex shrink-0 flex-col justify-center"
                    style={{ width: cardTextWidth(node) }}
                  >
                    <span className="block whitespace-normal break-words font-display text-[15px] uppercase leading-[19px] tracking-[0.04em] text-bone">
                      {node.card.name}
                    </span>
                    <span className="mt-1 block whitespace-nowrap font-mono text-[9px] uppercase leading-[13px] tracking-[0.1em] text-steel/70">
                      {metaLine(node.card)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {message ? (
          <Alert
            className="absolute bottom-3 left-3 z-30 max-w-sm"
            type="warning"
            showIcon
            message={message}
            closable
            onClose={() => setMessage(null)}
          />
        ) : null}

        <div className="pointer-events-none absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-none border border-smoke/60 bg-night/70 px-2.5 py-1 font-mono text-[8px] uppercase tracking-[0.16em] text-steel/60">
          Drag to pan · Scroll to zoom · Click a card to focus
        </div>

        {loading ? (
          <div className="pointer-events-none absolute bottom-4 right-20 z-30 flex items-center gap-2 border border-smoke bg-night/90 px-2 py-1.5">
            <Spin size="small" />
            <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-steel/70">
              Loading
            </span>
          </div>
        ) : null}

        <FloatButton.Group shape="square" style={{ right: 24, bottom: 24 }}>
          <FloatButton
            tooltip="Zoom in"
            icon={<span className="font-mono text-sm">+</span>}
            onClick={() => zoomBy(1.2)}
          />
          <FloatButton
            tooltip="Zoom out"
            icon={<span className="font-mono text-sm">−</span>}
            onClick={() => zoomBy(1 / 1.2)}
          />
          <FloatButton
            tooltip="Recenter"
            type="primary"
            icon={<span className="font-mono text-sm">◎</span>}
            onClick={recenter}
          />
        </FloatButton.Group>
      </main>

      <Drawer
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        width={400}
        title={
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-cyan">
            Artist details
          </span>
        }
        styles={{ body: { padding: 16 } }}
      >
        <div className="flex items-start gap-3">
          <NodeAvatar card={focusCard} size={56} />
          <div className="min-w-0">
            <h2 className="font-display text-xl uppercase leading-none tracking-[0.04em] text-bone">
              {focusCard.name}
            </h2>
            <p className="mt-1 font-mono text-[8px] uppercase tracking-[0.12em] text-steel/70">
              {[focusCard.era, focusCard.origin].filter(Boolean).join(" · ") || "unclassified"}
            </p>
            <div className="mt-2 flex flex-wrap gap-1">
              <Tag className="!m-0 !border-smoke !bg-night/60 !font-mono !text-[8px] !uppercase !tracking-[0.1em] !text-parchment/70">
                {focusCard.bucketLabel}
              </Tag>
              {focusCard.genres.map((genre) => (
                <Tag
                  key={genre}
                  className="!m-0 !border-smoke !bg-night/60 !font-mono !text-[8px] !uppercase !tracking-[0.1em] !text-steel/70"
                >
                  {genre}
                </Tag>
              ))}
              <Tag className="!m-0 !border-smoke !bg-night/60 !font-mono !text-[8px] !uppercase !tracking-[0.1em] !text-steel/70">
                {focusCard.degree} links
              </Tag>
            </div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4">
          {[
            {
              key: "ancestors" as const,
              label: "Ancestors",
              list: selectedNeighborhood?.ancestors ?? [],
              total: selectedNeighborhood?.ancestorTotal ?? 0,
            },
            {
              key: "descendants" as const,
              label: "Descendants",
              list: selectedNeighborhood?.descendants ?? [],
              total: selectedNeighborhood?.descendantTotal ?? 0,
            },
          ].map(({ key, label, list, total }) => (
            <div key={key}>
              <p className="mb-1 font-mono text-[8px] uppercase tracking-[0.16em] text-steel/60">
                {label} · {total}
              </p>
              <List
                size="small"
                split={false}
                dataSource={list}
                locale={{ emptyText: selectedNeighborhood ? "None loaded" : "Loading…" }}
                renderItem={(branch) => (
                  <List.Item className="!px-0 !py-1">
                    <button
                      type="button"
                      onClick={() => focusById(branch.card.id)}
                      className="flex w-full items-center gap-1.5 text-left"
                    >
                      <NodeAvatar card={branch.card} size={24} />
                      <span className="truncate font-display text-[11px] uppercase leading-tight text-bone">
                        {branch.card.name}
                      </span>
                    </button>
                  </List.Item>
                )}
              />
            </div>
          ))}
        </div>

        <p className="mt-5 border-t border-smoke pt-3 font-mono text-[8px] uppercase leading-relaxed tracking-[0.12em] text-steel/45">
          Focus a card on the map to load its neighbours. Drag to pan, scroll or pinch to zoom.
        </p>
      </Drawer>
    </div>
  );
}
