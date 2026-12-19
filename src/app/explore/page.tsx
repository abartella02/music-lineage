import type { Metadata } from "next";
import ExploreMap from "@/components/ExploreMap";
import { EXPLORE_SIDE_LIMIT } from "@/lib/engine/explore-types";
import { getExploreNeighborhood } from "@/server/explore";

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
  const neighborhood = await getExploreNeighborhood(requested, {
    ancestorLimit: EXPLORE_SIDE_LIMIT,
    descendantLimit: EXPLORE_SIDE_LIMIT,
  });
  return <ExploreMap key={neighborhood.focus.id} initial={neighborhood} />;
}
