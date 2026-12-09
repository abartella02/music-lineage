"use client";

import { Avatar, Box, Chip, Divider, Paper, Stack, Typography } from "@mui/material";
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
      <Stack spacing={3}>
        <Typography variant="body2" sx={{ color: "text.secondary", lineHeight: 1.75 }}>
          <Box component="span" sx={{ color: "text.primary", fontWeight: 600 }}>
            Lineage
          </Box>{" "}
          is a daily chain puzzle about musical influence. You do not need to spell anything
          cleverly — you need to know who borrowed from whom.
        </Typography>

        <Stack spacing={2}>
          {steps.map((step, index) => (
            <Stack key={step.title} direction="row" spacing={1.5}>
              <Avatar
                sx={{
                  width: 24,
                  height: 24,
                  flexShrink: 0,
                  mt: 0.25,
                  backgroundColor: "transparent",
                  border: 1,
                  borderColor: "primary.main",
                  color: "primary.main",
                  fontFamily: "monospace",
                  fontSize: 11,
                }}
              >
                {index + 1}
              </Avatar>
              <Box>
                <Typography variant="subtitle2" sx={{ color: "text.primary" }}>
                  {step.title}
                </Typography>
                <Typography
                  variant="body2"
                  sx={{ mt: 0.5, color: "text.secondary", lineHeight: 1.65 }}
                >
                  {step.body}
                </Typography>
              </Box>
            </Stack>
          ))}
        </Stack>

        <Paper sx={{ p: 2, backgroundColor: "rgba(20,19,16,0.7)" }}>
          <Typography
            variant="overline"
            sx={{ display: "block", mb: 1.5, color: "text.disabled" }}
          >
            Example
          </Typography>
          <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", alignItems: "center" }}>
            <Chip label="Metallica" variant="outlined" />
            <Typography sx={{ color: "primary.main", fontFamily: "monospace" }}>→</Typography>
            <Chip
              label="Black Sabbath"
              variant="outlined"
              sx={{
                borderColor: "secondary.main",
                color: "secondary.main",
                backgroundColor: "rgba(182,227,107,0.1)",
              }}
            />
            <Typography sx={{ color: "primary.main", fontFamily: "monospace" }}>→</Typography>
            <Chip label="The Beatles" variant="outlined" />
          </Stack>
          <Typography
            variant="body2"
            sx={{ mt: 1.5, color: "text.secondary", lineHeight: 1.65 }}
          >
            Sabbath were inspired by the Beatles, and Sabbath inspired Metallica. One name is enough
            to connect the two corners.
          </Typography>
        </Paper>

        <Stack spacing={1}>
          {(
            [
              [
                "Direction",
                "A link counts whichever way the influence flowed. Each arrow points from the influencer to the artist they shaped.",
              ],
              [
                "Board",
                "Drag any placed name to rearrange the web. The two ends stay pinned to their sides.",
              ],
              [
                "Hints",
                "Three per puzzle. A hint points to a real next step, not necessarily the shortest one.",
              ],
              [
                "Practice",
                "Unlimited random pairs, no streak, no waiting for midnight. Pick a difficulty from household down to impossible; deeper buckets draw from artists far fewer people could name.",
              ],
            ] as const
          ).map(([label, body]) => (
            <Typography
              key={label}
              variant="body2"
              sx={{ color: "text.secondary", lineHeight: 1.7 }}
            >
              <Box
                component="span"
                sx={{
                  color: "primary.main",
                  fontFamily: "monospace",
                  fontSize: "0.625rem",
                  letterSpacing: "0.18em",
                  textTransform: "uppercase",
                }}
              >
                {label}
              </Box>{" "}
              — {body}
            </Typography>
          ))}
        </Stack>

        <Divider />

        <Typography variant="caption" sx={{ color: "text.disabled", lineHeight: 1.7 }}>
          Links come from published interviews, liner notes, and music histories — a small curated
          core plus a larger dataset of documented influence claims. The graph is deliberately
          opinionated; if a connection feels missing, it probably is.
        </Typography>
      </Stack>
    </Dialog>
  );
}
