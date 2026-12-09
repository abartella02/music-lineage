"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type {
  FormEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import { Alert, Breadcrumb, Button, Card, Input, Layout, List, Space, Tag } from "antd";
import type { InputRef } from "antd";
import { exploreBranchesAction, resolveArtistAction } from "@/app/actions";
import Logo from "./Logo";
import type { ExploreBranch, ExploreCard, ExploreView } from "@/lib/engine/explore-types";
import type { PracticeBucket } from "@/lib/engine/types";

const NODES_PER_SIDE = 10;
const ARC_DEGREES = 140;
/** Half the portrait size, used to anchor the pill's photo on the ring. */
const NODE_HALF = 20;
/** Half the capsule height: the centre of its rounded end cap. */
const CAP_CENTER = 20.5;
/** Rows shown in each list section before expanding to every neighbour. */
const LIST_PREVIEW = 6;

function initials(name: string): string {
  const words = name.replace(/^the\s+/i, "").trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "?";
  const second = words[1]?.[0] ?? "";
  return (first + second).toUpperCase();
}

/**
 * Splits a long name into at most two balanced lines. Rendering explicit lines
 * lets the pill size itself to the widest line instead of reserving the full
 * wrap width while the browser breaks the text on its own.
 */
function splitName(name: string, maxChars = 13): string[] {
  if (name.length <= maxChars || !name.includes(" ")) return [name];
  const words = name.split(" ");
  let best: { lines: string[]; score: number } | null = null;
  for (let index = 1; index < words.length; index += 1) {
    const first = words.slice(0, index).join(" ");
    const second = words.slice(index).join(" ");
    const score = Math.max(first.length, second.length);
    if (!best || score < best.score) best = { lines: [first, second], score };
  }
  return best?.lines ?? [name];
}

/** Stable hue per artist so the monogram fallback is recognisable. */
function hue(name: string): number {
  let value = 0;
  for (let index = 0; index < name.length; index += 1) {
    value = (value * 31 + name.charCodeAt(index)) % 360;
  }
  return value;
}

function Portrait({
  card,
  className,
  monogramClassName,
}: {
  card: ExploreCard;
  className: string;
  monogramClassName: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!card.imageUrl || failed) {
    const base = hue(card.name);
    return (
      <span
        className={`flex items-center justify-center ${monogramClassName}`}
        style={{
          background: `linear-gradient(140deg, hsl(${base} 32% 24%), hsl(${(base + 46) % 360} 30% 11%))`,
        }}
        aria-hidden="true"
      >
        <span className="font-display text-xl text-bone/70">{initials(card.name)}</span>
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={card.imageUrl}
      alt={card.name}
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function Pill({ children, className = "" }: { children: string; className?: string }) {
  return (
    <Tag
      className={`!m-0 !rounded-none !border !px-2 !py-0.5 !font-mono !text-[8px] !uppercase !tracking-[0.14em] ${className}`}
    >
      {children}
    </Tag>
  );
}

const BUCKET_BADGE: Record<PracticeBucket, string> = {
  household: "!border-emerald-400/50 !bg-emerald-400/10 !text-emerald-300",
  niche: "!border-lime-400/50 !bg-lime-400/10 !text-lime-300",
  deepcut: "!border-yellow-400/50 !bg-yellow-400/10 !text-yellow-300",
  underground: "!border-orange-400/50 !bg-orange-400/10 !text-orange-300",
  impossible: "!border-red-400/50 !bg-red-400/10 !text-red-400",
};

/**
 * Console-style tilt: the card leans toward the pointer, lifts slightly, and
 * carries a soft glare where the cursor is. Touch and reduced-motion users get
 * the plain card.
 */
function TiltCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(true);
  const [transform, setTransform] = useState(
    "perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)",
  );
  const [glare, setGlare] = useState({ x: 50, y: 50, opacity: 0 });
  const [hovering, setHovering] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setEnabled(!media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const handleMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!enabled || event.pointerType !== "mouse") return;
    const element = ref.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    const max = 12;
    setTransform(
      `perspective(900px) rotateX(${((0.5 - py) * max).toFixed(2)}deg) ` +
        `rotateY(${((px - 0.5) * max).toFixed(2)}deg) scale3d(1.03, 1.03, 1.03)`,
    );
    setGlare({ x: px * 100, y: py * 100, opacity: 1 });
    setHovering(true);
  };

  const reset = () => {
    setTransform("perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)");
    setGlare((current) => ({ ...current, opacity: 0 }));
    setHovering(false);
  };

  return (
    <div
      ref={ref}
      onPointerMove={handleMove}
      onPointerLeave={reset}
      onPointerOut={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) reset();
      }}
      className={`relative will-change-transform ${
        hovering ? "transition-none" : "transition-transform duration-300 ease-out"
      } ${className}`}
      style={{ transform }}
    >
      {children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200"
        style={{
          background: `radial-gradient(220px circle at ${glare.x}% ${glare.y}%, rgba(255,255,255,0.16), transparent 62%)`,
          opacity: glare.opacity,
        }}
      />
    </div>
  );
}

function useStageSize(ref: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

type Placed = {
  branch: ExploreBranch;
  x: number;
  y: number;
  /** Degrees, used to point the direction chevron. */
  angle: number;
};

function placeNodes(
  branches: ExploreBranch[],
  side: "left" | "right",
  size: { w: number; h: number },
  limit: number,
): Placed[] {
  const list = branches.slice(0, limit);
  if (!list.length || !size.w || !size.h) return [];
  const cx = size.w / 2;
  const cy = size.h / 2;
  const rx = Math.max(200, Math.min(size.w * 0.46, size.w / 2 - 172));
  const ry = Math.max(200, size.h * 0.42);
  const base = side === "left" ? 180 : 0;
  const step = list.length === 1 ? 0 : ARC_DEGREES / (list.length - 1);
  return list.map((branch, index) => {
    // Ancestors run top-left to bottom-left; descendants mirror them from the
    // top-right down, so the best-known neighbours sit nearest the top.
    const offset =
      side === "left"
        ? -ARC_DEGREES / 2 + step * index
        : ARC_DEGREES / 2 - step * index;
    const angle = base + offset;
    const radians = (angle * Math.PI) / 180;
    return {
      branch,
      x: cx + Math.cos(radians) * rx,
      y: cy + Math.sin(radians) * ry,
      angle,
    };
  });
}

function ExploreSearch({
  onStart,
  disabled,
}: {
  onStart: (artist: { id: string; name: string }) => void;
  disabled: boolean;
}) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<{ id: string; name: string }[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const inputRef = useRef<InputRef>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(null);
    setSuggestions(null);
    try {
      const result = await resolveArtistAction(query);
      if (result.status === "found") {
        setQuery("");
        onStart({ id: result.id, name: result.name });
      } else {
        setSuggestions(result.suggestions);
        setMessage(
          result.suggestions.length
            ? "No exact match — try one of these:"
            : "No artist matches that name.",
        );
      }
    } catch {
      setMessage("Search failed — try again.");
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  return (
    <form
      onSubmit={submit}
      className="flex w-full flex-col items-stretch gap-1.5 sm:w-auto sm:items-end"
    >
      <Space.Compact className="w-full sm:w-[292px]">
        <Input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="THE BEATLES"
          aria-label="Start from an artist"
          autoComplete="off"
          spellCheck={false}
          prefix={<span className="font-mono text-cyan">›</span>}
          className="!h-8 !border-smoke !bg-night/80 !font-mono !text-[10px] !uppercase !tracking-[0.1em]"
        />
        <Button
          type="primary"
          htmlType="submit"
          loading={busy}
          disabled={busy || disabled}
          aria-label="Start from this artist"
          className="!h-8 !shrink-0 !px-3 !font-mono !text-[9px] !uppercase !tracking-[0.16em]"
        >
          Go
        </Button>
      </Space.Compact>
      {message ? (
        <p className="max-w-[260px] text-right font-mono text-[8px] uppercase leading-relaxed tracking-[0.1em] text-steel/60">
          {message}
        </p>
      ) : null}
      {suggestions?.length ? (
        <div className="flex max-w-[290px] flex-wrap justify-end gap-1">
          {suggestions.map((suggestion) => (
            <Tag
              key={suggestion.id}
              role="button"
              tabIndex={0}
              onClick={() => {
                setSuggestions(null);
                setMessage(null);
                setQuery("");
                onStart(suggestion);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setSuggestions(null);
                  setMessage(null);
                  setQuery("");
                  onStart(suggestion);
                }
              }}
              className="!m-0 cursor-pointer !border-smoke !bg-night/60 !px-2 !py-0.5 !font-mono !text-[8px] !uppercase !tracking-[0.08em] !text-parchment/70 hover:!border-cyan/50 hover:!text-bone"
            >
              {suggestion.name}
            </Tag>
          ))}
        </div>
      ) : null}
    </form>
  );
}

export default function ExploreTree({ view }: { view: ExploreView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { focus } = view;

  const stageRef = useRef<HTMLDivElement>(null);
  const size = useStageSize(stageRef);
  const [hovered, setHovered] = useState<string | null>(null);
  const [travelling, setTravelling] = useState<string | null>(null);
  /** User-dragged offsets, keyed by artist id, cleared when the focus changes. */
  const [offsets, setOffsets] = useState<Record<string, { dx: number; dy: number }>>({});
  /** Full neighbour set, loaded on demand when a list section expands. */
  const [allBranches, setAllBranches] = useState<ExploreBranch[] | null>(null);
  const [loadingAll, setLoadingAll] = useState(false);
  const [openSections, setOpenSections] = useState<{
    ancestors: boolean;
    descendants: boolean;
  }>({ ancestors: false, descendants: false });
  const dragRef = useRef<{
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    baseDx: number;
    baseDy: number;
    moved: boolean;
  } | null>(null);
  /** Clicks that land right after a drag must not navigate. */
  const suppressClickUntil = useRef(0);

  const [trail, setTrail] = useState<{ id: string; name: string }[]>([
    { id: focus.id, name: focus.name },
  ]);
  const currentId = useRef(focus.id);

  useEffect(() => {
    if (currentId.current === focus.id) return;
    currentId.current = focus.id;
    setTravelling(null);
    setOffsets({});
    setAllBranches(null);
    setOpenSections({ ancestors: false, descendants: false });
    setTrail((steps) =>
      steps[steps.length - 1]?.id === focus.id
        ? steps
        : [...steps, { id: focus.id, name: focus.name }],
    );
  }, [focus.id, focus.name]);

  const go = (id: string) => {
    startTransition(() => {
      router.push(`/explore?artist=${encodeURIComponent(id)}`);
    });
  };

  const travel = (id: string) => {
    if (pending) return;
    setTravelling(id);
    window.setTimeout(() => go(id), 190);
  };

  const visit = (index: number) => {
    const step = trail[index];
    if (!step || step.id === focus.id) return;
    setTrail((steps) => steps.slice(0, index + 1));
    go(step.id);
  };

  const back = () => {
    if (trail.length < 2) return;
    const previous = trail[trail.length - 2];
    setTrail((steps) => steps.slice(0, -1));
    if (previous) go(previous.id);
  };

  const startFrom = (artist: { id: string; name: string }) => {
    currentId.current = artist.id;
    setTrail([{ id: artist.id, name: artist.name }]);
    go(artist.id);
  };

  const loadBranches = () => {
    if (allBranches || loadingAll) return;
    setLoadingAll(true);
    exploreBranchesAction(focus.id)
      .then((branches) => setAllBranches(branches))
      .catch(() => setAllBranches(null))
      .finally(() => setLoadingAll(false));
  };

  const toggleSection = (key: "ancestors" | "descendants") => {
    const next = !openSections[key];
    setOpenSections((current) => ({ ...current, [key]: next }));
    if (next) loadBranches();
  };

  const source = allBranches ?? view.branches;
  const parents = useMemo(
    () => source.filter((branch) => branch.relation === "influencedBy"),
    [source],
  );
  const children = useMemo(
    () => source.filter((branch) => branch.relation === "influenced"),
    [source],
  );
  const perSide = size.w > 0 && size.w < 820 ? 6 : NODES_PER_SIDE;
  const leftNodes = useMemo(
    () => placeNodes(parents, "left", size, perSide),
    [parents, size, perSide],
  );
  const rightNodes = useMemo(
    () => placeNodes(children, "right", size, perSide),
    [children, size, perSide],
  );
  const shownOnRing = leftNodes.length + rightNodes.length;
  const hiddenCount = Math.max(0, view.branches.length - shownOnRing);

  const placedNodes = useMemo(
    () =>
      [...leftNodes, ...rightNodes].map((node) => {
        const offset = offsets[node.branch.card.id];
        return offset
          ? { ...node, x: node.x + offset.dx, y: node.y + offset.dy }
          : node;
      }),
    [leftNodes, rightNodes, offsets],
  );

  const onPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    id: string,
  ) => {
    if (event.button !== 0) return;
    const base = offsets[id] ?? { dx: 0, dy: 0 };
    dragRef.current = {
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseDx: base.dx,
      baseDy: base.dy,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointers (and some browsers) refuse capture; dragging still works.
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = drag.baseDx + (event.clientX - drag.startX);
    const dy = drag.baseDy + (event.clientY - drag.startY);
    if (!drag.moved && Math.abs(dx - drag.baseDx) + Math.abs(dy - drag.baseDy) > 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    event.preventDefault();
    setOffsets((current) => ({ ...current, [drag.id]: { dx, dy } }));
  };

  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) suppressClickUntil.current = Date.now() + 400;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }  };

  return (
    <Layout className="!min-h-screen !bg-transparent">
      <Layout.Header className="!h-auto !border-b !border-smoke/80 !bg-night/85 !p-0 !leading-normal backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1500px] items-center justify-between gap-3 px-3 py-2.5 sm:px-6">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <Logo />
            <span className="min-w-0">
              <span className="block font-display text-lg uppercase leading-none tracking-[0.16em] text-bone">
                Lineage
              </span>
              <span className="mt-1 block truncate font-mono text-[8px] uppercase tracking-[0.28em] text-steel/80">
                Influence tree / explorer
              </span>
            </span>
          </Link>
          <div className="flex items-center gap-1.5">
            <Button
              href="/"
              type="text"
              size="small"
              className="!font-mono !text-[9px] !uppercase !tracking-[0.16em] !text-parchment/70 hover:!text-bone"
            >
              Play
            </Button>
            <span className="border border-cyan/40 bg-cyan/10 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.16em] text-cyan">
              Explore
            </span>
          </div>
        </div>
      </Layout.Header>

      <Layout.Content className="!bg-transparent">
        <main className="mx-auto w-full max-w-[1500px] flex-1 px-3 pb-20 pt-3 sm:px-6 sm:pt-4">
          <div className="mb-3 flex flex-col gap-3 border border-smoke bg-coal/40 px-3 py-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
            <div>
              <p className="font-mono text-[8px] uppercase tracking-[0.3em] text-cyan">
                Traverse the graph
              </p>
              <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-steel/70">
                Pick an artist to move the node into focus
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
              <div className="flex items-center justify-end gap-1.5">
                <Button
                  size="small"
                  onClick={back}
                  disabled={trail.length < 2 || pending}
                  className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em]"
                >
                  Back
                </Button>
                <Button
                  size="small"
                  onClick={() => {
                    setTrail(trail.slice(0, 1));
                    go(trail[0]?.id ?? focus.id);
                  }}
                  disabled={pending}
                  className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em]"
                >
                  Restart
                </Button>
              </div>
              <ExploreSearch onStart={startFrom} disabled={pending} />
            </div>
          </div>

          {trail.length > 1 ? (
            <Breadcrumb
              aria-label="Trail"
              separator={<span className="font-mono text-steel/40">›</span>}
              className="mb-3"
              items={trail.slice(0, -1).map((step, index) => ({
                title: (
                  <button
                    type="button"
                    onClick={() => visit(index)}
                    disabled={pending}
                    className="font-mono text-[9px] uppercase tracking-[0.14em] text-steel transition hover:text-parchment disabled:opacity-40"
                  >
                    {step.name}
                  </button>
                ),
              }))}
            />
          ) : null}

          {view.missingArtistId ? (
            <Alert
              type="warning"
              showIcon
              className="!mb-3 !border-ember/30 !bg-ember/[0.06]"
              message={
                <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-ember/90">
                  No published artist matches “{view.missingArtistId}” — showing {focus.name}.
                </span>
              }
            />
          ) : null}

        <div className="hidden overflow-x-auto pb-2 scrollbar-thin sm:block">
          <div
            ref={stageRef}
            className={`relative mx-auto h-[720px] w-full max-w-7xl sm:h-[840px] ${
              pending ? "opacity-80" : ""
            }`}
          >
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
              width={size.w}
              height={size.h}
            >
              {placedNodes.map((node) => {
                const cx = size.w / 2;
                const cy = size.h / 2;
                const active = hovered === node.branch.card.id || travelling === node.branch.card.id;
                const ancestor = node.branch.relation === "influencedBy";
                const dx = node.x - cx;
                const dy = node.y - cy;
                const markerX = cx + dx * 0.72;
                const markerY = cy + dy * 0.72;
                const markerAngle =
                  (Math.atan2(dy, dx) * 180) / Math.PI + (ancestor ? 180 : 0);
                return (
                  <g key={node.branch.card.id}>
                    <line
                      x1={cx}
                      y1={cy}
                      x2={node.x}
                      y2={node.y}
                      stroke={active ? "#38d6d0" : "rgba(125,142,169,0.20)"}
                      strokeWidth={active ? 1.6 : 1}
                      strokeDasharray={ancestor ? "5 5" : undefined}
                    />
                    <polygon
                      points="-5,-3.5 5,0 -5,3.5"
                      transform={`translate(${markerX} ${markerY}) rotate(${markerAngle})`}
                      fill={active ? "#38d6d0" : "rgba(125,142,169,0.32)"}
                    />
                  </g>
                );
              })}
            </svg>

            {hiddenCount > 0 ? (
              <button
                type="button"
                onClick={() =>
                  document
                    .getElementById("all-branches")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                aria-label={`Show ${hiddenCount} more branches in the list`}
                className="absolute left-1/2 top-2 z-30 -translate-x-1/2 rounded-none border border-dashed border-steel/40 bg-coal/90 px-3.5 py-2 font-mono text-[9px] uppercase tracking-[0.16em] text-parchment/60 transition hover:border-cyan/60 hover:text-bone"
              >
                +{hiddenCount} more ↓
              </button>
            ) : null}

            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div
                key={focus.id}
                className="animate-rise pointer-events-auto w-[280px] sm:w-[340px]"
              >
                <TiltCard className="rounded-none border border-smoke bg-coal shadow-card">
                  <Card
                    className="!rounded-none !border-0 !bg-transparent"
                    styles={{ body: { padding: 0 } }}
                    cover={
                      <div className="relative h-[180px] w-full overflow-hidden border-b border-smoke bg-night sm:h-[215px]">
                        <Portrait
                          card={focus}
                          className="h-full w-full object-cover object-top"
                          monogramClassName="h-full w-full"
                        />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink via-ink/25 to-transparent" />
                        <div className="absolute inset-x-0 bottom-0 p-4">
                          <p className="font-mono text-[7px] uppercase tracking-[0.24em] text-cyan/80">
                            Focus node / {focus.id.slice(0, 8)}
                          </p>
                          <h1 className="mt-1 font-display text-2xl uppercase leading-none tracking-[0.04em] text-bone sm:text-[28px]">
                            {focus.name}
                          </h1>
                        </div>
                      </div>
                    }
                  >
                    <div className="flex flex-wrap items-center gap-1 p-2.5">
                      <Pill className={BUCKET_BADGE[focus.bucket]}>{focus.bucketLabel}</Pill>
                      {focus.era ? (
                        <Pill className="!border-smoke !text-parchment/65">{focus.era}</Pill>
                      ) : null}
                      {focus.origin ? (
                        <Pill className="!border-smoke !text-parchment/60">{focus.origin}</Pill>
                      ) : null}
                      {focus.genres[0] ? (
                        <Pill className="!border-smoke/60 !text-steel/80">{focus.genres[0]}</Pill>
                      ) : null}
                      <Pill className="!ml-auto !border-smoke/60 !text-steel/60">
                        {`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}
                      </Pill>
                    </div>
                  </Card>
                </TiltCard>
              </div>
            </div>

            {placedNodes.map((node) => {
              const { card, relation } = node.branch;
              const active = hovered === card.id || travelling === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    if (Date.now() < suppressClickUntil.current) return;
                    travel(card.id);
                  }}
                  onPointerDown={(event) => onPointerDown(event, card.id)}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onDragStart={(event) => event.preventDefault()}
                  onMouseEnter={() => setHovered(card.id)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(card.id)}
                  onBlur={() => setHovered(null)}
                  disabled={pending}
                  aria-label={`Explore ${card.name}`}
                  title={`${card.name} · ${relation === "influencedBy" ? "ancestor" : "descendant"}`}
                  className={`group absolute z-10 flex -translate-y-1/2 cursor-pointer touch-none select-none items-center rounded-full border bg-coal/90 pr-2.5 shadow-card transition-transform duration-150 disabled:opacity-40 ${
                    active
                      ? "scale-110 border-cyan/70 bg-[#0d2230] shadow-[0_14px_40px_rgba(0,0,0,0.5)]"
                      : "border-smoke hover:border-steel/70"
                  } ${travelling === card.id ? "animate-glow" : ""}`}
                  style={
                    relation === "influencedBy"
                      ? { right: size.w - node.x - CAP_CENTER, top: node.y }
                      : { left: node.x - NODE_HALF, top: node.y }
                  }
                >
                  <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full">
                    <Portrait
                      card={card}
                      className="h-full w-full object-cover"
                      monogramClassName="h-full w-full"
                    />
                  </span>
                  <span
                    className={`max-w-[104px] px-2 text-left font-display text-[12px] leading-[1.15] transition ${
                      active ? "text-bone" : "text-parchment/80"
                    }`}
                  >
                    {splitName(card.name).map((line) => (
                      <span key={line} className="block whitespace-nowrap">
                        {line}
                      </span>
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <Card
          className="mb-3 !rounded-none !border-smoke !bg-coal shadow-card sm:!hidden"
          styles={{ body: { padding: 0 } }}
          cover={
            <div className="relative h-[210px] w-full overflow-hidden border-b border-smoke bg-night">
              <Portrait
                card={focus}
                className="h-full w-full object-cover object-top"
                monogramClassName="h-full w-full"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink via-ink/25 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="font-mono text-[7px] uppercase tracking-[0.24em] text-cyan/80">
                    Focus node / {focus.id.slice(0, 8)}
                  </p>
                  <h1 className="mt-1 truncate font-display text-2xl uppercase leading-none tracking-[0.04em] text-bone">
                    {focus.name}
                  </h1>
                </div>
                {focus.imagePage ? (
                  <a
                    href={focus.imagePage}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 font-mono text-[7px] uppercase tracking-[0.14em] text-steel/60 underline-offset-4"
                  >
                    Photo · Wikimedia
                  </a>
                ) : null}
              </div>
            </div>
          }
        >
          <div className="flex flex-wrap items-center gap-1 p-2.5">
            <Pill className={BUCKET_BADGE[focus.bucket]}>{focus.bucketLabel}</Pill>
            {focus.era ? (
              <Pill className="!border-smoke !text-parchment/65">{focus.era}</Pill>
            ) : null}
            {focus.origin ? (
              <Pill className="!border-smoke !text-parchment/60">{focus.origin}</Pill>
            ) : null}
            {focus.genres[0] ? (
              <Pill className="!border-smoke/60 !text-steel/80">{focus.genres[0]}</Pill>
            ) : null}
            <Pill className="!ml-auto !border-smoke/60 !text-steel/60">
              {`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}
            </Pill>
          </div>
        </Card>

        <section
          id="all-branches"
          aria-label="All branches"
          className={`mt-4 scroll-mt-4 border-t border-smoke/70 pt-3 ${
            hiddenCount > 0 ? "" : "sm:hidden"
          }`}
        >
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.28em] text-parchment/55">
              <span className="h-1 w-1 bg-cyan" />
              All branches
            </h2>
            <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-steel/50">
              {source.length} {source.length === 1 ? "branch" : "branches"}
              {allBranches ? "" : view.branchTotal > source.length ? ` · ${view.branchTotal} total` : ""}
            </span>
          </div>
          <div className="space-y-4">
            {[
              { key: "ancestors" as const, label: "Ancestors", list: parents },
              { key: "descendants" as const, label: "Descendants", list: children },
            ].map(({ key, label, list }) => {
              const open = openSections[key];
              const visible = open ? list : list.slice(0, LIST_PREVIEW);
              return list.length ? (
                <div key={key}>
                  <p className="mb-1.5 flex items-center gap-2 font-mono text-[8px] uppercase tracking-[0.2em] text-steel/60">
                    <span
                      className={`h-1 w-1 ${
                        key === "ancestors" ? "bg-ember" : "bg-cyan"
                      }`}
                    />
                    {label} <span className="text-steel/40">· {list.length}</span>
                  </p>
                  <List
                    dataSource={visible}
                    grid={{ gutter: 8, xs: 1, sm: 2, lg: 3 }}
                    renderItem={(branch) => (
                      <List.Item className="!m-0 !border-0 !p-0">
                        <button
                          type="button"
                          onClick={() => travel(branch.card.id)}
                          disabled={pending}
                          className="flex w-full items-center gap-2.5 border border-transparent px-1.5 py-1.5 text-left transition hover:border-smoke hover:bg-ash/60 disabled:opacity-50"
                        >
                          <span className="h-8 w-8 shrink-0 overflow-hidden border border-smoke">
                            <Portrait
                              card={branch.card}
                              className="h-full w-full object-cover"
                              monogramClassName="h-full w-full"
                            />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-display text-[13px] uppercase leading-tight tracking-[0.04em] text-bone/90">
                              {branch.card.name}
                            </span>
                            <span className="block truncate font-mono text-[8px] uppercase tracking-[0.1em] text-steel/60">
                              {[branch.card.era, branch.card.genres[0]]
                                .filter(Boolean)
                                .join(" · ") || branch.card.bucketLabel}
                            </span>
                          </span>
                          <Tag
                            className={`!m-0 shrink-0 !px-1.5 !py-0 !font-mono !text-[7px] !uppercase !tracking-[0.08em] ${BUCKET_BADGE[branch.card.bucket]}`}
                          >
                            {branch.card.bucketLabel}
                          </Tag>
                        </button>
                      </List.Item>
                    )}
                  />
                  {list.length > LIST_PREVIEW ? (
                    <Button
                      size="small"
                      type="text"
                      onClick={() => toggleSection(key)}
                      disabled={loadingAll && !allBranches}
                      className="!mt-1 !h-7 !font-mono !text-[8px] !uppercase !tracking-[0.14em] !text-parchment/60 hover:!text-bone"
                    >
                      {open
                        ? "Show less"
                        : loadingAll
                          ? "Loading…"
                          : `Show all ${list.length}`}
                    </Button>
                  ) : null}
                </div>
              ) : null;
            })}
          </div>
        </section>
        </main>
      </Layout.Content>
    </Layout>
  );
}
