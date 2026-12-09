"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type {
  FormEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import { Button, Card, CardBody, Chip, Input } from "@heroui/react";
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
          background: `linear-gradient(140deg, hsl(${base} 70% 32%), hsl(${(base + 54) % 360} 55% 14%))`,
        }}
        aria-hidden="true"
      >
        <span className="display-pop text-xl uppercase text-fog/75">{initials(card.name)}</span>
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
    <Chip
      size="sm"
      variant="bordered"
      classNames={{
        base: `h-6 border px-2 ${className}`,
        content: "font-mono text-[9px] uppercase tracking-[0.14em]",
      }}
    >
      {children}
    </Chip>
  );
}

/**
 * Arcade tilt: the card leans toward the pointer, lifts slightly, and carries
 * a soft glare where the cursor is. Touch and reduced-motion users get the
 * plain card.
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

function bucketDot(bucket: ExploreCard["bucket"]): string {
  switch (bucket) {
    case "household":
      return "bg-cyan shadow-[0_0_8px_rgba(36,229,255,0.8)]";
    case "niche":
      return "bg-lime shadow-[0_0_8px_rgba(198,255,74,0.8)]";
    case "deepcut":
      return "bg-yellow-300 shadow-[0_0_8px_rgba(253,224,71,0.7)]";
    case "underground":
      return "bg-orange-400 shadow-[0_0_8px_rgba(251,146,60,0.7)]";
    default:
      return "bg-rust shadow-[0_0_8px_rgba(255,84,112,0.8)]";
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
      <div className="flex w-full items-center gap-1.5">
        <Input
          ref={inputRef}
          value={query}
          onValueChange={setQuery}
          placeholder="The Beatles"
          aria-label="Start from an artist"
          autoComplete="off"
          spellCheck="false"
          size="sm"
          radius="full"
          variant="bordered"
          classNames={{
            base: "w-full sm:w-48",
            inputWrapper:
              "h-9 border-white/12 bg-[#0a0718]/80 data-[hover=true]:border-white/25 group-data-[focus=true]:border-cyan/55 group-data-[focus=true]:bg-[#0b0818]",
            input:
              "font-mono text-[10px] uppercase tracking-[0.12em] text-fog placeholder:text-fog/30",
          }}
        />
        <Button
          type="submit"
          isDisabled={busy || disabled}
          isIconOnly
          radius="full"
          variant="bordered"
          aria-label="Start from this artist"
          className="h-9 w-9 shrink-0 border-white/12 text-fog/55 hover:border-cyan/50 hover:text-cyan"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2.5 8h10" />
            <path d="M8.5 4 12.5 8l-4 4" />
          </svg>
        </Button>
      </div>
      {message ? (
        <p className="max-w-[240px] text-right font-mono text-[9px] uppercase tracking-[0.12em] text-fog/40">
          {message}
        </p>
      ) : null}
      {suggestions?.length ? (
        <div className="flex max-w-[260px] flex-wrap justify-end gap-1">
          {suggestions.map((suggestion) => (
            <Button
              key={suggestion.id}
              size="sm"
              radius="full"
              variant="bordered"
              onPress={() => {
                setSuggestions(null);
                setMessage(null);
                setQuery("");
                onStart(suggestion);
              }}
              className="h-6 min-w-0 border-white/15 px-2 font-mono text-[9px] uppercase tracking-[0.12em] text-fog/60 hover:border-magenta/50 hover:text-fog"
            >
              {suggestion.name}
            </Button>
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
    <div className="arcade-shell flex min-h-screen flex-col">
      <header className="relative z-20 border-b border-white/[0.07] bg-[#080711]/55 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="group flex items-center gap-3">
            <Logo />
            <span>
              <span className="neon-label block text-cyan">Influence tree</span>
              <span className="display-pop mt-1 block text-[1.7rem] uppercase text-fog sm:text-3xl">
                Lineage
              </span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              radius="full"
              variant="bordered"
              onPress={() => router.push("/")}
              className="h-8 min-w-0 border-white/12 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-fog/65 hover:border-cyan/50 hover:text-cyan"
            >
              Play
            </Button>
            <Chip
              size="sm"
              variant="bordered"
              classNames={{
                base: "h-8 border-magenta/40 bg-magenta/10 px-3 shadow-[0_0_22px_rgba(255,47,168,0.15)]",
                content: "neon-label text-magenta",
              }}
            >
              Explore
            </Chip>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-7xl flex-1 px-4 pb-20 pt-6 sm:px-6">
        <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
          <div>
            <p className="neon-label text-magenta">Traverse the graph</p>
            <h1 className="display-pop mt-2 text-3xl uppercase text-fog sm:text-5xl">
              Explore the <span className="text-cyan text-glow-cyan">lineage</span>
            </h1>
            <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.18em] text-fog/35">
              Pick an artist to move the node into focus
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
            <div className="flex items-center justify-end gap-1.5">
              <Button
                size="sm"
                radius="full"
                variant="bordered"
                isDisabled={trail.length < 2 || pending}
                onPress={back}
                className="h-8 min-w-0 border-white/12 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-fog/55 hover:border-cyan/45 hover:text-cyan"
              >
                Back
              </Button>
              <Button
                size="sm"
                radius="full"
                variant="bordered"
                isDisabled={pending}
                onPress={() => {
                  setTrail(trail.slice(0, 1));
                  go(trail[0]?.id ?? focus.id);
                }}
                className="h-8 min-w-0 border-white/12 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-fog/55 hover:border-magenta/45 hover:text-magenta"
              >
                Restart
              </Button>
            </div>
            <ExploreSearch onStart={startFrom} disabled={pending} />
          </div>
        </div>

        {trail.length > 1 ? (
          <nav
            aria-label="Trail"
            className="mb-4 flex flex-wrap items-center gap-x-1.5 gap-y-1"
          >
            {trail.slice(0, -1).map((step, index) => (
              <span key={`${step.id}-${index}`} className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => visit(index)}
                  disabled={pending}
                  className="rounded-full border border-transparent px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-fog/35 transition hover:border-white/10 hover:text-fog/80"
                >
                  {step.name}
                </button>
                <span className="text-magenta/35">›</span>
              </span>
            ))}
          </nav>
        ) : null}

        {view.missingArtistId ? (
          <p className="mb-3 rounded-xl border border-magenta/30 bg-magenta/[0.07] px-3 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-magenta/85">
            No published artist matches “{view.missingArtistId}” — showing {focus.name}.
          </p>
        ) : null}

        <div className="hidden overflow-x-auto pb-2 scrollbar-thin sm:block">
          <div
            ref={stageRef}
            className={`arcade-grid relative mx-auto h-[720px] w-full max-w-7xl rounded-[32px] border border-white/[0.07] bg-[#080612]/55 shadow-[0_0_50px_rgba(36,229,255,0.05)_inset] sm:h-[840px] ${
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
                      stroke={
                        active
                          ? ancestor
                            ? "#ff2fa8"
                            : "#24e5ff"
                          : ancestor
                            ? "rgba(255,47,168,0.15)"
                            : "rgba(36,229,255,0.13)"
                      }
                      strokeWidth={active ? 1.8 : 1}
                      strokeDasharray={ancestor ? "5 5" : undefined}
                    />
                    <polygon
                      points="-5,-3.5 5,0 -5,3.5"
                      transform={`translate(${markerX} ${markerY}) rotate(${markerAngle})`}
                      fill={
                        active
                          ? ancestor
                            ? "#ff2fa8"
                            : "#24e5ff"
                          : ancestor
                            ? "rgba(255,47,168,0.32)"
                            : "rgba(36,229,255,0.3)"
                      }
                    />
                  </g>
                );
              })}
            </svg>

            {hiddenCount > 0 ? (
              <Button
                size="sm"
                radius="full"
                variant="bordered"
                onPress={() =>
                  document
                    .getElementById("all-branches")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                aria-label={`Show ${hiddenCount} more branches in the list`}
                className="absolute left-1/2 top-3 z-30 h-8 -translate-x-1/2 border-dashed border-white/25 bg-[#0b0818]/90 px-3.5 font-mono text-[10px] uppercase tracking-[0.16em] text-fog/55 hover:border-magenta/60 hover:text-fog"
              >
                +{hiddenCount} more ↓
              </Button>
            ) : null}

            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div
                key={focus.id}
                className="animate-rise pointer-events-auto w-[280px] sm:w-[340px]"
              >
                <TiltCard className="overflow-hidden rounded-3xl">
                  <Card
                    shadow="none"
                    classNames={{
                      base: "overflow-hidden rounded-3xl border border-white/15 bg-panel/95",
                    }}
                  >
                    <CardBody className="p-0">
                      <div className="relative h-[180px] w-full overflow-hidden bg-[#0a0718] sm:h-[215px]">
                        <Portrait
                          card={focus}
                          className="h-full w-full object-cover object-top"
                          monogramClassName="h-full w-full"
                        />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#080711] via-[#080711]/25 to-transparent" />
                        <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-magenta/70 to-transparent" />
                        <div className="absolute inset-x-0 bottom-0 p-4">
                          <p className="neon-label mb-1.5 text-cyan/70">In focus</p>
                          <h1 className="display-pop text-2xl uppercase tracking-tight text-fog sm:text-3xl">
                            {focus.name}
                          </h1>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 border-t border-white/10 p-3">
                        <Pill className={BUCKET_TONES[focus.bucket].active}>
                          {focus.bucketLabel}
                        </Pill>
                        {focus.era ? (
                          <Pill className="border-white/12 text-fog/55">{focus.era}</Pill>
                        ) : null}
                        {focus.origin ? (
                          <Pill className="border-white/12 text-fog/50">{focus.origin}</Pill>
                        ) : null}
                        {focus.genres[0] ? (
                          <Pill className="border-white/10 text-fog/45">{focus.genres[0]}</Pill>
                        ) : null}
                        <Pill className="ml-auto border-cyan/20 text-cyan/60">
                          {`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}
                        </Pill>
                      </div>
                    </CardBody>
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
                  className={`group absolute z-10 flex -translate-y-1/2 cursor-pointer touch-none select-none items-center rounded-full border bg-[#100d24]/95 pr-2.5 shadow-card transition-transform duration-150 disabled:opacity-40 ${
                    active
                      ? "scale-110 border-cyan/70 shadow-[0_0_30px_rgba(36,229,255,0.22),0_14px_40px_rgba(0,0,0,0.5)]"
                      : relation === "influencedBy"
                        ? "border-magenta/20 hover:border-magenta/55"
                        : "border-cyan/20 hover:border-cyan/55"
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
                    className={`max-w-[104px] px-2 text-left font-display text-[12px] font-black uppercase leading-[1.15] tracking-tight transition ${
                      active ? "text-fog" : "text-fog/70"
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
          shadow="none"
          classNames={{
            base: "mb-4 overflow-hidden rounded-3xl border border-white/15 bg-panel/95 sm:hidden",
          }}
        >
          <CardBody className="p-0">
            <div className="relative h-[210px] w-full overflow-hidden bg-[#0a0718]">
              <Portrait
                card={focus}
                className="h-full w-full object-cover object-top"
                monogramClassName="h-full w-full"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#080711] via-[#080711]/25 to-transparent" />
              <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-cyan/70 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4">
                <div>
                  <p className="neon-label mb-1.5 text-cyan/70">In focus</p>
                  <h1 className="display-pop text-2xl uppercase tracking-tight text-fog">
                    {focus.name}
                  </h1>
                </div>
                {focus.imagePage ? (
                  <a
                    href={focus.imagePage}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[8px] uppercase tracking-[0.14em] text-fog/35 underline-offset-4"
                  >
                    Photo · Wikimedia
                  </a>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1 border-t border-white/10 p-3">
              <Pill className={BUCKET_TONES[focus.bucket].active}>{focus.bucketLabel}</Pill>
              {focus.era ? (
                <Pill className="border-white/12 text-fog/55">{focus.era}</Pill>
              ) : null}
              {focus.origin ? (
                <Pill className="border-white/12 text-fog/50">{focus.origin}</Pill>
              ) : null}
              {focus.genres[0] ? (
                <Pill className="border-white/10 text-fog/45">{focus.genres[0]}</Pill>
              ) : null}
              <Pill className="ml-auto border-cyan/20 text-cyan/60">
                {`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}
              </Pill>
            </div>
          </CardBody>
        </Card>

        <section
          id="all-branches"
          aria-label="All branches"
          className={`mt-5 scroll-mt-4 border-t border-white/[0.07] pt-4 ${
            hiddenCount > 0 ? "" : "sm:hidden"
          }`}
        >
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="neon-label text-fog/40">
                All branches
              </h2>
              <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-fog/25">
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
                    <p className="neon-label mb-1.5 text-fog/30">
                      {label} · {list.length}
                    </p>
                    <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                      {visible.map((branch) => (
                        <li key={branch.card.id}>
                          <Button
                            variant="light"
                            disableRipple
                            fullWidth
                            isDisabled={pending}
                            onPress={() => travel(branch.card.id)}
                            className="h-auto justify-start gap-2.5 rounded-xl px-2 py-2 text-left data-[hover=true]:bg-white/[0.04] disabled:opacity-50"
                          >
                            <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-white/10">
                              <Portrait
                                card={branch.card}
                                className="h-full w-full object-cover"
                                monogramClassName="h-full w-full"
                              />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-display text-[14px] font-black uppercase leading-tight tracking-tight text-fog/85">
                                {branch.card.name}
                              </span>
                              <span className="block truncate font-mono text-[9px] uppercase tracking-[0.1em] text-fog/30">
                                {[branch.card.era, branch.card.genres[0]]
                                  .filter(Boolean)
                                  .join(" · ") || branch.card.bucketLabel}
                              </span>
                            </span>
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${bucketDot(branch.card.bucket)}`}
                            />
                          </Button>
                        </li>
                      ))}
                    </ul>
                    {list.length > LIST_PREVIEW ? (
                      <Button
                        size="sm"
                        radius="full"
                        variant="bordered"
                        isDisabled={loadingAll && !allBranches}
                        onPress={() => toggleSection(key)}
                        className="mt-2 h-7 min-w-0 border-white/12 px-3 font-mono text-[9px] uppercase tracking-[0.14em] text-fog/45 hover:border-cyan/40 hover:text-cyan"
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
    </div>
  );
}
