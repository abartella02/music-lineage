"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { Button, Chip, Input } from "@heroui/react";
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

function StatTile({
  label,
  value,
  note,
  accent,
}: {
  label: string;
  value: string | number;
  note: string;
  accent: string;
}) {
  return (
    <div className="hud-panel relative overflow-hidden rounded-2xl border border-white/10 px-3 py-2.5 text-center">
      <span
        aria-hidden="true"
        className={`absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent ${accent} to-transparent`}
      />
      <p className="neon-label text-fog/35">{label}</p>
      <p className="display-pop mt-1 text-3xl text-fog sm:text-[2rem]">{value}</p>
      <p className="neon-label mt-0.5 text-fog/25">{note}</p>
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
  const inputRef = useRef<HTMLInputElement>(null);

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

  return (
    <div className="arcade-shell flex min-h-screen flex-col">
      <header className="relative z-20 border-b border-white/[0.07] bg-[#080711]/55 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="group flex min-w-0 items-center gap-3">
            <Logo />
            <span className="min-w-0">
              <span className="flex items-center gap-2">
                <span className="neon-label text-magenta">Daily drop</span>
                <span className="h-1 w-1 animate-pulse-dot rounded-full bg-lime shadow-[0_0_8px_rgba(198,255,74,0.9)]" />
                <span className="neon-label text-fog/30">
                  No. {session.number ?? "—"}
                </span>
              </span>
              <span className="display-pop mt-1 block text-[1.7rem] uppercase text-fog sm:text-3xl">
                Lineage
              </span>
            </span>
          </Link>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <Button
              size="sm"
              radius="full"
              variant="bordered"
              onPress={() => setShowHelp(true)}
              className="hidden border-white/12 font-mono text-[10px] uppercase tracking-[0.16em] text-fog/65 hover:border-cyan/50 hover:text-cyan sm:inline-flex"
            >
              How to play
            </Button>
            <Link
              href="/explore"
              className="inline-flex h-8 items-center rounded-full border border-white/12 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-fog/65 transition hover:border-cyan/50 hover:text-cyan"
            >
              Explore
            </Link>
            <div
              role="group"
              aria-label="Game mode"
              className="flex items-center gap-1 rounded-full border border-white/10 bg-[#0b0818]/90 p-1 shadow-[0_0_24px_rgba(0,0,0,0.4)]"
            >
              <Button
                aria-pressed={mode === "daily"}
                size="sm"
                radius="full"
                disableRipple
                onPress={() => void switchMode("daily")}
                className={`h-7 min-w-0 px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition ${
                  mode === "daily"
                    ? "bg-magenta text-ink shadow-[0_0_20px_rgba(255,47,168,0.5)]"
                    : "bg-transparent text-fog/45 hover:bg-white/5 hover:text-fog"
                }`}
              >
                Daily
              </Button>
              <Button
                aria-pressed={mode === "practice"}
                size="sm"
                radius="full"
                disableRipple
                onPress={() => void switchMode("practice")}
                className={`h-7 min-w-0 px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition ${
                  mode === "practice"
                    ? "bg-cyan text-ink shadow-[0_0_20px_rgba(36,229,255,0.45)]"
                    : "bg-transparent text-fog/45 hover:bg-white/5 hover:text-fog"
                }`}
              >
                Practice
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-7xl flex-1 px-4 pb-14 pt-6 sm:px-6">
        <section className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Chip
                size="sm"
                variant="bordered"
                classNames={{
                  base:
                    mode === "practice"
                      ? "border-cyan/40 bg-cyan/10 text-cyan"
                      : "border-magenta/40 bg-magenta/10 text-magenta",
                  content: "neon-label",
                }}
              >
                {mode === "practice" ? "Practice pair" : "Daily drop"}
              </Chip>
              <span className="neon-label text-fog/35">
                {mode === "practice" ? "No streak · no wait" : setup.dateLabel}
              </span>
            </div>
            <h2 className="display-pop mt-3 max-w-2xl text-[2.55rem] uppercase text-fog sm:text-6xl">
              {mode === "daily" ? (
                <>
                  Close the <span className="text-magenta text-glow-magenta">chain</span>
                </>
              ) : (
                <>
                  Random <span className="text-cyan text-glow-cyan">pair</span>
                </>
              )}
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted/80">
              {mode === "daily"
                ? "Two artists, one hidden lineage. Drop names that connect them and close the circuit."
                : "A fresh pair from the crate. Same rules, no streak, no midnight wait."}
            </p>
          </div>

          <div className="grid w-full grid-cols-3 gap-2 lg:w-auto lg:min-w-[380px]">
            <StatTile
              label="Moves"
              value={session.board.moves.length}
              note={session.board.moves.length === 1 ? "name placed" : "names placed"}
              accent="via-magenta/70"
            />
            <StatTile
              label="Par"
              value={session.board.par}
              note="target line"
              accent="via-cyan/70"
            />
            <StatTile
              label="Hints"
              value={hintsLeft}
              note="left in deck"
              accent="via-lime/70"
            />
          </div>
        </section>

        {mode === "practice" ? (
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-[9px] uppercase tracking-[0.22em] text-fog/30">
              Difficulty
            </span>
            {PRACTICE_BUCKET_IDS.map((id) => {
              const tone = BUCKET_TONES[id];
              return (
                <Button
                  key={id}
                  size="sm"
                  radius="full"
                  variant="bordered"
                  isDisabled={pending}
                  aria-pressed={bucket === id}
                  onPress={() => void chooseBucket(id)}
                  className={`h-7 min-w-0 border px-3 font-mono text-[9px] uppercase tracking-[0.16em] transition ${
                    bucket === id
                      ? tone.active
                      : `border-white/10 bg-transparent text-fog/40 ${tone.hover}`
                  }`}
                >
                  {PRACTICE_BUCKET_LABELS[id]}
                </Button>
              );
            })}
          </div>
        ) : null}

        <div className="arena-shell mt-5 rounded-[30px] border border-white/10 p-2.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3">
            <div className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  solved
                    ? "bg-lime shadow-[0_0_10px_rgba(198,255,74,0.9)]"
                    : finished
                      ? "bg-rust shadow-[0_0_10px_rgba(255,84,112,0.8)]"
                      : "animate-pulse-dot bg-cyan shadow-[0_0_10px_rgba(36,229,255,0.8)]"
                }`}
              />
              <p className="neon-label truncate text-fog/50">
                {finished ? (
                  <span className={solved ? "text-lime" : "text-rust"}>
                    {solved ? "Chain closed" : "Route revealed"}
                  </span>
                ) : (
                  "Link to any name already on the board"
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {mode === "practice" && !finished ? (
                <Button
                  size="sm"
                  radius="full"
                  variant="light"
                  isDisabled={pending}
                  onPress={() => void startPractice()}
                  className="h-7 min-w-0 px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fog/35 hover:text-fog"
                >
                  New pair
                </Button>
              ) : null}
              {!finished ? (
                <>
                  <Button
                    size="sm"
                    radius="full"
                    variant="bordered"
                    isDisabled={hintsLeft === 0 || pending}
                    onPress={() => void takeHint()}
                    className="h-7 min-w-0 border-white/12 px-3 font-mono text-[10px] uppercase tracking-[0.14em] text-fog/65 hover:border-lime/55 hover:text-lime"
                  >
                    Hint · {hintsLeft} left
                  </Button>
                  {confirmGiveUp ? (
                    <span className="flex items-center gap-1">
                      <Button
                        size="sm"
                        radius="full"
                        variant="bordered"
                        isDisabled={pending}
                        onPress={() => void giveUp()}
                        className="h-7 min-w-0 border-rust/50 px-3 font-mono text-[10px] uppercase tracking-[0.14em] text-rust hover:bg-rust/10"
                      >
                        {pending ? "Loading…" : "Show route"}
                      </Button>
                      <Button
                        size="sm"
                        radius="full"
                        variant="light"
                        onPress={() => setConfirmGiveUp(false)}
                        className="h-7 min-w-0 px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fog/45 hover:text-fog"
                      >
                        Cancel
                      </Button>
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      radius="full"
                      variant="light"
                      isDisabled={pending}
                      onPress={() => setConfirmGiveUp(true)}
                      className="h-7 min-w-0 px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fog/35 hover:text-rust"
                    >
                      Give up
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button
                    size="sm"
                    radius="full"
                    variant="bordered"
                    isDisabled={pending}
                    onPress={() => void openResult()}
                    className="h-7 min-w-0 border-white/20 px-3 font-mono text-[10px] uppercase tracking-[0.14em] text-fog hover:bg-white/10"
                  >
                    View result
                  </Button>
                  <Button
                    size="sm"
                    radius="full"
                    variant="light"
                    isDisabled={pending}
                    onPress={() => void startPractice()}
                    className="h-7 min-w-0 px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fog/45 hover:text-fog"
                  >
                    New pair
                  </Button>
                </>
              )}
            </div>
          </div>

          {!finished && hints.length ? (
            <div className="mb-2 space-y-2 px-1">
              {hints.map((hint) => (
                <div
                  key={hint.id}
                  role="status"
                  className="animate-rise flex flex-wrap items-center gap-2 rounded-xl border border-lime/25 bg-lime/[0.06] px-3 py-2.5 text-sm text-fog/80 shadow-[0_0_22px_rgba(198,255,74,0.06)]"
                >
                  <Chip
                    size="sm"
                    variant="flat"
                    classNames={{
                      base: "h-5 border border-lime/30 bg-lime/10",
                      content: "neon-label !text-[8px] text-lime",
                    }}
                  >
                    Hint
                  </Chip>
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
                      className="font-semibold text-fog underline decoration-lime/60 underline-offset-2 transition hover:text-lime"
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

          <div className="mt-3">
            {finished ? (
              <div className="dock flex flex-col items-center justify-between gap-3 rounded-2xl border border-white/10 px-3 py-3 sm:flex-row sm:px-4">
                <p className="text-sm text-fog/70">
                  {solved ? (
                    <>
                      <span className="font-semibold text-lime">Connected.</span>{" "}
                      {session.board.moves.length}{" "}
                      {session.board.moves.length === 1 ? "move" : "moves"}
                      {session.board.moves.length <= session.board.par
                        ? " — a perfect line."
                        : "."}
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-rust">Route revealed.</span> Try
                      another pair when you are ready.
                    </>
                  )}
                </p>
                <div className="flex w-full gap-2 sm:w-auto">
                  <Button
                    radius="lg"
                    isDisabled={pending}
                    onPress={() => void openResult()}
                    className="h-10 flex-1 bg-fog px-4 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-ink hover:bg-white sm:flex-none"
                  >
                    Result
                  </Button>
                  <Button
                    radius="lg"
                    variant="bordered"
                    isDisabled={pending}
                    onPress={() => void startPractice()}
                    className="h-10 flex-1 border-white/15 px-4 font-mono text-[11px] uppercase tracking-[0.14em] text-fog hover:bg-white/5 sm:flex-none"
                  >
                    New pair
                  </Button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={onSubmit}
                className="dock rounded-2xl border border-white/10 p-2 sm:p-2.5"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
                  <Input
                    ref={inputRef}
                    value={value}
                    onValueChange={(next) => {
                      setValue(next);
                      if (error) setError(null);
                      if (suggestions.length) setSuggestions([]);
                    }}
                    placeholder="Drop an artist name…"
                    aria-label="Add an artist"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck="false"
                    isReadOnly={pending}
                    size="lg"
                    radius="lg"
                    variant="flat"
                    startContent={
                      <span
                        aria-hidden="true"
                        className="font-mono text-xl leading-none text-cyan/70"
                      >
                        ⌁
                      </span>
                    }
                    classNames={{
                      base: "flex-1",
                      inputWrapper:
                        "h-[58px] border border-white/10 bg-[#090615] shadow-[0_0_0_1px_rgba(0,0,0,0.35)_inset] data-[hover=true]:border-cyan/30 data-[hover=true]:bg-[#0b0818] group-data-[focus=true]:border-cyan/60 group-data-[focus=true]:bg-[#0b0818] group-data-[focus=true]:shadow-[0_0_28px_rgba(36,229,255,0.14)]",
                      input:
                        "text-base font-medium text-fog placeholder:text-muted/50 sm:text-lg",
                    }}
                  />
                  <Button
                    type="submit"
                    isDisabled={pending}
                    isLoading={pending}
                    radius="lg"
                    size="lg"
                    className="h-[58px] min-w-[132px] bg-gradient-to-r from-magenta via-hot to-violet px-6 font-mono text-[13px] font-black uppercase tracking-[0.22em] text-ink shadow-[0_0_28px_rgba(255,47,168,0.35)] transition hover:brightness-110"
                  >
                    {pending ? "Linking" : "Link"}
                  </Button>
                </div>
                <div aria-live="polite">
                  {error ? (
                    <div className="px-2 pb-1 pt-2">
                      <p className="border-l-2 border-rust pl-2 text-[12px] leading-relaxed text-rust">
                        {error}
                      </p>
                      {suggestions.length ? (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-fog/40">
                            Did you mean
                          </span>
                          {suggestions.map((artist) => (
                            <Button
                              key={artist.id}
                              size="sm"
                              radius="full"
                              variant="bordered"
                              onPress={() => {
                                setValue(artist.name);
                                setError(null);
                                setSuggestions([]);
                                inputRef.current?.focus();
                              }}
                              className="h-6 min-w-0 border-white/15 px-2.5 text-[11px] text-fog/80 hover:border-cyan/50 hover:text-cyan"
                            >
                              {artist.name}
                            </Button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </form>
            )}
          </div>
        </div>

        <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-4 font-mono text-[9px] uppercase tracking-[0.18em] text-fog/25">
          <span>
            {setup.artistCount.toLocaleString("en-US")} artists · documented & dataset links
          </span>
          <button
            type="button"
            onClick={() => setShowHelp(true)}
            className="transition hover:text-fog/70 sm:hidden"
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
