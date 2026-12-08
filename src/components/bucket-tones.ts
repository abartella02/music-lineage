import type { PracticeBucket } from "@/lib/engine/types";

/**
 * Tailwind classes for the difficulty buckets. Idle pills stay muted; the
 * colour only appears on hover or when the bucket is selected.
 */
export const BUCKET_TONES: Record<PracticeBucket, { hover: string; active: string }> = {
  household: {
    hover: "hover:border-emerald-400/50 hover:text-emerald-300",
    active: "border-emerald-400/60 bg-emerald-400/10 text-emerald-300",
  },
  niche: {
    hover: "hover:border-lime-400/50 hover:text-lime-300",
    active: "border-lime-400/60 bg-lime-400/10 text-lime-300",
  },
  deepcut: {
    hover: "hover:border-yellow-400/50 hover:text-yellow-300",
    active: "border-yellow-400/60 bg-yellow-400/10 text-yellow-300",
  },
  underground: {
    hover: "hover:border-orange-400/50 hover:text-orange-300",
    active: "border-orange-400/60 bg-orange-400/10 text-orange-300",
  },
  impossible: {
    hover: "hover:border-red-400/50 hover:text-red-400",
    active: "border-red-400/60 bg-red-400/10 text-red-400",
  },
};
