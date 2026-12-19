"use client";

import { useEffect, useState } from "react";
import { Button, Tag } from "antd";
import Dialog from "./Dialog";
import type { PathStep } from "@/lib/engine/types";
import type { Stats } from "@/lib/storage";

type WinDialogProps = {
  open: boolean;
  onClose: () => void;
  solved: boolean;
  practice: boolean;
  number: number | null;
  moves: number;
  par: number;
  hints: number;
  path: PathStep[];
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
      width={560}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 divide-x divide-smoke border border-smoke bg-night/40">
          <div className="px-3 py-2.5">
            <p className="font-mono text-[8px] uppercase tracking-[0.2em] text-steel/70">
              Moves
            </p>
            <p className="metric mt-1 font-mono text-xl leading-none text-bone">{moves}</p>
          </div>
          <div className="px-3 py-2.5">
            <p className="font-mono text-[8px] uppercase tracking-[0.2em] text-steel/70">Par</p>
            <p className="metric mt-1 font-mono text-xl leading-none text-parchment">{par}</p>
          </div>
          <div className="px-3 py-2.5">
            <p className="font-mono text-[8px] uppercase tracking-[0.2em] text-steel/70">
              Hints
            </p>
            <p
              className={`metric mt-1 font-mono text-xl leading-none ${
                hints > 0 ? "text-ember" : "text-steel/60"
              }`}
            >
              {hints}
            </p>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <p className="font-mono text-[8px] uppercase tracking-[0.28em] text-steel/70">
              {solved ? "Your chain" : "Shortest route"}
            </p>
            {solved ? (
              <Tag className="!m-0 !border-acid/40 !bg-acid/10 !font-mono !text-[8px] !uppercase !tracking-[0.16em] !text-acid">
                {perfect ? "optimal" : "verified"}
              </Tag>
            ) : null}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1.5">
            {path.map((step, position) => (
              <span key={`${step.id}-${position}`} className="flex items-center gap-1.5">
                {position > 0 ? (
                  <span className="font-mono text-[10px] text-cyan/80">→</span>
                ) : null}
                <Tag className="!m-0 !border-smoke !bg-night/70 !px-2.5 !py-1 !font-mono !text-[10px] !uppercase !tracking-[0.06em] !text-bone">
                  {step.name}
                </Tag>
              </span>
            ))}
          </div>
        </div>

        {stats && !practice ? (
          <div className="flex items-center justify-between gap-4 border-y border-smoke/70 py-2.5">
            <div className="text-center">
              <p className="metric font-mono text-lg leading-none text-ember">{stats.streak}</p>
              <p className="mt-1 font-mono text-[7px] uppercase tracking-[0.16em] text-steel/60">
                streak
              </p>
            </div>
            <div className="text-center">
              <p className="metric font-mono text-lg leading-none text-bone">{stats.solved}</p>
              <p className="mt-1 font-mono text-[7px] uppercase tracking-[0.16em] text-steel/60">
                solved
              </p>
            </div>
            <div className="text-center">
              <p className="metric font-mono text-lg leading-none text-parchment">
                {stats.maxStreak}
              </p>
              <p className="mt-1 font-mono text-[7px] uppercase tracking-[0.16em] text-steel/60">
                best
              </p>
            </div>
            <div className="text-right">
              <p className="font-mono text-[8px] uppercase tracking-[0.16em] text-steel/60">
                next puzzle
              </p>
              <p className="metric mt-1 font-mono text-sm leading-none text-parchment/80">
                {countdown}
              </p>
            </div>
          </div>
        ) : !practice ? (
          <p className="border-y border-smoke/70 py-2.5 font-mono text-[9px] uppercase tracking-[0.18em] text-steel/60">
            Next puzzle in <span className="metric text-parchment/80">{countdown}</span> UTC
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <Button
            type="primary"
            block
            size="large"
            onClick={copy}
            className="!h-10 !font-mono !text-[10px] !uppercase !tracking-[0.18em]"
          >
            {copied ? "Copied to clipboard ✓" : "Copy result"}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button
              onClick={onPractice}
              className="!h-9 !font-mono !text-[9px] !uppercase !tracking-[0.14em]"
            >
              Practice pair
            </Button>
            <Button
              onClick={onClose}
              className="!h-9 !font-mono !text-[9px] !uppercase !tracking-[0.14em]"
            >
              Back to board
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
