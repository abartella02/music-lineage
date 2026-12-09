import type { PathStep } from "@/lib/engine/types";

/**
 * Builds the text copied by "Copy result".
 *
 * Daily summaries stay spoiler-free: they report the score, the par delta and
 * how large the chain got, but never name artists. Practice has no spoilers to
 * protect, so it lists the full chain and every guess.
 */

export type ShareInput = {
  mode: "daily" | "practice";
  number: number | null;
  /** Daily only: the UTC date label shown on the board. */
  dateLabel?: string;
  /** Daily only: current streak after this solve. */
  streak?: number;
  start: string;
  target: string;
  moves: number;
  par: number;
  hints: number;
  solved: boolean;
  gaveUp: boolean;
  bucketLabel?: string;
  /** Winning chain, or the shortest route after giving up. */
  chain: PathStep[];
  /** Every artist placed on the board, in order. */
  guesses: string[];
};

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

function parSummary(moves: number, par: number, scored: boolean): string {
  if (!scored) return `par ${par}`;
  const delta = moves - par;
  if (delta === 0) return `par ${par} (even)`;
  if (delta > 0) return `par ${par} (+${delta})`;
  return `par ${par} (${delta})`;
}

export function buildShareText(input: ShareInput): string {
  const { chain, guesses } = input;
  const links = Math.max(0, chain.length - 1);
  const hints = input.hints ? ` · ${plural(input.hints, "hint")}` : "";
  const chainSize = `${plural(chain.length, "artist")}, ${plural(links, "link")}`;
  const outcome = input.solved
    ? `Solved in ${plural(input.moves, "move")} · ${parSummary(input.moves, input.par, true)}${hints}`
    : `Route revealed after ${plural(input.moves, "move")} · ${parSummary(input.moves, input.par, false)}${hints}`;
  const lines: string[] = [];

  if (input.mode === "practice") {
    lines.push(
      `LINEAGE practice${input.bucketLabel ? ` · ${input.bucketLabel}` : ""}`,
      `${input.start} → ${input.target}`,
      outcome,
      `${input.solved ? "Chain" : "Shortest route"}: ${chainSize}`,
      chain.map((step) => step.name).join(" → "),
    );
    if (guesses.length) {
      lines.push(`Guesses (${guesses.length}): ${guesses.join(", ")}`);
    }
  } else {
    lines.push(
      `LINEAGE #${input.number ?? "—"}${input.dateLabel ? ` · ${input.dateLabel}` : ""}`,
      outcome,
      `Chain: ${chainSize}`,
    );
    if (input.streak && input.streak > 0) {
      lines.push(`Streak: ${plural(input.streak, "day")}`);
    }
  }

  return lines.join("\n");
}
