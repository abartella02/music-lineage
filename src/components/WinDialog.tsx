"use client";

import { useEffect, useState } from "react";
import { Button, Chip } from "@heroui/react";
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
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <Chip
            size="sm"
            variant="bordered"
            classNames={{
              base: "h-7 border-magenta/35 bg-magenta/10",
              content: "neon-label text-magenta",
            }}
          >
            {solved
              ? `${moves} ${moves === 1 ? "move" : "moves"}`
              : `${moves} ${moves === 1 ? "move" : "moves"} made`}
          </Chip>
          <Chip
            size="sm"
            variant="bordered"
            classNames={{
              base: "h-7 border-cyan/30 bg-cyan/10",
              content: "neon-label text-cyan",
            }}
          >
            Par {par}
          </Chip>
          {hints > 0 ? (
            <Chip
              size="sm"
              variant="bordered"
              classNames={{
                base: "h-7 border-lime/30 bg-lime/10",
                content: "neon-label text-lime",
              }}
            >
              {hints} {hints === 1 ? "hint" : "hints"}
            </Chip>
          ) : null}
        </div>

        <div>
          <p className="neon-label mb-2 text-fog/40">
            {solved ? "Your chain" : "Shortest route"}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
            {path.map((step, position) => (
              <span key={`${step.id}-${position}`} className="flex items-center gap-2">
                {position > 0 ? (
                  <span className="font-mono text-sm text-magenta/80">→</span>
                ) : null}
                <Chip
                  size="sm"
                  variant="bordered"
                  classNames={{
                    base: "h-8 border-white/12 bg-[#0a0718]/70 px-1",
                    content: "text-[13px] font-semibold text-fog/90",
                  }}
                >
                  {step.name}
                </Chip>
              </span>
            ))}
          </div>
        </div>

        {stats && !practice ? (
          <div className="hud-panel flex flex-wrap items-center gap-4 rounded-xl border border-white/[0.08] px-4 py-3 font-mono text-[11px] uppercase tracking-[0.18em] text-fog/55">
            <span>
              <span className="text-magenta">◆</span> {stats.streak} streak
            </span>
            <span>{stats.solved} solved</span>
            <span>best {stats.maxStreak}</span>
          </div>
        ) : null}

        {!practice ? (
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fog/40">
            Next puzzle in <span className="text-cyan">{countdown}</span> UTC
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <Button
            onPress={() => void copy()}
            radius="lg"
            className="h-12 w-full bg-gradient-to-r from-magenta via-hot to-violet font-mono text-[12px] font-black uppercase tracking-[0.2em] text-ink shadow-[0_0_28px_rgba(255,47,168,0.3)] hover:brightness-110"
          >
            {copied ? "Copied to clipboard ✓" : "Copy result"}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button
              onPress={onPractice}
              radius="lg"
              variant="bordered"
              className="h-11 border-white/15 font-mono text-[10px] uppercase tracking-[0.14em] text-fog/80 hover:border-cyan/45 hover:text-cyan"
            >
              Practice pair
            </Button>
            <Button
              onPress={onClose}
              radius="lg"
              variant="light"
              className="h-11 font-mono text-[10px] uppercase tracking-[0.14em] text-fog/50 hover:text-fog"
            >
              Back to board
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
