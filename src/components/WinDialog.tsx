"use client";

import { useEffect, useState } from "react";
import { Box, Button, Chip, Stack, Typography } from "@mui/material";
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
      <Stack spacing={2.5}>
        <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", alignItems: "baseline" }}>
          <Typography variant="overline" sx={{ color: "text.secondary" }}>
            {solved
              ? `${moves} ${moves === 1 ? "move" : "moves"}`
              : `${moves} ${moves === 1 ? "move" : "moves"} made`}
            <Box component="span" sx={{ mx: 1, color: "text.disabled" }}>
              /
            </Box>
            par {par}
          </Typography>
          {hints > 0 ? (
            <Typography variant="overline" sx={{ color: "primary.main" }}>
              {hints} {hints === 1 ? "hint" : "hints"}
            </Typography>
          ) : null}
        </Stack>

        <Box>
          <Typography
            variant="overline"
            sx={{ display: "block", mb: 1, color: "text.disabled" }}
          >
            {solved ? "Your chain" : "Shortest route"}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }}>
            {path.map((step, position) => (
              <Stack key={`${step.id}-${position}`} direction="row" spacing={1} sx={{ alignItems: "center" }}>
                {position > 0 ? (
                  <Typography sx={{ color: "primary.main", fontFamily: "monospace" }}>→</Typography>
                ) : null}
                <Chip
                  label={step.name}
                  variant="outlined"
                  sx={{
                    textTransform: "none",
                    fontFamily: "inherit",
                    letterSpacing: 0,
                    fontSize: "0.8125rem",
                  }}
                />
              </Stack>
            ))}
          </Stack>
        </Box>

        {stats && !practice ? (
          <Stack
            direction="row"
            spacing={2}
            sx={{ py: 1.5, borderTop: 1, borderBottom: 1, borderColor: "divider" }}
          >
            <Typography variant="overline" sx={{ color: "text.secondary" }}>
              <Box component="span" sx={{ color: "primary.main" }}>
                🔥
              </Box>{" "}
              {stats.streak} streak
            </Typography>
            <Typography variant="overline" sx={{ color: "text.secondary" }}>
              {stats.solved} solved
            </Typography>
            <Typography variant="overline" sx={{ color: "text.secondary" }}>
              best {stats.maxStreak}
            </Typography>
          </Stack>
        ) : null}

        {!practice ? (
          <Typography variant="overline" sx={{ color: "text.disabled" }}>
            Next puzzle in{" "}
            <Box component="span" sx={{ color: "text.secondary" }}>
              {countdown}
            </Box>{" "}
            UTC
          </Typography>
        ) : null}

        <Stack spacing={1}>
          <Button fullWidth variant="contained" size="large" onClick={copy}>
            {copied ? "Copied to clipboard ✓" : "Copy result"}
          </Button>
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" onClick={onPractice} sx={{ flex: 1 }}>
              Practice pair
            </Button>
            <Button variant="text" color="inherit" onClick={onClose} sx={{ flex: 1 }}>
              Back to board
            </Button>
          </Stack>
        </Stack>
      </Stack>
    </Dialog>
  );
}
