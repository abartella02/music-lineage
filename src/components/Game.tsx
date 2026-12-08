"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  newPracticeBoardAction,
  requestHintAction,
  restoreBoardAction,
  revealSolutionAction,
  submitGuessAction,
} from "@/app/actions";
import type {
  Artist,
  BoardState,
  DailySetup,
  PathStep,
  PracticeBucket,
} from "@/lib/engine/types";
import { PRACTICE_BUCKET_IDS, PRACTICE_BUCKET_LABELS } from "@/lib/engine/types";
import {
  loadDaily,
  loadPracticeBucket,
  loadStats,
  recordSolve,
  saveDaily,
  savePracticeBucket,
  saveStats,
  type Stats,
} from "@/lib/storage";
import ChainGraph from "./ChainGraph";
import HowToPlay from "./HowToPlay";
import WinDialog from "./WinDialog";

type Session = {
  number: number | null;
  board: BoardState;
  hints: number;
  gaveUp: boolean;
};

export type DailyProps = {
  setup: DailySetup;
};

const MAX_HINTS = 3;

/**
 * Difficulty colours. Idle pills stay muted; the true colour appears on hover
 * and stays on the selected pill. Full class strings so Tailwind keeps them.
 */
const BUCKET_TONES: Record<PracticeBucket, { hover: string; active: string }> = {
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

function makeSession(board: BoardState, number: number | null): Session {
  return { number, board, hints: 0, gaveUp: false };
}

export default function Game(props: DailyProps) {
  const { setup } = props;

  const [mode, setMode] = useState<"daily" | "practice">("daily");
  const [bucket, setBucket] = useState<PracticeBucket>("niche");
  const [daily, setDaily] = useState<Session>(() => makeSession(setup.board, setup.number));
  const [practice, setPractice] = useState<Session | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Artist[]>([]);
  const [hints, setHints] = useState<Artist[]>([]);
  const [solution, setSolution] = useState<PathStep[] | null>(null);
  const [pending, setPending] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [confirmGiveUp, setConfirmGiveUp] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const session = mode === "practice" ? practice ?? daily : daily;
  const solved = session.board.solved;
  const finished = solved || session.gaveUp;
  const winPath = session.board.winPath;

  const boardIds = useMemo(
    () => session.board.moves.map((move) => move.artist.id),
    [session.board.moves],
  );

  const shareText = useMemo(() => {
    const moves = session.board.moves.length;
    const bucketLabel = session.board.bucket
      ? ` · ${PRACTICE_BUCKET_LABELS[session.board.bucket].toLowerCase()}`
      : "";
    const head =
      mode === "practice"
        ? `LINEAGE · practice${bucketLabel} — ${moves} ${moves === 1 ? "move" : "moves"}`
        : `LINEAGE #${session.number ?? "—"} — ${moves} ${moves === 1 ? "move" : "moves"}`;
    let grid = "⬜".repeat(Math.max(1, moves));
    if (solved && winPath) {
      grid = session.board.moves
        .map((move) => (winPath.includes(move.artist.id) ? "🟩" : "🟨"))
        .join("");
    } else if (session.gaveUp) {
      grid = "🟥".repeat(Math.max(1, moves));
    }
    const hintPart = session.hints ? ` · ${"💡".repeat(session.hints)}` : "";
    return `${head}${hintPart}\n${grid}`;
  }, [mode, session, solved, winPath]);

  const displayPath = useMemo<PathStep[]>(() => {
    if (!solved) return solution ?? [];
    if (!winPath) return [];
    const names = new Map<string, string>([
      [session.board.start.id, session.board.start.name],
      [session.board.target.id, session.board.target.name],
      ...session.board.moves.map((move) => [move.artist.id, move.artist.name] as const),
    ]);
    return winPath.map((id) => ({ id, name: names.get(id) ?? id }));
  }, [session.board, solution, solved, winPath]);

  // Restore the day's saved board and stats. The server rebuilds every link.
  useEffect(() => {
    let cancelled = false;
    const saved = loadDaily(setup.number);
    const savedStats = loadStats();
    setStats(savedStats);
    setBucket(loadPracticeBucket());

    if (!saved || saved.ids.length === 0) {
      setHydrated(true);
      return () => {
        cancelled = true;
      };
    }

    restoreBoardAction({
      startId: setup.board.start.id,
      targetId: setup.board.target.id,
      boardIds: saved.ids,
    })
      .then((board) => {
        if (cancelled || !board) return;
        setDaily({
          number: setup.number,
          board,
          hints: Math.min(saved.hints, MAX_HINTS),
          gaveUp: saved.gaveUp && !board.solved,
        });
      })
      .catch(() => {
        // Keep the fresh board if the saved one cannot be rebuilt.
      })
      .finally(() => {
        if (!cancelled) setHydrated(true);
      });

    return () => {
      cancelled = true;
    };
  }, [setup.board.start.id, setup.board.target.id, setup.number]);

  // Persist the daily board.
  useEffect(() => {
    if (!hydrated) return;
    saveDaily(setup.number, {
      ids: daily.board.moves.map((move) => move.artist.id),
      hints: daily.hints,
      solved: daily.board.solved,
      gaveUp: daily.gaveUp,
    });
  }, [daily, hydrated, setup.number]);

  // Record the first solve of the day exactly once.
  useEffect(() => {
    if (!hydrated || !stats || !daily.board.solved) return;
    const next = recordSolve(stats, setup.number, daily.board.moves.length);
    if (next !== stats) {
      setStats(next);
      saveStats(next);
    }
  }, [daily.board.moves.length, daily.board.solved, hydrated, setup.number, stats]);

  const updateSession = (updater: (current: Session) => Session) => {
    if (mode === "daily") setDaily(updater);
    else setPractice((current) => (current ? updater(current) : current));
  };

  const resetInput = () => {
    setValue("");
    setError(null);
    setSuggestions([]);
    setHints([]);
    setConfirmGiveUp(false);
  };

  const startPractice = async (nextBucket: PracticeBucket = bucket) => {
    if (pending) return;
    setPending(true);
    try {
      const board = await newPracticeBoardAction({
        excludeStart: session.board.start.id,
        excludeTarget: session.board.target.id,
        bucket: nextBucket,
      });
      setPractice(makeSession(board, null));
      setMode("practice");
      setShowResult(false);
      setSolution(null);
      resetInput();
      window.setTimeout(() => inputRef.current?.focus(), 50);
    } catch {
      setError("Could not start a practice pair. Try again.");
    } finally {
      setPending(false);
    }
  };

  const chooseBucket = async (next: PracticeBucket) => {
    if (next === bucket || pending) return;
    setBucket(next);
    savePracticeBucket(next);
    await startPractice(next);
  };

  const switchMode = async (next: "daily" | "practice") => {
    if (next === mode || pending) return;
    if (next === "practice" && !practice) {
      await startPractice();
      return;
    }
    setMode(next);
    setShowResult(false);
    setSolution(null);
    resetInput();
  };

  const message = (text: string, nextSuggestions: Artist[] = []) => {
    setError(text);
    setSuggestions(nextSuggestions);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (finished || pending) return;
    const raw = value.trim();
    if (!raw) {
      message("Type an artist first.");
      return;
    }

    setPending(true);
    try {
      const result = await submitGuessAction({
        startId: session.board.start.id,
        targetId: session.board.target.id,
        boardIds,
        guess: raw,
      });

      if (result.status === "unknown") {
        message("We don't know that artist yet.", result.suggestions);
        return;
      }
      if (result.status === "duplicate") {
        message(`${result.name} is already on the board.`);
        return;
      }
      if (result.status === "invalid") {
        message(result.message);
        return;
      }

      updateSession((current) => ({ ...current, board: result.board, gaveUp: false }));
      setValue("");
      setError(null);
      setSuggestions([]);
      // A hint only leaves the list once the artist it named is on the board.
      const placedIds = new Set(result.board.moves.map((move) => move.artist.id));
      setHints((current) => current.filter((hint) => !placedIds.has(hint.id)));
      setConfirmGiveUp(false);
      if (result.board.solved) {
        setHints([]);
        setShowResult(true);
      }
      inputRef.current?.focus();
    } catch {
      message("Could not check that guess. Try again.");
    } finally {
      setPending(false);
    }
  };

  const takeHint = async () => {
    if (finished || pending || session.hints >= MAX_HINTS) return;
    setPending(true);
    try {
      const result = await requestHintAction({
        startId: session.board.start.id,
        targetId: session.board.target.id,
        boardIds,
        excludeArtistIds: hints.map((hint) => hint.id),
      });
      if (result.status === "invalid") {
        message(result.message);
        return;
      }
      if (result.status === "none") {
        message("No other hint available for this board.");
        return;
      }
      const next = result.artist;
      setHints((current) =>
        current.some((hint) => hint.id === next.id) ? current : [...current, next],
      );
      setConfirmGiveUp(false);
      updateSession((current) => ({ ...current, hints: current.hints + 1 }));
    } catch {
      message("Could not load a hint. Try again.");
    } finally {
      setPending(false);
    }
  };

  const giveUp = async () => {
    if (pending) return;
    setPending(true);
    try {
      const path = await revealSolutionAction({
        startId: session.board.start.id,
        targetId: session.board.target.id,
      });
      setSolution(path);
      updateSession((current) => ({ ...current, gaveUp: true }));
      setConfirmGiveUp(false);
      setHints([]);
      setShowResult(true);
    } catch {
      setError("Could not load the route. Try again.");
    } finally {
      setPending(false);
    }
  };

  const openResult = async () => {
    if (session.gaveUp && !solution && !pending) {
      setPending(true);
      try {
        const path = await revealSolutionAction({
          startId: session.board.start.id,
          targetId: session.board.target.id,
        });
        setSolution(path);
      } catch {
        setSolution([]);
      } finally {
        setPending(false);
      }
    }
    setShowResult(true);
  };

  const hintsLeft = Math.max(0, MAX_HINTS - session.hints);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-bone/10">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Logo />
            <div>
              <h1 className="font-display text-2xl leading-none tracking-tight text-bone">
                Lineage
              </h1>
              <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.32em] text-parchment/45">
                Daily influence chain
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              className="hidden rounded-full border border-bone/15 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-parchment/70 transition hover:border-bone/35 hover:text-bone sm:block"
            >
              How to play
            </button>
            <div className="flex rounded-full border border-bone/15 p-0.5">
              <button
                type="button"
                onClick={() => void switchMode("daily")}
                className={`rounded-full px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] transition ${
                  mode === "daily" ? "bg-bone text-ink" : "text-parchment/60 hover:text-bone"
                }`}
              >
                Daily
              </button>
              <button
                type="button"
                onClick={() => void switchMode("practice")}
                className={`rounded-full px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] transition ${
                  mode === "practice" ? "bg-bone text-ink" : "text-parchment/60 hover:text-bone"
                }`}
              >
                Practice
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 pb-20 pt-5 sm:px-6">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-ember">
              {mode === "practice" ? "Practice pair" : `Daily #${session.number ?? "—"}`}
            </p>
            <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.18em] text-parchment/40">
              {mode === "practice" ? "No streak · no wait" : setup.dateLabel}
            </p>
          </div>
          <div className="text-right font-mono text-[10px] uppercase tracking-[0.16em] text-parchment/50">
            <p>
              <span className="text-bone">{session.board.moves.length}</span>{" "}
              {session.board.moves.length === 1 ? "move" : "moves"}
            </p>
            <p className="mt-1">
              par <span className="text-bone/80">{session.board.par}</span>
            </p>
          </div>
        </div>

        {mode === "practice" ? (
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-[9px] uppercase tracking-[0.22em] text-parchment/35">
              Difficulty
            </span>
            {PRACTICE_BUCKET_IDS.map((id) => {
              const tone = BUCKET_TONES[id];
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => void chooseBucket(id)}
                  disabled={pending}
                  aria-pressed={bucket === id}
                  className={`rounded-full border px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.16em] transition disabled:opacity-40 ${
                    bucket === id
                      ? tone.active
                      : `border-bone/10 text-parchment/45 ${tone.hover}`
                  }`}
                >
                  {PRACTICE_BUCKET_LABELS[id]}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-y border-bone/10 py-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-parchment/50">
            {finished ? (
              <span className={solved ? "text-acid" : "text-ember"}>
                {solved ? "Chain closed" : "Route revealed"}
              </span>
            ) : (
              "Link to any name already placed"
            )}
          </p>
          <div className="flex items-center gap-2">
            {mode === "practice" && !finished ? (
              <button
                type="button"
                onClick={() => void startPractice()}
                disabled={pending}
                className="rounded-full px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-parchment/35 transition hover:text-bone disabled:opacity-35"
              >
                New pair
              </button>
            ) : null}
            {!finished ? (
              <>
                <button
                  type="button"
                  onClick={() => void takeHint()}
                  disabled={hintsLeft === 0 || pending}
                  className="rounded-full border border-bone/15 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-parchment/70 transition hover:border-ember/50 hover:text-ember disabled:cursor-not-allowed disabled:opacity-35"
                >
                  Hint · {hintsLeft} left
                </button>
                {confirmGiveUp ? (
                  <span className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void giveUp()}
                      disabled={pending}
                      className="rounded-full border border-rust/50 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-rust transition hover:bg-rust/10 disabled:opacity-35"
                    >
                      {pending ? "Loading…" : "Show route"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmGiveUp(false)}
                      className="px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-parchment/50 hover:text-bone"
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmGiveUp(true)}
                    disabled={pending}
                    className="rounded-full px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-parchment/35 transition hover:text-rust disabled:opacity-35"
                  >
                    Give up
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void openResult()}
                  disabled={pending}
                  className="rounded-full border border-bone/20 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-bone transition hover:bg-ash disabled:opacity-35"
                >
                  View result
                </button>
                <button
                  type="button"
                  onClick={() => void startPractice()}
                  disabled={pending}
                  className="rounded-full px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-parchment/50 transition hover:text-bone disabled:opacity-35"
                >
                  New pair
                </button>
              </>
            )}
          </div>
        </div>

        {!finished && hints.length ? (
          <div className="mt-4 space-y-2">
            {hints.map((hint) => (
              <div
                key={hint.id}
                role="status"
                className="animate-rise rounded-xl border border-ember/25 bg-ember/[0.06] px-4 py-3 text-sm text-parchment/80"
              >
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ember">
                  Hint
                </span>{" "}
                Try{" "}
                <button
                  type="button"
                  onClick={() => {
                    setValue(hint.name);
                    setError(null);
                    setSuggestions([]);
                    inputRef.current?.focus();
                  }}
                  className="font-semibold text-bone underline decoration-ember/50 underline-offset-2 hover:text-ember"
                >
                  {hint.name}
                </button>
                . It sits on a real path toward {session.board.target.name}.
              </div>
            ))}
          </div>
        ) : null}

        <ChainGraph
          start={session.board.start}
          target={session.board.target}
          moves={session.board.moves}
          edges={session.board.edges}
          solved={solved}
          winPath={winPath}
        />

        <div className="mt-5">
          {finished ? (
            <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-bone/15 bg-coal/95 px-4 py-3 shadow-card backdrop-blur sm:flex-row">
              <p className="text-sm text-parchment/70">
                {solved ? (
                  <>
                    <span className="font-semibold text-acid">Connected.</span>{" "}
                    {session.board.moves.length}{" "}
                    {session.board.moves.length === 1 ? "move" : "moves"}
                    {session.board.moves.length <= session.board.par ? " — a perfect line." : "."}
                  </>
                ) : (
                  <>
                    <span className="font-semibold text-ember">Route revealed.</span> Try another
                    pair when you are ready.
                  </>
                )}
              </p>
              <div className="flex w-full gap-2 sm:w-auto">
                <button
                  type="button"
                  onClick={() => void openResult()}
                  disabled={pending}
                  className="flex-1 rounded-xl bg-bone px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-parchment sm:flex-none"
                >
                  Result
                </button>
                <button
                  type="button"
                  onClick={() => void startPractice()}
                  disabled={pending}
                  className="flex-1 rounded-xl border border-bone/15 px-4 py-2.5 text-sm text-bone transition hover:bg-ash sm:flex-none"
                >
                  New pair
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={onSubmit}
              className="rounded-2xl border border-bone/15 bg-coal/95 p-2 shadow-card backdrop-blur"
            >
              <div className="flex items-stretch gap-2">
                <input
                  ref={inputRef}
                  value={value}
                  onChange={(event) => {
                    setValue(event.target.value);
                    if (error) setError(null);
                    if (suggestions.length) setSuggestions([]);
                  }}
                  placeholder="Add an artist…"
                  aria-label="Add an artist"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  readOnly={pending}
                  className="min-w-0 flex-1 rounded-xl bg-transparent px-3 py-3 text-base text-bone outline-none ring-0 read-only:opacity-50"
                />
                <button
                  type="submit"
                  disabled={pending}
                  className="rounded-xl bg-bone px-5 py-3 text-sm font-semibold text-ink transition hover:bg-parchment disabled:opacity-50"
                >
                  {pending ? "Linking…" : "Link"}
                </button>
              </div>
              <div aria-live="polite">
                {error ? (
                  <div className="px-3 pb-2 pt-1">
                    <p className="text-[12px] leading-relaxed text-rust">{error}</p>
                    {suggestions.length ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-parchment/40">
                          Did you mean
                        </span>
                        {suggestions.map((artist) => (
                          <button
                            key={artist.id}
                            type="button"
                            onClick={() => {
                              setValue(artist.name);
                              setError(null);
                              setSuggestions([]);
                              inputRef.current?.focus();
                            }}
                            className="rounded-full border border-bone/15 px-2.5 py-1 text-[11px] text-parchment/80 transition hover:border-ember/40 hover:text-bone"
                          >
                            {artist.name}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </form>
          )}
        </div>

        <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-bone/10 pt-4 font-mono text-[9px] uppercase tracking-[0.18em] text-parchment/30">
          <span>
            {setup.artistCount.toLocaleString("en-US")} artists · documented & dataset links
          </span>
          <button
            type="button"
            onClick={() => setShowHelp(true)}
            className="transition hover:text-parchment/70 sm:hidden"
          >
            How to play
          </button>
          <span className="hidden sm:inline">Connect, do not collect</span>
        </footer>
      </main>

      <HowToPlay open={showHelp} onClose={() => setShowHelp(false)} />
      <WinDialog
        open={showResult}
        onClose={() => setShowResult(false)}
        solved={solved}
        practice={mode === "practice"}
        number={session.number}
        moves={session.board.moves.length}
        par={session.board.par}
        hints={session.hints}
        path={displayPath}
        stats={stats}
        shareText={shareText}
        onPractice={() => void startPractice()}
      />
    </div>
  );
}

function Logo() {
  return (
    <span className="relative flex h-9 w-9 items-center justify-center rounded-full border border-bone/20 bg-ash">
      <span className="absolute h-px w-5 -rotate-45 bg-ember/80" />
      <span className="absolute h-px w-5 rotate-45 bg-parchment/50" />
      <span className="h-1.5 w-1.5 rounded-full bg-bone" />
    </span>
  );
}
