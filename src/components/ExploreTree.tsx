"use client";

import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type {
  FormEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import {
  Box,
  Button,
  chakra,
  Flex,
  Heading,
  HStack,
  Input,
  Link as ChakraLink,
  Spacer,
  Stack,
  Text,
} from "@chakra-ui/react";
import { exploreBranchesAction, resolveArtistAction } from "@/app/actions";
import { BUCKET_TONES } from "./bucket-tones";
import Logo from "./Logo";
import type { ExploreBranch, ExploreCard, ExploreView } from "@/lib/engine/explore-types";

const NODES_PER_SIDE = 10;
const ARC_DEGREES = 140;
/** Half the portrait size, used to anchor the pill's photo on the ring. */
const NODE_HALF = 20;
/** Half the capsule height: the centre of its rounded end cap. */
const CAP_CENTER = 20.5;
/** Rows shown in each list section before expanding to every neighbour. */
const LIST_PREVIEW = 6;

function initials(name: string): string {
  const words = name.replace(/^the\s+/i, "").trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "?";
  const second = words[1]?.[0] ?? "";
  return (first + second).toUpperCase();
}

/**
 * Splits a long name into at most two balanced lines. Rendering explicit lines
 * lets the pill size itself to the widest line instead of reserving the full
 * wrap width while the browser breaks the text on its own.
 */
function splitName(name: string, maxChars = 13): string[] {
  if (name.length <= maxChars || !name.includes(" ")) return [name];
  const words = name.split(" ");
  let best: { lines: string[]; score: number } | null = null;
  for (let index = 1; index < words.length; index += 1) {
    const first = words.slice(0, index).join(" ");
    const second = words.slice(index).join(" ");
    const score = Math.max(first.length, second.length);
    if (!best || score < best.score) best = { lines: [first, second], score };
  }
  return best?.lines ?? [name];
}

/** Stable hue per artist so the monogram fallback is recognisable. */
function hue(name: string): number {
  let value = 0;
  for (let index = 0; index < name.length; index += 1) {
    value = (value * 31 + name.charCodeAt(index)) % 360;
  }
  return value;
}

function Portrait({
  card,
  className,
  monogramClassName,
}: {
  card: ExploreCard;
  className: string;
  monogramClassName: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!card.imageUrl || failed) {
    const base = hue(card.name);
    return (
      <span
        className={`flex items-center justify-center ${monogramClassName}`}
        style={{
          background: `linear-gradient(140deg, hsl(${base} 24% 86%), hsl(${(base + 46) % 360} 22% 68%))`,
        }}
        aria-hidden="true"
      >
        <span className="font-display text-xl text-ink/70">{initials(card.name)}</span>
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={card.imageUrl}
      alt={card.name}
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

type Tone = { ink: string; border: string; bg: string };

function Pill({ children, tone }: { children: ReactNode; tone?: Tone }) {
  return (
    <Box
      as="span"
      display="inline-flex"
      alignItems="center"
      gap={1}
      border="1px solid"
      borderColor={tone?.border ?? "ink.900/20"}
      bg={tone?.bg ?? "transparent"}
      color={tone?.ink ?? "ink.600"}
      borderRadius="full"
      px={2.5}
      py={1}
      fontFamily="mono"
      fontSize="9px"
      letterSpacing="0.14em"
      textTransform="uppercase"
      whiteSpace="nowrap"
    >
      {children}
    </Box>
  );
}

/**
 * The card leans toward the pointer, lifts slightly, and carries a soft glare
 * where the cursor is. Touch and reduced-motion users get the plain card.
 */
function TiltCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(true);
  const [transform, setTransform] = useState(
    "perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)",
  );
  const [glare, setGlare] = useState({ x: 50, y: 50, opacity: 0 });
  const [hovering, setHovering] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setEnabled(!media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const handleMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!enabled || event.pointerType !== "mouse") return;
    const element = ref.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    const max = 12;
    setTransform(
      `perspective(900px) rotateX(${((0.5 - py) * max).toFixed(2)}deg) ` +
        `rotateY(${((px - 0.5) * max).toFixed(2)}deg) scale3d(1.03, 1.03, 1.03)`,
    );
    setGlare({ x: px * 100, y: py * 100, opacity: 1 });
    setHovering(true);
  };

  const reset = () => {
    setTransform("perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)");
    setGlare((current) => ({ ...current, opacity: 0 }));
    setHovering(false);
  };

  return (
    <div
      ref={ref}
      onPointerMove={handleMove}
      onPointerLeave={reset}
      onPointerOut={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) reset();
      }}
      className={`relative will-change-transform ${
        hovering ? "transition-none" : "transition-transform duration-300 ease-out"
      } ${className}`}
      style={{ transform }}
    >
      {children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200"
        style={{
          background: `radial-gradient(220px circle at ${glare.x}% ${glare.y}%, rgba(255, 255, 255, 0.34), transparent 62%)`,
          opacity: glare.opacity,
        }}
      />
    </div>
  );
}

function bucketDot(bucket: ExploreCard["bucket"]): string {
  return BUCKET_TONES[bucket].dot;
}

function useStageSize(ref: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

type Placed = {
  branch: ExploreBranch;
  x: number;
  y: number;
  /** Degrees, used to point the direction chevron. */
  angle: number;
};

function placeNodes(
  branches: ExploreBranch[],
  side: "left" | "right",
  size: { w: number; h: number },
  limit: number,
): Placed[] {
  const list = branches.slice(0, limit);
  if (!list.length || !size.w || !size.h) return [];
  const cx = size.w / 2;
  const cy = size.h / 2;
  const rx = Math.max(200, Math.min(size.w * 0.46, size.w / 2 - 172));
  const ry = Math.max(200, size.h * 0.42);
  const base = side === "left" ? 180 : 0;
  const step = list.length === 1 ? 0 : ARC_DEGREES / (list.length - 1);
  return list.map((branch, index) => {
    // Ancestors run top-left to bottom-left; descendants mirror them from the
    // top-right down, so the best-known neighbours sit nearest the top.
    const offset =
      side === "left"
        ? -ARC_DEGREES / 2 + step * index
        : ARC_DEGREES / 2 - step * index;
    const angle = base + offset;
    const radians = (angle * Math.PI) / 180;
    return {
      branch,
      x: cx + Math.cos(radians) * rx,
      y: cy + Math.sin(radians) * ry,
      angle,
    };
  });
}

function ExploreSearch({
  onStart,
  disabled,
}: {
  onStart: (artist: { id: string; name: string }) => void;
  disabled: boolean;
}) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<{ id: string; name: string }[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(null);
    setSuggestions(null);
    try {
      const result = await resolveArtistAction(query);
      if (result.status === "found") {
        setQuery("");
        onStart({ id: result.id, name: result.name });
      } else {
        setSuggestions(result.suggestions);
        setMessage(
          result.suggestions.length
            ? "No exact match — try one of these:"
            : "No artist matches that name.",
        );
      }
    } catch {
      setMessage("Search failed — try again.");
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  return (
    <chakra.form
      onSubmit={submit}
      display="flex"
      w="full"
      flexDirection="column"
      alignItems={{ base: "stretch", sm: "flex-end" }}
      gap={1.5}
    >
      <Flex w="full" align="center" gap={1.5}>
        <Input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="The Beatles"
          aria-label="Start from an artist"
          autoComplete="off"
          spellCheck={false}
          size="sm"
          w={{ base: "full", sm: "180px" }}
          borderRadius="full"
          borderColor="ink.900/20"
          bg="paper.50"
          px={3}
          fontFamily="mono"
          fontSize="10px"
          textTransform="uppercase"
          letterSpacing="0.12em"
          color="ink.900"
          _placeholder={{ color: "ink.400" }}
          _focus={{ borderColor: "rust.500", boxShadow: "0 0 0 1px rgba(180, 85, 45, 0.35)" }}
        />
        <Button
          type="submit"
          disabled={busy || disabled}
          aria-label="Start from this artist"
          h={8}
          w={8}
          minW={8}
          borderRadius="full"
          border="1px solid"
          borderColor="ink.900/20"
          bg="paper.50"
          color="ink.600"
          _hover={{ borderColor: "ink.900", bg: "ink.900", color: "paper.50" }}
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2.5 8h10" />
            <path d="M8.5 4 12.5 8l-4 4" />
          </svg>
        </Button>
      </Flex>
      {message ? (
        <Text
          maxW="240px"
          textAlign="right"
          fontFamily="mono"
          fontSize="9px"
          letterSpacing="0.12em"
          textTransform="uppercase"
          color="ink.500"
        >
          {message}
        </Text>
      ) : null}
      {suggestions?.length ? (
        <Flex maxW="260px" flexWrap="wrap" justify="flex-end" gap={1}>
          {suggestions.map((suggestion) => (
            <Button
              key={suggestion.id}
              type="button"
              size="xs"
              variant="outline"
              borderRadius="full"
              borderColor="ink.900/20"
              px={2}
              py={0.5}
              h="auto"
              fontFamily="mono"
              fontSize="9px"
              letterSpacing="0.12em"
              textTransform="uppercase"
              color="ink.600"
              _hover={{ borderColor: "rust.500", color: "rust.700", bg: "rust.50" }}
              onClick={() => {
                setSuggestions(null);
                setMessage(null);
                setQuery("");
                onStart(suggestion);
              }}
            >
              {suggestion.name}
            </Button>
          ))}
        </Flex>
      ) : null}
    </chakra.form>
  );
}

export default function ExploreTree({ view }: { view: ExploreView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { focus } = view;

  const stageRef = useRef<HTMLDivElement>(null);
  const size = useStageSize(stageRef);
  const [hovered, setHovered] = useState<string | null>(null);
  const [travelling, setTravelling] = useState<string | null>(null);
  /** User-dragged offsets, keyed by artist id, cleared when the focus changes. */
  const [offsets, setOffsets] = useState<Record<string, { dx: number; dy: number }>>({});
  /** Full neighbour set, loaded on demand when a list section expands. */
  const [allBranches, setAllBranches] = useState<ExploreBranch[] | null>(null);
  const [loadingAll, setLoadingAll] = useState(false);
  const [openSections, setOpenSections] = useState<{
    ancestors: boolean;
    descendants: boolean;
  }>({ ancestors: false, descendants: false });
  const dragRef = useRef<{
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    baseDx: number;
    baseDy: number;
    moved: boolean;
  } | null>(null);
  /** Clicks that land right after a drag must not navigate. */
  const suppressClickUntil = useRef(0);

  const [trail, setTrail] = useState<{ id: string; name: string }[]>([
    { id: focus.id, name: focus.name },
  ]);
  const currentId = useRef(focus.id);

  useEffect(() => {
    if (currentId.current === focus.id) return;
    currentId.current = focus.id;
    setTravelling(null);
    setOffsets({});
    setAllBranches(null);
    setOpenSections({ ancestors: false, descendants: false });
    setTrail((steps) =>
      steps[steps.length - 1]?.id === focus.id
        ? steps
        : [...steps, { id: focus.id, name: focus.name }],
    );
  }, [focus.id, focus.name]);

  const go = (id: string) => {
    startTransition(() => {
      router.push(`/explore?artist=${encodeURIComponent(id)}`);
    });
  };

  const travel = (id: string) => {
    if (pending) return;
    setTravelling(id);
    window.setTimeout(() => go(id), 190);
  };

  const visit = (index: number) => {
    const step = trail[index];
    if (!step || step.id === focus.id) return;
    setTrail((steps) => steps.slice(0, index + 1));
    go(step.id);
  };

  const back = () => {
    if (trail.length < 2) return;
    const previous = trail[trail.length - 2];
    setTrail((steps) => steps.slice(0, -1));
    if (previous) go(previous.id);
  };

  const startFrom = (artist: { id: string; name: string }) => {
    currentId.current = artist.id;
    setTrail([{ id: artist.id, name: artist.name }]);
    go(artist.id);
  };

  const loadBranches = () => {
    if (allBranches || loadingAll) return;
    setLoadingAll(true);
    exploreBranchesAction(focus.id)
      .then((branches) => setAllBranches(branches))
      .catch(() => setAllBranches(null))
      .finally(() => setLoadingAll(false));
  };

  const toggleSection = (key: "ancestors" | "descendants") => {
    const next = !openSections[key];
    setOpenSections((current) => ({ ...current, [key]: next }));
    if (next) loadBranches();
  };

  const source = allBranches ?? view.branches;
  const parents = useMemo(
    () => source.filter((branch) => branch.relation === "influencedBy"),
    [source],
  );
  const children = useMemo(
    () => source.filter((branch) => branch.relation === "influenced"),
    [source],
  );
  const perSide = size.w > 0 && size.w < 820 ? 6 : NODES_PER_SIDE;
  const leftNodes = useMemo(
    () => placeNodes(parents, "left", size, perSide),
    [parents, size, perSide],
  );
  const rightNodes = useMemo(
    () => placeNodes(children, "right", size, perSide),
    [children, size, perSide],
  );
  const shownOnRing = leftNodes.length + rightNodes.length;
  const hiddenCount = Math.max(0, view.branches.length - shownOnRing);

  const placedNodes = useMemo(
    () =>
      [...leftNodes, ...rightNodes].map((node) => {
        const offset = offsets[node.branch.card.id];
        return offset
          ? { ...node, x: node.x + offset.dx, y: node.y + offset.dy }
          : node;
      }),
    [leftNodes, rightNodes, offsets],
  );

  const onPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    id: string,
  ) => {
    if (event.button !== 0) return;
    const base = offsets[id] ?? { dx: 0, dy: 0 };
    dragRef.current = {
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseDx: base.dx,
      baseDy: base.dy,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointers (and some browsers) refuse capture; dragging still works.
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = drag.baseDx + (event.clientX - drag.startX);
    const dy = drag.baseDy + (event.clientY - drag.startY);
    if (!drag.moved && Math.abs(dx - drag.baseDx) + Math.abs(dy - drag.baseDy) > 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    event.preventDefault();
    setOffsets((current) => ({ ...current, [drag.id]: { dx, dy } }));
  };

  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) suppressClickUntil.current = Date.now() + 400;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const activeTone = BUCKET_TONES[focus.bucket];

  return (
    <Box minH="100vh" color="ink.900">
      <Box
        as="header"
        borderBottom="1px solid"
        borderColor="ink.900/20"
        bg="rgba(250, 246, 236, 0.88)"
        backdropFilter="blur(8px)"
        position="sticky"
        top={0}
        zIndex={30}
      >
        <Flex
          mx="auto"
          w="full"
          maxW="1400px"
          align="center"
          gap={4}
          px={{ base: 4, md: 8 }}
          py={{ base: 3, md: 4 }}
        >
          <ChakraLink
            asChild
            color="inherit"
            _hover={{ textDecoration: "none" }}
            display="flex"
            alignItems="center"
            gap={3}
          >
            <NextLink href="/">
              <Logo />
              <Box>
                <Text
                  fontFamily="heading"
                  fontSize="2xl"
                  lineHeight="0.9"
                  letterSpacing="-0.02em"
                  color="ink.900"
                >
                  Lineage
                </Text>
                <Text
                  mt={1.5}
                  fontFamily="mono"
                  fontSize="9px"
                  letterSpacing="0.3em"
                  textTransform="uppercase"
                  color="ink.500"
                >
                  Influence tree
                </Text>
              </Box>
            </NextLink>
          </ChakraLink>
          <Spacer />
          <HStack gap={2}>
            <Button
              asChild
              variant="outline"
              borderColor="ink.900/35"
              bg="paper.50"
              boxShadow="0 1px 0 rgba(255, 255, 255, 0.7) inset"
              borderRadius="full"
              px={3}
              py={1.5}
              h="auto"
              fontFamily="mono"
              fontSize="9px"
              letterSpacing="0.16em"
              textTransform="uppercase"
              color="ink.800"
              _hover={{ borderColor: "ink.900", bg: "ink.900", color: "paper.50" }}
            >
              <NextLink href="/">Play</NextLink>
            </Button>
            <Box
              as="span"
              px={3}
              py={1.5}
              borderRadius="full"
              bg="ink.900"
              color="paper.50"
              fontFamily="mono"
              fontSize="9px"
              letterSpacing="0.16em"
              textTransform="uppercase"
            >
              Explore
            </Box>
          </HStack>
        </Flex>
      </Box>

      <Box
        as="main"
        mx="auto"
        w="full"
        maxW="1400px"
        px={{ base: 4, md: 8 }}
        pb={20}
        pt={{ base: 5, md: 7 }}
      >
        <Flex
          mb={3}
          flexDir={{ base: "column", sm: "row" }}
          flexWrap="wrap"
          align={{ sm: "flex-end" }}
          justify="space-between"
          gap={3}
        >
          <Box>
            <Text textStyle="eyebrow" color="rust.600">
              Traverse the graph
            </Text>
            <Text mt={1} textStyle="stat" color="ink.500">
              Pick an artist to move the node into focus
            </Text>
          </Box>
          <Flex
            w={{ base: "full", sm: "auto" }}
            flexDir="column"
            gap={2}
            align={{ sm: "flex-end" }}
          >
            <HStack justify="flex-end" gap={2}>
              <Button
                variant="outline"
                borderColor="ink.900/35"
                bg="paper.50"
                borderRadius="full"
                px={3}
                py={1.5}
                h="auto"
                fontFamily="mono"
                fontSize="9px"
                letterSpacing="0.16em"
                textTransform="uppercase"
                color="ink.700"
                _hover={{ borderColor: "ink.900", color: "ink.900", bg: "ink.900/6" }}
                onClick={back}
                disabled={trail.length < 2 || pending}
                _disabled={{ opacity: 0.35 }}
              >
                Back
              </Button>
              <Button
                variant="outline"
                borderColor="ink.900/35"
                bg="paper.50"
                borderRadius="full"
                px={3}
                py={1.5}
                h="auto"
                fontFamily="mono"
                fontSize="9px"
                letterSpacing="0.16em"
                textTransform="uppercase"
                color="ink.700"
                _hover={{ borderColor: "ink.900", color: "ink.900", bg: "ink.900/6" }}
                onClick={() => {
                  setTrail(trail.slice(0, 1));
                  go(trail[0]?.id ?? focus.id);
                }}
                disabled={pending}
                _disabled={{ opacity: 0.35 }}
              >
                Restart
              </Button>
            </HStack>
            <ExploreSearch onStart={startFrom} disabled={pending} />
          </Flex>
        </Flex>

        {trail.length > 1 ? (
          <Flex as="nav" aria-label="Trail" mb={4} flexWrap="wrap" align="center" gapX={2} gapY={1}>
            {trail.slice(0, -1).map((step, index) => (
              <Flex key={`${step.id}-${index}`} align="center" gap={2}>
                <Button
                  variant="plain"
                  p={0}
                  h="auto"
                  minW={0}
                  fontFamily="mono"
                  fontSize="10px"
                  letterSpacing="0.16em"
                  textTransform="uppercase"
                  color="ink.500"
                  _hover={{ color: "rust.600" }}
                  onClick={() => visit(index)}
                  disabled={pending}
                >
                  {step.name}
                </Button>
                <Text as="span" color="ink.300">
                  ›
                </Text>
              </Flex>
            ))}
          </Flex>
        ) : null}

        {view.missingArtistId ? (
          <Box
            mb={3}
            borderLeft="3px solid"
            borderColor="rust.500"
            bg="rust.50"
            px={3}
            py={2}
            fontFamily="mono"
            fontSize="10px"
            letterSpacing="0.14em"
            textTransform="uppercase"
            color="rust.700"
          >
            No published artist matches “{view.missingArtistId}” — showing {focus.name}.
          </Box>
        ) : null}

        <Box display={{ base: "none", sm: "block" }} overflowX="auto" pb={2} className="scrollbar-thin">
          <Box
            ref={stageRef}
            position="relative"
            mx="auto"
            h={{ base: "720px", sm: "840px" }}
            w="full"
            maxW="1400px"
            opacity={pending ? 0.75 : 1}
            transition="opacity 0.2s ease"
          >
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
              width={size.w}
              height={size.h}
            >
              {placedNodes.map((node) => {
                const cx = size.w / 2;
                const cy = size.h / 2;
                const active = hovered === node.branch.card.id || travelling === node.branch.card.id;
                const ancestor = node.branch.relation === "influencedBy";
                const dx = node.x - cx;
                const dy = node.y - cy;
                const markerX = cx + dx * 0.72;
                const markerY = cy + dy * 0.72;
                const markerAngle =
                  (Math.atan2(dy, dx) * 180) / Math.PI + (ancestor ? 180 : 0);
                return (
                  <g key={node.branch.card.id}>
                    <line
                      x1={cx}
                      y1={cy}
                      x2={node.x}
                      y2={node.y}
                      stroke={active ? "#b4552d" : "rgba(27, 24, 19, 0.22)"}
                      strokeWidth={active ? 1.6 : 1}
                      strokeDasharray={ancestor ? "5 5" : undefined}
                    />
                    <polygon
                      points="-5,-3.5 5,0 -5,3.5"
                      transform={`translate(${markerX} ${markerY}) rotate(${markerAngle})`}
                      fill={active ? "#b4552d" : "rgba(27, 24, 19, 0.35)"}
                    />
                  </g>
                );
              })}
            </svg>

            {hiddenCount > 0 ? (
              <Button
                type="button"
                onClick={() =>
                  document
                    .getElementById("all-branches")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                aria-label={`Show ${hiddenCount} more branches in the list`}
                position="absolute"
                left="50%"
                top={2}
                zIndex={30}
                transform="translateX(-50%)"
                border="1px dashed"
                borderColor="ink.900/35"
                bg="paper.50"
                borderRadius="full"
                px={3.5}
                py={2}
                h="auto"
                fontFamily="mono"
                fontSize="10px"
                letterSpacing="0.16em"
                textTransform="uppercase"
                color="ink.600"
                _hover={{ borderColor: "rust.500", color: "rust.700", bg: "paper.100" }}
              >
                +{hiddenCount} more ↓
              </Button>
            ) : null}

            <Box
              pointerEvents="none"
              position="absolute"
              inset={0}
              zIndex={20}
              display="flex"
              alignItems="center"
              justifyContent="center"
            >
              <Box
                key={focus.id}
                className="animate-rise"
                pointerEvents="auto"
                w={{ base: "280px", sm: "340px" }}
              >
                <TiltCard className="overflow-hidden rounded-sm border border-ink/25 bg-paper-50 shadow-[0_18px_40px_-30px_rgba(27,24,19,0.5)]">
                  <Box
                    position="relative"
                    h={{ base: "180px", sm: "215px" }}
                    w="full"
                    overflow="hidden"
                    bg="ink.900"
                  >
                    <Portrait
                      card={focus}
                      className="h-full w-full object-cover object-top"
                      monogramClassName="h-full w-full"
                    />
                    <Box
                      pointerEvents="none"
                      position="absolute"
                      inset={0}
                      bg="linear-gradient(to top, rgba(250, 246, 236, 0.98) 0%, rgba(250, 246, 236, 0.5) 36%, rgba(250, 246, 236, 0.02) 72%)"
                    />
                    <Box position="absolute" left={0} right={0} bottom={0} p={4}>
                      <Text textStyle="eyebrow" color="rust.600">
                        In focus
                      </Text>
                      <Heading
                        as="h1"
                        mt={1}
                        fontFamily="heading"
                        fontWeight="normal"
                        fontSize={{ base: "2xl", sm: "3xl" }}
                        lineHeight="1"
                        letterSpacing="-0.02em"
                        color="ink.900"
                      >
                        {focus.name}
                      </Heading>
                    </Box>
                  </Box>
                  <Flex
                    flexWrap="wrap"
                    align="center"
                    gap={1}
                    borderTop="1px solid"
                    borderColor="ink.900/15"
                    p={3}
                    bg="paper.50"
                  >
                    <Pill tone={activeTone}>{focus.bucketLabel}</Pill>
                    {focus.era ? <Pill>{focus.era}</Pill> : null}
                    {focus.origin ? <Pill>{focus.origin}</Pill> : null}
                    {focus.genres[0] ? <Pill>{focus.genres[0]}</Pill> : null}
                    <Box ml="auto">
                      <Pill>{`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}</Pill>
                    </Box>
                  </Flex>
                </TiltCard>
              </Box>
            </Box>

            {placedNodes.map((node) => {
              const { card, relation } = node.branch;
              const active = hovered === card.id || travelling === card.id;
              return (
                <chakra.button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    if (Date.now() < suppressClickUntil.current) return;
                    travel(card.id);
                  }}
                  onPointerDown={(event) => onPointerDown(event, card.id)}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onDragStart={(event) => event.preventDefault()}
                  onMouseEnter={() => setHovered(card.id)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(card.id)}
                  onBlur={() => setHovered(null)}
                  disabled={pending}
                  aria-label={`Explore ${card.name}`}
                  title={`${card.name} · ${relation === "influencedBy" ? "ancestor" : "descendant"}`}
                  position="absolute"
                  zIndex={10}
                  display="flex"
                  alignItems="center"
                  cursor="pointer"
                  touchAction="none"
                  userSelect="none"
                  borderRadius="full"
                  border="1px solid"
                  borderColor={active ? "rust.500" : "ink.900/25"}
                  bg="paper.50"
                  pr={2.5}
                  boxShadow={
                    active
                      ? "0 14px 34px -18px rgba(27, 24, 19, 0.65), 0 0 0 1px rgba(180, 85, 45, 0.2)"
                      : "0 1px 0 rgba(255, 255, 255, 0.6) inset, 0 10px 24px -18px rgba(27, 24, 19, 0.6)"
                  }
                  transform={
                    active ? "translateY(-50%) scale(1.08)" : "translateY(-50%)"
                  }
                  transition="transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease"
                  _hover={{
                    transform: "translateY(-50%) scale(1.06)",
                    borderColor: "rust.500",
                  }}
                  _disabled={{ opacity: 0.4 }}
                  className={travelling === card.id ? "animate-glow" : undefined}
                  style={
                    relation === "influencedBy"
                      ? { right: size.w - node.x - CAP_CENTER, top: node.y }
                      : { left: node.x - NODE_HALF, top: node.y }
                  }
                >
                  <Box
                    as="span"
                    position="relative"
                    h={10}
                    w={10}
                    flexShrink={0}
                    overflow="hidden"
                    borderRadius="full"
                    border="1px solid"
                    borderColor="ink.900/15"
                  >
                    <Portrait
                      card={card}
                      className="h-full w-full object-cover"
                      monogramClassName="h-full w-full"
                    />
                  </Box>
                  <Box
                    as="span"
                    maxW="104px"
                    px={2}
                    textAlign="left"
                    fontFamily="heading"
                    fontSize="12px"
                    lineHeight="1.15"
                    color={active ? "ink.900" : "ink.700"}
                  >
                    {splitName(card.name).map((line) => (
                      <Box as="span" key={line} display="block" whiteSpace="nowrap">
                        {line}
                      </Box>
                    ))}
                  </Box>
                </chakra.button>
              );
            })}
          </Box>
        </Box>

        <Box
          as="article"
          mb={4}
          overflow="hidden"
          borderRadius="sm"
          border="1px solid"
          borderColor="ink.900/25"
          bg="paper.50"
          boxShadow="card"
          display={{ base: "block", sm: "none" }}
        >
          <Box position="relative" h="210px" w="full" overflow="hidden" bg="ink.900">
            <Portrait
              card={focus}
              className="h-full w-full object-cover object-top"
              monogramClassName="h-full w-full"
            />
            <Box
              pointerEvents="none"
              position="absolute"
              inset={0}
              bg="linear-gradient(to top, rgba(250, 246, 236, 0.98) 0%, rgba(250, 246, 236, 0.5) 36%, rgba(250, 246, 236, 0.02) 72%)"
            />
            <Flex
              position="absolute"
              left={0}
              right={0}
              bottom={0}
              align="flex-end"
              justify="space-between"
              gap={3}
              p={4}
            >
              <Box>
                <Text textStyle="eyebrow" color="rust.600">
                  In focus
                </Text>
                <Heading
                  as="h1"
                  mt={1}
                  fontFamily="heading"
                  fontWeight="normal"
                  fontSize="2xl"
                  lineHeight="1"
                  letterSpacing="-0.02em"
                  color="ink.900"
                >
                  {focus.name}
                </Heading>
              </Box>
              {focus.imagePage ? (
                <ChakraLink
                  href={focus.imagePage}
                  target="_blank"
                  rel="noreferrer"
                  fontFamily="mono"
                  fontSize="8px"
                  letterSpacing="0.14em"
                  textTransform="uppercase"
                  color="ink.500"
                  textDecoration="underline"
                  textUnderlineOffset="4px"
                >
                  Photo · Wikimedia
                </ChakraLink>
              ) : null}
            </Flex>
          </Box>
          <Flex
            flexWrap="wrap"
            align="center"
            gap={1}
            borderTop="1px solid"
            borderColor="ink.900/15"
            p={3}
          >
            <Pill tone={activeTone}>{focus.bucketLabel}</Pill>
            {focus.era ? <Pill>{focus.era}</Pill> : null}
            {focus.origin ? <Pill>{focus.origin}</Pill> : null}
            {focus.genres[0] ? <Pill>{focus.genres[0]}</Pill> : null}
            <Box ml="auto">
              <Pill>{`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}</Pill>
            </Box>
          </Flex>
        </Box>

        <Box
          as="section"
          id="all-branches"
          aria-label="All branches"
          mt={5}
          scrollMarginTop={4}
          borderTop="1px solid"
          borderColor="ink.900/20"
          pt={4}
          display={hiddenCount > 0 ? "block" : { base: "block", sm: "none" }}
        >
          <Flex mb={3} flexWrap="wrap" align="baseline" justify="space-between" gap={2}>
            <Heading
              as="h2"
              fontFamily="mono"
              fontWeight="500"
              fontSize="10px"
              letterSpacing="0.28em"
              textTransform="uppercase"
              color="ink.500"
            >
              All branches
            </Heading>
            <Text textStyle="label" color="ink.400">
              {source.length} {source.length === 1 ? "branch" : "branches"}
              {allBranches ? "" : view.branchTotal > source.length ? ` · ${view.branchTotal} total` : ""}
            </Text>
          </Flex>
          <Stack gap={4}>
            {[
              { key: "ancestors" as const, label: "Ancestors", list: parents },
              { key: "descendants" as const, label: "Descendants", list: children },
            ].map(({ key, label, list }) => {
              const open = openSections[key];
              const visible = open ? list : list.slice(0, LIST_PREVIEW);
              return list.length ? (
                <Box key={key}>
                  <Text mb={1} textStyle="label" color="ink.400">
                    {label} · {list.length}
                  </Text>
                  <Box
                    as="ul"
                    display="grid"
                    gridTemplateColumns={{ base: "1fr", sm: "1fr 1fr", lg: "1fr 1fr 1fr" }}
                    columnGap={6}
                    rowGap={1}
                  >
                    {visible.map((branch) => (
                      <Box as="li" key={branch.card.id}>
                        <chakra.button
                          type="button"
                          onClick={() => travel(branch.card.id)}
                          disabled={pending}
                          display="flex"
                          w="full"
                          alignItems="center"
                          gap={2.5}
                          borderRadius="sm"
                          px={1.5}
                          py={1.5}
                          textAlign="left"
                          transition="background 0.15s ease"
                          _hover={{ bg: "paper.50" }}
                          _disabled={{ opacity: 0.5 }}
                        >
                          <Box
                            as="span"
                            h={8}
                            w={8}
                            flexShrink={0}
                            overflow="hidden"
                            borderRadius="sm"
                            border="1px solid"
                            borderColor="ink.900/15"
                          >
                            <Portrait
                              card={branch.card}
                              className="h-full w-full object-cover"
                              monogramClassName="h-full w-full"
                            />
                          </Box>
                          <Box as="span" minW={0} flex={1}>
                            <Box
                              as="span"
                              display="block"
                              overflow="hidden"
                              textOverflow="ellipsis"
                              whiteSpace="nowrap"
                              fontFamily="heading"
                              fontSize="15px"
                              lineHeight="1.2"
                              color="ink.800"
                            >
                              {branch.card.name}
                            </Box>
                            <Box
                              as="span"
                              display="block"
                              overflow="hidden"
                              textOverflow="ellipsis"
                              whiteSpace="nowrap"
                              fontFamily="mono"
                              fontSize="9px"
                              letterSpacing="0.1em"
                              textTransform="uppercase"
                              color="ink.400"
                            >
                              {[branch.card.era, branch.card.genres[0]]
                                .filter(Boolean)
                                .join(" · ") || branch.card.bucketLabel}
                            </Box>
                          </Box>
                          <Box
                            as="span"
                            h={1.5}
                            w={1.5}
                            flexShrink={0}
                            borderRadius="full"
                            style={{ backgroundColor: bucketDot(branch.card.bucket) }}
                          />
                        </chakra.button>
                      </Box>
                    ))}
                  </Box>
                  {list.length > LIST_PREVIEW ? (
                    <Button
                      type="button"
                      onClick={() => toggleSection(key)}
                      disabled={loadingAll && !allBranches}
                      mt={1.5}
                      variant="outline"
                      borderColor="ink.900/20"
                      borderRadius="full"
                      px={3}
                      py={1}
                      h="auto"
                      fontFamily="mono"
                      fontSize="9px"
                      letterSpacing="0.14em"
                      textTransform="uppercase"
                      color="ink.500"
                      _hover={{ borderColor: "ink.900", color: "ink.900", bg: "ink.900/6" }}
                      _disabled={{ opacity: 0.4 }}
                    >
                      {open
                        ? "Show less"
                        : loadingAll
                          ? "Loading…"
                          : `Show all ${list.length}`}
                    </Button>
                  ) : null}
                </Box>
              ) : null;
            })}
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}
