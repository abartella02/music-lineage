"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { BUCKET_TONES } from "./bucket-tones";
import Logo from "./Logo";
import type { ExploreBranch, ExploreCard, ExploreView } from "@/lib/engine/explore-types";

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
        <span className="font-display text-2xl text-bone/70">{initials(card.name)}</span>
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

function BucketPill({ card }: { card: ExploreCard }) {
  return <Pill className={BUCKET_TONES[card.bucket].active}>{card.bucketLabel}</Pill>;
}

function BranchCard({
  branch,
  pending,
  onSelect,
}: {
  branch: ExploreBranch;
  pending: boolean;
  onSelect: (id: string) => void;
}) {
  const { card } = branch;
  return (
    <button
      type="button"
      onClick={() => onSelect(card.id)}
      disabled={pending}
      aria-label={`Explore ${card.name}`}
      className="group flex w-full items-center gap-3 rounded-2xl border border-bone/12 bg-coal/70 p-2.5 text-left transition hover:border-bone/30 hover:bg-ash disabled:opacity-50"
    >
      <span className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-bone/10">
        <Portrait card={card} className="h-full w-full object-cover" monogramClassName="h-full w-full" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-lg leading-tight text-bone">
          {card.name}
        </span>
        <span className="mt-0.5 flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-parchment/40">
          <span className="text-ember/70">
            {branch.relation === "influencedBy" ? "↘ ancestor" : "↗ descendant"}
          </span>
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-1">
          <span
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              card.bucket === "household"
                ? "bg-emerald-400"
                : card.bucket === "niche"
                  ? "bg-lime-400"
                  : card.bucket === "deepcut"
                    ? "bg-yellow-400"
                    : card.bucket === "underground"
                      ? "bg-orange-400"
                      : "bg-red-400"
            }`}
          />
          <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-parchment/45">
            {[card.era, card.genres[0]].filter(Boolean).join(" · ") || card.bucketLabel}
          </span>
        </span>
      </span>
    </button>
  );
}

export default function ExploreTree({ view }: { view: ExploreView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { focus } = view;

  const [trail, setTrail] = useState<{ id: string; name: string }[]>([
    { id: focus.id, name: focus.name },
  ]);
  const currentId = useRef(focus.id);

  useEffect(() => {
    if (currentId.current === focus.id) return;
    currentId.current = focus.id;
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

  const parents = view.branches.filter((branch) => branch.relation === "influencedBy");
  const children = view.branches.filter((branch) => branch.relation === "influenced");

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-bone/10">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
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

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 pb-20 pt-5 sm:px-6">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-ember">
              Follow a branch
            </p>
            <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.18em] text-parchment/40">
              Pick an ancestor or descendant to move the focus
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

        <nav aria-label="Trail" className="mb-5 flex flex-wrap items-center gap-x-2 gap-y-1">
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

        <article className="animate-rise overflow-hidden rounded-3xl border border-bone/15 bg-ash shadow-card">
          <div className="relative h-[46vh] max-h-[520px] min-h-[300px] w-full overflow-hidden bg-coal">
            <Portrait
              card={focus}
              className="h-full w-full object-cover object-top"
              monogramClassName="h-full w-full"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink via-ink/35 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-3 p-5">
              <div className="min-w-0">
                <p className="font-mono text-[9px] uppercase tracking-[0.3em] text-ember">In focus</p>
                <h1 className="mt-1 font-display text-3xl leading-none tracking-tight text-bone sm:text-4xl">
                  {focus.name}
                </h1>
              </div>
              {focus.imagePage ? (
                <a
                  href={focus.imagePage}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-[9px] uppercase tracking-[0.14em] text-parchment/40 underline-offset-4 transition hover:text-parchment/70 hover:underline"
                >
                  Photo · Wikimedia
                </a>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 border-t border-bone/10 p-4">
            <BucketPill card={focus} />
            {focus.era ? <Pill className="border-bone/15 text-parchment/70">{focus.era}</Pill> : null}
            {focus.origin ? (
              <Pill className="border-bone/15 text-parchment/70">{focus.origin}</Pill>
            ) : null}
            {focus.genres.map((genre) => (
              <Pill key={genre} className="border-bone/10 text-parchment/55">
                {genre}
              </Pill>
            ))}
            <Pill className="ml-auto border-bone/10 text-parchment/40">
              {`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}
            </Pill>
          </div>
        </article>

        <div className="mx-auto h-9 w-px bg-gradient-to-b from-bone/25 to-bone/5" />

        <div className={`transition-opacity ${pending ? "opacity-50" : "opacity-100"}`}>
          {view.branches.length === 0 ? (
            <p className="mt-4 rounded-2xl border border-bone/10 bg-coal/60 px-4 py-6 text-center font-mono text-[10px] uppercase tracking-[0.18em] text-parchment/45">
              No published links leave this artist yet.
            </p>
          ) : (
            <div className="mt-1 space-y-6">
              {parents.length ? (
                <section aria-label="Ancestors">
                  <div className="mb-2 flex items-baseline justify-between">
                    <h2 className="font-mono text-[10px] uppercase tracking-[0.28em] text-parchment/45">
                      Ancestors
                    </h2>
                    <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-parchment/30">
                      {parents.length}
                    </span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {parents.map((branch) => (
                      <BranchCard
                        key={branch.card.id}
                        branch={branch}
                        pending={pending}
                        onSelect={go}
                      />
                    ))}
                  </div>
                </section>
              ) : null}

              {children.length ? (
                <section aria-label="Descendants">
                  <div className="mb-2 flex items-baseline justify-between">
                    <h2 className="font-mono text-[10px] uppercase tracking-[0.28em] text-parchment/45">
                      Descendants
                    </h2>
                    <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-parchment/30">
                      {children.length}
                    </span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {children.map((branch) => (
                      <BranchCard
                        key={branch.card.id}
                        branch={branch}
                        pending={pending}
                        onSelect={go}
                      />
                    ))}
                  </div>
                </section>
              ) : null}

              {view.branchTotal > view.branches.length ? (
                <p className="text-center font-mono text-[9px] uppercase tracking-[0.16em] text-parchment/30">
                  Showing the {view.branches.length} best-known of {view.branchTotal} branches
                </p>
              ) : null}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
