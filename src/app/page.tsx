import Game from "@/components/Game";
import { getDailySetup } from "@/server/game";

export const dynamic = "force-dynamic";

export default async function Home() {
  const setup = await getDailySetup(new Date());
  return <Game setup={setup} />;
}
