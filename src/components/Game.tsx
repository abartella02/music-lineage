"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import NextLink from "next/link";
import {
  Box,
  Button,
  Flex,
  Heading,
  HStack,
  Input,
  Link as ChakraLink,
  Spacer,
  Stack,
  Text,
  Wrap,
  chakra,
} from "@chakra-ui/react";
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

const headerAction = {
  display: "inline-flex",
  alignItems: "center",
  px: 3,
  py: 1.5,
  border: "1px solid",
  borderColor: "ink.900/25",
  borderRadius: "full",
  bg: "transparent",
  color: "ink.700",
  fontFamily: "mono",
  fontSize: "9px",
  fontWeight: "500",
  textTransform: "uppercase",
  letterSpacing: "0.16em",
  transition: "all 0.18s ease",
  _hover: { borderColor: "ink.900", bg: "ink.900", color: "paper.50" },
} as const;

const railKicker = {
  fontFamily: "mono",
  fontSize: "9px",
  fontWeight: "500",
  letterSpacing: "0.22em",
  textTransform: "uppercase",
  color: "ink.500",
} as const;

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
    <Box minH="100vh" bg="transparent" color="ink.900">
      <Box
        as="header"
        position="sticky"
        top={0}
        zIndex={20}
        borderBottom="1px solid"
        borderColor="ink.900/20"
        bg="rgba(250, 246, 236, 0.88)"
        backdropFilter="blur(8px)"
      >
        <Flex
          mx="auto"
          w="full"
          maxW="1280px"
          px={{ base: 4, md: 8 }}
          py={{ base: 3, md: 4 }}
          align="center"
          gap={{ base: 3, md: 5 }}
          wrap="wrap"
        >
          <Flex minW={0} align="center" gap={3}>
            <Logo />
            <Box>
              <Heading
                as="h1"
                fontFamily="heading"
                fontWeight="normal"
                fontSize={{ base: "2xl", md: "3xl" }}
                lineHeight="0.9"
                letterSpacing="-0.02em"
                color="ink.900"
              >
                Lineage
              </Heading>
              <Text
                mt={1.5}
                fontFamily="mono"
                fontSize={{ base: "8px", sm: "9px" }}
                letterSpacing={{ base: "0.2em", sm: "0.3em" }}
                textTransform="uppercase"
                color="ink.500"
                whiteSpace="nowrap"
              >
                The daily influence chain
              </Text>
            </Box>
          </Flex>
          <Spacer />
          <HStack gap={2}>
            <ChakraLink asChild {...headerAction}>
              <NextLink href="/explore">Explore the tree</NextLink>
            </ChakraLink>
            <Button {...headerAction} onClick={() => setShowHelp(true)} display={{ base: "none", sm: "inline-flex" }}>
              How to play
            </Button>
          </HStack>
        </Flex>
      </Box>

      <Box
        as="main"
        mx="auto"
        w="full"
        maxW="1280px"
        px={{ base: 4, md: 8 }}
        pb={20}
        pt={{ base: 5, md: 7 }}
      >
        <Box
          display="grid"
          gridTemplateColumns={{ base: "minmax(0, 1fr)", lg: "248px minmax(0, 1fr) 280px" }}
          gap={{ base: 6, lg: 8 }}
          alignItems="start"
        >
          {/* ---------------------------------------------------------------- */}
          {/* Left rail                                                       */}
          {/* ---------------------------------------------------------------- */}
          <Box as="aside" display="flex" flexDirection="column" gap={5}>
            <Box borderTop="3px double" borderBottom="1px solid" borderColor="ink.900/35" py={4}>
              <Text textStyle="eyebrow" color="rust.600">
                {mode === "practice" ? "Practice pair" : `Daily No. ${session.number ?? "—"}`}
              </Text>
              <Text mt={1} textStyle="stat" color="ink.500">
                {mode === "practice" ? "Random pair · no streak" : setup.dateLabel}
              </Text>

              <Flex mt={4} borderTop="1px solid" borderColor="ink.900/15" pt={3}>
                <Box flex={1} borderRight="1px solid" borderColor="ink.900/15">
                  <Text textStyle="label" color="ink.500">
                    Moves
                  </Text>
                  <Text fontFamily="heading" fontSize="3xl" lineHeight="1" mt={1}>
                    {session.board.moves.length}
                  </Text>
                </Box>
                <Box pl={4}>
                  <Text textStyle="label" color="ink.500">
                    Par
                  </Text>
                  <Text fontFamily="heading" fontSize="3xl" lineHeight="1" mt={1} color="ink.600">
                    {session.board.par}
                  </Text>
                </Box>
              </Flex>
            </Box>

            <Box>
              <Text {...railKicker} mb={2}>
                Mode
              </Text>
              <Flex border="1px solid" borderColor="ink.900/30" p="2px" gap="2px">
                <Button
                  flex={1}
                  size="xs"
                  variant="ghost"
                  borderRadius={0}
                  fontFamily="mono"
                  fontSize="9px"
                  letterSpacing="0.16em"
                  textTransform="uppercase"
                  aria-pressed={mode === "daily"}
                  onClick={() => void switchMode("daily")}
                  bg={mode === "daily" ? "ink.900" : "transparent"}
                  color={mode === "daily" ? "paper.50" : "ink.600"}
                  _hover={{ bg: mode === "daily" ? "ink.900" : "ink.900/8", color: mode === "daily" ? "paper.50" : "ink.900" }}
                >
                  Daily
                </Button>
                <Button
                  flex={1}
                  size="xs"
                  variant="ghost"
                  borderRadius={0}
                  fontFamily="mono"
                  fontSize="9px"
                  letterSpacing="0.16em"
                  textTransform="uppercase"
                  aria-pressed={mode === "practice"}
                  onClick={() => void switchMode("practice")}
                  bg={mode === "practice" ? "ink.900" : "transparent"}
                  color={mode === "practice" ? "paper.50" : "ink.600"}
                  _hover={{ bg: mode === "practice" ? "ink.900" : "ink.900/8", color: mode === "practice" ? "paper.50" : "ink.900" }}
                >
                  Practice
                </Button>
              </Flex>
            </Box>

            {mode === "practice" ? (
              <Box>
                <Text {...railKicker} mb={2}>
                  Difficulty
                </Text>
                <Wrap gap={1.5}>
                  {PRACTICE_BUCKET_IDS.map((id) => {
                    const tone = BUCKET_TONES[id];
                    const active = bucket === id;
                    return (
                      <Button
                        key={id}
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void chooseBucket(id)}
                        disabled={pending}
                        aria-pressed={active}
                        borderRadius="full"
                        px={2.5}
                        fontFamily="mono"
                        fontSize="8px"
                        fontWeight="500"
                        letterSpacing="0.13em"
                        textTransform="uppercase"
                        borderColor={active ? tone.border : "ink.900/15"}
                        bg={active ? tone.bg : "transparent"}
                        color={active ? tone.ink : "ink.500"}
                        _hover={{ borderColor: tone.border, color: tone.ink, bg: tone.bg }}
                      >
                        {PRACTICE_BUCKET_LABELS[id]}
                      </Button>
                    );
                  })}
                </Wrap>
                {!finished ? (
                  <Button
                    mt={3}
                    size="xs"
                    variant="ghost"
                    px={0}
                    fontFamily="mono"
                    fontSize="9px"
                    letterSpacing="0.16em"
                    textTransform="uppercase"
                    color="ink.500"
                    _hover={{ color: "rust.600", bg: "transparent" }}
                    onClick={() => void startPractice()}
                    disabled={pending}
                  >
                    New pair ↻
                  </Button>
                ) : null}
              </Box>
            ) : null}

            <Box borderTop="1px solid" borderColor="ink.900/15" pt={4}>
              <Text {...railKicker} mb={2}>
                This sitting
              </Text>
              {stats ? (
                <Stack gap={1.5}>
                  <Flex justify="space-between" gap={3}>
                    <Text textStyle="label" color="ink.500">
                      Streak
                    </Text>
                    <Text textStyle="stat" color="ink.900">
                      {stats.streak}
                    </Text>
                  </Flex>
                  <Flex justify="space-between" gap={3}>
                    <Text textStyle="label" color="ink.500">
                      Solved
                    </Text>
                    <Text textStyle="stat" color="ink.900">
                      {stats.solved}
                    </Text>
                  </Flex>
                  <Flex justify="space-between" gap={3}>
                    <Text textStyle="label" color="ink.500">
                      Best
                    </Text>
                    <Text textStyle="stat" color="ink.900">
                      {stats.maxStreak}
                    </Text>
                  </Flex>
                </Stack>
              ) : (
                <Text textStyle="label" color="ink.400">
                  No streak yet
                </Text>
              )}
            </Box>

            <Button
              alignSelf="flex-start"
              px={4}
              variant="outline"
              borderColor="ink.900/35"
              bg="paper.50"
              boxShadow="0 1px 0 rgba(255, 255, 255, 0.7) inset"
              borderRadius="full"
              fontFamily="mono"
              fontSize="9px"
              letterSpacing="0.16em"
              textTransform="uppercase"
              color="ink.800"
              _hover={{ borderColor: "ink.900", bg: "ink.900", color: "paper.50" }}
              onClick={() => setShowHelp(true)}
            >
              How to play
            </Button>
          </Box>

          {/* ---------------------------------------------------------------- */}
          {/* Centre: the broadsheet board                                     */}
          {/* ---------------------------------------------------------------- */}
          <Box as="section" minW={0} aria-label="Puzzle board">
            <Box
              bg="paper.50"
              border="1px solid"
              borderColor="ink.900/25"
              borderRadius="2px"
              boxShadow="card"
              overflow="hidden"
            >
              <Box
                px={{ base: 4, md: 6 }}
                pt={5}
                pb={4}
                borderBottom="3px double"
                borderColor="ink.900/40"
                bg="linear-gradient(180deg, rgba(253, 250, 243, 0.9), rgba(250, 246, 236, 0.65))"
              >
                <Flex justify="space-between" align="baseline" gap={3} wrap="wrap">
                  <Text textStyle="eyebrow" color="rust.600">
                    The influence chain
                  </Text>
                  <Text textStyle="label" color="ink.500">
                    {mode === "practice" ? "Practice pair" : setup.dateLabel}
                  </Text>
                </Flex>
                <Heading
                  as="h2"
                  mt={3}
                  textAlign="center"
                  fontFamily="heading"
                  fontWeight="normal"
                  fontSize={{ base: "2xl", sm: "3xl", md: "4xl" }}
                  lineHeight="1.05"
                  letterSpacing="-0.025em"
                >
                  <Box as="span">{session.board.start.name}</Box>
                  <Box
                    as="span"
                    mx={2}
                    color="rust.500"
                    fontFamily="mono"
                    fontSize="0.5em"
                    verticalAlign="middle"
                  >
                    →
                  </Box>
                  <Box as="span">{session.board.target.name}</Box>
                </Heading>
                <Text mt={2} textAlign="center" textStyle="label" color="ink.500">
                  {session.board.moves.length} {session.board.moves.length === 1 ? "move" : "moves"} · par{" "}
                  {session.board.par} · {mode === "practice" ? "no streak" : "one puzzle a day"}
                </Text>
              </Box>

              <Box px={{ base: 3, md: 5 }} py={{ base: 3, md: 4 }}>
                <ChainGraph
                  start={session.board.start}
                  target={session.board.target}
                  moves={session.board.moves}
                  edges={session.board.edges}
                  solved={solved}
                  winPath={winPath}
                />

                <Flex
                  mt={3}
                  pt={3}
                  borderTop="1px solid"
                  borderColor="ink.900/15"
                  justify="space-between"
                  align="center"
                  gap={2}
                  wrap="wrap"
                >
                  <Text
                    textStyle="label"
                    color={finished ? (solved ? "moss.600" : "rust.600") : "ink.500"}
                  >
                    {finished
                      ? solved
                        ? "Chain closed"
                        : "Route revealed"
                      : "Link to any name already placed"}
                  </Text>
                  <Text textStyle="label" color="ink.400">
                    Drag a bubble to rearrange
                  </Text>
                </Flex>
              </Box>
            </Box>

            <Box mt={4}>
              {finished ? (
                <Flex
                  flexDir={{ base: "column", sm: "row" }}
                  align={{ base: "stretch", sm: "center" }}
                  justify="space-between"
                  gap={3}
                  bg="paper.50"
                  border="1px solid"
                  borderColor="ink.900/20"
                  boxShadow="rail"
                  px={4}
                  py={3.5}
                >
                  <Box>
                    <Text fontFamily="heading" fontSize="xl" lineHeight="1.15">
                      {solved ? "Connected." : "The route, revealed."}
                    </Text>
                    <Text mt={1} textStyle="label" color="ink.500">
                      {solved
                        ? `${session.board.moves.length} ${
                            session.board.moves.length === 1 ? "move" : "moves"
                          }${session.board.moves.length <= session.board.par ? " — a perfect line." : "."}`
                        : "Try another pair when you are ready."}
                    </Text>
                  </Box>
                  <HStack gap={2}>
                    <Button
                      onClick={() => void openResult()}
                      disabled={pending}
                      size="sm"
                      borderRadius="full"
                      bg="ink.900"
                      color="paper.50"
                      fontFamily="mono"
                      fontSize="9px"
                      letterSpacing="0.16em"
                      textTransform="uppercase"
                      _hover={{ bg: "rust.600" }}
                    >
                      Result
                    </Button>
                    <Button
                      onClick={() => void startPractice()}
                      disabled={pending}
                      size="sm"
                      variant="outline"
                      borderColor="ink.900/25"
                      borderRadius="full"
                      fontFamily="mono"
                      fontSize="9px"
                      letterSpacing="0.16em"
                      textTransform="uppercase"
                      color="ink.700"
                      _hover={{ borderColor: "ink.900", bg: "ink.900/6" }}
                    >
                      New pair
                    </Button>
                  </HStack>
                </Flex>
              ) : (
                <chakra.form
                  onSubmit={onSubmit}
                  bg="paper.50"
                  border="1px solid"
                  borderColor="ink.900/25"
                  boxShadow="card"
                  p={2}
                >
                  <Flex align="stretch" gap={2}>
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
                      border="none"
                      bg="transparent"
                      px={3}
                      py={3}
                      fontFamily="body"
                      fontSize="md"
                      color="ink.900"
                      _placeholder={{ color: "ink.400" }}
                      _focus={{ outline: "none", boxShadow: "none" }}
                      _focusVisible={{ outline: "none", boxShadow: "none" }}
                    />
                    <Button
                      type="submit"
                      disabled={pending}
                      px={5}
                      py={3}
                      borderRadius="full"
                      bg="ink.900"
                      color="paper.50"
                      fontFamily="mono"
                      fontSize="9px"
                      letterSpacing="0.16em"
                      textTransform="uppercase"
                      _hover={{ bg: "rust.600" }}
                    >
                      {pending ? "Linking…" : "Link"}
                    </Button>
                  </Flex>
                  <Box aria-live="polite">
                    {error ? (
                      <Box px={3} pb={2} pt={1}>
                        <Text fontSize="12px" lineHeight="1.6" color="rust.600">
                          {error}
                        </Text>
                        {suggestions.length ? (
                          <Wrap mt={2} gap={2} align="center">
                            <Text textStyle="label" color="ink.500">
                              Did you mean
                            </Text>
                            {suggestions.map((artist) => (
                              <Button
                                key={artist.id}
                                type="button"
                                size="xs"
                                variant="outline"
                                borderRadius="full"
                                borderColor="ink.900/20"
                                fontFamily="mono"
                                fontSize="9px"
                                px={2.5}
                                color="ink.700"
                                _hover={{ borderColor: "rust.500", color: "rust.600", bg: "rust.50" }}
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
                          </Wrap>
                        ) : null}
                      </Box>
                    ) : null}
                  </Box>
                </chakra.form>
              )}
            </Box>
          </Box>

          {/* ---------------------------------------------------------------- */}
          {/* Right rail                                                      */}
          {/* ---------------------------------------------------------------- */}
          <Box as="aside" display="flex" flexDirection="column" gap={5}>
            {!finished ? (
              <Box borderTop="3px double" borderColor="ink.900/40" pt={4}>
                <Flex justify="space-between" align="baseline" gap={2}>
                  <Text textStyle="eyebrow" color="ink.900">
                    Hints
                  </Text>
                  <Text textStyle="label" color="ink.500">
                    {hintsLeft} left
                  </Text>
                </Flex>

                <Button
                  mt={3}
                  w="full"
                  variant="outline"
                  borderColor="rust.500/45"
                  bg="paper.50"
                  boxShadow="0 1px 0 rgba(255, 255, 255, 0.7) inset"
                  borderRadius="full"
                  fontFamily="mono"
                  fontSize="9px"
                  letterSpacing="0.16em"
                  textTransform="uppercase"
                  color="rust.700"
                  _hover={{ borderColor: "rust.500", color: "rust.700", bg: "rust.50" }}
                  onClick={() => void takeHint()}
                  disabled={hintsLeft === 0 || pending}
                >
                  {pending ? "Consulting…" : "Request a hint"}
                </Button>

              {hints.length ? (
                <Stack mt={3} gap={2}>
                  {hints.map((hint) => (
                    <Box
                      key={hint.id}
                      role="status"
                      className="animate-rise"
                      borderLeft="3px solid"
                      borderColor="rust.500"
                      bg="rust.50"
                      px={3}
                      py={2.5}
                    >
                      <Text as="span" fontSize="13px" lineHeight="1.6" color="ink.700">
                        Try{" "}
                        <Button
                          variant="plain"
                          p={0}
                          h="auto"
                          minW={0}
                          fontFamily="body"
                          fontSize="13px"
                          fontWeight="600"
                          color="ink.900"
                          textDecoration="underline"
                          textDecorationColor="rgba(180, 85, 45, 0.5)"
                          textUnderlineOffset="2px"
                          onClick={() => {
                            setValue(hint.name);
                            setError(null);
                            setSuggestions([]);
                            inputRef.current?.focus();
                          }}
                        >
                          {hint.name}
                        </Button>
                        . It sits on a real path toward {session.board.target.name}.
                      </Text>
                    </Box>
                  ))}
                </Stack>
              ) : (
                <Text mt={3} fontSize="13px" lineHeight="1.6" color="ink.500">
                  Three per puzzle. A hint names a real next step — not necessarily the shortest
                  one.
                </Text>
              )}
              </Box>
            ) : null}

            {!finished ? (
              <Box borderTop="1px solid" borderColor="ink.900/15" pt={4}>
                <Text textStyle="eyebrow" color="ink.500">
                  Stuck?
                </Text>
                {confirmGiveUp ? (
                  <Stack mt={3} gap={2}>
                    <Button
                      w="full"
                      variant="outline"
                      borderColor="rust.500/50"
                      borderRadius="full"
                      fontFamily="mono"
                      fontSize="9px"
                      letterSpacing="0.16em"
                      textTransform="uppercase"
                      color="rust.600"
                      _hover={{ bg: "rust.50" }}
                      onClick={() => void giveUp()}
                      disabled={pending}
                    >
                      {pending ? "Loading…" : "Show the route"}
                    </Button>
                    <Button
                      variant="ghost"
                      fontFamily="mono"
                      fontSize="9px"
                      letterSpacing="0.16em"
                      textTransform="uppercase"
                      color="ink.500"
                      onClick={() => setConfirmGiveUp(false)}
                    >
                      Cancel
                    </Button>
                  </Stack>
                ) : (
                  <Button
                    mt={2}
                    variant="ghost"
                    px={0}
                    fontFamily="mono"
                    fontSize="9px"
                    letterSpacing="0.16em"
                    textTransform="uppercase"
                    color="ink.500"
                    _hover={{ color: "rust.600", bg: "transparent" }}
                    onClick={() => setConfirmGiveUp(true)}
                    disabled={pending}
                  >
                    Give up →
                  </Button>
                )}
              </Box>
            ) : (
              <Box borderTop="3px double" borderColor="ink.900/40" pt={4}>
                <Text textStyle="eyebrow" color="ink.500">
                  Result
                </Text>
                <Button
                  mt={3}
                  w="full"
                  bg="ink.900"
                  color="paper.50"
                  borderRadius="full"
                  fontFamily="mono"
                  fontSize="9px"
                  letterSpacing="0.16em"
                  textTransform="uppercase"
                  _hover={{ bg: "rust.600" }}
                  onClick={() => void openResult()}
                  disabled={pending}
                >
                  View the card
                </Button>
              </Box>
            )}

            <Box borderTop="1px solid" borderColor="ink.900/15" pt={4}>
              <Text textStyle="eyebrow" color="ink.500">
                How it works
              </Text>
              <Text mt={2} fontSize="13px" lineHeight="1.65" color="ink.600">
                Add an artist who shares a documented influence link with anyone already on the
                board. Links count in either direction; when the two corners meet, the chain closes.
              </Text>
              <Button
                mt={2}
                variant="ghost"
                px={0}
                fontFamily="mono"
                fontSize="9px"
                letterSpacing="0.16em"
                textTransform="uppercase"
                color="rust.600"
                _hover={{ color: "rust.700", bg: "transparent" }}
                onClick={() => setShowHelp(true)}
              >
                Read the full rules →
              </Button>
            </Box>

            <Text
              borderTop="1px solid"
              borderColor="ink.900/15"
              pt={4}
              textStyle="label"
              color="ink.400"
              lineHeight="1.7"
            >
              {setup.artistCount.toLocaleString("en-US")} artists · documented &amp; dataset links
            </Text>
          </Box>
        </Box>

        <Flex
          mt={8}
          pt={4}
          borderTop="1px solid"
          borderColor="ink.900/20"
          justify="space-between"
          align="center"
          gap={3}
          wrap="wrap"
          fontFamily="mono"
          fontSize="9px"
          letterSpacing="0.16em"
          textTransform="uppercase"
          color="ink.400"
        >
          <Text as="span">A broadsheet of musical influence · par is the shortest route we know</Text>
          <Button
            variant="ghost"
            px={0}
            h="auto"
            minW={0}
            fontFamily="mono"
            fontSize="9px"
            letterSpacing="0.16em"
            textTransform="uppercase"
            color="ink.500"
            _hover={{ color: "ink.900", bg: "transparent" }}
            onClick={() => setShowHelp(true)}
            display={{ base: "inline-flex", sm: "none" }}
          >
            How to play
          </Button>
          <Text as="span" display={{ base: "none", sm: "inline" }}>
            Connect, do not collect
          </Text>
        </Flex>
      </Box>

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
