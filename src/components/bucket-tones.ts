import type { PracticeBucket } from "@/lib/engine/types";

/**
 * Printed-ink tones for the difficulty buckets. Each tone is a small set of
 * literal colours so it can style a Chakra button, tag or dot without
 * depending on Tailwind's class extraction.
 */
export const BUCKET_TONES: Record<
  PracticeBucket,
  { ink: string; border: string; bg: string; dot: string }
> = {
  household: {
    ink: "#4f6436",
    border: "rgba(79, 100, 54, 0.5)",
    bg: "rgba(100, 124, 69, 0.12)",
    dot: "#647c45",
  },
  niche: {
    ink: "#5f6b24",
    border: "rgba(118, 130, 47, 0.5)",
    bg: "rgba(145, 156, 67, 0.13)",
    dot: "#8a963c",
  },
  deepcut: {
    ink: "#8a6518",
    border: "rgba(166, 124, 36, 0.5)",
    bg: "rgba(166, 124, 36, 0.12)",
    dot: "#a67c24",
  },
  underground: {
    ink: "#96441f",
    border: "rgba(180, 85, 45, 0.5)",
    bg: "rgba(180, 85, 45, 0.11)",
    dot: "#b4552d",
  },
  impossible: {
    ink: "#8c2f24",
    border: "rgba(140, 47, 36, 0.5)",
    bg: "rgba(140, 47, 36, 0.1)",
    dot: "#8c2f24",
  },
};
