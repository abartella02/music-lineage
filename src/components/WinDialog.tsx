"use client";

import { useEffect, useState } from "react";
import {
  Badge,
  Body1,
  Button,
  Caption1,
  Divider,
  Subtitle2,
  makeStyles,
  tokens,
} from "@fluentui/react-components";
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

const useStyles = makeStyles({
  heading: {
    color: tokens.colorNeutralForeground2,
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
    letterSpacing: "0.16em",
    textTransform: "uppercase",
  },
  path: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
  },
  arrow: {
    color: tokens.colorBrandForeground1,
    fontFamily: "var(--font-mono)",
  },
  stats: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
  },
  countdown: {
    color: tokens.colorNeutralForeground3,
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
    letterSpacing: "0.12em",
    textTransform: "uppercase",
  },
  primary: {
    width: "100%",
  },
  actions: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "8px",
  },
});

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
  const styles = useStyles();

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
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <Subtitle2 className={styles.heading}>
            {moves} {moves === 1 ? "move" : "moves"}
            {!solved ? " made" : ""} · par {par}
          </Subtitle2>
          {hints > 0 ? (
            <Badge appearance="tint" color="warning" shape="rounded" size="small">
              {hints} {hints === 1 ? "hint" : "hints"}
            </Badge>
          ) : null}
        </div>

        <div>
          <Caption1 className={`mb-2.5 block ${styles.heading}`}>
            {solved ? "Your chain" : "Shortest route"}
          </Caption1>
          <div className={styles.path}>
            {path.map((step, position) => (
              <span key={`${step.id}-${position}`} className="flex items-center gap-2">
                {position > 0 ? <span className={styles.arrow}>→</span> : null}
                <Badge
                  appearance={position === 0 || position === path.length - 1 ? "tint" : "outline"}
                  color={position === 0 || position === path.length - 1 ? "brand" : "subtle"}
                  shape="rounded"
                  size="large"
                >
                  {step.name}
                </Badge>
              </span>
            ))}
          </div>
        </div>

        {stats && !practice ? (
          <>
            <Divider appearance="subtle" />
            <div className={styles.stats}>
              <Badge appearance="tint" color="brand" shape="rounded" size="medium">
                {stats.streak} streak
              </Badge>
              <Badge appearance="outline" shape="rounded" size="medium">
                {stats.solved} solved
              </Badge>
              <Badge appearance="outline" shape="rounded" size="medium">
                best {stats.maxStreak}
              </Badge>
            </div>
          </>
        ) : null}

        {!practice ? (
          <Body1 as="p" className={`block ${styles.countdown}`}>
            Next puzzle in <span className="font-semibold text-ink">{countdown}</span> UTC
          </Body1>
        ) : null}

        <div className="flex flex-col gap-2.5">
          <Button
            appearance="primary"
            size="large"
            className={styles.primary}
            onClick={copy}
          >
            {copied ? "Copied to clipboard ✓" : "Copy result"}
          </Button>
          <div className={styles.actions}>
            <Button appearance="secondary" onClick={onPractice}>
              Practice pair
            </Button>
            <Button appearance="subtle" onClick={onClose}>
              Back to board
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
