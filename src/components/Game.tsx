"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  ARTISTS,
  findPathOnBoard,
  getArtist,
  getArtistName,
  hintForBoard,
  linksToBoard,
  practicePuzzle,
  resolveArtist,
  shortestPath,
  suggestArtists,
  type Artist,
  type Link,
} from "@/lib/graph";
import {
  loadDaily,
  loadStats,
  recordSolve,
  saveDaily,
  saveStats,
  type Stats,
} from "@/lib/storage";
import HowToPlay from "./HowToPlay";
import WinDialog from "./WinDialog";

type Move = { id: string; links: Link[] };

type Session = {
  number: number | null;
  start: Artist;
  target: Artist;
  par: number;
  moves: Move[];
  hints: number;
  solved: boolean;
  gaveUp: boolean;
};

export type DailyProps = {
  number: number;
  startId: string;
  targetId: string;
  par: number;
  dateLabel: string;
};

const MAX_HINTS = 3;

function makeSession(
  start: Artist,
  target: Artist,
  par: number,
  number: number | null,
): Session {
  return { number, start, target, par, moves: [], hints: 0, solved: false, gaveUp: false };
}

function reconstructMoves(ids: string[], startId: string, targetId: string): Move[] {
  const board = [startId, targetId];
  const moves: Move[] = [];
  for (const id of ids) {
    if (!getArtist(id) || board.includes(id)) continue;
    const links = linksToBoard(id, board);
    if (!links.length) continue;
    moves.push({ id, links });
    board.push(id);
  }
  return moves;
}

export default function Game(props: DailyProps) {
  const initial = useMemo(() => {
    const start = getArtist(props.startId);
    const target = getArtist(props.targetId);
    if (!start || !target) throw new Error("Puzzle references an unknown artist");
    return makeSession(start, target, props.par, props.number);
  }, [props.startId, props.targetId, props.par, props.number]);

  const [mode, setMode] = useState<"daily" | "practice">("daily");
  const [daily, setDaily] = useState<Session>(initial);
  const [practice, setPractice] = useState<Session | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Artist[]>([]);
  const [hint, setHint] = useState<Artist | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [confirmGiveUp, setConfirmGiveUp] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const session = mode === "practice" ? practice ?? daily : daily;
  const finished = session.solved || session.gaveUp;

  const board = useMemo(
    () => [session.start.id, ...session.moves.map((move) => move.id), session.target.id],
    [session],
  );

  const winPath = useMemo(
    () => findPathOnBoard(board, session.start.id, session.target.id),
    [board, session.start.id, session.target.id],
  );

  const solutionPath = useMemo(
    () => shortestPath(session.start.id, session.target.id) ?? [],
    [session.start.id, session.target.id],
  );

  const shareText = useMemo(() => {
    const moves = session.moves.length;
    const head =
      mode === "practice"
        ? `LINEAGE · practice — ${moves} ${moves === 1 ? "move" : "moves"}`
        : `LINEAGE #${session.number ?? "—"} — ${moves} ${moves === 1 ? "move" : "moves"}`;
    let grid = "⬜".repeat(Math.max(1, moves));
    if (session.solved && winPath) {
      grid = session.moves
        .map((move) => (winPath.includes(move.id) ? "🟩" : "🟨"))
        .join("");
    } else if (session.gaveUp) {
      grid = "🟥".repeat(Math.max(1, moves));
    }
    const hintPart = session.hints ? ` · ${"💡".repeat(session.hints)}` : "";
    return `${head}${hintPart}\n${grid}`;
  }, [mode, session, winPath]);

  // Restore the day's saved board and stats.
  useEffect(() => {
    const saved = loadDaily(props.number);
    const savedStats = loadStats();
    setStats(savedStats);
    if (saved) {
      const moves = reconstructMoves(saved.ids, props.startId, props.targetId);
      const restoredBoard = [props.startId, ...moves.map((m) => m.id), props.targetId];
      const solved =
        saved.solved && !!findPathOnBoard(restoredBoard, props.startId, props.targetId);
      setDaily((prev) => ({
        ...prev,
        moves,
        hints: Math.min(saved.hints, MAX_HINTS),
        solved,
        gaveUp: saved.gaveUp && !solved,
      }));
    }
    setHydrated(true);
  }, [props.number, props.startId, props.targetId]);

  // Persist the daily board.
  useEffect(() => {
    if (!hydrated) return;
    saveDaily(props.number, {
      ids: daily.moves.map((move) => move.id),
      hints: daily.hints,
      solved: daily.solved,
      gaveUp: daily.gaveUp,
    });
  }, [daily, hydrated, props.number]);

  // Record the first solve of the day exactly once.
  useEffect(() => {
    if (!hydrated || !stats || !daily.solved) return;
    const next = recordSolve(stats, props.number, daily.moves.length);
    if (next !== stats) {
      setStats(next);
      saveStats(next);
    }
  }, [daily.solved, daily.moves.length, hydrated, stats, props.number]);

  const updateSession = (updater: (current: Session) => Session) => {
    if (mode === "daily") setDaily(updater);
    else setPractice((current) => (current ? updater(current) : current));
  };

  const resetInput = () => {
    setValue("");
    setError(null);
    setSuggestions([]);
    setHint(null);
    setConfirmGiveUp(false);
  };

  const startPractice = () => {
    const exclude = { start: session.start.id, target: session.target.id };
    const next = practicePuzzle(exclude);
    setPractice(makeSession(next.start, next.target, next.par, null));
    setMode("practice");
    setShowResult(false);
    resetInput();
    window.setTimeout(() => inputRef.current?.focus(), 50);
  };

  const switchMode = (next: "daily" | "practice") => {
    if (next === mode) return;
    if (next === "practice" && !practice) {
      const pair = practicePuzzle({ start: daily.start.id, target: daily.target.id });
      setPractice(makeSession(pair.start, pair.target, pair.par, null));
    }
    setMode(next);
    setShowResult(false);
    resetInput();
  };

  const message = (text: string, nextSuggestions: Artist[] = []) => {
    setError(text);
    setSuggestions(nextSuggestions);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (finished) return;
    const raw = value.trim();
    if (!raw) {
      message("Type an artist first.");
      return;
    }
    const artist = resolveArtist(raw);
    if (!artist) {
      message("We don't know that artist yet.", suggestArtists(raw));
      return;
    }
    if (board.includes(artist.id)) {
      message(`${artist.name} is already on the board.`);
      return;
    }
    const links = linksToBoard(artist.id, board);
    if (!links.length) {
      message(
        `${artist.name} has no influence link to anyone on the board yet. Try someone who shaped — or was shaped by — a name already placed.`,
      );
      return;
    }

    const nextMoves = [...session.moves, { id: artist.id, links }];
    const nextBoard = [...board, artist.id];
    const nowSolved = !!findPathOnBoard(nextBoard, session.start.id, session.target.id);

    updateSession((current) => ({
      ...current,
      moves: nextMoves,
      solved: nowSolved,
      gaveUp: false,
    }));

    setValue("");
    setError(null);
    setSuggestions([]);
    setHint(null);
    setConfirmGiveUp(false);
    if (nowSolved) setShowResult(true);
    inputRef.current?.focus();
  };

  const takeHint = () => {
    if (finished || session.hints >= MAX_HINTS) return;
    const suggestion = hintForBoard(board, session.target.id);
    if (!suggestion) return;
    setHint(suggestion);
    setConfirmGiveUp(false);
    updateSession((current) => ({ ...current, hints: current.hints + 1 }));
  };

  const giveUp = () => {
    updateSession((current) => ({ ...current, gaveUp: true, solved: false }));
    setConfirmGiveUp(false);
    setHint(null);
    setShowResult(true);
  };

  const openResult = () => setShowResult(true);

  const displayPath = session.solved ? winPath ?? [] : solutionPath;
  const hintsLeft = Math.max(0, MAX_HINTS - session.hints);
  const onPath = new Set(winPath ?? []);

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
                onClick={() => switchMode("daily")}
                className={`rounded-full px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] transition ${
                  mode === "daily" ? "bg-bone text-ink" : "text-parchment/60 hover:text-bone"
                }`}
              >
                Daily
              </button>
              <button
                type="button"
                onClick={() => switchMode("practice")}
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

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 pb-28 pt-7 sm:px-6">
        <div className="mb-5 flex items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-ember">
              {mode === "practice" ? "Practice pair" : `Daily #${session.number ?? "—"}`}
            </p>
            <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.18em] text-parchment/40">
              {mode === "practice" ? "No streak · no wait" : props.dateLabel}
            </p>
          </div>
          <div className="text-right font-mono text-[10px] uppercase tracking-[0.16em] text-parchment/50">
            <p>
              <span className="text-bone">{session.moves.length}</span>{" "}
              {session.moves.length === 1 ? "move" : "moves"}
            </p>
            <p className="mt-1">
              par <span className="text-bone/80">{session.par}</span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-stretch">
          <Endpoint artist={session.start} label="Start" />
          <div className="flex items-center justify-center py-1 sm:py-0">
            <div className="flex items-center gap-2 sm:flex-col">
              <span className="hidden h-8 w-px bg-bone/15 sm:block" />
              <span className="flex h-8 w-8 items-center justify-center rounded-full border border-ember/40 bg-ember/10 font-mono text-sm text-ember">
                ⇄
              </span>
              <span className="hidden h-8 w-px bg-bone/15 sm:block" />
            </div>
          </div>
          <Endpoint artist={session.target} label="Target" />
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-y border-bone/10 py-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-parchment/50">
            {finished ? (
              <span className={session.solved ? "text-acid" : "text-ember"}>
                {session.solved ? "Chain closed" : "Route revealed"}
              </span>
            ) : (
              "Every name must touch the board"
            )}
          </p>
          <div className="flex items-center gap-2">
            {mode === "practice" && !finished ? (
              <button
                type="button"
                onClick={startPractice}
                className="rounded-full px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-parchment/35 transition hover:text-bone"
              >
                New pair
              </button>
            ) : null}
            {!finished ? (
              <>
                <button
                  type="button"
                  onClick={takeHint}
                  disabled={hintsLeft === 0}
                  className="rounded-full border border-bone/15 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-parchment/70 transition hover:border-ember/50 hover:text-ember disabled:cursor-not-allowed disabled:opacity-35"
                >
                  Hint · {hintsLeft} left
                </button>
                {confirmGiveUp ? (
                  <span className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={giveUp}
                      className="rounded-full border border-rust/50 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-rust transition hover:bg-rust/10"
                    >
                      Show route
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
                    className="rounded-full px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-parchment/35 transition hover:text-rust"
                  >
                    Give up
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={openResult}
                  className="rounded-full border border-bone/20 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-bone transition hover:bg-ash"
                >
                  View result
                </button>
                <button
                  type="button"
                  onClick={startPractice}
                  className="rounded-full px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-parchment/50 transition hover:text-bone"
                >
                  New pair
                </button>
              </>
            )}
          </div>
        </div>

        {hint ? (
          <div
            role="status"
            className="animate-rise mt-4 rounded-xl border border-ember/25 bg-ember/[0.06] px-4 py-3 text-sm text-parchment/80"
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
            . It sits on a real path toward {session.target.name}.
          </div>
        ) : null}

        <section className="mt-6" aria-label="Your chain">
          {session.moves.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-bone/15 px-5 py-10 text-center">
              <p className="font-display text-2xl text-bone/80">The board is empty.</p>
              <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-parchment/50">
                Add an artist with a documented influence link to{" "}
                <span className="text-parchment/80">{session.start.name}</span> or{" "}
                <span className="text-parchment/80">{session.target.name}</span>. Then keep
                building until the two ends meet.
              </p>
            </div>
          ) : (
            <ol className="relative ml-2 space-y-3 border-l border-dashed border-bone/20 pl-5 sm:ml-3">
              {session.moves.map((move, index) => (
                <MoveCard
                  key={move.id}
                  move={move}
                  index={index}
                  highlight={session.solved && onPath.has(move.id)}
                />
              ))}
            </ol>
          )}
        </section>

        <div className="sticky bottom-3 z-30 mt-6">
          {finished ? (
            <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-bone/15 bg-coal/95 px-4 py-3 shadow-card backdrop-blur sm:flex-row">
              <p className="text-sm text-parchment/70">
                {session.solved ? (
                  <>
                    <span className="font-semibold text-acid">Connected.</span>{" "}
                    {session.moves.length} {session.moves.length === 1 ? "move" : "moves"}
                    {session.moves.length <= session.par ? " — a perfect line." : "."}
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
                  onClick={openResult}
                  className="flex-1 rounded-xl bg-bone px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-parchment sm:flex-none"
                >
                  Result
                </button>
                <button
                  type="button"
                  onClick={startPractice}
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
                  className="min-w-0 flex-1 rounded-xl bg-transparent px-3 py-3 text-base text-bone outline-none ring-0"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-bone px-5 py-3 text-sm font-semibold text-ink transition hover:bg-parchment"
                >
                  Link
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

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-bone/10 pt-4 font-mono text-[9px] uppercase tracking-[0.18em] text-parchment/30">
          <span>{ARTISTS.length} artists · curated influence graph</span>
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
        solved={session.solved}
        gaveUp={session.gaveUp}
        practice={mode === "practice"}
        number={session.number}
        moves={session.moves.length}
        par={session.par}
        hints={session.hints}
        path={displayPath}
        stats={stats}
        shareText={shareText}
        onPractice={startPractice}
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

function Endpoint({ artist, label }: { artist: Artist; label: string }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-bone/15 bg-coal/80 px-5 py-4 shadow-card">
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-ember/40 to-transparent" />
      <p className="font-mono text-[9px] uppercase tracking-[0.3em] text-parchment/40">{label}</p>
      <h2 className="mt-1.5 font-display text-2xl leading-tight text-bone sm:text-[28px]">
        {artist.name}
      </h2>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[9px] uppercase tracking-[0.12em] text-parchment/45">
        <span>{artist.genres.join(" / ")}</span>
        <span className="text-bone/20">·</span>
        <span>{artist.era}</span>
        <span className="text-bone/20">·</span>
        <span>{artist.origin}</span>
      </div>
    </div>
  );
}

function MoveCard({
  move,
  index,
  highlight,
}: {
  move: Move;
  index: number;
  highlight: boolean;
}) {
  const artist = getArtist(move.id);
  if (!artist) return null;
  const note = move.links.find((link) => link.note)?.note;

  return (
    <li className="animate-rise relative">
      <span
        className={`absolute -left-[26px] top-5 h-2 w-2 rounded-full ring-4 ring-ink ${
          highlight ? "bg-acid" : "bg-bone/30"
        }`}
      />
      <div
        className={`rounded-xl border px-4 py-3 transition ${
          highlight
            ? "animate-glow border-acid/35 bg-acid/[0.04]"
            : "border-bone/12 bg-ash/60"
        }`}
      >
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-[10px] text-parchment/35">
            {String(index + 1).padStart(2, "0")}
          </span>
          <h3 className="font-display text-xl leading-none text-bone">{artist.name}</h3>
          <span className="ml-auto font-mono text-[9px] uppercase tracking-[0.12em] text-parchment/35">
            {artist.era}
          </span>
        </div>
        <p className="mt-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-parchment/40">
          {artist.genres.join(" / ")} · {artist.origin}
        </p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {move.links.map((link) => (
            <span
              key={link.artistId}
              className="inline-flex items-center gap-1.5 rounded-full border border-bone/10 bg-ink/40 px-2.5 py-1 text-[11px] text-parchment/70"
            >
              <span className="font-mono text-[10px] text-ember/90">
                {link.relation === "influenced" ? "→" : "←"}
              </span>
              {link.relation === "influenced" ? "influenced" : "influenced by"}{" "}
              <span className="text-bone/90">{getArtistName(link.artistId)}</span>
            </span>
          ))}
        </div>
        {note ? (
          <p className="mt-2 text-[11px] leading-relaxed text-parchment/40">↳ {note}</p>
        ) : null}
      </div>
    </li>
  );
}
