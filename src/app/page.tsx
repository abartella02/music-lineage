import Game from "@/components/Game";
import { dailyPuzzle } from "@/lib/graph";

export const dynamic = "force-dynamic";

export default function Home() {
  const now = new Date();
  const puzzle = dailyPuzzle(now);
  const dateLabel = now.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

  return (
    <Game
      number={puzzle.number}
      startId={puzzle.start.id}
      targetId={puzzle.target.id}
      par={puzzle.par}
      dateLabel={dateLabel}
    />
  );
}
