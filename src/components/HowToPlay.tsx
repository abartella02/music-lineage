"use client";

import { Chip } from "@heroui/react";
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
        <p className="text-sm leading-relaxed text-fog/75">
          <span className="font-semibold text-fog">Lineage</span> is a daily chain puzzle about
          musical influence. You do not need to spell anything cleverly — you need to know who
          borrowed from whom.
        </p>

        <div className="space-y-3">
          {steps.map((step, index) => (
            <div
              key={step.title}
              className="hud-panel flex gap-3 rounded-xl border border-white/[0.08] p-3"
            >
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-magenta/45 bg-magenta/10 font-mono text-[11px] font-bold text-magenta shadow-[0_0_16px_rgba(255,47,168,0.15)]">
                {index + 1}
              </span>
              <div>
                <h3 className="text-sm font-semibold text-fog">{step.title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-fog/55">{step.body}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-cyan/20 bg-cyan/[0.04] p-4">
          <p className="neon-label mb-3 text-cyan/60">Example</p>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Chip
              size="sm"
              variant="bordered"
              classNames={{
                base: "h-7 border-white/12 bg-[#0a0718]/60",
                content: "text-[13px] text-fog/90",
              }}
            >
              Metallica
            </Chip>
            <span className="font-mono text-magenta/80">→</span>
            <Chip
              size="sm"
              variant="bordered"
              classNames={{
                base: "h-7 border-lime/40 bg-lime/10",
                content: "text-[13px] font-semibold text-lime",
              }}
            >
              Black Sabbath
            </Chip>
            <span className="font-mono text-magenta/80">→</span>
            <Chip
              size="sm"
              variant="bordered"
              classNames={{
                base: "h-7 border-white/12 bg-[#0a0718]/60",
                content: "text-[13px] text-fog/90",
              }}
            >
              The Beatles
            </Chip>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-fog/55">
            Sabbath were inspired by the Beatles, and Sabbath inspired Metallica. One name is
            enough to connect the two corners.
          </p>
        </div>

        <div className="space-y-2 text-[13px] leading-relaxed text-fog/55">
          <p>
            <span className="neon-label text-magenta/80">Direction</span> — a link counts
            whichever way the influence flowed. Each arrow points from the influencer to the
            artist they shaped.
          </p>
          <p>
            <span className="neon-label text-magenta/80">Board</span> — drag any placed name to
            rearrange the web. The two ends stay pinned to their sides.
          </p>
          <p>
            <span className="neon-label text-magenta/80">Hints</span> — three per puzzle. A hint
            points to a real next step, not necessarily the shortest one.
          </p>
          <p>
            <span className="neon-label text-magenta/80">Practice</span> — unlimited random
            pairs, no streak, no waiting for midnight. Pick a difficulty from{" "}
            <span className="text-fog/75">household</span> down to{" "}
            <span className="text-fog/75">impossible</span>; deeper buckets draw from artists far
            fewer people could name.
          </p>
        </div>

        <p className="border-t border-white/10 pt-4 text-[11px] leading-relaxed text-fog/30">
          Links come from published interviews, liner notes, and music histories — a small
          curated core plus a larger dataset of documented influence claims. The graph is
          deliberately opinionated; if a connection feels missing, it probably is.
        </p>
      </div>
    </Dialog>
  );
}
