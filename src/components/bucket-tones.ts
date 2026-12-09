import type { PracticeBucket } from "@/lib/engine/types";

/**
 * Tailwind classes for the difficulty buckets. Idle pills stay quiet; the
 * colour only appears on hover or when the bucket is selected.
 */
export const BUCKET_TONES: Record<PracticeBucket, { hover: string; active: string }> = {
  household: {
    hover: "hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800",
    active: "border-emerald-300 bg-emerald-50 text-emerald-800",
  },
  niche: {
    hover: "hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800",
    active: "border-teal-300 bg-teal-50 text-teal-800",
  },
  deepcut: {
    hover: "hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800",
    active: "border-amber-300 bg-amber-50 text-amber-800",
  },
  underground: {
    hover: "hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800",
    active: "border-orange-300 bg-orange-50 text-orange-800",
  },
  impossible: {
    hover: "hover:border-rose-300 hover:bg-rose-50 hover:text-rose-800",
    active: "border-rose-300 bg-rose-50 text-rose-800",
  },
};
