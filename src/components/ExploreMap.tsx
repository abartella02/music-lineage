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
import { Alert, Button, Drawer, FloatButton, Input, List, Spin, Tag } from "antd";
import {
  exploreGraphRegionAction,
  exploreLocateAction,
  exploreNeighborhoodAction,
  resolveArtistAction,
} from "@/app/actions";
import Logo from "./Logo";
import type {
  ExploreBranch,
  ExploreCard,
  ExploreGraphBounds,
  ExploreMapInitial,
  ExploreMapNode,
  ExploreMapPoint,
  ExploreMapRegion,
  ExploreNeighborhood,
} from "@/lib/engine/explore-types";

type Camera = { x: number; y: number; zoom: number };

type LoadedEdge = {
  key: string;
  from: string;
  to: string;
};

type LoadedGraph = {
  nodes: Record<string, ExploreMapNode>;
  points: Record<string, ExploreMapPoint>;
  edges: Record<string, LoadedEdge>;
};

type HighlightEdge = {
  from: ExploreMapPoint;
  to: ExploreMapPoint;
  ancestor: boolean;
};

type EdgeSegment = {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  hash: number;
};

function hashEdge(key: string): number {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 1274126177);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967295;
}

const NODE_WIDTH = 190;
const NODE_HEIGHT = 58;
const MIN_ZOOM = 0.03;
const MAX_ZOOM = 2.2;
const DETAIL_ZOOM = 0.6;
/** Only the constellation around the camera centre is rendered. */
const RENDER_RADIUS_MIN = 700;
const RENDER_RADIUS_MAX = 3000;
const RENDER_RADIUS_FACTOR = 1.12;
const RENDER_RADIUS_PADDING = 1.16;
const MINIMAP_W = 188;
const MINIMAP_H = 138;
const MINIMAP_PAD = 8;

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
        className="flex shrink-0 items-center justify-center border border-smoke bg-night font-mono text-steel/70"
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
      className="shrink-0 object-cover"
      style={{ width: size, height: size }}
    />
  );
}

function inBounds(
  point: { x: number; y: number },
  bounds: ExploreGraphBounds,
  expand = 0,
): boolean {
  const marginX = (bounds.maxX - bounds.minX) * expand;
  const marginY = (bounds.maxY - bounds.minY) * expand;
  return (
    point.x >= bounds.minX - marginX &&
    point.x <= bounds.maxX + marginX &&
    point.y >= bounds.minY - marginY &&
    point.y <= bounds.maxY + marginY
  );
}

function coversBounds(outer: ExploreGraphBounds, inner: ExploreGraphBounds): boolean {
  return (
    outer.minX <= inner.minX &&
    outer.maxX >= inner.maxX &&
    outer.minY <= inner.minY &&
    outer.maxY >= inner.maxY
  );
}

function toLoadedGraph(region: ExploreMapRegion): LoadedGraph {
  const nodes: Record<string, ExploreMapNode> = {};
  for (const node of region.nodes) nodes[node.id] = node;
  const points: Record<string, ExploreMapPoint> = {};
  for (const point of region.points) points[point.id] = point;
  const edges: Record<string, LoadedEdge> = {};
  for (const [fromIndex, toIndex] of region.edges) {
    const from = region.points[fromIndex];
    const to = region.points[toIndex];
    if (!from || !to) continue;
    const key = `${from.id}->${to.id}`;
    edges[key] = { key, from: from.id, to: to.id };
  }
  return { nodes, points, edges };
}

/** Merge one paged slice and drop cards/edges that are far behind the camera. */
function mergeRegion(
  current: LoadedGraph,
  region: ExploreMapRegion,
  bounds: ExploreGraphBounds,
): LoadedGraph {
  const nodes: Record<string, ExploreMapNode> = {};
  for (const node of Object.values(current.nodes)) {
    if (inBounds(node, bounds, 0.3)) nodes[node.id] = node;
  }
  for (const node of region.nodes) nodes[node.id] = node;

  const points: Record<string, ExploreMapPoint> = { ...current.points };
  for (const point of region.points) points[point.id] = point;

  const edges: Record<string, LoadedEdge> = {};
  for (const edge of Object.values(current.edges)) {
    const from = points[edge.from];
    const to = points[edge.to];
    if (!from || !to) continue;
    if (inBounds(from, bounds, 0.4) || inBounds(to, bounds, 0.4)) {
      edges[edge.key] = edge;
    }
  }
  for (const [fromIndex, toIndex] of region.edges) {
    const from = region.points[fromIndex];
    const to = region.points[toIndex];
    if (!from || !to) continue;
    const key = `${from.id}->${to.id}`;
    edges[key] = { key, from: from.id, to: to.id };
  }

  const used = new Set<string>(Object.keys(nodes));
  for (const edge of Object.values(edges)) {
    used.add(edge.from);
    used.add(edge.to);
  }
  for (const id of Object.keys(points)) {
    if (!used.has(id)) delete points[id];
  }

  return { nodes, points, edges };
}

function renderRadiusFor(width: number, height: number, zoom: number): number {
  const halfDiagonal = Math.hypot(width / (2 * zoom), height / (2 * zoom));
  return clamp(
    halfDiagonal * RENDER_RADIUS_FACTOR,
    RENDER_RADIUS_MIN,
    RENDER_RADIUS_MAX,
  );
}

function minimapMapper(bounds: ExploreGraphBounds) {
  const bw = Math.max(1, bounds.maxX - bounds.minX);
  const bh = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.min(
    (MINIMAP_W - MINIMAP_PAD * 2) / bw,
    (MINIMAP_H - MINIMAP_PAD * 2) / bh,
  );
  const offsetX = (MINIMAP_W - bw * scale) / 2;
  const offsetY = (MINIMAP_H - bh * scale) / 2;
  return {
    scale,
    toMap: (x: number, y: number) => ({
      x: offsetX + (x - bounds.minX) * scale,
      y: offsetY + (y - bounds.minY) * scale,
    }),
    toWorld: (mx: number, my: number) => ({
      x: bounds.minX + (mx - offsetX) / scale,
      y: bounds.minY + (my - offsetY) / scale,
    }),
  };
}

export default function ExploreMap({ initial }: { initial: ExploreMapInitial }) {
  const router = useRouter();
  const [loaded, setLoaded] = useState<LoadedGraph>(() => toLoadedGraph(initial.region));
  const [selection, setSelection] = useState<ExploreMapNode>(initial.focus);
  const [neighborhoods, setNeighborhoods] = useState<Record<string, ExploreNeighborhood>>({});
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [detailed, setDetailed] = useState(true);

  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement>(null);
  const minimapBgRef = useRef<HTMLCanvasElement | null>(null);
  const overviewRef = useRef(initial.overview);

  const cameraRef = useRef<Camera>({
    x: initial.focus.x,
    y: initial.focus.y,
    zoom: 0.78,
  });
  const initializedRef = useRef(false);
  const animRef = useRef<number | null>(null);
  const loadTimerRef = useRef<number | null>(null);
  const regionRequestRef = useRef(0);
  const lastQueryRef = useRef<{ bounds: ExploreGraphBounds; detail: boolean } | null>(null);
  const loadedRef = useRef(loaded);
  const edgeListRef = useRef<EdgeSegment[]>([]);
  const highlightRef = useRef<HighlightEdge[]>([]);
  const activeIdRef = useRef<string | null>(null);
  const suppressClickUntil = useRef(0);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    camX: number;
    camY: number;
    moved: boolean;
  } | null>(null);
  const minimapDragRef = useRef<number | null>(null);

  const drawScene = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    if (width < 1 || height < 1) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cam = cameraRef.current;
    const zoom = cam.zoom;

    const canvas = canvasRef.current;
    if (canvas) {
      const pixelWidth = Math.round(width * dpr);
      const pixelHeight = Math.round(height * dpr);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const edges = edgeListRef.current;
        const detailedEdge = zoom >= DETAIL_ZOOM;
        const renderRadius = renderRadiusFor(width, height, zoom);
        const rate = Math.min(1, 800 / Math.max(1, edges.length));
        if (edges.length) {
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.strokeStyle = detailedEdge
            ? "rgba(155, 185, 210, 0.26)"
            : "rgba(155, 185, 210, 0.42)";
          ctx.lineWidth = 0.9;
          ctx.lineCap = "round";
          const originX = width / 2 - cam.x * zoom;
          const originY = height / 2 - cam.y * zoom;
          const fadeBand = renderRadius * 0.18;
          for (const edge of edges) {
            if (rate < 1 && edge.hash >= rate) continue;
            const distA = Math.hypot(edge.ax - cam.x, edge.ay - cam.y);
            const distB = Math.hypot(edge.bx - cam.x, edge.by - cam.y);
            const maxDist = Math.max(distA, distB);
            if (maxDist > renderRadius) continue;
            const fade = clamp((renderRadius - maxDist) / fadeBand, 0, 1);
            if (fade <= 0.02) continue;
            const ax = originX + edge.ax * zoom;
            const ay = originY + edge.ay * zoom;
            const bx = originX + edge.bx * zoom;
            const by = originY + edge.by * zoom;
            ctx.globalAlpha = fade;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
          ctx.restore();
        }

        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        for (const edge of highlightRef.current) {
          const distA = Math.hypot(edge.from.x - cam.x, edge.from.y - cam.y);
          const distB = Math.hypot(edge.to.x - cam.x, edge.to.y - cam.y);
          if (Math.max(distA, distB) > renderRadius) continue;
          const ax = width / 2 + (edge.from.x - cam.x) * zoom;
          const ay = height / 2 + (edge.from.y - cam.y) * zoom;
          const bx = width / 2 + (edge.to.x - cam.x) * zoom;
          const by = height / 2 + (edge.to.y - cam.y) * zoom;
          if (
            Math.max(ax, bx) < -120 ||
            Math.min(ax, bx) > width + 120 ||
            Math.max(ay, by) < -120 ||
            Math.min(ay, by) > height + 120
          ) {
            continue;
          }
          const color = edge.ancestor
            ? "rgba(245, 165, 36, 0.72)"
            : "rgba(56, 214, 208, 0.72)";
          ctx.strokeStyle = color;
          ctx.fillStyle = color;
          ctx.lineWidth = 1.2;
          ctx.setLineDash(edge.ancestor ? [5, 5] : []);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.setLineDash([]);
          const angle = Math.atan2(by - ay, bx - ax);
          const size = 7;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(
            bx - Math.cos(angle - 0.45) * size,
            by - Math.sin(angle - 0.45) * size,
          );
          ctx.lineTo(
            bx - Math.cos(angle + 0.45) * size,
            by - Math.sin(angle + 0.45) * size,
          );
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        if (zoom < DETAIL_ZOOM) {
          const graph = loadedRef.current;
          const points = Object.values(graph.points);
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          if (points.length) {
            const baseDot = clamp(1.2 + zoom * 3, 1.4, 3.4);
            const fadeBand = renderRadius * 0.18;
            for (const point of points) {
              const dist = Math.hypot(point.x - cam.x, point.y - cam.y);
              if (dist > renderRadius) continue;
              const fade = clamp((renderRadius - dist) / fadeBand, 0, 1);
              if (fade <= 0.02) continue;
              const sx = width / 2 + (point.x - cam.x) * zoom;
              const sy = height / 2 + (point.y - cam.y) * zoom;
              const dotRadius = baseDot * (0.55 + (point.scale ?? 1) * 0.45);
              ctx.globalAlpha = 0.55 * fade;
              ctx.beginPath();
              ctx.arc(sx, sy, dotRadius, 0, Math.PI * 2);
              ctx.fillStyle = "rgba(170, 200, 220, 1)";
              ctx.fill();
            }
            ctx.globalAlpha = 1;
          }
          const activeId = activeIdRef.current;
          const active = activeId ? graph.points[activeId] : undefined;
          if (active) {
            const dist = Math.hypot(active.x - cam.x, active.y - cam.y);
            if (dist <= renderRadius) {
              const sx = width / 2 + (active.x - cam.x) * zoom;
              const sy = height / 2 + (active.y - cam.y) * zoom;
              const dotRadius =
                clamp(1.2 + zoom * 3, 1.4, 3.4) * (0.55 + (active.scale ?? 1) * 0.45) + 2;
              ctx.beginPath();
              ctx.arc(sx, sy, dotRadius, 0, Math.PI * 2);
              ctx.fillStyle = "#38d6d0";
              ctx.fill();
            }
          }
          ctx.restore();
        }
      }
    }

    const worldElement = worldRef.current;
    if (worldElement) {
      const cardRadius = renderRadiusFor(width, height, zoom);
      const fadeBand = Math.max(80, cardRadius * 0.12);
      for (const child of Array.from(worldElement.children)) {
        const el = child as HTMLElement;
        const x = Number(el.dataset.x);
        const y = Number(el.dataset.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const scale = Number(el.dataset.scale) || 1;
        const halfDiag = Math.hypot(NODE_WIDTH * scale, NODE_HEIGHT * scale) / 2;
        const dist = Math.hypot(x - cam.x, y - cam.y);
        const opacity = clamp((cardRadius + halfDiag - dist) / fadeBand, 0, 1);
        el.style.opacity = String(opacity);
        el.style.pointerEvents = opacity > 0.08 ? "auto" : "none";
      }
    }

    const minimap = minimapCanvasRef.current;
    if (minimap) {
      const minimapDpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelW = Math.round(MINIMAP_W * minimapDpr);
      const pixelH = Math.round(MINIMAP_H * minimapDpr);
      if (minimap.width !== pixelW || minimap.height !== pixelH) {
        minimap.width = pixelW;
        minimap.height = pixelH;
      }
      const mm = minimap.getContext("2d");
      if (mm) {
        mm.setTransform(1, 0, 0, 1, 0, 0);
        mm.clearRect(0, 0, minimap.width, minimap.height);
        mm.setTransform(minimapDpr, 0, 0, minimapDpr, 0, 0);
        const bg = minimapBgRef.current;
        if (bg) mm.drawImage(bg, 0, 0, MINIMAP_W, MINIMAP_H);
        const mapper = minimapMapper(overviewRef.current.bounds);
        const halfWorldW = width / (2 * zoom);
        const halfWorldH = height / (2 * zoom);
        const topLeft = mapper.toMap(cam.x - halfWorldW, cam.y - halfWorldH);
        const bottomRight = mapper.toMap(cam.x + halfWorldW, cam.y + halfWorldH);
        const rx = Math.max(2, topLeft.x);
        const ry = Math.max(2, topLeft.y);
        const rw = Math.min(MINIMAP_W - 2, bottomRight.x) - rx;
        const rh = Math.min(MINIMAP_H - 2, bottomRight.y) - ry;
        if (rw > 0 && rh > 0) {
          mm.fillStyle = "rgba(56, 214, 208, 0.09)";
          mm.strokeStyle = "rgba(56, 214, 208, 0.9)";
          mm.lineWidth = 1;
          mm.fillRect(rx, ry, rw, rh);
          mm.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
        }
      }
    }
  }, []);

  const appliedCamera = useCallback(() => {
    const viewport = viewportRef.current;
    const worldElement = worldRef.current;
    if (!viewport || !worldElement) return;
    const { width, height } = viewport.getBoundingClientRect();
    const { x, y, zoom } = cameraRef.current;
    worldElement.style.transform = `translate3d(${width / 2 - x * zoom}px, ${
      height / 2 - y * zoom
    }px, 0) scale(${zoom})`;
    drawScene();
  }, [drawScene]);

  const loadRegion = useCallback(async () => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const cam = cameraRef.current;
    const detail = cam.zoom >= DETAIL_ZOOM;
    const radius = renderRadiusFor(rect.width, rect.height, cam.zoom);
    const queryHalf = radius * RENDER_RADIUS_PADDING;
    const bounds: ExploreGraphBounds = {
      minX: cam.x - queryHalf,
      maxX: cam.x + queryHalf,
      minY: cam.y - queryHalf,
      maxY: cam.y + queryHalf,
    };
    const last = lastQueryRef.current;
    if (last && last.detail === detail) {
      const requiredHalf = radius * 1.02;
      const visible: ExploreGraphBounds = {
        minX: cam.x - requiredHalf,
        maxX: cam.x + requiredHalf,
        minY: cam.y - requiredHalf,
        maxY: cam.y + requiredHalf,
      };
      if (coversBounds(last.bounds, visible)) return;
    }
    const requestId = ++regionRequestRef.current;
    setLoading(true);
    try {
      const region = await exploreGraphRegionAction(bounds, detail);
      if (regionRequestRef.current !== requestId) return;
      lastQueryRef.current = { bounds, detail };
      setLoaded((current) => mergeRegion(current, region, bounds));
    } catch {
      if (regionRequestRef.current === requestId) {
        setMessage("Could not load this part of the map.");
      }
    } finally {
      if (regionRequestRef.current === requestId) setLoading(false);
    }
  }, []);

  const scheduleRegionLoad = useCallback(
    (delay = 140) => {
      if (loadTimerRef.current !== null) window.clearTimeout(loadTimerRef.current);
      loadTimerRef.current = window.setTimeout(() => {
        loadTimerRef.current = null;
        void loadRegion();
      }, delay);
    },
    [loadRegion],
  );

  const animateCameraTo = useCallback(
    (x: number, y: number, zoom?: number) => {
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
      const start = { ...cameraRef.current };
      const target = { x, y, zoom: zoom ?? start.zoom };
      setDetailed(target.zoom >= DETAIL_ZOOM);
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduceMotion) {
        cameraRef.current = target;
        appliedCamera();
        scheduleRegionLoad(0);
        return;
      }
      const started = performance.now();
      const duration = 360;
      const step = (now: number) => {
        const t = Math.min(1, (now - started) / duration);
        const eased = 1 - (1 - t) ** 3;
        cameraRef.current = {
          x: start.x + (target.x - start.x) * eased,
          y: start.y + (target.y - start.y) * eased,
          zoom: start.zoom + (target.zoom - start.zoom) * eased,
        };
        appliedCamera();
        if (t < 1) {
          animRef.current = requestAnimationFrame(step);
        } else {
          animRef.current = null;
          scheduleRegionLoad(0);
        }
      };
      animRef.current = requestAnimationFrame(step);
    },
    [appliedCamera, scheduleRegionLoad],
  );

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const measure = () => {
      if (!initializedRef.current) {
        cameraRef.current = {
          x: initial.focus.x,
          y: initial.focus.y,
          zoom: viewport.clientWidth < 720 ? 0.56 : 0.78,
        };
        initializedRef.current = true;
      }
      appliedCamera();
      scheduleRegionLoad(140);
    };
    measure();
    scheduleRegionLoad(0);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(viewport);
    }
    return () => observer?.disconnect();
  }, [appliedCamera, scheduleRegionLoad, initial.focus.x, initial.focus.y]);

  useEffect(() => {
    return () => {
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
      if (loadTimerRef.current !== null) window.clearTimeout(loadTimerRef.current);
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
      setDetailed(nextZoom >= DETAIL_ZOOM);
      appliedCamera();
      scheduleRegionLoad(150);
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [appliedCamera, scheduleRegionLoad]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        if (animRef.current !== null) {
          cancelAnimationFrame(animRef.current);
          animRef.current = null;
        }
      }
      cameraRef.current = {
        ...cameraRef.current,
        x: drag.camX - dx / cameraRef.current.zoom,
        y: drag.camY - dy / cameraRef.current.zoom,
      };
      appliedCamera();
    };
    const onUp = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      dragRef.current = null;
      if (drag.moved) {
        suppressClickUntil.current = Date.now() + 250;
        scheduleRegionLoad(0);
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
  }, [appliedCamera, scheduleRegionLoad]);

  useEffect(() => {
    loadedRef.current = loaded;
    const segments: EdgeSegment[] = [];
    for (const edge of Object.values(loaded.edges)) {
      const from = loaded.points[edge.from];
      const to = loaded.points[edge.to];
      if (!from || !to) continue;
      segments.push({
        ax: from.x,
        ay: from.y,
        bx: to.x,
        by: to.y,
        hash: hashEdge(edge.key),
      });
    }
    edgeListRef.current = segments;
    drawScene();
  }, [loaded, drawScene]);

  useEffect(() => {
    activeIdRef.current = hoveredId ?? selection.id;
    const highlights: HighlightEdge[] = [];
    if (hoveredId) {
      for (const edge of Object.values(loaded.edges)) {
        if (edge.from !== hoveredId && edge.to !== hoveredId) continue;
        const from = loaded.points[edge.from];
        const to = loaded.points[edge.to];
        if (!from || !to) continue;
        highlights.push({ from, to, ancestor: edge.to === hoveredId });
      }
    }
    highlightRef.current = highlights;
    drawScene();
  }, [hoveredId, selection.id, loaded, drawScene]);

  useEffect(() => {
    const overview = overviewRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bg = document.createElement("canvas");
    bg.width = Math.round(MINIMAP_W * dpr);
    bg.height = Math.round(MINIMAP_H * dpr);
    const ctx = bg.getContext("2d");
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const mapper = minimapMapper(overview.bounds);
      ctx.fillStyle = "rgba(160, 190, 210, 0.55)";
      for (const [x, y, scale] of overview.points) {
        const mapped = mapper.toMap(x, y);
        const dot = 0.8 + (scale ?? 1) * 0.5;
        ctx.fillRect(mapped.x - dot / 2, mapped.y - dot / 2, dot, dot);
      }
    }
    minimapBgRef.current = bg;
    drawScene();
  }, [drawScene]);

  useEffect(() => {
    const id = selection.id;
    if (neighborhoods[id]) return;
    let cancelled = false;
    exploreNeighborhoodAction(id, { ancestorLimit: 8, descendantLimit: 8 })
      .then((neighborhood) => {
        if (cancelled) return;
        setNeighborhoods((current) =>
          current[id] ? current : { ...current, [id]: neighborhood },
        );
      })
      .catch(() => {
        // The drawer simply stays empty if neighbourhood details fail to load.
      });
    return () => {
      cancelled = true;
    };
  }, [selection.id, neighborhoods]);

  const zoomBy = (factor: number) => {
    const camera = cameraRef.current;
    const nextZoom = clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    cameraRef.current = { ...camera, zoom: nextZoom };
    setDetailed(nextZoom >= DETAIL_ZOOM);
    appliedCamera();
    scheduleRegionLoad(140);
  };

  const selectNode = (node: ExploreMapNode, openDetails = true) => {
    setSelection(node);
    if (openDetails) setDetailsOpen(true);
  };

  const travelTo = async (id: string, openDetails = true) => {
    let node: ExploreMapNode | undefined = loadedRef.current.nodes[id];
    if (!node) {
      try {
        node = (await exploreLocateAction(id)) ?? undefined;
      } catch {
        node = undefined;
      }
    }
    if (!node) {
      router.push(`/explore?artist=${encodeURIComponent(id)}`);
      return;
    }
    selectNode(node, openDetails);
    const targetZoom = Math.min(
      Math.max(cameraRef.current.zoom, 0.72),
      DETAIL_ZOOM + 0.4,
    );
    animateCameraTo(node.x, node.y, targetZoom);
  };

  const recenter = () => {
    animateCameraTo(selection.x, selection.y);
  };

  const handleSearch = async (value: string) => {
    setSearching(true);
    setMessage(null);
    try {
      const result = await resolveArtistAction(value);
      if (result.status === "found") {
        await travelTo(result.id, true);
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

  const onViewportPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      camX: cameraRef.current.x,
      camY: cameraRef.current.y,
      moved: false,
    };
  };

  const jumpFromMinimap = (
    event: ReactPointerEvent<HTMLCanvasElement>,
    snapToStar = false,
  ) => {
    const canvas = minimapCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const localX = clamp(((event.clientX - rect.left) / rect.width) * MINIMAP_W, 0, MINIMAP_W);
    const localY = clamp(((event.clientY - rect.top) / rect.height) * MINIMAP_H, 0, MINIMAP_H);
    const mapper = minimapMapper(overviewRef.current.bounds);
    let world = mapper.toWorld(localX, localY);
    if (snapToStar) {
      // Land on the nearest star instead of the dark space between constellations.
      let bestDist = Infinity;
      for (const [x, y] of overviewRef.current.points) {
        const dist = (x - world.x) ** 2 + (y - world.y) ** 2;
        if (dist < bestDist) {
          bestDist = dist;
          world = { x, y };
        }
      }
    }
    cameraRef.current = { ...cameraRef.current, x: world.x, y: world.y };
    appliedCamera();
  };

  const onMinimapPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.button !== 0) return;
    minimapDragRef.current = event.pointerId;
    jumpFromMinimap(event, true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Some synthetic or touch pointers cannot be captured; dragging still works.
    }
  };

  const onMinimapPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (minimapDragRef.current !== event.pointerId) return;
    jumpFromMinimap(event);
  };

  const endMinimapDrag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (minimapDragRef.current !== event.pointerId) return;
    minimapDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    jumpFromMinimap(event, true);
    scheduleRegionLoad(0);
  };

  const selectedNeighborhood = neighborhoods[selection.id];
  const displayedNodes = detailed ? Object.values(loaded.nodes) : [];
  const focusCard = selection.card;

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
        <span className="ml-auto font-mono text-[8px] uppercase tracking-[0.16em] text-steel/60">
          {initial.totals.artists.toLocaleString()} artists ·{" "}
          {initial.totals.edges.toLocaleString()} links
        </span>
      </div>

      <main className="relative min-h-0 flex-1 overflow-hidden">
        <div
          ref={viewportRef}
          className="absolute inset-0 touch-none select-none overflow-hidden bg-[#08101d] active:cursor-grabbing cursor-grab"
          onPointerDown={onViewportPointerDown}
        >
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          />
          <div ref={worldRef} className="absolute left-0 top-0 origin-top-left will-change-transform">
            {displayedNodes.map((node) => {
              const isSelected = node.id === selection.id;
              const scale = node.scale ?? 1;
              const cardW = NODE_WIDTH * scale;
              const cardH = NODE_HEIGHT * scale;
              return (
                <button
                  key={node.id}
                  type="button"
                  data-x={node.x}
                  data-y={node.y}
                  data-scale={scale}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (Date.now() < suppressClickUntil.current) return;
                    selectNode(node, true);
                  }}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  aria-label={`Explore ${node.card.name}`}
                  title={`${node.card.name}${
                    node.card.era ? ` · ${node.card.era}` : ""
                  }`}
                  className={`absolute flex items-center border text-left shadow-card outline-none focus-visible:ring-2 focus-visible:ring-cyan/60 ${
                    isSelected
                      ? "border-cyan bg-cyan/[0.08] shadow-[0_0_28px_rgba(56,214,208,0.2)]"
                      : "border-smoke bg-coal/95 hover:border-steel/70"
                  }`}
                  style={{
                    left: node.x - cardW / 2,
                    top: node.y - cardH / 2,
                    width: cardW,
                    minHeight: cardH,
                    padding: `${6 * scale}px ${8 * scale}px`,
                    gap: `${8 * scale}px`,
                  }}
                >
                  <NodeAvatar card={node.card} size={Math.round(36 * scale)} />
                  <span className="min-w-0">
                    <span
                      className="block truncate font-display uppercase leading-tight tracking-[0.04em] text-bone"
                      style={{ fontSize: 12 * scale }}
                    >
                      {node.card.name}
                    </span>
                    <span
                      className="mt-0.5 block truncate font-mono uppercase tracking-[0.1em] text-steel/70"
                      style={{ fontSize: 7 * scale }}
                    >
                      {[node.card.era, node.card.genres.slice(0, 2).join(" / ")]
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
          Drag to pan · Scroll to zoom · Click a card for details
        </div>

        {loading ? (
          <div className="pointer-events-none absolute bottom-4 right-20 z-30 flex items-center gap-2 border border-smoke bg-night/90 px-2 py-1.5">
            <Spin size="small" />
            <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-steel/70">
              Loading
            </span>
          </div>
        ) : null}

        <canvas
          ref={minimapCanvasRef}
          title="Overview — click or drag to move"
          onPointerDown={onMinimapPointerDown}
          onPointerMove={onMinimapPointerMove}
          onPointerUp={endMinimapDrag}
          onPointerCancel={endMinimapDrag}
          className="absolute bottom-[178px] right-6 z-20 hidden cursor-crosshair touch-none border border-smoke/70 bg-night/80 sm:block"
          style={{ width: MINIMAP_W, height: MINIMAP_H }}
          aria-label="Map overview"
        />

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
            tooltip="Recenter on selected artist"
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
              list: selectedNeighborhood?.ancestors ?? ([] as ExploreBranch[]),
              total: selectedNeighborhood?.ancestorTotal ?? 0,
            },
            {
              key: "descendants" as const,
              label: "Descendants",
              list: selectedNeighborhood?.descendants ?? ([] as ExploreBranch[]),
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
                      onClick={() => void travelTo(branch.card.id)}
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
          Drag the background to pan the web; scroll or pinch to zoom. Click a card to inspect
          it; search or the overview jumps anywhere in the graph.
        </p>
      </Drawer>
    </div>
  );
}
