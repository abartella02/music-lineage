"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { BUCKET_TONES } from "./bucket-tones";
import Logo from "./Logo";
import type { ExploreBranch, ExploreCard, ExploreView } from "@/lib/engine/explore-types";

const NODES_PER_SIDE = 6;
const ARC_DEGREES = 100;

function initials(name: string): string {
  const words = name.replace(/^the\s+/i, "").trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "?";
  const second = words[1]?.[0] ?? "";
  return (first + second).toUpperCase();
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

function bucketDot(bucket: ExploreCard["bucket"]): string {
  switch (bucket) {
    case "household":
      return "bg-emerald-400";
    case "niche":
      return "bg-lime-400";
    case "deepcut":
      return "bg-yellow-400";
    case "underground":
      return "bg-orange-400";
    default:
      return "bg-red-400";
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
): Placed[] {
  const list = branches.slice(0, NODES_PER_SIDE);
  if (!list.length || !size.w || !size.h) return [];
  const cx = size.w / 2;
  const cy = size.h / 2;
  const rx = Math.max(190, size.w * 0.32);
  const ry = Math.max(170, size.h * 0.36);
  const base = side === "left" ? 180 : 0;
  return list.map((branch, index) => {
    const offset =
      list.length === 1
        ? 0
        : -ARC_DEGREES / 2 + (ARC_DEGREES * index) / (list.length - 1);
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

export default function ExploreTree({ view }: { view: ExploreView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { focus } = view;

  const stageRef = useRef<HTMLDivElement>(null);
  const size = useStageSize(stageRef);
  const [hovered, setHovered] = useState<string | null>(null);
  const [travelling, setTravelling] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const [trail, setTrail] = useState<{ id: string; name: string }[]>([
    { id: focus.id, name: focus.name },
  ]);
  const currentId = useRef(focus.id);

  useEffect(() => {
    if (currentId.current === focus.id) return;
    currentId.current = focus.id;
    setTravelling(null);
    setShowAll(false);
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

  const parents = useMemo(
    () => view.branches.filter((branch) => branch.relation === "influencedBy"),
    [view.branches],
  );
  const children = useMemo(
    () => view.branches.filter((branch) => branch.relation === "influenced"),
    [view.branches],
  );
  const leftNodes = useMemo(() => placeNodes(parents, "left", size), [parents, size]);
  const rightNodes = useMemo(() => placeNodes(children, "right", size), [children, size]);
  const hiddenCount = Math.max(0, view.branches.length - (leftNodes.length + rightNodes.length));

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-bone/10">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link href="/" className="flex items-center gap-3">
            <Logo />
            <span>
              <span className="block font-display text-2xl leading-none tracking-tight text-bone">
                Lineage
              </span>
              <span className="mt-1 block font-mono text-[9px] uppercase tracking-[0.32em] text-parchment/45">
                Influence tree
              </span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="rounded-full border border-bone/15 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-parchment/70 transition hover:border-bone/35 hover:text-bone"
            >
              Play
            </Link>
            <span className="rounded-full bg-bone px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-ink">
              Explore
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-20 pt-5 sm:px-6">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-ember">
              Traverse the graph
            </p>
            <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.18em] text-parchment/40">
              Pick a connected artist to move the node into focus
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={back}
              disabled={trail.length < 2 || pending}
              className="rounded-full border border-bone/15 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-parchment/60 transition hover:border-bone/35 hover:text-bone disabled:opacity-30"
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => {
                setTrail(trail.slice(0, 1));
                go(trail[0]?.id ?? focus.id);
              }}
              disabled={pending}
              className="rounded-full border border-bone/15 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-parchment/60 transition hover:border-bone/35 hover:text-bone disabled:opacity-30"
            >
              Restart
            </button>
          </div>
        </div>

        <nav aria-label="Trail" className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1">
          {trail.map((step, index) => {
            const last = index === trail.length - 1;
            return (
              <span key={`${step.id}-${index}`} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => visit(index)}
                  disabled={pending || last}
                  className={`font-mono text-[10px] uppercase tracking-[0.16em] transition ${
                    last ? "text-bone" : "text-parchment/40 hover:text-parchment/80"
                  }`}
                >
                  {step.name}
                </button>
                {last ? null : <span className="text-parchment/25">›</span>}
              </span>
            );
          })}
        </nav>

        {view.missingArtistId ? (
          <p className="mb-3 rounded-xl border border-ember/25 bg-ember/5 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-ember/80">
            No published artist matches “{view.missingArtistId}” — showing {focus.name}.
          </p>
        ) : null}

        <div className="overflow-x-auto pb-2 scrollbar-thin">
          <div
            ref={stageRef}
            className={`relative mx-auto h-[520px] w-full min-w-[760px] max-w-5xl sm:h-[580px] ${
              pending ? "opacity-80" : ""
            }`}
          >
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
              width={size.w}
              height={size.h}
            >
              {[...leftNodes, ...rightNodes].map((node) => {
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
                      stroke={active ? "#e8a33d" : "rgba(242,234,216,0.16)"}
                      strokeWidth={active ? 1.6 : 1}
                      strokeDasharray={ancestor ? "5 5" : undefined}
                    />
                    <polygon
                      points="-5,-3.5 5,0 -5,3.5"
                      transform={`translate(${markerX} ${markerY}) rotate(${markerAngle})`}
                      fill={active ? "#e8a33d" : "rgba(242,234,216,0.3)"}
                    />
                  </g>
                );
              })}
            </svg>

            <div className="absolute inset-0 z-20 flex items-center justify-center">
              <article
                key={focus.id}
                className="animate-rise w-[260px] overflow-hidden rounded-3xl border border-bone/20 bg-ash shadow-card sm:w-[300px]"
              >
                <div className="relative h-[150px] w-full overflow-hidden bg-coal sm:h-[170px]">
                  <Portrait
                    card={focus}
                    className="h-full w-full object-cover object-top"
                    monogramClassName="h-full w-full"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink via-ink/25 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 p-3.5">
                    <p className="font-mono text-[8px] uppercase tracking-[0.3em] text-ember">
                      In focus
                    </p>
                    <h1 className="mt-0.5 font-display text-2xl leading-none tracking-tight text-bone">
                      {focus.name}
                    </h1>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1 border-t border-bone/10 p-2.5">
                  <Pill className={BUCKET_TONES[focus.bucket].active}>{focus.bucketLabel}</Pill>
                  {focus.era ? (
                    <Pill className="border-bone/15 text-parchment/65">{focus.era}</Pill>
                  ) : null}
                  {focus.genres[0] ? (
                    <Pill className="border-bone/10 text-parchment/50">{focus.genres[0]}</Pill>
                  ) : null}
                  <Pill className="ml-auto border-bone/10 text-parchment/35">
                    {`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}
                  </Pill>
                </div>
              </article>
            </div>

            {[...leftNodes, ...rightNodes].map((node) => {
              const { card, relation } = node.branch;
              const active = hovered === card.id || travelling === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => travel(card.id)}
                  onMouseEnter={() => setHovered(card.id)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(card.id)}
                  onBlur={() => setHovered(null)}
                  disabled={pending}
                  aria-label={`Explore ${card.name}`}
                  title={`${card.name} · ${relation === "influencedBy" ? "ancestor" : "descendant"}`}
                  className={`group absolute z-10 flex w-24 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 transition disabled:opacity-40 ${
                    active ? "scale-105" : ""
                  } ${travelling === card.id ? "animate-glow rounded-2xl" : ""}`}
                  style={{ left: node.x, top: node.y }}
                >
                  <span
                    className={`relative h-14 w-14 overflow-hidden rounded-full border-2 transition ${
                      active ? "border-ember/80" : "border-bone/20 group-hover:border-bone/40"
                    }`}
                  >
                    <Portrait
                      card={card}
                      className="h-full w-full object-cover"
                      monogramClassName="h-full w-full"
                    />
                    <span
                      className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-coal ${bucketDot(card.bucket)}`}
                    />
                  </span>
                  <span
                    className={`max-w-[96px] truncate text-center font-display text-[12px] leading-tight transition ${
                      active ? "text-bone" : "text-parchment/70"
                    }`}
                  >
                    {card.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-[0.16em] text-parchment/35">
          <span>
            ← ancestors ({parents.length}) · descendants ({children.length}) →
            {view.branchTotal > view.branches.length
              ? ` · best-known ${view.branches.length} of ${view.branchTotal}`
              : ""}
          </span>
          {hiddenCount > 0 || view.branchTotal > view.branches.length ? (
            <button
              type="button"
              onClick={() => setShowAll((value) => !value)}
              className="rounded-full border border-bone/15 px-2.5 py-1 uppercase tracking-[0.14em] text-parchment/50 transition hover:border-bone/35 hover:text-bone"
            >
              {showAll ? "Hide list" : `Show all ${view.branches.length}`}
            </button>
          ) : null}
        </div>

        {showAll ? (
          <div className="mt-4 space-y-5 border-t border-bone/10 pt-4">
            {[
              { label: "Ancestors", list: parents },
              { label: "Descendants", list: children },
            ].map(({ label, list }) =>
              list.length ? (
                <section key={label} aria-label={label}>
                  <h2 className="mb-2 font-mono text-[10px] uppercase tracking-[0.28em] text-parchment/45">
                    {label}
                  </h2>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {list.map((branch) => (
                      <button
                        key={branch.card.id}
                        type="button"
                        onClick={() => travel(branch.card.id)}
                        disabled={pending}
                        className="flex w-full items-center gap-3 rounded-2xl border border-bone/10 bg-coal/60 p-2 text-left transition hover:border-bone/30 hover:bg-ash disabled:opacity-50"
                      >
                        <span className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-bone/10">
                          <Portrait
                            card={branch.card}
                            className="h-full w-full object-cover"
                            monogramClassName="h-full w-full"
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-display text-base leading-tight text-bone">
                            {branch.card.name}
                          </span>
                          <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-parchment/35">
                            {[branch.card.era, branch.card.genres[0]].filter(Boolean).join(" · ") ||
                              branch.card.bucketLabel}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ) : null,
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
}
