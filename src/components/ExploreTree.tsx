"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type {
  FormEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import {
  Badge,
  Button,
  Card,
  Caption1,
  Input,
  List,
  ListItem,
  Subtitle1,
  makeStyles,
  tokens,
} from "@fluentui/react-components";
import {
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  Search20Regular,
} from "@fluentui/react-icons";
import { exploreBranchesAction, resolveArtistAction } from "@/app/actions";
import { BUCKET_TONES } from "./bucket-tones";
import Logo from "./Logo";
import type { ExploreBranch, ExploreCard, ExploreView } from "@/lib/engine/explore-types";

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
          background: `linear-gradient(140deg, hsl(${base} 38% 88%), hsl(${(base + 46) % 360} 42% 78%))`,
        }}
        aria-hidden="true"
      >
        <span className="font-display text-xl text-ink/60">{initials(card.name)}</span>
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
    <span
      className={`rounded-full border px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.14em] ${className}`}
    >
      {children}
    </span>
  );
}

/**
 * The card leans toward the pointer, lifts slightly, and carries a soft glare
 * where the cursor is. Touch and reduced-motion users get the plain card.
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
    const max = 10;
    setTransform(
      `perspective(900px) rotateX(${((0.5 - py) * max).toFixed(2)}deg) ` +
        `rotateY(${((px - 0.5) * max).toFixed(2)}deg) scale3d(1.025, 1.025, 1.025)`,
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
          background: `radial-gradient(220px circle at ${glare.x}% ${glare.y}%, rgba(255,255,255,0.22), transparent 62%)`,
          opacity: glare.opacity,
        }}
      />
    </div>
  );
}

function bucketDot(bucket: ExploreCard["bucket"]): string {
  switch (bucket) {
    case "household":
      return "bg-emerald-400";
    case "niche":
      return "bg-teal-400";
    case "deepcut":
      return "bg-amber-400";
    case "underground":
      return "bg-orange-400";
    default:
      return "bg-rose-400";
  }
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

const useStyles = makeStyles({
  searchRow: {
    display: "flex",
    width: "100%",
    alignItems: "center",
    gap: "8px",
  },
  stage: {
    position: "relative",
    marginLeft: "auto",
    marginRight: "auto",
    width: "100%",
    height: "720px",
    backgroundColor: "rgba(255,255,255,0.55)",
    backgroundImage:
      "radial-gradient(circle at 1px 1px, rgba(31,35,40,0.075) 1px, transparent 0)",
    backgroundSize: "22px 22px",
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: "28px",
    "@media (min-width: 640px)": { height: "840px" },
  },
  node: {
    "&:hover": {
      border: "1px solid #84b3f5",
    },
  },
  breadcrumb: {
    fontFamily: "var(--font-mono)",
    fontSize: "10px",
    letterSpacing: "0.14em",
    textTransform: "uppercase",
    color: tokens.colorNeutralForeground3,
    background: "none",
    border: "none",
    padding: 0,
    cursor: "pointer",
    transitionProperty: "color",
    transitionDuration: tokens.durationFaster,
    "&:hover": { color: tokens.colorNeutralForeground1 },
  },
  sectionLabel: {
    fontFamily: "var(--font-mono)",
    fontSize: "9px",
    letterSpacing: "0.18em",
    textTransform: "uppercase",
    color: tokens.colorNeutralForeground3,
  },
});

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
  const inputRef = useRef<HTMLInputElement>(null);
  const styles = useStyles();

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
    <form onSubmit={submit} className="flex w-full flex-col items-stretch gap-1.5 sm:w-auto sm:items-end">
      <div className={`${styles.searchRow} sm:w-auto`}>
        <Input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="The Beatles"
          aria-label="Start from an artist"
          autoComplete="off"
          spellCheck={false}
          className="w-full sm:w-56"
        />
        <Button
          type="submit"
          appearance="primary"
          icon={<Search20Regular />}
          disabled={busy || disabled}
          aria-label="Start from this artist"
        >
          <span className="hidden sm:inline">Go</span>
        </Button>
      </div>
      <div aria-live="polite" className="sm:text-right">
        {message ? (
          <p className="max-w-[260px] text-[11px] leading-relaxed text-slate sm:ml-auto">
            {message}
          </p>
        ) : null}
        {suggestions?.length ? (
          <div className="mt-1.5 flex max-w-[280px] flex-wrap gap-1.5 sm:ml-auto sm:justify-end">
            {suggestions.map((suggestion) => (
              <Button
                key={suggestion.id}
                type="button"
                appearance="outline"
                size="small"
                shape="circular"
                className="border-line bg-white text-[11px] font-normal text-graphite"
                onClick={() => {
                  setSuggestions(null);
                  setMessage(null);
                  setQuery("");
                  onStart(suggestion);
                }}
              >
                {suggestion.name}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
    </form>
  );
}

export default function ExploreTree({ view }: { view: ExploreView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { focus } = view;
  const styles = useStyles();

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
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-line/80 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center gap-3 px-4 sm:px-6">
          <Link href="/" aria-label="Lineage home" className="flex items-center gap-3">
            <Logo />
            <span>
              <span className="block font-display text-[22px] leading-none tracking-tight text-ink">
                Lineage
              </span>
              <span className="mt-1 block font-mono text-[8px] uppercase tracking-[0.3em] text-faint">
                Influence tree
              </span>
            </span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <Button as="a" href="/" appearance="subtle" size="small" className="text-slate">
              Play
            </Button>
            <Badge appearance="tint" color="brand" shape="rounded" size="medium">
              Explore
            </Badge>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-16 pt-6 sm:px-6">
        <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
          <div>
            <Badge appearance="tint" color="brand" shape="rounded" size="small">
              Traverse the graph
            </Badge>
            <h1 className="mt-2 font-display text-[27px] leading-[1.06] tracking-[-0.02em] text-ink sm:text-[34px]">
              Follow the influence.
            </h1>
            <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-slate">
              Pick an artist to move the node into focus, then explore ancestors and
              descendants. Drag a pill to rearrange the ring.
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
            <div className="flex items-center justify-end gap-2">
              <Button
                appearance="subtle"
                size="small"
                icon={<ArrowLeft20Regular />}
                onClick={back}
                disabled={trail.length < 2 || pending}
                className="text-slate"
              >
                Back
              </Button>
              <Button
                appearance="subtle"
                size="small"
                icon={<ArrowClockwise20Regular />}
                onClick={() => {
                  setTrail(trail.slice(0, 1));
                  go(trail[0]?.id ?? focus.id);
                }}
                disabled={pending}
                className="text-slate"
              >
                Restart
              </Button>
            </div>
            <ExploreSearch onStart={startFrom} disabled={pending} />
          </div>
        </div>

        {trail.length > 1 ? (
          <nav aria-label="Trail" className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1">
            {trail.slice(0, -1).map((step, index) => (
              <span key={`${step.id}-${index}`} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => visit(index)}
                  disabled={pending}
                  className={styles.breadcrumb}
                >
                  {step.name}
                </button>
                <span className="text-[11px] text-faint">›</span>
              </span>
            ))}
            <Badge appearance="outline" shape="rounded" size="small" className="border-line text-slate">
              {focus.name}
            </Badge>
          </nav>
        ) : null}

        {view.missingArtistId ? (
          <div className="mb-4 rounded-xl border border-amber/25 bg-amber-soft px-3.5 py-2.5 text-[12px] text-amber">
            No published artist matches “{view.missingArtistId}” — showing {focus.name}.
          </div>
        ) : null}

        <div className="hidden overflow-x-auto pb-2 scrollbar-thin sm:block">
          <div
            ref={stageRef}
            className={`${styles.stage} ${pending ? "opacity-80" : ""}`}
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
                      stroke={active ? "#1f6feb" : "rgba(31,35,40,0.15)"}
                      strokeWidth={active ? 1.6 : 1}
                      strokeDasharray={ancestor ? "5 5" : undefined}
                    />
                    <polygon
                      points="-5,-3.5 5,0 -5,3.5"
                      transform={`translate(${markerX} ${markerY}) rotate(${markerAngle})`}
                      fill={active ? "#1f6feb" : "rgba(31,35,40,0.3)"}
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
                className="absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full border border-dashed border-line bg-white/95 px-3.5 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-slate shadow-soft transition hover:border-azure/50 hover:text-ink"
              >
                +{hiddenCount} more ↓
              </button>
            ) : null}

            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div
                key={focus.id}
                className="animate-rise pointer-events-auto w-[280px] sm:w-[340px]"
              >
                <TiltCard className="overflow-hidden rounded-[26px] border border-line bg-white shadow-lift">
                  <div className="relative h-[180px] w-full overflow-hidden bg-mist sm:h-[215px]">
                    <Portrait
                      card={focus}
                      className="h-full w-full object-cover object-top"
                      monogramClassName="h-full w-full"
                    />
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b1220]/85 via-[#0b1220]/15 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 p-4">
                      <h1 className="font-display text-2xl leading-none tracking-tight text-white sm:text-3xl">
                        {focus.name}
                      </h1>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 border-t border-line-soft p-3">
                    <Pill className={BUCKET_TONES[focus.bucket].active}>
                      {focus.bucketLabel}
                    </Pill>
                    {focus.era ? (
                      <Pill className="border-line bg-white text-slate">{focus.era}</Pill>
                    ) : null}
                    {focus.origin ? (
                      <Pill className="border-line bg-white text-slate">{focus.origin}</Pill>
                    ) : null}
                    {focus.genres[0] ? (
                      <Pill className="border-line bg-white text-slate">{focus.genres[0]}</Pill>
                    ) : null}
                    <Badge
                      appearance="outline"
                      shape="rounded"
                      size="small"
                      className="ml-auto border-line text-faint"
                    >
                      {`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}
                    </Badge>
                  </div>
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
                  className={`${styles.node} group absolute z-10 flex -translate-y-1/2 cursor-pointer touch-none select-none items-center rounded-full border bg-white/95 pr-2.5 shadow-soft transition-transform duration-150 disabled:opacity-40 ${
                    active
                      ? "scale-110 border-azure/60 shadow-[0_14px_36px_rgba(31,35,40,0.16)]"
                      : "border-line hover:border-azure/40"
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
                      active ? "text-ink" : "text-graphite"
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

        <article className="mb-4 overflow-hidden rounded-[26px] border border-line bg-white shadow-card sm:hidden">
          <div className="relative h-[210px] w-full overflow-hidden bg-mist">
            <Portrait
              card={focus}
              className="h-full w-full object-cover object-top"
              monogramClassName="h-full w-full"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b1220]/85 via-[#0b1220]/15 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4">
              <h1 className="font-display text-2xl leading-none tracking-tight text-white">
                {focus.name}
              </h1>
              {focus.imagePage ? (
                <a
                  href={focus.imagePage}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-[8px] uppercase tracking-[0.14em] text-white/60 underline-offset-4"
                >
                  Photo · Wikimedia
                </a>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1 border-t border-line-soft p-3">
            <Pill className={BUCKET_TONES[focus.bucket].active}>{focus.bucketLabel}</Pill>
            {focus.era ? (
              <Pill className="border-line bg-white text-slate">{focus.era}</Pill>
            ) : null}
            {focus.origin ? (
              <Pill className="border-line bg-white text-slate">{focus.origin}</Pill>
            ) : null}
            {focus.genres[0] ? (
              <Pill className="border-line bg-white text-slate">{focus.genres[0]}</Pill>
            ) : null}
            <Badge
              appearance="outline"
              shape="rounded"
              size="small"
              className="ml-auto border-line text-faint"
            >
              {`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}
            </Badge>
          </div>
        </article>

        <Card
          id="all-branches"
          appearance="outline"
          className={`mt-5 scroll-mt-24 rounded-[24px] border-line bg-white/85 shadow-soft ${
            hiddenCount > 0 ? "" : "sm:hidden"
          }`}
        >
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
            <Subtitle1 as="h2" className="font-display text-[21px] leading-tight text-ink">
              All branches
            </Subtitle1>
            <span className={styles.sectionLabel}>
              {source.length} {source.length === 1 ? "branch" : "branches"}
              {allBranches
                ? ""
                : view.branchTotal > source.length
                  ? ` · ${view.branchTotal} total`
                  : ""}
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
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className={styles.sectionLabel}>{label}</span>
                    <Badge appearance="outline" shape="rounded" size="small" className="border-line text-faint">
                      {list.length}
                    </Badge>
                  </div>
                  <List as="ul" className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                    {visible.map((branch) => (
                      <ListItem as="li" key={branch.card.id}>
                        <button
                          type="button"
                          onClick={() => travel(branch.card.id)}
                          disabled={pending}
                          className="flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition hover:bg-mist disabled:opacity-50"
                        >
                          <span className="h-8 w-8 shrink-0 overflow-hidden rounded-lg border border-line">
                            <Portrait
                              card={branch.card}
                              className="h-full w-full object-cover"
                              monogramClassName="h-full w-full"
                            />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-display text-[15px] leading-tight text-ink">
                              {branch.card.name}
                            </span>
                            <Caption1 as="span" className="block truncate text-[10px] text-faint">
                              {[branch.card.era, branch.card.genres[0]]
                                .filter(Boolean)
                                .join(" · ") || branch.card.bucketLabel}
                            </Caption1>
                          </span>
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${bucketDot(branch.card.bucket)}`}
                          />
                        </button>
                      </ListItem>
                    ))}
                  </List>
                  {list.length > LIST_PREVIEW ? (
                    <Button
                      appearance="subtle"
                      size="small"
                      onClick={() => toggleSection(key)}
                      disabled={loadingAll && !allBranches}
                      className="mt-1.5 text-slate"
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
        </Card>
      </main>
    </div>
  );
}
