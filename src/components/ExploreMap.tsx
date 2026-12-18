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

type Slot = { x: number; y: number };

/** Fit zoom so the innermost ring stays inside the viewport; outer rings pan in. */
function focusZoomFor(width: number, height: number): number {
  const fitX = (width / 2 - FRAME_MARGIN) / (RING_START + NODE_WIDTH / 2);
  const fitY = (height / 2 - FRAME_MARGIN) / (RING_START + NODE_HEIGHT / 2);
  return clamp(Math.min(fitX, fitY, FOCUS_ZOOM_MAX), MIN_ZOOM, FOCUS_ZOOM_MAX);
}

/**
 * Lay one side of the map out as concentric semicircular rings around the
 * focus. Descendants arc across the right half, ancestors across the left.
 *
 * Slots are returned nearest-first (ring by ring, and inside a ring from the
 * horizontal axis outward), so the most significant artists sit closest to the
 * centre while the rest ripple outward off-screen.
 */
function layoutSide(
  count: number,
  direction: -1 | 1,
  originX: number,
  originY: number,
): Slot[] {
  if (count <= 0) return [];
  const minX = NODE_WIDTH + NODE_GAP_X;
  const minY = NODE_HEIGHT + NODE_GAP_Y;
  const overlaps = (a: Slot, b: Slot) =>
    Math.abs(a.x - b.x) < minX && Math.abs(a.y - b.y) < minY;
  const slots: Slot[] = [];

  for (let ring = 0; slots.length < count && ring < 64; ring += 1) {
    const radius = RING_START + ring * RING_STEP;
    const maxAngle = Math.acos(
      Math.min(1, (NODE_WIDTH / 2 + SIDE_MARGIN) / radius),
    );
    const ringSlots: Slot[] = [];
    const tryAdd = (angle: number) => {
      if (Math.abs(angle) > maxAngle + 1e-9) return;
      const slot: Slot = {
        x: originX + direction * radius * Math.cos(angle),
        y: originY + radius * Math.sin(angle),
      };
      if (slots.some((other) => overlaps(other, slot))) return;
      if (ringSlots.some((other) => overlaps(other, slot))) return;
      ringSlots.push(slot);
    };

    // Grow outward from the horizontal axis so the ring stays symmetric.
    tryAdd(0);
    const step = (0.5 * Math.PI) / 180;
    for (let angle = step; angle <= maxAngle + 1e-9; angle += step) {
      if (ringSlots.length >= count - slots.length) break;
      tryAdd(angle);
      if (ringSlots.length >= count - slots.length) break;
      tryAdd(-angle);
    }

    ringSlots.sort(
      (a, b) => Math.abs(a.y - originY) - Math.abs(b.y - originY),
    );
    slots.push(...ringSlots);
  }

  return slots.slice(0, count);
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

function buildInitialWorld(initial: ExploreNeighborhood): World {
  const focusNode: WorldNode = {
    id: initial.focus.id,
    card: initial.focus,
    x: 0,
    y: 0,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
  };
  const nodes: Record<string, WorldNode> = { [focusNode.id]: focusNode };
  const edges: Record<string, WorldEdge> = {};
  const all: WorldNode[] = [focusNode];

  const addSide = (branches: ExploreBranch[], direction: -1 | 1) => {
    const slots = layoutSide(
      branches.length,
      direction,
      focusNode.x,
      focusNode.y,
    );
    branches.forEach((branch, index) => {
      if (branch.card.id === focusNode.id || nodes[branch.card.id]) return;
      const node: WorldNode = {
        id: branch.card.id,
        card: branch.card,
        x: slots[index].x,
        y: slots[index].y,
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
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
    const slots = layoutSide(
      branches.length,
      direction,
      nextFocus.x,
      nextFocus.y,
    );
    branches.forEach((branch, index) => {
      if (branch.card.id === nextFocus.id) return;
      const existing = oldById.get(branch.card.id);
      const node: WorldNode = existing
        ? {
            ...existing,
            x: slots[index].x,
            y: slots[index].y,
            phase: undefined,
          }
        : {
            id: branch.card.id,
            card: branch.card,
            x: slots[index].x,
            y: slots[index].y,
            width: NODE_WIDTH,
            height: NODE_HEIGHT,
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
      x: nextFocus.x + direction * (NODE_WIDTH + NODE_GAP_X),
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
) {
  const dx = towardX - point.x;
  const dy = towardY - point.y;
  if (dx === 0 && dy === 0) return { x: point.x, y: point.y };
  const tx = dx === 0 ? Infinity : NODE_WIDTH / 2 / Math.abs(dx);
  const ty = dy === 0 ? Infinity : NODE_HEIGHT / 2 / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: point.x + dx * t, y: point.y + dy * t };
}

/** Curved connector between two live positions, used while cards glide. */
function edgePath(
  from: { x: number; y: number },
  to: { x: number; y: number },
  fromId: string,
  toId: string,
) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const bend = Math.min(44, Math.max(10, length * 0.06)) * (fromId < toId ? 1 : -1);
  const controlX = (from.x + to.x) / 2 - (dy / length) * bend;
  const controlY = (from.y + to.y) / 2 + (dx / length) * bend;
  const source = borderPoint(from, controlX, controlY);
  const sink = borderPoint(to, controlX, controlY);
  return `M ${source.x} ${source.y} Q ${controlX} ${controlY} ${sink.x} ${sink.y}`;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

export default function ExploreMap({ initial }: { initial: ExploreNeighborhood }) {
  const router = useRouter();
  const [world, setWorld] = useState<World>(() => buildInitialWorld(initial));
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
        if (element) {
          element.style.transform = `translate3d(${position.x - NODE_WIDTH / 2}px, ${
            position.y - NODE_HEIGHT / 2
          }px, 0)`;
        }
      }
      for (const edge of Object.values(world.edges)) {
        const from = positions.get(edge.from);
        const to = positions.get(edge.to);
        if (!from || !to) continue;
        edgeElRef.current
          .get(edge.key)
          ?.setAttribute("d", edgePath(from, to, edge.from, edge.to));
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
                      stroke={
                        active
                          ? ancestor
                            ? "rgba(245,165,36,0.82)"
                            : "rgba(56,214,208,0.82)"
                          : ancestor
                            ? "rgba(245,165,36,0.24)"
                            : "rgba(56,214,208,0.22)"
                      }
                      strokeWidth={active ? 1.6 : 1}
                      strokeDasharray={ancestor ? "5 5" : undefined}
                      strokeLinecap="round"
                      markerEnd={`url(#map-arrow-${ancestor ? "ancestor" : "descendant"})`}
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
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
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
                  <NodeAvatar card={node.card} size={NODE_HEIGHT - 2} />
                  <span className="min-w-0">
                    <span className="block truncate font-display text-[15px] uppercase leading-tight tracking-[0.04em] text-bone">
                      {node.card.name}
                    </span>
                    <span className="mt-1 block truncate font-mono text-[9px] uppercase tracking-[0.1em] text-steel/70">
                      {[node.card.era, node.card.genres[0]]
                        .filter(Boolean)
                        .join(" · ") || node.card.bucketLabel}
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
