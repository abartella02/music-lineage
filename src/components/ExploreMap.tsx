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
import type { ExploreBranch, ExploreCard, ExploreNeighborhood } from "@/lib/engine/explore-types";

type Camera = { x: number; y: number; zoom: number };

type WorldNode = {
  id: string;
  card: ExploreCard;
  /** Centre of the card, in world coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
};

type WorldEdge = {
  key: string;
  from: string;
  to: string;
  relation: ExploreBranch["relation"];
};

type World = {
  nodes: Record<string, WorldNode>;
  edges: Record<string, WorldEdge>;
};

const NODE_WIDTH = 190;
const NODE_HEIGHT = 58;
const COLUMN_GAP = 300;
const ROW_GAP = 78;
const NODE_LIMIT = 8;
const MIN_ZOOM = 0.55;
const MAX_ZOOM = 2.5;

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

function edgeKey(from: string, to: string): string {
  return `${from}->${to}`;
}

function edgeFor(focusId: string, branch: ExploreBranch): WorldEdge {
  const from = branch.relation === "influencedBy" ? branch.card.id : focusId;
  const to = branch.relation === "influencedBy" ? focusId : branch.card.id;
  return { key: edgeKey(from, to), from, to, relation: branch.relation };
}

/** Push a new card down/up until it no longer overlaps existing cards. */
function resolveCollision(node: WorldNode, others: WorldNode[]) {
  for (let pass = 0; pass < 12; pass += 1) {
    let moved = false;
    for (const other of others) {
      if (other.id === node.id) continue;
      const dx = Math.abs(other.x - node.x);
      const dy = Math.abs(other.y - node.y);
      const minX = (other.width + node.width) / 2 + 18;
      const minY = (other.height + node.height) / 2 + 14;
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
    const count = branches.length;
    branches.forEach((branch, index) => {
      if (branch.card.id === focusNode.id || nodes[branch.card.id]) return;
      const node: WorldNode = {
        id: branch.card.id,
        card: branch.card,
        x: focusNode.x + direction * COLUMN_GAP,
        y: focusNode.y + (index - (count - 1) / 2) * ROW_GAP,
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

function mergeNeighborhood(
  world: World,
  focusNode: WorldNode,
  neighborhood: ExploreNeighborhood,
): World {
  const nodes = { ...world.nodes };
  const edges = { ...world.edges };
  const all = Object.values(nodes);

  const addSide = (branches: ExploreBranch[], direction: -1 | 1) => {
    const count = branches.length;
    branches.forEach((branch, index) => {
      if (branch.card.id === focusNode.id) return;
      if (!nodes[branch.card.id]) {
        const node: WorldNode = {
          id: branch.card.id,
          card: branch.card,
          x: focusNode.x + direction * COLUMN_GAP,
          y: focusNode.y + (index - (count - 1) / 2) * ROW_GAP,
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
        };
        resolveCollision(node, all);
        nodes[node.id] = node;
        all.push(node);
      }
      const edge = edgeFor(focusNode.id, branch);
      if (edge.from !== edge.to && !edges[edge.key]) edges[edge.key] = edge;
    });
  };

  addSide(neighborhood.ancestors, -1);
  addSide(neighborhood.descendants, 1);

  // TODO: prune the oldest/farthest cards once the world exceeds the node budget.
  return { nodes, edges };
}

function borderPoint(node: WorldNode, towardX: number, towardY: number) {
  const dx = towardX - node.x;
  const dy = towardY - node.y;
  if (dx === 0 && dy === 0) return { x: node.x, y: node.y };
  const halfW = node.width / 2;
  const halfH = node.height / 2;
  const tx = dx === 0 ? Infinity : halfW / Math.abs(dx);
  const ty = dy === 0 ? Infinity : halfH / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: node.x + dx * t, y: node.y + dy * t };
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

  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: 0.78 });
  const initializedRef = useRef(false);
  const animRef = useRef<number | null>(null);
  const loadedRef = useRef<Set<string>>(new Set([initial.focus.id]));
  const suppressClickUntil = useRef(0);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    camX: number;
    camY: number;
    moved: boolean;
  } | null>(null);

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
      const duration = 220;
      const step = (now: number) => {
        const t = Math.min(1, (now - started) / duration);
        const eased = 1 - (1 - t) ** 3;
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
        cameraRef.current.zoom = viewport.clientWidth < 720 ? 0.62 : 0.78;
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

  useEffect(() => {
    return () => {
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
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
    if (!node) {
      router.push(`/explore?artist=${encodeURIComponent(id)}`);
      return;
    }
    setFocusId(id);
    setVisited((current) => new Set(current).add(id));
    setTrail((current) => {
      if (current[current.length - 1]?.id === id) return current;
      return [...current, { id, name: node.card.name }];
    });
    if (openDetails) setDetailsOpen(true);
    animateCameraTo(node.x, node.y, Math.max(cameraRef.current.zoom, 0.9));

    if (loadedRef.current.has(id)) return;
    loadedRef.current.add(id);
    setLoading(true);
    exploreNeighborhoodAction(id, {
      ancestorLimit: NODE_LIMIT,
      descendantLimit: NODE_LIMIT,
    })
      .then((neighborhood) => {
        setWorld((current) => mergeNeighborhood(current, node, neighborhood));
        setNeighborhoods((current) => ({ ...current, [id]: neighborhood }));
      })
      .catch(() => setMessage("Could not load this neighbourhood."))
      .finally(() => setLoading(false));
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

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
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

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    cameraRef.current = {
      ...cameraRef.current,
      x: drag.camX - dx / cameraRef.current.zoom,
      y: drag.camY - dy / cameraRef.current.zoom,
    };
    appliedCamera();
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.moved) suppressClickUntil.current = Date.now() + 250;
    dragRef.current = null;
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
        <div className="ml-auto max-w-[55%] overflow-x-auto whitespace-nowrap">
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
          className="absolute inset-0 cursor-grab touch-none bg-[#08101d] active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={(event) => {
            if (event.buttons === 0) endDrag(event);
          }}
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
                const dx = to.x - from.x;
                const dy = to.y - from.y;
                const length = Math.hypot(dx, dy) || 1;
                const bend =
                  Math.min(44, Math.max(10, length * 0.06)) *
                  (edge.from < edge.to ? 1 : -1);
                const controlX = (from.x + to.x) / 2 - (dy / length) * bend;
                const controlY = (from.y + to.y) / 2 + (dx / length) * bend;
                const source = borderPoint(from, controlX, controlY);
                const sink = borderPoint(to, controlX, controlY);
                return (
                  <path
                    key={edge.key}
                    d={`M ${source.x} ${source.y} Q ${controlX} ${controlY} ${sink.x} ${sink.y}`}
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
                );
              })}
            </svg>

            {nodes.map((node) => {
              const isFocus = node.id === focusId;
              const isVisited = visited.has(node.id);
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    if (Date.now() < suppressClickUntil.current) return;
                    focusById(node.id);
                  }}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  aria-label={`Explore ${node.card.name}`}
                  title={`${node.card.name}${
                    node.card.era ? ` · ${node.card.era}` : ""
                  }`}
                  className={`absolute flex items-center gap-2 border px-2 py-1.5 text-left shadow-card outline-none transition focus-visible:ring-2 focus-visible:ring-cyan/60 ${
                    isFocus
                      ? "border-cyan bg-cyan/[0.08] shadow-[0_0_28px_rgba(56,214,208,0.2)]"
                      : isVisited
                        ? "border-cyan/40 bg-coal/95 hover:border-cyan/70"
                        : "border-smoke bg-coal/95 hover:border-steel/70"
                  }`}
                  style={{
                    left: node.x - node.width / 2,
                    top: node.y - node.height / 2,
                    width: node.width,
                    minHeight: node.height,
                  }}
                >
                  <NodeAvatar card={node.card} />
                  <span className="min-w-0">
                    <span className="block truncate font-display text-[12px] uppercase leading-tight tracking-[0.04em] text-bone">
                      {node.card.name}
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-[7px] uppercase tracking-[0.1em] text-steel/70">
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
          Focus a card on the map to load its neighbours. Drag the background to pan; scroll or
          pinch to zoom.
        </p>
      </Drawer>
    </div>
  );
}
