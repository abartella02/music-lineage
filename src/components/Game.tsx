"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Button, Input, Segmented, Tag } from "antd";
import type { InputRef } from "antd";
import {
  newPracticeBoardAction,
  playerStatsAction,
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
import { buildShareText } from "@/lib/share";
import {
  loadDaily,
  loadPracticeBucket,
  saveDaily,
  savePracticeBucket,
  type Stats,
} from "@/lib/storage";
import { BUCKET_TONES } from "./bucket-tones";
import ChainGraph from "./ChainGraph";
import HowToPlay from "./HowToPlay";
import Logo from "./Logo";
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

function makeSession(board: BoardState, number: number | null): Session {
  return { number, board, hints: 0, gaveUp: false };
}

function Metric({
  label,
  value,
  sub,
  tone = "text-bone",
  className = "",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: string;
  className?: string;
}) {
  return (
    <div className={`px-3 py-2.5 ${className}`}>
      <p className="font-mono text-[8px] uppercase leading-none tracking-[0.22em] text-steel/80">
        {label}
      </p>
      <p className={`metric mt-1 font-mono text-lg leading-none ${tone}`}>{value}</p>
      {sub ? (
        <p className="mt-1 font-mono text-[8px] uppercase leading-tight tracking-[0.12em] text-steel/60">
          {sub}
        </p>
      ) : null}
    </div>
  );
}

function PanelHeader({
  children,
  right,
}: {
  children: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-smoke/80 px-3 py-2">
      <span className="font-mono text-[9px] uppercase tracking-[0.26em] text-parchment/60">
        {children}
      </span>
      {right ? (
        <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-steel/70">
          {right}
        </span>
      ) : null}
    </div>
  );
}

function Endpoint({
  kind,
  artist,
}: {
  kind: "start" | "target";
  artist: Artist;
}) {
  const start = kind === "start";
  return (
    <div
      className={`relative border-l-2 py-2 pl-3 pr-2 ${
        start ? "border-ember bg-ember/[0.035]" : "border-cyan bg-cyan/[0.035]"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`font-mono text-[8px] uppercase tracking-[0.22em] ${
            start ? "text-ember" : "text-cyan"
          }`}
        >
          {start ? "SRC / origin" : "TGT / destination"}
        </span>
        <span className="font-mono text-[8px] text-steel/60">{start ? "A0" : "ZZ"}</span>
      </div>
      <p className="mt-1 truncate font-display text-[15px] uppercase leading-tight tracking-[0.06em] text-bone">
        {artist.name}
      </p>
      <p className="mt-0.5 truncate font-mono text-[8px] uppercase tracking-[0.1em] text-steel/70">
        {[artist.genres[0], artist.era, artist.origin].filter(Boolean).join(" · ") ||
          "unclassified"}
      </p>
    </div>
  );
}

export default function Game(props: DailyProps) {
  const { setup } = props;

  const [mode, setMode] = useState<"daily" | "practice">("daily");
  const [bucket, setBucket] = useState<PracticeBucket>("niche");
  const [daily, setDaily] = useState<Session>(() => makeSession(setup.board, setup.number));
  const [practice, setPractice] = useState<Session | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [stats, setStats] = useState<Stats | null>(setup.stats);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Artist[]>([]);
  const [hints, setHints] = useState<Artist[]>([]);
  const [solution, setSolution] = useState<PathStep[] | null>(null);
  const [pending, setPending] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [confirmGiveUp, setConfirmGiveUp] = useState(false);
  const inputRef = useRef<InputRef>(null);

  const session = mode === "practice" ? practice ?? daily : daily;
  const solved = session.board.solved;
  const finished = solved || session.gaveUp;
  const winPath = session.board.winPath;

  const boardIds = useMemo(
    () => session.board.moves.map((move) => move.artist.id),
    [session.board.moves],
  );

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

  const shareText = useMemo(
    () =>
      buildShareText({
        mode,
        number: session.number,
        dateLabel: mode === "daily" ? setup.dateLabel : undefined,
        streak: mode === "daily" ? stats?.streak : undefined,
        start: session.board.start.name,
        target: session.board.target.name,
        moves: session.board.moves.length,
        par: session.board.par,
        hints: session.hints,
        solved,
        gaveUp: session.gaveUp,
        bucketLabel: session.board.bucket
          ? PRACTICE_BUCKET_LABELS[session.board.bucket].toLowerCase()
          : undefined,
        chain: displayPath,
        guesses: session.board.moves.map((move) => move.artist.name),
      }),
    [mode, session, solved, displayPath, stats, setup.dateLabel],
  );

  // Restore the day's saved board. The server owns stats and rebuilds every link.
  useEffect(() => {
    let cancelled = false;
    const saved = loadDaily(setup.number);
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

  // The server records the solve; pull the authoritative streak back once.
  const syncedSolve = useRef<number | null>(null);
  useEffect(() => {
    if (!hydrated || !daily.board.solved) return;
    if (syncedSolve.current === setup.number) return;
    syncedSolve.current = setup.number;
    playerStatsAction()
      .then((next) => {
        setStats(next);
      })
      .catch(() => {
        // Keep the last known stats if the refresh fails.
      });
  }, [daily.board.solved, hydrated, setup.number]);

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
  const moves = session.board.moves.length;
  const edgeCount = session.board.edges.length;
  const shortestSolveToday = solved
    ? setup.shortestSolveToday === null
      ? moves
      : Math.min(setup.shortestSolveToday, moves)
    : setup.shortestSolveToday;
  const streak = stats?.streak ?? 0;
  const endpointsLabel =
    mode === "practice"
      ? session.board.bucket
        ? PRACTICE_BUCKET_LABELS[session.board.bucket]
        : "Practice"
      : `Daily #${session.number ?? "—"}`;

  const hintActions = (
    <>
      <Button
        size="small"
        onClick={() => void takeHint()}
        disabled={hintsLeft === 0 || pending}
        className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em] !text-parchment/80 hover:!border-ember/60 hover:!text-ember"
      >
        Hint · {hintsLeft} left
      </Button>
      {confirmGiveUp ? (
        <span className="flex items-center gap-1">
          <Button
            size="small"
            danger
            onClick={() => void giveUp()}
            disabled={pending}
            className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em]"
          >
            {pending ? "Loading" : "Show route"}
          </Button>
          <Button
            size="small"
            type="text"
            onClick={() => setConfirmGiveUp(false)}
            className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em] !text-steel"
          >
            Cancel
          </Button>
        </span>
      ) : (
        <Button
          size="small"
          onClick={() => setConfirmGiveUp(true)}
          disabled={pending}
          className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em] !text-steel hover:!border-rust/60 hover:!text-rust"
        >
          Give up
        </Button>
      )}
    </>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-smoke/80 bg-night/85 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1500px] flex-wrap items-center gap-2.5 px-3 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Logo />
            <div className="min-w-0">
              <p className="font-display text-lg uppercase leading-none tracking-[0.16em] text-bone">
                Lineage
              </p>
              <p className="mt-1 truncate font-mono text-[7px] uppercase tracking-[0.28em] text-steel/80 sm:text-[8px]">
                Music genealogy console
              </p>
            </div>
          </div>

          <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
            <span className="hidden items-center gap-2 border border-smoke/80 bg-coal/50 px-2.5 py-1.5 font-mono text-[8px] uppercase tracking-[0.16em] text-steel lg:flex">
              <span className="status-dot" />
              <span className={mode === "daily" ? "text-acid" : "text-cyan"}>
                {mode === "daily" ? "Daily uplink" : "Practice loop"}
              </span>
              <span className="text-line">/</span>
              <span className="metric text-parchment/60">{setup.dateLabel}</span>
            </span>

            <Segmented
              size="small"
              value={mode}
              disabled={pending}
              onChange={(next) => void switchMode(next as "daily" | "practice")}
              options={[
                { label: "Daily", value: "daily" },
                { label: "Practice", value: "practice" },
              ]}
            />

            <Button
              href="/explore"
              type="text"
              size="small"
              className="!font-mono !text-[9px] !uppercase !tracking-[0.16em] !text-parchment/70 hover:!text-bone"
            >
              Explore
            </Button>
            <Button
              type="text"
              size="small"
              onClick={() => setShowHelp(true)}
              className="hidden !font-mono !text-[9px] !uppercase !tracking-[0.16em] !text-parchment/70 hover:!text-bone sm:inline-flex"
            >
              How to play
            </Button>
          </div>
        </div>
      </header>

      <main
        className={`mx-auto w-full max-w-[1500px] flex-1 px-3 pt-3 sm:px-6 sm:pt-4 ${
          finished ? "pb-10" : "pb-32 lg:pb-10"
        }`}
      >
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[264px_minmax(0,1fr)] lg:gap-4 xl:grid-cols-[264px_minmax(0,1fr)_288px]">
          {/* Mobile status strip ------------------------------------------------ */}
          <aside className="min-w-0 lg:hidden">
            <div
              className={`grid ${
                mode === "daily" ? "grid-cols-4" : "grid-cols-2"
              } divide-x divide-smoke border border-smoke bg-coal/55`}
            >
              <Metric
                label={mode === "daily" ? "Puzzle" : "Mode"}
                value={mode === "daily" ? `#${session.number ?? "—"}` : "PRACTICE"}
                tone={mode === "daily" ? "text-bone" : "text-cyan"}
              />
              <Metric label="Moves" value={moves} sub={`par ${session.board.par}`} />
              {mode === "daily" ? (
                <>
                  <Metric
                    label="Shortest"
                    value={shortestSolveToday ?? "—"}
                    sub="today"
                    tone="text-acid"
                  />
                  <Metric label="Streak" value={streak} sub="days" tone="text-ember" />
                </>
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {!finished ? hintActions : null}
              {mode === "practice" && !finished ? (
                <Button
                  size="small"
                  type="text"
                  onClick={() => void startPractice()}
                  disabled={pending}
                  className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em] !text-steel"
                >
                  New pair
                </Button>
              ) : null}
              {finished ? (
                <>
                  <Button
                    size="small"
                    type="primary"
                    onClick={() => void openResult()}
                    disabled={pending}
                    className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em]"
                  >
                    Result
                  </Button>
                  <Button
                    size="small"
                    onClick={() => void startPractice()}
                    disabled={pending}
                    className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em]"
                  >
                    New pair
                  </Button>
                </>
              ) : null}
            </div>
            {mode === "practice" ? (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                <span className="mr-1 font-mono text-[8px] uppercase tracking-[0.18em] text-steel/70">
                  Difficulty
                </span>
                {PRACTICE_BUCKET_IDS.map((id) => {
                  const tone = BUCKET_TONES[id];
                  const active = bucket === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => void chooseBucket(id)}
                      disabled={pending}
                      aria-pressed={active}
                      className={`border px-1.5 py-1 font-mono text-[8px] uppercase tracking-[0.12em] transition disabled:opacity-40 ${
                        active
                          ? tone.active
                          : `border-smoke/80 text-steel ${tone.hover}`
                      }`}
                    >
                      {PRACTICE_BUCKET_LABELS[id]}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </aside>

          {/* Desktop control rail ---------------------------------------------- */}
          <aside className="hidden min-w-0 lg:block">
            <div className="sticky top-[68px] flex flex-col gap-3">
              <section className="border border-smoke bg-coal/55 shadow-card">
                <div className="scanline border-b border-smoke px-3 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[8px] uppercase tracking-[0.26em] text-cyan/80">
                        {mode === "daily" ? "Daily assignment" : "Training simulation"}
                      </p>
                      <p className="metric mt-1 font-mono text-3xl leading-none text-bone">
                        {mode === "daily" ? `#${session.number ?? "—"}` : "PRACTICE"}
                      </p>
                    </div>
                    <span
                      className={`mt-1 h-2 w-2 shrink-0 ${
                        finished
                          ? solved
                            ? "bg-acid"
                            : "bg-rust"
                          : "status-dot"
                      }`}
                    />
                  </div>
                  <p className="mt-2 truncate font-mono text-[8px] uppercase tracking-[0.16em] text-steel/80">
                    {mode === "daily" ? setup.dateLabel : endpointsLabel}
                  </p>
                </div>

                <dl className="grid grid-cols-2 divide-x divide-y divide-smoke">
                  <Metric label="Moves" value={moves} sub={`par ${session.board.par}`} />
                  <Metric
                    label="Edges"
                    value={edgeCount}
                    sub={edgeCount === 1 ? "link live" : "links live"}
                    tone="text-cyan"
                  />
                  {mode === "daily" ? (
                    <>
                      <Metric
                        label="Shortest"
                        value={shortestSolveToday ?? "—"}
                        sub="today"
                        tone="text-acid"
                      />
                      <Metric label="Streak" value={streak} sub="days" tone="text-ember" />
                    </>
                  ) : null}
                </dl>

                {mode === "practice" ? (
                  <div className="border-t border-smoke px-3 py-3">
                    <p className="font-mono text-[8px] uppercase tracking-[0.22em] text-steel/80">
                      Difficulty
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                      {PRACTICE_BUCKET_IDS.map((id) => {
                        const tone = BUCKET_TONES[id];
                        const active = bucket === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => void chooseBucket(id)}
                            disabled={pending}
                            aria-pressed={active}
                            className={`border px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.14em] transition disabled:opacity-40 ${
                              active
                                ? tone.active
                                : `border-smoke/80 text-steel hover:bg-night/60 ${tone.hover}`
                            }`}
                          >
                            {PRACTICE_BUCKET_LABELS[id]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-col gap-1.5 border-t border-smoke p-3">
                  {!finished ? (
                    <div
                      className={
                        confirmGiveUp
                          ? "flex flex-wrap gap-1.5"
                          : "grid grid-cols-2 gap-1.5 [&>button]:w-full"
                      }
                    >
                      {hintActions}
                    </div>
                  ) : null}
                  {mode === "practice" && !finished ? (
                    <Button
                      size="small"
                      onClick={() => void startPractice()}
                      disabled={pending}
                      block
                      className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em]"
                    >
                      New pair
                    </Button>
                  ) : null}
                  {finished ? (
                    <>
                      <Button
                        type="primary"
                        size="small"
                        onClick={() => void openResult()}
                        disabled={pending}
                        block
                        className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em]"
                      >
                        View result
                      </Button>
                      <Button
                        size="small"
                        onClick={() => void startPractice()}
                        disabled={pending}
                        block
                        className="!h-8 !font-mono !text-[9px] !uppercase !tracking-[0.14em]"
                      >
                        New pair
                      </Button>
                    </>
                  ) : null}
                </div>
              </section>

              <section className="border border-smoke bg-coal/40">
                <PanelHeader right={mode === "daily" ? "player" : "local"}>
                  Operator
                </PanelHeader>
                <div className="grid grid-cols-3 divide-x divide-smoke">
                  <div className="px-2 py-2.5 text-center">
                    <p className="metric font-mono text-lg leading-none text-ember">
                      {stats?.streak ?? "—"}
                    </p>
                    <p className="mt-1 font-mono text-[7px] uppercase tracking-[0.16em] text-steel/70">
                      streak
                    </p>
                  </div>
                  <div className="px-2 py-2.5 text-center">
                    <p className="metric font-mono text-lg leading-none text-bone">
                      {stats?.solved ?? "—"}
                    </p>
                    <p className="mt-1 font-mono text-[7px] uppercase tracking-[0.16em] text-steel/70">
                      solved
                    </p>
                  </div>
                  <div className="px-2 py-2.5 text-center">
                    <p className="metric font-mono text-lg leading-none text-parchment">
                      {stats?.maxStreak ?? "—"}
                    </p>
                    <p className="mt-1 font-mono text-[7px] uppercase tracking-[0.16em] text-steel/70">
                      best
                    </p>
                  </div>
                </div>
              </section>
            </div>
          </aside>

          {/* Board column ------------------------------------------------------ */}
          <section className="min-w-0">
            <div className="border border-smoke bg-coal/40 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-smoke px-3 py-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-1.5 w-1.5 ${
                      finished ? (solved ? "bg-acid" : "bg-rust") : "bg-cyan"
                    }`}
                  />
                  <span className="font-mono text-[9px] uppercase tracking-[0.24em] text-parchment/70">
                    Board / link matrix
                  </span>
                  <span className="hidden font-mono text-[8px] uppercase tracking-[0.14em] text-steel/50 sm:inline">
                    {mode === "daily" ? `#${session.number ?? "—"}` : "practice"}
                  </span>
                </div>
                <div className="flex items-center gap-2 font-mono text-[8px] uppercase tracking-[0.14em]">
                  <span
                    className={
                      finished ? (solved ? "text-acid" : "text-rust") : "text-parchment/60"
                    }
                  >
                    {finished
                      ? solved
                        ? "Chain closed"
                        : "Route revealed"
                      : "Link to any name already placed"}
                  </span>
                  <span className="border border-smoke px-1.5 py-0.5 text-steel/70">
                    {edgeCount} E
                  </span>
                </div>
              </div>

              <div className="p-2.5 sm:p-3">
                {!finished && hints.length ? (
                  <div className="mb-2.5 space-y-1.5">
                    {hints.map((hint) => (
                      <div
                        key={hint.id}
                        role="status"
                        className="animate-rise flex flex-wrap items-baseline gap-x-2 gap-y-1 border border-ember/30 bg-ember/[0.05] px-3 py-2 text-[12px] text-parchment/80"
                      >
                        <span className="font-mono text-[8px] uppercase tracking-[0.22em] text-ember">
                          Hint
                        </span>
                        <span>
                          Try{" "}
                          <button
                            type="button"
                            onClick={() => {
                              setValue(hint.name);
                              setError(null);
                              setSuggestions([]);
                              inputRef.current?.focus();
                            }}
                            className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-bone underline decoration-ember/50 underline-offset-2 transition hover:text-ember"
                          >
                            {hint.name}
                          </button>
                          . It sits on a real path toward {session.board.target.name}.
                        </span>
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
              </div>

              {finished ? (
                <div className="sticky bottom-0 z-30 flex flex-col gap-2 border-t border-smoke bg-coal/95 p-3 backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:p-3">
                  <p className="text-[12px] leading-relaxed text-parchment/75">
                    {solved ? (
                      <>
                        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-acid">
                          Connected ·
                        </span>{" "}
                        {moves} {moves === 1 ? "move" : "moves"}
                        {moves <= session.board.par ? " — perfect line." : "."}
                      </>
                    ) : (
                      <>
                        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ember">
                          Route revealed ·
                        </span>{" "}
                        Try another pair when you are ready.
                      </>
                    )}
                  </p>
                  <div className="flex w-full gap-2 sm:w-auto">
                    <Button
                      type="primary"
                      onClick={() => void openResult()}
                      disabled={pending}
                      className="flex-1 !h-9 !font-mono !text-[10px] !uppercase !tracking-[0.16em] sm:flex-none"
                    >
                      Result
                    </Button>
                    <Button
                      onClick={() => void startPractice()}
                      disabled={pending}
                      className="flex-1 !h-9 !font-mono !text-[10px] !uppercase !tracking-[0.16em] sm:flex-none"
                    >
                      New pair
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="fixed inset-x-0 bottom-0 z-40 border-t border-smoke bg-night/95 px-2.5 pb-[calc(env(safe-area-inset-bottom)+0.625rem)] pt-2.5 shadow-[0_-12px_30px_rgba(0,0,0,0.4)] backdrop-blur md:px-6 lg:static lg:z-30 lg:bg-coal/95 lg:px-3 lg:py-3 lg:pb-3 lg:shadow-none">
                  <form onSubmit={onSubmit}>
                    <div className="mb-1.5 flex items-center justify-between font-mono text-[8px] uppercase tracking-[0.2em] text-steel/60">
                      <span className="text-cyan/70">Input / artist query</span>
                    </div>
                    <div className="flex items-stretch gap-2">
                      <Input
                        ref={inputRef}
                        value={value}
                        onChange={(event) => {
                          setValue(event.target.value);
                          if (error) setError(null);
                          if (suggestions.length) setSuggestions([]);
                        }}
                        placeholder="Add an artist..."
                        aria-label="Add an artist"
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        readOnly={pending}
                        size="large"
                        prefix={<span className="font-mono text-cyan">›</span>}
                        className="!h-11 !border-smoke !bg-night/80"
                        styles={{
                          input: {
                            fontFamily:
                              'var(--font-mono), "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace',
                            fontSize: 14,
                            lineHeight: "24px",
                            letterSpacing: "0.04em",
                            color: "#f2ead8",
                            caretColor: "#38d6d0",
                          },
                        }}
                      />
                      <Button
                        type="primary"
                        htmlType="submit"
                        size="large"
                        loading={pending}
                        className="!h-11 !shrink-0 !px-5 !font-mono !text-[10px] !uppercase !tracking-[0.2em]"
                      >
                        {pending ? "Linking" : "Link"}
                      </Button>
                    </div>
                    <div aria-live="polite">
                      {error ? (
                        <div className="pt-2">
                          <p className="font-mono text-[10px] leading-relaxed tracking-[0.04em] text-rust">
                            ! {error}
                          </p>
                          {suggestions.length ? (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[8px] uppercase tracking-[0.18em] text-steel/70">
                                Did you mean
                              </span>
                              {suggestions.map((artist) => (
                                <Tag
                                  key={artist.id}
                                  onClick={() => {
                                    setValue(artist.name);
                                    setError(null);
                                    setSuggestions([]);
                                    inputRef.current?.focus();
                                  }}
                                  className="!m-0 cursor-pointer !border-ember/30 !bg-night/70 !px-2 !py-0.5 !font-mono !text-[9px] !uppercase !tracking-[0.1em] !text-parchment/80 hover:!border-ember hover:!text-bone"
                                >
                                  {artist.name}
                                </Tag>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </form>
                </div>
              )}
            </div>

            <footer className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-smoke/60 pt-2.5 font-mono text-[8px] uppercase tracking-[0.16em] text-steel/50">
              <span>
                {setup.artistCount.toLocaleString("en-US")} artists · documented dataset links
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
          </section>

          {/* Right inspector rail ---------------------------------------------- */}
          <aside className="hidden min-w-0 flex-col gap-3 xl:flex">
            <div className="sticky top-[68px] flex flex-col gap-3">
              <section className="border border-smoke bg-coal/40">
                <PanelHeader right="route">Endpoints</PanelHeader>
                <div className="space-y-2 p-2">
                  <Endpoint kind="start" artist={session.board.start} />
                  <div className="flex items-center gap-2 px-1">
                    <span className="h-px flex-1 bg-gradient-to-r from-ember/40 via-line to-cyan/40" />
                    <span className="font-mono text-[7px] uppercase tracking-[0.18em] text-steel/60">
                      {moves} nodes
                    </span>
                    <span className="h-px flex-1 bg-gradient-to-r from-cyan/40 via-line to-ember/40" />
                  </div>
                  <Endpoint kind="target" artist={session.board.target} />
                </div>
              </section>

              <section className="border border-smoke bg-coal/40">
                <PanelHeader right="live">Telemetry</PanelHeader>
                <dl className="grid grid-cols-2 divide-x divide-y divide-smoke">
                  <Metric label="Moves / par" value={`${moves}/${session.board.par}`} />
                  <Metric label="Board edges" value={edgeCount} tone="text-cyan" />
                  <Metric
                    label="Hints used"
                    value={session.hints}
                    sub={`${hintsLeft} remaining`}
                  />
                  <Metric
                    label="Best streak"
                    value={stats?.maxStreak ?? "—"}
                    tone="text-ember"
                  />
                </dl>
                <div className="border-t border-smoke px-3 py-2.5">
                  <p className="font-mono text-[8px] uppercase tracking-[0.22em] text-steel/70">
                    Mode
                  </p>
                  <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.1em] text-parchment/80">
                    {mode === "daily"
                      ? `Daily · ${setup.dateLabel}`
                      : `Practice · ${endpointsLabel}`}
                  </p>
                </div>
              </section>

              <section className="border border-smoke bg-coal/40">
                <PanelHeader right="legend">Signals</PanelHeader>
                <ul className="space-y-2 p-3 font-mono text-[8px] uppercase tracking-[0.14em] text-steel/80">
                  <li className="flex items-center gap-2">
                    <span className="h-2 w-2 border border-ember bg-ember/20" />
                    Start terminal
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="h-2 w-2 border border-cyan bg-cyan/20" />
                    Target terminal
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="h-2 w-2 border border-smoke bg-coal" />
                    Placed artist
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="h-2 w-2 border border-dashed border-rust" />
                    Unlinked guess
                  </li>
                </ul>
              </section>
            </div>
          </aside>
        </div>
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
