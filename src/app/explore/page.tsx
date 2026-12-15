import type { Metadata } from "next";
import ExploreMap from "@/components/ExploreMap";
import { getExploreMapInitial } from "@/server/explore";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Lineage — explore the map",
  description: "Pan through the influence web, from ancestors to descendants.",
};

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ artist?: string | string[] }>;
}) {
  const params = await searchParams;
  const requested = Array.isArray(params.artist) ? params.artist[0] : params.artist;
  const initial = await getExploreMapInitial(requested);
  return <ExploreMap key={initial.focus.id} initial={initial} />;
}
