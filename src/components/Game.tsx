"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import {
  AppBar,
  Box,
  Button,
  Chip,
  Container,
  Link as MuiLink,
  Paper,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Toolbar,
  Typography,
} from "@mui/material";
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
import ChainGraph from "./ChainGraph";
import HowToPlay from "./HowToPlay";
import Logo from "./Logo";
import WinDialog from "./WinDialog";

const BUCKET_COLORS: Record<PracticeBucket, string> = {
  household: "#34d399",
  niche: "#a3e635",
  deepcut: "#facc15",
  underground: "#fb923c",
  impossible: "#f87171",
};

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
    <Box sx={{ display: "flex", minHeight: "100vh", flexDirection: "column" }}>
      <AppBar position="static">
        <Toolbar
          sx={{
            mx: "auto",
            width: "100%",
            maxWidth: 1200,
            px: { xs: 2, sm: 3 },
            py: 2,
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 2,
            borderBottom: 1,
            borderColor: "divider",
          }}
        >
          <Stack direction="row" spacing={1.5} sx={{ minWidth: 0, alignItems: "center" }}>
            <Logo />
            <Box>
              <Typography
                variant="h1"
                sx={{ fontSize: { xs: "1.5rem", sm: "1.65rem" }, color: "text.primary" }}
              >
                Lineage
              </Typography>
              <Typography
                variant="overline"
                sx={{
                  display: "block",
                  mt: 0.5,
                  color: "text.disabled",
                  fontSize: 9,
                  letterSpacing: "0.28em",
                  whiteSpace: "nowrap",
                }}
              >
                Daily influence chain
              </Typography>
            </Box>
          </Stack>
          <Stack direction="row" spacing={1} sx={{ ml: "auto", alignItems: "center" }}>
            <Button
              variant="text"
              size="small"
              onClick={() => setShowHelp(true)}
              sx={{ display: { xs: "none", sm: "inline-flex" }, color: "text.secondary" }}
            >
              How to play
            </Button>
            <Button component={Link} href="/explore" variant="outlined" size="small">
              Explore
            </Button>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={mode}
              onChange={(_, next) => {
                if (next) void switchMode(next);
              }}
              aria-label="Mode"
            >
              <ToggleButton value="daily">Daily</ToggleButton>
              <ToggleButton value="practice">Practice</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
        </Toolbar>
      </AppBar>

      <Container component="main" maxWidth="lg" sx={{ flex: 1, pb: 12, pt: 3 }}>
        <Stack
          direction="row"
          spacing={2}
          sx={{ mb: 2, alignItems: "flex-end", justifyContent: "space-between" }}
        >
          <Box>
            <Typography variant="overline" sx={{ color: "primary.main", letterSpacing: "0.3em" }}>
              {mode === "practice" ? "Practice pair" : `Daily #${session.number ?? "—"}`}
            </Typography>
            <Typography
              variant="caption"
              sx={{ display: "block", mt: 0.5, color: "text.disabled", letterSpacing: "0.18em" }}
            >
              {mode === "practice" ? "No streak · no wait" : setup.dateLabel}
            </Typography>
          </Box>
          <Box sx={{ textAlign: "right" }}>
            <Typography variant="overline" sx={{ color: "text.secondary", letterSpacing: "0.16em" }}>
              <Box component="span" sx={{ color: "text.primary" }}>
                {session.board.moves.length}
              </Box>{" "}
              {session.board.moves.length === 1 ? "move" : "moves"}
            </Typography>
            <Typography
              variant="overline"
              sx={{ display: "block", mt: 0.5, color: "text.disabled", letterSpacing: "0.16em" }}
            >
              par{" "}
              <Box component="span" sx={{ color: "text.secondary" }}>
                {session.board.par}
              </Box>
            </Typography>
          </Box>
        </Stack>

        {mode === "practice" ? (
          <Stack direction="row" spacing={1.5} sx={{ mb: 1.5, alignItems: "center", flexWrap: "wrap" }}>
            <Typography variant="overline" sx={{ color: "text.disabled", fontSize: 9 }}>
              Difficulty
            </Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={bucket}
              onChange={(_, next) => {
                if (next) void chooseBucket(next);
              }}
              aria-label="Difficulty"
            >
              {PRACTICE_BUCKET_IDS.map((id) => (
                <ToggleButton
                  key={id}
                  value={id}
                  sx={{
                    "&.Mui-selected": {
                      backgroundColor: BUCKET_COLORS[id],
                      color: "#0c0b09",
                      "&:hover": { backgroundColor: BUCKET_COLORS[id] },
                    },
                  }}
                >
                  {PRACTICE_BUCKET_LABELS[id]}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Stack>
        ) : null}

        <Stack
          direction="row"
          spacing={1.5}
          sx={{
            mt: 2.5,
            py: 1.5,
            borderTop: 1,
            borderBottom: 1,
            borderColor: "divider",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Typography variant="overline" sx={{ color: "text.secondary", letterSpacing: "0.18em" }}>
            {finished ? (
              <Box component="span" sx={{ color: solved ? "secondary.main" : "primary.main" }}>
                {solved ? "Chain closed" : "Route revealed"}
              </Box>
            ) : (
              "Link to any name already placed"
            )}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
            {mode === "practice" && !finished ? (
              <Button
                size="small"
                variant="text"
                onClick={() => void startPractice()}
                disabled={pending}
              >
                New pair
              </Button>
            ) : null}
            {!finished ? (
              <>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => void takeHint()}
                  disabled={hintsLeft === 0 || pending}
                >
                  Hint · {hintsLeft} left
                </Button>
                {confirmGiveUp ? (
                  <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                    <Button
                      size="small"
                      variant="outlined"
                      color="error"
                      onClick={() => void giveUp()}
                      disabled={pending}
                    >
                      {pending ? "Loading…" : "Show route"}
                    </Button>
                    <Button size="small" variant="text" onClick={() => setConfirmGiveUp(false)}>
                      Cancel
                    </Button>
                  </Stack>
                ) : (
                  <Button
                    size="small"
                    variant="text"
                    color="error"
                    onClick={() => setConfirmGiveUp(true)}
                    disabled={pending}
                  >
                    Give up
                  </Button>
                )}
              </>
            ) : (
              <>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => void openResult()}
                  disabled={pending}
                >
                  View result
                </Button>
                <Button
                  size="small"
                  variant="text"
                  onClick={() => void startPractice()}
                  disabled={pending}
                >
                  New pair
                </Button>
              </>
            )}
          </Stack>
        </Stack>

        {!finished && hints.length ? (
          <Stack spacing={1} sx={{ mt: 2 }}>
            {hints.map((hint) => (
              <Paper
                key={hint.id}
                role="status"
                sx={{
                  px: 2,
                  py: 1.5,
                  borderColor: "rgba(232,163,61,0.25)",
                  backgroundColor: "rgba(232,163,61,0.06)",
                }}
              >
                <Typography
                  variant="overline"
                  sx={{ color: "primary.main", letterSpacing: "0.2em" }}
                >
                  Hint
                </Typography>{" "}
                <Typography variant="body2" component="span" sx={{ color: "text.secondary" }}>
                  Try{" "}
                  <MuiLink
                    component="button"
                    type="button"
                    onClick={() => {
                      setValue(hint.name);
                      setError(null);
                      setSuggestions([]);
                      inputRef.current?.focus();
                    }}
                    sx={{
                      color: "text.primary",
                      fontWeight: 600,
                      textDecoration: "underline",
                      textDecorationColor: "rgba(232,163,61,0.5)",
                      textUnderlineOffset: 2,
                      "&:hover": { color: "primary.main" },
                    }}
                  >
                    {hint.name}
                  </MuiLink>
                  . It sits on a real path toward {session.board.target.name}.
                </Typography>
              </Paper>
            ))}
          </Stack>
        ) : null}

        <ChainGraph
          start={session.board.start}
          target={session.board.target}
          moves={session.board.moves}
          edges={session.board.edges}
          solved={solved}
          winPath={winPath}
        />

        <Box sx={{ mt: 3 }}>
          {finished ? (
            <Paper
              sx={{
                display: "flex",
                flexDirection: { xs: "column", sm: "row" },
                alignItems: { sm: "center" },
                justifyContent: "space-between",
                gap: 2,
                px: 2,
                py: 1.5,
              }}
            >
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                {solved ? (
                  <>
                    <Box component="span" sx={{ color: "secondary.main", fontWeight: 600 }}>
                      Connected.
                    </Box>{" "}
                    {session.board.moves.length}{" "}
                    {session.board.moves.length === 1 ? "move" : "moves"}
                    {session.board.moves.length <= session.board.par ? " — a perfect line." : "."}
                  </>
                ) : (
                  <>
                    <Box component="span" sx={{ color: "primary.main", fontWeight: 600 }}>
                      Route revealed.
                    </Box>{" "}
                    Try another pair when you are ready.
                  </>
                )}
              </Typography>
              <Stack direction="row" spacing={1} sx={{ width: { xs: "100%", sm: "auto" } }}>
                <Button
                  variant="contained"
                  onClick={() => void openResult()}
                  disabled={pending}
                  sx={{ flex: { xs: 1, sm: "none" } }}
                >
                  Result
                </Button>
                <Button
                  variant="outlined"
                  onClick={() => void startPractice()}
                  disabled={pending}
                  sx={{ flex: { xs: 1, sm: "none" } }}
                >
                  New pair
                </Button>
              </Stack>
            </Paper>
          ) : (
            <Box component="form" onSubmit={onSubmit}>
              <Stack direction="row" spacing={1} sx={{ alignItems: "stretch" }}>
                <TextField
                  inputRef={inputRef}
                  value={value}
                  onChange={(event) => {
                    setValue(event.target.value);
                    if (error) setError(null);
                    if (suggestions.length) setSuggestions([]);
                  }}
                  placeholder="Add an artist…"
                  autoComplete="off"
                  fullWidth
                  size="small"
                  slotProps={{
                    htmlInput: {
                      "aria-label": "Add an artist",
                      autoCapitalize: "off",
                      spellCheck: false,
                      readOnly: pending,
                    },
                  }}
                />
                <Button
                  type="submit"
                  variant="contained"
                  disabled={pending}
                  sx={{ px: 3, whiteSpace: "nowrap" }}
                >
                  {pending ? "Linking…" : "Link"}
                </Button>
              </Stack>
              <Box aria-live="polite">
                {error ? (
                  <Box sx={{ px: 2, pt: 1, pb: 1 }}>
                    <Typography variant="body2" sx={{ color: "error.main" }}>
                      {error}
                    </Typography>
                    {suggestions.length ? (
                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{ mt: 1, flexWrap: "wrap", alignItems: "center" }}
                      >
                        <Typography
                          variant="overline"
                          sx={{ color: "text.disabled", letterSpacing: "0.16em" }}
                        >
                          Did you mean
                        </Typography>
                        {suggestions.map((artist) => (
                          <Chip
                            key={artist.id}
                            label={artist.name}
                            variant="outlined"
                            onClick={() => {
                              setValue(artist.name);
                              setError(null);
                              setSuggestions([]);
                              inputRef.current?.focus();
                            }}
                            sx={{
                              textTransform: "none",
                              fontFamily: "inherit",
                              letterSpacing: 0,
                              fontSize: "0.75rem",
                            }}
                          />
                        ))}
                      </Stack>
                    ) : null}
                  </Box>
                ) : null}
              </Box>
            </Box>
          )}
        </Box>

        <Stack
          component="footer"
          direction="row"
          spacing={1}
          sx={{
            mt: 4,
            pt: 2,
            borderTop: 1,
            borderColor: "divider",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Typography variant="overline" sx={{ color: "text.disabled", letterSpacing: "0.18em" }}>
            {setup.artistCount.toLocaleString("en-US")} artists · documented &amp; dataset links
          </Typography>
          <Button
            size="small"
            variant="text"
            onClick={() => setShowHelp(true)}
            sx={{ display: { sm: "none" } }}
          >
            How to play
          </Button>
          <Typography
            variant="overline"
            sx={{
              display: { xs: "none", sm: "block" },
              color: "text.disabled",
              letterSpacing: "0.18em",
            }}
          >
            Connect, do not collect
          </Typography>
        </Stack>
      </Container>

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
    </Box>
  );
}
