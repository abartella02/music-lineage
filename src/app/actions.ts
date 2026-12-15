"use server";

import {
  newPracticeBoard,
  requestHint,
  restoreBoard,
  revealSolution,
  submitGuess,
} from "@/server/game";
import {
  getExploreArtistPosition,
  getExploreBranches,
  getExploreGraphRegion,
  getExploreNeighborhood,
  resolveArtistQuery,
} from "@/server/explore";
import { currentPlayerStats, readPlayerId, touchPlayer } from "@/server/players";
import type {
  ArtistLookup,
  ExploreBranch,
  ExploreGraphBounds,
  ExploreMapNode,
  ExploreMapRegion,
  ExploreNeighborhood,
} from "@/lib/engine/explore-types";
import type {
  BoardRequest,
  BoardState,
  GuessRequest,
  GuessResult,
  HintRequest,
  HintResult,
  PathStep,
  PracticeRequest,
  SolutionRequest,
  Stats,
} from "@/lib/engine/types";

/**
 * Thin action boundary. The implementations validate every field again, so a
 * direct POST that bypasses these signatures still cannot trust its input.
 */

/** Counts the player as active today; never fails the action itself. */
async function markActivity(): Promise<void> {
  const playerId = await readPlayerId();
  if (playerId) await touchPlayer(playerId);
}

export async function submitGuessAction(input: GuessRequest): Promise<GuessResult> {
  await markActivity();
  return submitGuess(input);
}

export async function restoreBoardAction(input: BoardRequest): Promise<BoardState | null> {
  await markActivity();
  return restoreBoard(input);
}

export async function requestHintAction(input: HintRequest): Promise<HintResult> {
  await markActivity();
  return requestHint(input);
}

export async function revealSolutionAction(input: SolutionRequest): Promise<PathStep[]> {
  await markActivity();
  return revealSolution(input);
}

export async function newPracticeBoardAction(input: PracticeRequest): Promise<BoardState> {
  await markActivity();
  return newPracticeBoard(input);
}

export async function playerStatsAction(): Promise<Stats> {
  return currentPlayerStats();
}

export async function resolveArtistAction(query: string): Promise<ArtistLookup> {
  return resolveArtistQuery(query);
}

export async function exploreBranchesAction(artistId: string): Promise<ExploreBranch[]> {
  return getExploreBranches(artistId);
}

export async function exploreNeighborhoodAction(
  artistId: string,
  limits?: { ancestorLimit?: number; descendantLimit?: number },
): Promise<ExploreNeighborhood> {
  return getExploreNeighborhood(artistId, limits);
}

export async function exploreGraphRegionAction(
  bounds: ExploreGraphBounds,
  detail: boolean,
): Promise<ExploreMapRegion> {
  const safeBounds: ExploreGraphBounds = {
    minX: Number(bounds?.minX),
    maxX: Number(bounds?.maxX),
    minY: Number(bounds?.minY),
    maxY: Number(bounds?.maxY),
  };
  return getExploreGraphRegion(safeBounds, Boolean(detail));
}

export async function exploreLocateAction(artistId: string): Promise<ExploreMapNode | null> {
  return getExploreArtistPosition(artistId);
}
