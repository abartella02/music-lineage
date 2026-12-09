"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import {
  Badge,
  Button,
  Card,
  Caption1,
  Divider,
  Input,
  Spinner,
  Subtitle1,
  Subtitle2,
  Tab,
  TabList,
} from "@fluentui/react-components";
import {
  ArrowRight16Regular,
  ArrowUndo20Regular,
  ArrowUpRight16Regular,
  CheckmarkCircle20Filled,
  Fire20Filled,
  Lightbulb20Regular,
  QuestionCircle20Regular,
} from "@fluentui/react-icons";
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
import ChainGraph, { type ChainInspection } from "./ChainGraph";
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

function roleLabel(inspection: ChainInspection): string {
  if (!inspection) return "";
  if (inspection.role === "start") return "Start artist";
  if (inspection.role === "target") return "Target artist";
  return inspection.detached ? "Not linked yet" : "On the board";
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
  const [inspection, setInspection] = useState<ChainInspection>(null);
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

  const statusBadge = solved
    ? { label: "Chain closed", color: "success" as const }
    : session.gaveUp
      ? { label: "Route revealed", color: "warning" as const }
      : { label: mode === "practice" ? "Practice" : "In progress", color: "informative" as const };

  const heroTitle = solved
    ? "A line, closed."
    : session.gaveUp
      ? "The route, revealed."
      : "Find the line between two artists.";

  const bucketLabel = PRACTICE_BUCKET_LABELS[session.board.bucket ?? bucket];

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-line/80 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center gap-2 px-4 sm:gap-3 sm:px-6">
          <Link href="/" aria-label="Lineage home" className="flex items-center gap-3">
            <Logo />
            <span className="hidden sm:block">
              <span className="block font-display text-[22px] leading-none tracking-tight text-ink">
                Lineage
              </span>
              <span className="mt-1 block font-mono text-[8px] uppercase tracking-[0.3em] text-faint">
                Influence studio
              </span>
            </span>
          </Link>

          <div className="mx-auto flex items-center">
            <TabList
              selectedValue={mode}
              onTabSelect={(_, data) => {
                void switchMode(data.value as "daily" | "practice");
              }}
              size="small"
            >
              <Tab value="daily">Daily</Tab>
              <Tab value="practice">Practice</Tab>
            </TabList>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <Button
              appearance="subtle"
              size="small"
              icon={<QuestionCircle20Regular />}
              className="hidden text-slate sm:inline-flex"
              onClick={() => setShowHelp(true)}
            >
              How to play
            </Button>
            <Button
              as="a"
              href="/explore"
              appearance="outline"
              size="small"
              icon={<ArrowUpRight16Regular />}
              iconPosition="after"
              className="rounded-full border-line bg-white text-graphite shadow-none"
            >
              <span className="hidden sm:inline">Explore</span>
              <span className="sr-only sm:hidden">Explore</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-40 pt-6 sm:px-6 lg:pb-10">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge appearance="tint" color="brand" shape="rounded" size="medium">
                {mode === "practice" ? "Practice pair" : `Daily #${session.number ?? "—"}`}
              </Badge>
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-faint">
                {mode === "practice" ? "No streak · no wait" : setup.dateLabel}
              </span>
            </div>
            <h1 className="mt-2.5 font-display text-[27px] leading-[1.06] tracking-[-0.02em] text-ink sm:text-[34px]">
              {heroTitle}
            </h1>
            <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-slate">
              Build a chain of documented influence. Hover or tap any name to inspect its
              links, and drag a card to rearrange the board.
            </p>
          </div>
          <div className="hidden items-center gap-2 sm:flex">
            <Badge
              appearance="outline"
              shape="rounded"
              size="large"
              icon={<Fire20Filled />}
              className="border-line bg-white text-graphite"
            >
              {mode === "daily" ? `${stats?.streak ?? 0} day streak` : bucketLabel}
            </Badge>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0">
            <section
              aria-label="Puzzle board"
              className="overflow-hidden rounded-[26px] border border-line bg-white shadow-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-4 py-3.5 sm:px-5">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge
                    appearance="tint"
                    color="brand"
                    shape="rounded"
                    size="large"
                    className="max-w-[42%] overflow-hidden"
                    title={session.board.start.name}
                  >
                    {session.board.start.name}
                  </Badge>
                  <ArrowRight16Regular className="shrink-0 text-faint" />
                  <Badge
                    appearance="tint"
                    color="success"
                    shape="rounded"
                    size="large"
                    className="max-w-[42%] overflow-hidden"
                    title={session.board.target.name}
                  >
                    {session.board.target.name}
                  </Badge>
                </div>
                <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
                  <span>
                    {session.board.moves.length}{" "}
                    {session.board.moves.length === 1 ? "move" : "moves"}
                  </span>
                  <span className="text-faint/50">·</span>
                  <span>par {session.board.par}</span>
                </div>
              </div>

              <div className="p-2 sm:p-3">
                <ChainGraph
                  start={session.board.start}
                  target={session.board.target}
                  moves={session.board.moves}
                  edges={session.board.edges}
                  solved={solved}
                  winPath={winPath}
                  onInspect={setInspection}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-4 py-3 sm:px-5">
                <p className="flex items-center gap-2 text-[12px] text-slate">
                  {solved ? (
                    <CheckmarkCircle20Filled className="text-teal" />
                  ) : (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        finished ? "bg-amber" : "bg-azure animate-pulse-soft"
                      }`}
                    />
                  )}
                  {solved
                    ? `${session.board.moves.length} ${
                        session.board.moves.length === 1 ? "move" : "moves"
                      }${session.board.moves.length <= session.board.par ? " — a perfect line." : "."}`
                    : session.gaveUp
                      ? "The shortest route is highlighted on the board."
                      : "Link to any name already placed."}
                </p>
                <div className="flex items-center gap-2">
                  {finished ? (
                    <>
                      <Button
                        appearance="primary"
                        size="small"
                        onClick={() => void openResult()}
                        disabled={pending}
                      >
                        View result
                      </Button>
                      <Button
                        appearance="subtle"
                        size="small"
                        onClick={() => void startPractice()}
                        disabled={pending}
                      >
                        New pair
                      </Button>
                    </>
                  ) : mode === "practice" ? (
                    <Button
                      appearance="subtle"
                      size="small"
                      onClick={() => void startPractice()}
                      disabled={pending}
                    >
                      New pair
                    </Button>
                  ) : null}
                </div>
              </div>
            </section>

            {finished ? (
              <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-2xl border border-line bg-white/80 px-4 py-3 shadow-soft sm:flex-row sm:items-center">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-soft text-teal">
                    <CheckmarkCircle20Filled />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-ink">
                      {solved ? "Chain closed." : "Route revealed."}
                    </p>
                    <p className="text-[12px] text-slate">
                      {solved
                        ? "Share your line, or try a fresh practice pair."
                        : "Try another pair whenever you are ready."}
                    </p>
                  </div>
                </div>
                <div className="flex w-full gap-2 sm:w-auto">
                  <Button
                    appearance="primary"
                    className="flex-1 sm:flex-none"
                    onClick={() => void openResult()}
                    disabled={pending}
                  >
                    Result
                  </Button>
                  <Button
                    appearance="secondary"
                    className="flex-1 sm:flex-none"
                    onClick={() => void startPractice()}
                    disabled={pending}
                  >
                    New pair
                  </Button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={onSubmit}
                className="fixed inset-x-0 bottom-0 z-40 max-h-[46vh] overflow-y-auto border-t border-line bg-white/95 px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-10px_34px_rgba(31,35,40,0.08)] backdrop-blur-xl lg:static lg:mt-4 lg:max-h-none lg:overflow-visible lg:rounded-[20px] lg:border lg:bg-white lg:p-2.5 lg:shadow-card lg:backdrop-blur-none"
              >
                <div className="mx-auto flex w-full max-w-[1440px] items-center gap-2 lg:max-w-none">
                  <Input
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
                    size="large"
                    className="min-w-0 flex-1"
                  />
                  <Button
                    type="submit"
                    appearance="primary"
                    size="large"
                    disabled={pending}
                    className="shrink-0 px-5"
                  >
                    {pending ? (
                      <>
                        <Spinner size="tiny" />
                        <span className="sr-only">Linking</span>
                      </>
                    ) : (
                      "Link"
                    )}
                  </Button>
                </div>
                <div aria-live="polite" className="mx-auto w-full max-w-[1440px] lg:max-w-none">
                  {error ? (
                    <div className="px-1 pb-1 pt-2">
                      <p className="text-[12px] leading-relaxed text-rose">{error}</p>
                      {suggestions.length ? (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-faint">
                            Did you mean
                          </span>
                          {suggestions.map((artist) => (
                            <Button
                              key={artist.id}
                              type="button"
                              appearance="outline"
                              size="small"
                              shape="circular"
                              className="border-line bg-white text-[11px] font-normal text-graphite"
                              onClick={() => {
                                setValue(artist.name);
                                setError(null);
                                setSuggestions([]);
                                inputRef.current?.focus();
                              }}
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

          <aside className="space-y-4 lg:sticky lg:top-[84px] lg:self-start">
            <Card
              appearance="outline"
              className="rounded-[22px] border-line bg-white shadow-card"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Caption1 className="font-mono uppercase tracking-[0.18em] text-faint">
                    Session
                  </Caption1>
                  <Subtitle1 as="p" className="mt-1 font-display text-[21px] leading-tight text-ink">
                    {mode === "practice" ? "Practice pair" : `Daily #${session.number ?? "—"}`}
                  </Subtitle1>
                </div>
                <Badge
                  appearance="tint"
                  color={statusBadge.color}
                  shape="rounded"
                  size="small"
                >
                  {statusBadge.label}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-line-soft bg-mist/70 px-3 py-2.5">
                  <Caption1 className="block font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
                    Moves
                  </Caption1>
                  <p className="mt-0.5 font-display text-[22px] leading-none text-ink">
                    {session.board.moves.length}
                  </p>
                </div>
                <div className="rounded-xl border border-line-soft bg-mist/70 px-3 py-2.5">
                  <Caption1 className="block font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
                    Par
                  </Caption1>
                  <p className="mt-0.5 font-display text-[22px] leading-none text-ink">
                    {session.board.par}
                  </p>
                </div>
                <div className="rounded-xl border border-line-soft bg-mist/70 px-3 py-2.5">
                  <Caption1 className="block font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
                    Hints left
                  </Caption1>
                  <p className="mt-0.5 font-display text-[22px] leading-none text-ink">
                    {hintsLeft}
                  </p>
                </div>
                <div className="rounded-xl border border-line-soft bg-mist/70 px-3 py-2.5">
                  <Caption1 className="block font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
                    {mode === "daily" ? "Streak" : "Difficulty"}
                  </Caption1>
                  <p
                    className={`mt-0.5 leading-none text-ink ${
                      mode === "daily"
                        ? "font-display text-[22px]"
                        : "pt-1 font-mono text-[12px] uppercase tracking-[0.06em]"
                    }`}
                  >
                    {mode === "daily" ? stats?.streak ?? 0 : bucketLabel}
                  </p>
                </div>
              </div>

              {mode === "daily" && stats ? (
                <p className="font-mono text-[9px] uppercase tracking-[0.13em] text-faint">
                  {stats.solved} solved · best {stats.maxStreak}
                </p>
              ) : null}

              {mode === "practice" ? (
                <div>
                  <Caption1 className="mb-1.5 block font-mono text-[9px] uppercase tracking-[0.18em] text-faint">
                    Difficulty
                  </Caption1>
                  <div className="flex flex-wrap gap-1.5">
                    {PRACTICE_BUCKET_IDS.map((id) => {
                      const tone = BUCKET_TONES[id];
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => void chooseBucket(id)}
                          disabled={pending}
                          aria-pressed={bucket === id}
                          className={`rounded-full border px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.12em] transition disabled:opacity-40 ${
                            bucket === id
                              ? tone.active
                              : `border-line bg-white text-slate ${tone.hover}`
                          }`}
                        >
                          {PRACTICE_BUCKET_LABELS[id]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <Divider appearance="subtle" />

              {finished ? (
                <div className="flex flex-col gap-2">
                  <Button
                    appearance="primary"
                    icon={<CheckmarkCircle20Filled />}
                    onClick={() => void openResult()}
                    disabled={pending}
                  >
                    View result
                  </Button>
                  <Button
                    appearance="secondary"
                    onClick={() => void startPractice()}
                    disabled={pending}
                  >
                    New pair
                  </Button>
                </div>
              ) : confirmGiveUp ? (
                <div className="flex flex-col gap-2">
                  <p className="text-[12px] leading-relaxed text-slate">
                    Reveal the shortest route? This ends the board.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      appearance="primary"
                      onClick={() => void giveUp()}
                      disabled={pending}
                    >
                      {pending ? (
                        <>
                          <Spinner size="tiny" />
                          <span className="sr-only">Revealing route</span>
                        </>
                      ) : (
                        "Show route"
                      )}
                    </Button>
                    <Button
                      appearance="subtle"
                      onClick={() => setConfirmGiveUp(false)}
                      disabled={pending}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    appearance="secondary"
                    icon={<Lightbulb20Regular />}
                    onClick={() => void takeHint()}
                    disabled={hintsLeft === 0 || pending}
                  >
                    Hint · {hintsLeft}
                  </Button>
                  <Button
                    appearance="subtle"
                    icon={<ArrowUndo20Regular />}
                    className="text-slate"
                    onClick={() => setConfirmGiveUp(true)}
                    disabled={pending}
                  >
                    Give up
                  </Button>
                </div>
              )}
            </Card>

            {!finished && hints.length ? (
              <Card
                appearance="outline"
                className="gap-2 rounded-[22px] border-amber/20 bg-[#fffaf0] shadow-soft"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-amber">
                    <Lightbulb20Regular />
                    <Subtitle2>Hints</Subtitle2>
                  </div>
                  <Badge appearance="tint" color="warning" shape="rounded" size="small">
                    {hints.length}
                  </Badge>
                </div>
                {hints.map((hint) => (
                  <button
                    key={hint.id}
                    type="button"
                    onClick={() => {
                      setValue(hint.name);
                      setError(null);
                      setSuggestions([]);
                      inputRef.current?.focus();
                    }}
                    className="rounded-xl border border-amber/15 bg-white/70 px-3 py-2 text-left text-[12px] leading-relaxed text-graphite transition hover:border-amber/40 hover:bg-white"
                  >
                    Try <span className="font-semibold text-ink">{hint.name}</span> — it sits
                    on a real path toward {session.board.target.name}.
                  </button>
                ))}
              </Card>
            ) : null}

            <Card
              appearance="outline"
              className="rounded-[22px] border-line bg-white shadow-card"
            >
              <div className="flex items-start justify-between gap-2">
                <Caption1 className="font-mono uppercase tracking-[0.18em] text-lavender-deep">
                  Inspector
                </Caption1>
                {inspection ? (
                  <Badge
                    appearance="tint"
                    color={
                      inspection.role === "start"
                        ? "brand"
                        : inspection.role === "target"
                          ? "success"
                          : "subtle"
                    }
                    shape="rounded"
                    size="small"
                  >
                    {roleLabel(inspection)}
                  </Badge>
                ) : null}
              </div>

              {inspection ? (
                <div className="space-y-3">
                  <div>
                    <Subtitle1 as="p" className="font-display text-[22px] leading-tight text-ink">
                      {inspection.artist.name}
                    </Subtitle1>
                    {inspection.artist.genres.length ||
                    inspection.artist.era ||
                    inspection.artist.origin ? (
                      <Caption1 as="p" className="mt-1 block leading-relaxed text-slate">
                        {inspection.artist.genres.slice(0, 3).join(" / ")}
                        {inspection.artist.era ? ` · ${inspection.artist.era}` : ""}
                        {inspection.artist.origin ? ` · ${inspection.artist.origin}` : ""}
                      </Caption1>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {inspection.artist.genres.slice(0, 3).map((genre) => (
                      <Badge
                        key={genre}
                        appearance="outline"
                        shape="rounded"
                        size="small"
                        className="border-line text-graphite"
                      >
                        {genre}
                      </Badge>
                    ))}
                    {inspection.artist.era ? (
                      <Badge
                        appearance="outline"
                        shape="rounded"
                        size="small"
                        className="border-line text-slate"
                      >
                        {inspection.artist.era}
                      </Badge>
                    ) : null}
                  </div>

                  <Divider appearance="subtle" />

                  <div className="space-y-1.5">
                    {inspection.links.length ? (
                      inspection.links.map((link) => (
                        <div
                          key={link.key}
                          className="flex items-baseline gap-2 rounded-lg bg-mist/60 px-2 py-1.5"
                        >
                          <span className="font-mono text-[10px] text-azure">
                            {link.outgoing ? "→" : "←"}
                          </span>
                          <span className="min-w-0 text-[12px] leading-snug text-graphite">
                            {link.outgoing ? "influenced" : "influenced by"}{" "}
                            <span className="font-semibold text-ink">{link.otherName}</span>
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
                        No links placed yet
                      </p>
                    )}
                  </div>

                  {inspection.note ? (
                    <p className="text-[11px] leading-relaxed text-faint">↳ {inspection.note}</p>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-line bg-mist/50 px-4 py-5 text-center">
                  <p className="text-[13px] font-medium text-graphite">Select a name</p>
                  <Caption1 as="p" className="mt-1 block leading-relaxed text-faint">
                    Hover or tap a card on the board to see its genres, era and documented
                    influence links.
                  </Caption1>
                </div>
              )}
            </Card>
          </aside>
        </div>

        <footer className="mt-7 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 font-mono text-[9px] uppercase tracking-[0.16em] text-faint">
          <span>
            {setup.artistCount.toLocaleString("en-US")} artists · documented & dataset links
          </span>
          <button
            type="button"
            onClick={() => setShowHelp(true)}
            className="transition hover:text-graphite sm:hidden"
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
