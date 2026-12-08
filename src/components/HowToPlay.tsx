"use client";

import Dialog from "./Dialog";

type HowToPlayProps = {
  open: boolean;
  onClose: () => void;
};

const steps = [
  {
    title: "Read the two names",
    body: "Every daily puzzle drops you between two artists who seem worlds apart. Your job is to build a bridge of influence between them.",
  },
  {
    title: "Add an artist",
    body: "Type any artist you know. If they have a real influence link — in either direction — to someone already on the board, the line draws itself. If not, the name still lands on the board, unattached, and still counts as a move.",
  },
  {
    title: "Close the chain",
    body: "When your additions connect the two starting artists, the puzzle is solved. Fewer moves is better; par is the shortest route we know of.",
  },
];

export default function HowToPlay({ open, onClose }: HowToPlayProps) {
  return (
    <Dialog open={open} onClose={onClose} eyebrow="The rules" title="How to play">
      <div className="space-y-5">
        <p className="text-sm leading-relaxed text-parchment/80">
          <span className="font-semibold text-bone">Lineage</span> is a daily chain puzzle about
          musical influence. You do not need to spell anything cleverly — you need to know who
          borrowed from whom.
        </p>

        <div className="space-y-4">
          {steps.map((step, index) => (
            <div key={step.title} className="flex gap-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-ember/40 font-mono text-[11px] text-ember">
                {index + 1}
              </span>
              <div>
                <h3 className="text-sm font-semibold text-bone">{step.title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-parchment/65">
                  {step.body}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-bone/10 bg-ash/70 p-4">
          <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.28em] text-parchment/45">
            Example
          </p>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-full border border-bone/15 px-3 py-1 text-bone">
              Metallica
            </span>
            <span className="font-mono text-ember/80">→</span>
            <span className="rounded-full border border-acid/40 bg-acid/10 px-3 py-1 text-acid">
              Black Sabbath
            </span>
            <span className="font-mono text-ember/80">→</span>
            <span className="rounded-full border border-bone/15 px-3 py-1 text-bone">
              The Beatles
            </span>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-parchment/60">
            Sabbath were inspired by the Beatles, and Sabbath inspired Metallica. One name is
            enough to connect the two corners.
          </p>
        </div>

        <div className="space-y-2 text-[13px] leading-relaxed text-parchment/60">
          <p>
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-ember/80">
              Direction
            </span>{" "}
            — a link counts whichever way the influence flowed. Each arrow points from the
            influencer to the artist they shaped.
          </p>
          <p>
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-ember/80">
              Board
            </span>{" "}
            — drag any placed name to rearrange the web. The two ends stay pinned to their sides.
          </p>
          <p>
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-ember/80">
              Hints
            </span>{" "}
            — three per puzzle. A hint points to a real next step, not necessarily the shortest
            one.
          </p>
          <p>
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-ember/80">
              Practice
            </span>{" "}
            — unlimited random pairs, no streak, no waiting for midnight. Pick a difficulty from{" "}
            <span className="text-parchment/70">household</span> down to{" "}
            <span className="text-parchment/70">impossible</span>; deeper buckets draw from artists
            far fewer people could name.
          </p>
        </div>

        <p className="border-t border-bone/10 pt-4 text-[11px] leading-relaxed text-parchment/35">
          Links come from published interviews, liner notes, and music histories — a small curated
          core plus a larger dataset of documented influence claims. The graph is deliberately
          opinionated; if a connection feels missing, it probably is.
        </p>
      </div>
    </Dialog>
  );
}
