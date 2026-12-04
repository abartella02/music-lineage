"use client";

import { useEffect, useState } from "react";
import Dialog from "./Dialog";
import { getArtistName } from "@/lib/graph";
import type { Stats } from "@/lib/storage";

type WinDialogProps = {
  open: boolean;
  onClose: () => void;
  solved: boolean;
  gaveUp: boolean;
  practice: boolean;
  number: number | null;
  moves: number;
  par: number;
  hints: number;
  path: string[];
  stats: Stats | null;
  shareText: string;
  onPractice: () => void;
};

function useCountdown(active: boolean): string {
  const [label, setLabel] = useState("--:--:--");

  useEffect(() => {
    if (!active) return;
    const tick = () => {
      const now = new Date();
      const next = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
      );
      const remaining = Math.max(0, next - now.getTime());
      const hours = Math.floor(remaining / 3_600_000);
      const minutes = Math.floor((remaining % 3_600_000) / 60_000);
      const seconds = Math.floor((remaining % 60_000) / 1000);
      setLabel(
        `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(
          seconds,
        ).padStart(2, "0")}`,
      );
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [active]);

  return label;
}

export default function WinDialog({
  open,
  onClose,
  solved,
  gaveUp,
  practice,
  number,
  moves,
  par,
  hints,
  path,
  stats,
  shareText,
  onPractice,
}: WinDialogProps) {
  const [copied, setCopied] = useState(false);
  const countdown = useCountdown(open && !practice);

  useEffect(() => {
    if (!open) setCopied(false);
  }, [open]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const perfect = solved && moves <= par;
  const title = solved ? (perfect ? "Perfect line." : "Connected.") : "The route.";

  return (
    <Dialog
      open={open}
      onClose={onClose}
      eyebrow={practice ? "Practice pair" : `Daily #${number ?? "—"}`}
      title={title}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-parchment/60">
            {solved
              ? `${moves} ${moves === 1 ? "move" : "moves"}`
              : `${moves} ${moves === 1 ? "move" : "moves"} made`}
            <span className="mx-2 text-bone/25">/</span>
            par {par}
          </p>
          {hints > 0 ? (
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-ember/80">
              {hints} {hints === 1 ? "hint" : "hints"}
            </p>
          ) : null}
        </div>

        <div>
          <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.28em] text-parchment/45">
            {solved ? "Your chain" : "Shortest route"}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
            {path.map((id, index) => (
              <span key={`${id}-${index}`} className="flex items-center gap-2">
                {index > 0 ? <span className="font-mono text-ember/80">→</span> : null}
                <span className="rounded-full border border-bone/15 bg-ash px-3 py-1 text-sm text-bone">
                  {getArtistName(id)}
                </span>
              </span>
            ))}
          </div>
        </div>

        {stats && !practice ? (
          <div className="flex items-center gap-4 border-y border-bone/10 py-3 font-mono text-[11px] uppercase tracking-[0.18em] text-parchment/60">
            <span>
              <span className="text-ember">🔥</span> {stats.streak} streak
            </span>
            <span>{stats.solved} solved</span>
            <span>best {stats.maxStreak}</span>
          </div>
        ) : null}

        {!practice ? (
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-parchment/45">
            Next puzzle in <span className="text-bone/80">{countdown}</span> UTC
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={copy}
            className="w-full rounded-xl bg-bone px-5 py-3 text-sm font-semibold text-ink transition hover:bg-parchment"
          >
            {copied ? "Copied to clipboard ✓" : "Copy result"}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onPractice}
              className="rounded-xl border border-bone/15 px-4 py-2.5 text-sm text-bone transition hover:border-bone/35 hover:bg-ash"
            >
              Practice pair
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-bone/15 px-4 py-2.5 text-sm text-parchment/75 transition hover:border-bone/35 hover:text-bone"
            >
              Back to board
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
