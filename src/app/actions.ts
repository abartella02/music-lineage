"use server";

import {
  newPracticeBoard,
  requestHint,
  restoreBoard,
  revealSolution,
  submitGuess,
} from "@/server/game";
import { getExploreBranches, resolveArtistQuery } from "@/server/explore";
import type { ArtistLookup, ExploreBranch } from "@/lib/engine/explore-types";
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
} from "@/lib/engine/types";

/**
 * Thin action boundary. The implementations validate every field again, so a
 * direct POST that bypasses these signatures still cannot trust its input.
 */

export async function submitGuessAction(input: GuessRequest): Promise<GuessResult> {
  return submitGuess(input);
}

export async function restoreBoardAction(input: BoardRequest): Promise<BoardState | null> {
  return restoreBoard(input);
}

export async function requestHintAction(input: HintRequest): Promise<HintResult> {
  return requestHint(input);
}

export async function revealSolutionAction(input: SolutionRequest): Promise<PathStep[]> {
  return revealSolution(input);
}

export async function newPracticeBoardAction(input: PracticeRequest): Promise<BoardState> {
  return newPracticeBoard(input);
}

export async function resolveArtistAction(query: string): Promise<ArtistLookup> {
  return resolveArtistQuery(query);
}

export async function exploreBranchesAction(artistId: string): Promise<ExploreBranch[]> {
  return getExploreBranches(artistId);
}
