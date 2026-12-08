import type { Metadata } from "next";
import ExploreTree from "@/components/ExploreTree";
import { getExploreView } from "@/server/explore";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Lineage — explore the tree",
  description: "Follow the influence graph one artist at a time, from ancestors to descendants.",
};

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ artist?: string | string[] }>;
}) {
  const params = await searchParams;
  const requested = Array.isArray(params.artist) ? params.artist[0] : params.artist;
  const view = await getExploreView(requested);
  return <ExploreTree view={view} />;
}
