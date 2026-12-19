"use client";

import { Tag } from "antd";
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

const rules: { label: string; body: string }[] = [
  {
    label: "Direction",
    body: "A link counts whichever way the influence flowed. Each arrow points from the influencer to the artist they shaped.",
  },
  {
    label: "Board",
    body: "Drag any placed name to rearrange the web. The two ends stay pinned to their sides.",
  },
  {
    label: "Hints",
    body: "Three per puzzle. A hint points to a real next step, not necessarily the shortest one.",
  },
  {
    label: "Practice",
    body: "Unlimited random pairs, no streak, no waiting for midnight. Pick a difficulty from household down to impossible; deeper buckets draw from artists far fewer people could name.",
  },
];

const tagClass =
  "!m-0 !border-smoke !bg-night/70 !px-2.5 !py-1 !font-mono !text-[10px] !uppercase !tracking-[0.1em] !text-parchment/80";

export default function HowToPlay({ open, onClose }: HowToPlayProps) {
  return (
    <Dialog open={open} onClose={onClose} eyebrow="The rules" title="How to play" width={580}>
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-parchment/80">
          <span className="font-display uppercase tracking-[0.08em] text-bone">Lineage</span> is
          a daily chain puzzle about musical influence. You do not need to spell anything cleverly
          — you need to know who borrowed from whom.
        </p>

        <div className="space-y-3">
          {steps.map((step, index) => (
            <div
              key={step.title}
              className="flex gap-3 border border-smoke/70 bg-night/35 px-3 py-2.5"
            >
              <span className="metric flex h-6 w-6 shrink-0 items-center justify-center border border-cyan/40 font-mono text-[10px] text-cyan">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div>
                <h3 className="font-display text-[13px] uppercase tracking-[0.08em] text-bone">
                  {step.title}
                </h3>
                <p className="mt-1 text-[12px] leading-relaxed text-parchment/65">{step.body}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="border border-smoke bg-night/50 p-3.5">
          <p className="font-mono text-[8px] uppercase tracking-[0.28em] text-steel/70">
            Worked example
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-sm">
            <Tag className={tagClass}>Metallica</Tag>
            <span className="font-mono text-[11px] text-cyan">→</span>
            <Tag className="!m-0 !border-acid/45 !bg-acid/10 !px-2.5 !py-1 !font-mono !text-[10px] !uppercase !tracking-[0.1em] !text-acid">
              Black Sabbath
            </Tag>
            <span className="font-mono text-[11px] text-cyan">→</span>
            <Tag className={tagClass}>The Beatles</Tag>
          </div>
          <p className="mt-2.5 text-[12px] leading-relaxed text-parchment/60">
            Sabbath were inspired by the Beatles, and Sabbath inspired Metallica. One name is
            enough to connect the two corners.
          </p>
        </div>

        <div className="space-y-2 border-t border-smoke/70 pt-3">
          {rules.map((rule) => (
            <div key={rule.label} className="flex gap-3">
              <span className="w-[62px] shrink-0 pt-0.5 font-mono text-[8px] uppercase tracking-[0.16em] text-cyan/80">
                {rule.label}
              </span>
              <p className="text-[12px] leading-relaxed text-parchment/60">{rule.body}</p>
            </div>
          ))}
        </div>

        <p className="border-t border-smoke/70 pt-3 font-mono text-[9px] uppercase leading-relaxed tracking-[0.08em] text-steel/45">
          Links come from published interviews, liner notes, and music histories — a small curated
          core plus a larger dataset of documented influence claims. The graph is deliberately
          opinionated; if a connection feels missing, it probably is.
        </p>
      </div>
    </Dialog>
  );
}
