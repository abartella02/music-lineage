"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type {
  FormEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import {
  AppBar,
  Box,
  Button,
  ButtonBase,
  Chip,
  Container,
  IconButton,
  Link as MuiLink,
  List,
  ListItem,
  ListItemButton,
  Paper,
  Stack,
  TextField,
  Toolbar,
  Typography,
} from "@mui/material";
import { exploreBranchesAction, resolveArtistAction } from "@/app/actions";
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
          background: `linear-gradient(140deg, hsl(${base} 32% 24%), hsl(${(base + 46) % 360} 30% 11%))`,
        }}
        aria-hidden="true"
      >
        <span className="font-display text-xl text-bone/70">{initials(card.name)}</span>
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

const BUCKET_PILL: Record<
  ExploreCard["bucket"],
  { color: string; borderColor: string; backgroundColor: string }
> = {
  household: {
    color: "#34d399",
    borderColor: "rgba(52,211,153,0.6)",
    backgroundColor: "rgba(52,211,153,0.1)",
  },
  niche: {
    color: "#a3e635",
    borderColor: "rgba(163,230,53,0.6)",
    backgroundColor: "rgba(163,230,53,0.1)",
  },
  deepcut: {
    color: "#facc15",
    borderColor: "rgba(250,204,21,0.6)",
    backgroundColor: "rgba(250,204,21,0.1)",
  },
  underground: {
    color: "#fb923c",
    borderColor: "rgba(251,146,60,0.6)",
    backgroundColor: "rgba(251,146,60,0.1)",
  },
  impossible: {
    color: "#f87171",
    borderColor: "rgba(248,113,113,0.6)",
    backgroundColor: "rgba(248,113,113,0.1)",
  },
};

/**
 * Mantine-style tilt: the card leans toward the pointer, lifts slightly, and
 * carries a soft glare where the cursor is. Touch and reduced-motion users get
 * the plain card.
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
          background: `radial-gradient(220px circle at ${glare.x}% ${glare.y}%, rgba(255,255,255,0.16), transparent 62%)`,
          opacity: glare.opacity,
        }}
      />
    </div>
  );
}

function bucketColor(bucket: ExploreCard["bucket"]): string {
  switch (bucket) {
    case "household":
      return "#34d399";
    case "niche":
      return "#a3e635";
    case "deepcut":
      return "#facc15";
    case "underground":
      return "#fb923c";
    default:
      return "#f87171";
  }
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
    <Box
      component="form"
      onSubmit={submit}
      sx={{
        display: "flex",
        width: { xs: "100%", sm: "auto" },
        flexDirection: "column",
        alignItems: { sm: "flex-end" },
        gap: 1,
      }}
    >
      <Stack direction="row" spacing={1} sx={{ width: "100%", alignItems: "center" }}>
        <TextField
          inputRef={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="The Beatles"
          size="small"
          fullWidth
          autoComplete="off"
          slotProps={{
            htmlInput: {
              "aria-label": "Start from an artist",
              spellCheck: false,
            },
          }}
          sx={{ width: { sm: 176 } }}
        />
        <IconButton
          type="submit"
          disabled={busy || disabled}
          aria-label="Start from this artist"
          size="small"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
            width={14}
            height={14}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2.5 8h10" />
            <path d="M8.5 4 12.5 8l-4 4" />
          </svg>
        </IconButton>
      </Stack>
      {message ? (
        <Typography
          variant="overline"
          sx={{ maxWidth: 220, textAlign: "right", color: "text.disabled" }}
        >
          {message}
        </Typography>
      ) : null}
      {suggestions?.length ? (
        <Stack
          direction="row"
          spacing={0.5}
          sx={{ maxWidth: 260, flexWrap: "wrap", justifyContent: "flex-end" }}
        >
          {suggestions.map((suggestion) => (
            <Chip
              key={suggestion.id}
              label={suggestion.name}
              variant="outlined"
              onClick={() => {
                setSuggestions(null);
                setMessage(null);
                setQuery("");
                onStart(suggestion);
              }}
              sx={{
                textTransform: "none",
                fontFamily: "inherit",
                letterSpacing: 0,
                fontSize: "0.7rem",
              }}
            />
          ))}
        </Stack>
      ) : null}
    </Box>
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
    }  };

  return (
    <Box sx={{ display: "flex", minHeight: "100vh", flexDirection: "column" }}>
      <AppBar position="static">
        <Toolbar
          sx={{
            mx: "auto",
            width: "100%",
            maxWidth: 1400,
            px: { xs: 2, sm: 3 },
            py: 2,
            gap: 2,
            flexWrap: "wrap",
            justifyContent: "space-between",
            borderBottom: 1,
            borderColor: "divider",
          }}
        >
          <Box
            component={Link}
            href="/"
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1.5,
              color: "inherit",
              textDecoration: "none",
            }}
          >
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
                  letterSpacing: "0.3em",
                }}
              >
                Influence tree
              </Typography>
            </Box>
          </Box>
          <Stack direction="row" spacing={1}>
            <Button component={Link} href="/" variant="outlined" size="small">
              Play
            </Button>
            <Button
              variant="contained"
              size="small"
              sx={{
                backgroundColor: "text.primary",
                color: "background.default",
                "&:hover": { backgroundColor: "text.primary" },
              }}
            >
              Explore
            </Button>
          </Stack>
        </Toolbar>
      </AppBar>

      <Container component="main" maxWidth="xl" sx={{ flex: 1, pb: 12, pt: 3 }}>
        <Stack
          direction="row"
          spacing={2}
          sx={{
            mb: 2,
            flexWrap: "wrap",
            alignItems: "flex-start",
            justifyContent: "space-between",
          }}
        >
          <Box>
            <Typography variant="overline" sx={{ color: "primary.main", letterSpacing: "0.3em" }}>
              Traverse the graph
            </Typography>
            <Typography
              variant="caption"
              sx={{ display: "block", mt: 0.5, color: "text.disabled", letterSpacing: "0.18em" }}
            >
              Pick an artist to move the node into focus
            </Typography>
          </Box>
          <Box
            sx={{
              display: "flex",
              width: { xs: "100%", sm: "auto" },
              flexDirection: "column",
              alignItems: { sm: "flex-end" },
              gap: 1,
            }}
          >
            <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
              <Button
                size="small"
                variant="outlined"
                onClick={back}
                disabled={trail.length < 2 || pending}
              >
                Back
              </Button>
              <Button
                size="small"
                variant="outlined"
                onClick={() => {
                  setTrail(trail.slice(0, 1));
                  go(trail[0]?.id ?? focus.id);
                }}
                disabled={pending}
              >
                Restart
              </Button>
            </Stack>
            <ExploreSearch onStart={startFrom} disabled={pending} />
          </Box>
        </Stack>

        {trail.length > 1 ? (
          <Stack
            component="nav"
            aria-label="Trail"
            direction="row"
            spacing={0.5}
            sx={{ mb: 2, flexWrap: "wrap", alignItems: "center" }}
          >
            {trail.slice(0, -1).map((step, index) => (
              <Stack
                key={`${step.id}-${index}`}
                direction="row"
                spacing={0.5}
                sx={{ alignItems: "center" }}
              >
                <Button
                  size="small"
                  variant="text"
                  onClick={() => visit(index)}
                  disabled={pending}
                  sx={{
                    p: 0,
                    minWidth: 0,
                    color: "text.disabled",
                    fontSize: "0.6rem",
                    "&:hover": { color: "text.secondary", backgroundColor: "transparent" },
                  }}
                >
                  {step.name}
                </Button>
                <Typography variant="overline" sx={{ color: "text.disabled", fontSize: "0.6rem" }}>
                  ›
                </Typography>
              </Stack>
            ))}
          </Stack>
        ) : null}

        {view.missingArtistId ? (
          <Paper
            sx={{
              mb: 2,
              px: 1.5,
              py: 1,
              borderColor: "primary.main",
              backgroundColor: "rgba(232,163,61,0.05)",
            }}
          >
            <Typography
              variant="overline"
              sx={{ color: "primary.main", letterSpacing: "0.14em" }}
            >
              No published artist matches “{view.missingArtistId}” — showing {focus.name}.
            </Typography>
          </Paper>
        ) : null}

        <Box sx={{ display: { xs: "none", sm: "block" }, overflowX: "auto", pb: 1 }}>
          <Box
            ref={stageRef}
            sx={{
              position: "relative",
              mx: "auto",
              height: { xs: 720, sm: 840 },
              width: "100%",
              maxWidth: 1400,
              opacity: pending ? 0.8 : 1,
            }}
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
                const active =
                  hovered === node.branch.card.id || travelling === node.branch.card.id;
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
                      stroke={active ? "#e8a33d" : "rgba(242,234,216,0.16)"}
                      strokeWidth={active ? 1.6 : 1}
                      strokeDasharray={ancestor ? "5 5" : undefined}
                    />
                    <polygon
                      points="-5,-3.5 5,0 -5,3.5"
                      transform={`translate(${markerX} ${markerY}) rotate(${markerAngle})`}
                      fill={active ? "#e8a33d" : "rgba(242,234,216,0.3)"}
                    />
                  </g>
                );
              })}
            </svg>

            {hiddenCount > 0 ? (
              <Button
                size="small"
                variant="outlined"
                onClick={() =>
                  document
                    .getElementById("all-branches")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                aria-label={`Show ${hiddenCount} more branches in the list`}
                sx={{
                  position: "absolute",
                  left: "50%",
                  top: 8,
                  zIndex: 30,
                  transform: "translateX(-50%)",
                  borderStyle: "dashed",
                }}
              >
                +{hiddenCount} more ↓
              </Button>
            ) : null}

            <Box
              sx={{
                pointerEvents: "none",
                position: "absolute",
                inset: 0,
                zIndex: 20,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Box
                key={focus.id}
                sx={{
                  pointerEvents: "auto",
                  width: { xs: 280, sm: 340 },
                  animation: "rise 0.35s ease both",
                }}
              >
                <TiltCard className="overflow-hidden rounded-3xl">
                  <Paper
                    sx={{
                      overflow: "hidden",
                      borderRadius: 6,
                      borderColor: "divider",
                      backgroundColor: "rgba(20,19,16,0.92)",
                    }}
                  >
                    <Box
                      sx={{
                        position: "relative",
                        height: { xs: 180, sm: 215 },
                        width: "100%",
                        overflow: "hidden",
                        backgroundColor: "background.default",
                      }}
                    >
                      <Portrait
                        card={focus}
                        className="h-full w-full object-cover object-top"
                        monogramClassName="h-full w-full"
                      />
                      <Box
                        sx={{
                          pointerEvents: "none",
                          position: "absolute",
                          inset: 0,
                          background:
                            "linear-gradient(to top, #0c0b09, rgba(12,11,9,0.25), transparent)",
                        }}
                      />
                      <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, p: 2 }}>
                        <Typography
                          variant="h4"
                          component="h1"
                          sx={{
                            fontSize: { xs: "1.5rem", sm: "1.875rem" },
                            color: "text.primary",
                          }}
                        >
                          {focus.name}
                        </Typography>
                      </Box>
                    </Box>
                    <Stack
                      direction="row"
                      spacing={0.5}
                      sx={{
                        flexWrap: "wrap",
                        alignItems: "center",
                        borderTop: 1,
                        borderColor: "divider",
                        p: 1.5,
                      }}
                    >
                      <Chip
                        label={focus.bucketLabel}
                        variant="outlined"
                        sx={{ height: 22, ...BUCKET_PILL[focus.bucket] }}
                      />
                      {focus.era ? (
                        <Chip label={focus.era} variant="outlined" sx={{ height: 22 }} />
                      ) : null}
                      {focus.origin ? (
                        <Chip label={focus.origin} variant="outlined" sx={{ height: 22 }} />
                      ) : null}
                      {focus.genres[0] ? (
                        <Chip label={focus.genres[0]} variant="outlined" sx={{ height: 22 }} />
                      ) : null}
                      <Chip
                        label={`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}
                        variant="outlined"
                        sx={{ height: 22, ml: "auto" }}
                      />
                    </Stack>
                  </Paper>
                </TiltCard>
              </Box>
            </Box>

            {placedNodes.map((node) => {
              const { card, relation } = node.branch;
              const active = hovered === card.id || travelling === card.id;
              return (
                <ButtonBase
                  key={card.id}
                  disableRipple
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
                  title={`${card.name} · ${
                    relation === "influencedBy" ? "ancestor" : "descendant"
                  }`}
                  sx={{
                    position: "absolute",
                    zIndex: 10,
                    display: "flex",
                    alignItems: "center",
                    transform: "translateY(-50%)",
                    cursor: "pointer",
                    touchAction: "none",
                    userSelect: "none",
                    borderRadius: 999,
                    border: "1px solid",
                    borderColor: active ? "rgba(232,163,61,0.7)" : "rgba(242,234,216,0.2)",
                    backgroundColor: "rgba(20,19,16,0.9)",
                    pr: 1.25,
                    boxShadow: active
                      ? "0 14px 40px rgba(0,0,0,0.5)"
                      : "0 8px 24px rgba(0,0,0,0.28)",
                    transition: "transform 150ms, border-color 150ms, box-shadow 150ms",
                    opacity: pending ? 0.4 : 1,
                    "&:hover": {
                      borderColor: active ? "rgba(232,163,61,0.7)" : "rgba(242,234,216,0.4)",
                    },
                    ...(active && { transform: "translateY(-50%) scale(1.1)" }),
                    ...(travelling === card.id && {
                      animation: "glow 2.6s ease-in-out infinite",
                    }),
                  }}
                  style={
                    relation === "influencedBy"
                      ? { right: size.w - node.x - CAP_CENTER, top: node.y }
                      : { left: node.x - NODE_HALF, top: node.y }
                  }
                >
                  <Box
                    sx={{
                      position: "relative",
                      width: 40,
                      height: 40,
                      flexShrink: 0,
                      overflow: "hidden",
                      borderRadius: "50%",
                    }}
                  >
                    <Portrait
                      card={card}
                      className="h-full w-full object-cover"
                      monogramClassName="h-full w-full"
                    />
                  </Box>
                  <Typography
                    component="span"
                    variant="h6"
                    sx={{
                      maxWidth: 104,
                      px: 1,
                      textAlign: "left",
                      fontSize: "0.75rem",
                      lineHeight: 1.15,
                      color: active ? "text.primary" : "text.secondary",
                    }}
                  >
                    {splitName(card.name).map((line) => (
                      <Box component="span" key={line} sx={{ display: "block", whiteSpace: "nowrap" }}>
                        {line}
                      </Box>
                    ))}
                  </Typography>
                </ButtonBase>
              );
            })}
          </Box>
        </Box>

        <Paper sx={{ mb: 2, overflow: "hidden", display: { sm: "none" } }}>
          <Box
            sx={{
              position: "relative",
              height: 210,
              width: "100%",
              overflow: "hidden",
              backgroundColor: "background.default",
            }}
          >
            <Portrait
              card={focus}
              className="h-full w-full object-cover object-top"
              monogramClassName="h-full w-full"
            />
            <Box
              sx={{
                pointerEvents: "none",
                position: "absolute",
                inset: 0,
                background:
                  "linear-gradient(to top, #0c0b09, rgba(12,11,9,0.25), transparent)",
              }}
            />
            <Stack
              direction="row"
              spacing={1.5}
              sx={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 0,
                p: 2,
                alignItems: "flex-end",
                justifyContent: "space-between",
              }}
            >
              <Typography
                variant="h4"
                component="h1"
                sx={{ fontSize: "1.5rem", color: "text.primary" }}
              >
                {focus.name}
              </Typography>
              {focus.imagePage ? (
                <MuiLink
                  href={focus.imagePage}
                  target="_blank"
                  rel="noreferrer"
                  sx={{
                    fontFamily: "monospace",
                    fontSize: "0.5rem",
                    letterSpacing: "0.14em",
                    textTransform: "uppercase",
                    color: "text.disabled",
                    textDecoration: "underline",
                    textUnderlineOffset: 4,
                  }}
                >
                  Photo · Wikimedia
                </MuiLink>
              ) : null}
            </Stack>
          </Box>
          <Stack
            direction="row"
            spacing={0.5}
            sx={{
              flexWrap: "wrap",
              alignItems: "center",
              borderTop: 1,
              borderColor: "divider",
              p: 1.5,
            }}
          >
            <Chip
              label={focus.bucketLabel}
              variant="outlined"
              sx={{ height: 22, ...BUCKET_PILL[focus.bucket] }}
            />
            {focus.era ? (
              <Chip label={focus.era} variant="outlined" sx={{ height: 22 }} />
            ) : null}
            {focus.origin ? (
              <Chip label={focus.origin} variant="outlined" sx={{ height: 22 }} />
            ) : null}
            {focus.genres[0] ? (
              <Chip label={focus.genres[0]} variant="outlined" sx={{ height: 22 }} />
            ) : null}
            <Chip
              label={`${focus.degree} ${focus.degree === 1 ? "link" : "links"}`}
              variant="outlined"
              sx={{ height: 22, ml: "auto" }}
            />
          </Stack>
        </Paper>

        <Box
          component="section"
          id="all-branches"
          aria-label="All branches"
          sx={{
            mt: 3,
            scrollMarginTop: 16,
            borderTop: 1,
            borderColor: "divider",
            pt: 2,
            display: hiddenCount > 0 ? "block" : { sm: "none" },
          }}
        >
          <Stack
            direction="row"
            spacing={1}
            sx={{
              mb: 1.5,
              flexWrap: "wrap",
              alignItems: "baseline",
              justifyContent: "space-between",
            }}
          >
            <Typography
              variant="overline"
              sx={{ color: "text.disabled", letterSpacing: "0.28em" }}
            >
              All branches
            </Typography>
            <Typography
              variant="overline"
              sx={{ color: "text.disabled", fontSize: 9, letterSpacing: "0.14em" }}
            >
              {source.length} {source.length === 1 ? "branch" : "branches"}
              {allBranches
                ? ""
                : view.branchTotal > source.length
                  ? ` · ${view.branchTotal} total`
                  : ""}
            </Typography>
          </Stack>
          <Stack spacing={2}>
            {[
              { key: "ancestors" as const, label: "Ancestors", list: parents },
              { key: "descendants" as const, label: "Descendants", list: children },
            ].map(({ key, label, list }) => {
              const open = openSections[key];
              const visible = open ? list : list.slice(0, LIST_PREVIEW);
              return list.length ? (
                <Box key={key}>
                  <Typography
                    variant="overline"
                    sx={{
                      display: "block",
                      mb: 0.5,
                      color: "text.disabled",
                      fontSize: 9,
                      letterSpacing: "0.2em",
                    }}
                  >
                    {label} · {list.length}
                  </Typography>
                  <List
                    sx={{
                      display: "grid",
                      gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: "1fr 1fr 1fr" },
                      columnGap: 3,
                      rowGap: 0.5,
                      py: 0,
                    }}
                  >
                    {visible.map((branch) => (
                      <ListItem key={branch.card.id} disablePadding>
                        <ListItemButton
                          onClick={() => travel(branch.card.id)}
                          disabled={pending}
                          sx={{
                            borderRadius: 2,
                            px: 0.75,
                            py: 0.75,
                            gap: 1.25,
                            alignItems: "center",
                          }}
                        >
                          <Box
                            sx={{
                              width: 32,
                              height: 32,
                              flexShrink: 0,
                              overflow: "hidden",
                              borderRadius: 1,
                              border: 1,
                              borderColor: "divider",
                            }}
                          >
                            <Portrait
                              card={branch.card}
                              className="h-full w-full object-cover"
                              monogramClassName="h-full w-full"
                            />
                          </Box>
                          <Box sx={{ minWidth: 0, flex: 1 }}>
                            <Typography
                              variant="h6"
                              sx={{
                                fontSize: "0.9375rem",
                                lineHeight: 1.2,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                color: "text.primary",
                              }}
                            >
                              {branch.card.name}
                            </Typography>
                            <Typography
                              variant="overline"
                              sx={{
                                display: "block",
                                color: "text.disabled",
                                fontSize: 9,
                                letterSpacing: "0.1em",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {[branch.card.era, branch.card.genres[0]]
                                .filter(Boolean)
                                .join(" · ") || branch.card.bucketLabel}
                            </Typography>
                          </Box>
                          <Box
                            sx={{
                              width: 6,
                              height: 6,
                              flexShrink: 0,
                              borderRadius: "50%",
                              backgroundColor: bucketColor(branch.card.bucket),
                            }}
                          />
                        </ListItemButton>
                      </ListItem>
                    ))}
                  </List>
                  {list.length > LIST_PREVIEW ? (
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => toggleSection(key)}
                      disabled={loadingAll && !allBranches}
                      sx={{ mt: 1 }}
                    >
                      {open ? "Show less" : loadingAll ? "Loading…" : `Show all ${list.length}`}
                    </Button>
                  ) : null}
                </Box>
              ) : null;
            })}
          </Stack>
        </Box>
      </Container>
    </Box>
  );
}
