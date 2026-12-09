"use client";

import { useEffect, useState } from "react";
import { Box, Button, Flex, HStack, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import Dialog from "./Dialog";
import type { PathStep } from "@/lib/engine/types";
import type { Stats } from "@/lib/storage";

type WinDialogProps = {
  open: boolean;
  onClose: () => void;
  solved: boolean;
  practice: boolean;
  number: number | null;
  moves: number;
  par: number;
  hints: number;
  path: PathStep[];
  stats: Stats | null;
  shareText: string;
  onPractice: () => void;
};

function useCountdown(active: boolean): string {
  const [label, setLabel] = useState("--:--:--");

  useEffect(() => {
    if (!active) return;
    const tick = () => {
      const now = new Date();
      const next = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
      );
      const remaining = Math.max(0, next - now.getTime());
      const hours = Math.floor(remaining / 3_600_000);
      const minutes = Math.floor((remaining % 3_600_000) / 60_000);
      const seconds = Math.floor((remaining % 60_000) / 1000);
      setLabel(
        `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(
          seconds,
        ).padStart(2, "0")}`,
      );
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [active]);

  return label;
}

export default function WinDialog({
  open,
  onClose,
  solved,
  practice,
  number,
  moves,
  par,
  hints,
  path,
  stats,
  shareText,
  onPractice,
}: WinDialogProps) {
  const [copied, setCopied] = useState(false);
  const countdown = useCountdown(open && !practice);

  useEffect(() => {
    if (!open) setCopied(false);
  }, [open]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const perfect = solved && moves <= par;
  const title = solved ? (perfect ? "Perfect line." : "Connected.") : "The route.";

  return (
    <Dialog
      open={open}
      onClose={onClose}
      eyebrow={practice ? "Practice pair" : `Daily #${number ?? "—"}`}
      title={title}
    >
      <Stack gap={5}>
        <Flex flexWrap="wrap" align="baseline" gapX={4} gapY={1}>
          <Text textStyle="stat" color="ink.600">
            {solved
              ? `${moves} ${moves === 1 ? "move" : "moves"}`
              : `${moves} ${moves === 1 ? "move" : "moves"} made`}
            <Box as="span" mx={2} color="ink.900/25">
              /
            </Box>
            par {par}
          </Text>
          {hints > 0 ? (
            <Text textStyle="stat" color="rust.600">
              {hints} {hints === 1 ? "hint" : "hints"}
            </Text>
          ) : null}
        </Flex>

        <Box>
          <Text mb={2} textStyle="eyebrow" color="ink.500">
            {solved ? "Your chain" : "Shortest route"}
          </Text>
          <Flex flexWrap="wrap" align="center" gapX={2} gapY={2}>
            {path.map((step, position) => (
              <Flex key={`${step.id}-${position}`} align="center" gap={2}>
                {position > 0 ? (
                  <Text as="span" fontFamily="mono" color="rust.600">
                    →
                  </Text>
                ) : null}
                <Box
                  as="span"
                  border="1px solid"
                  borderColor="ink.900/20"
                  bg={position === 0 || position === path.length - 1 ? "ink.900" : "paper.50"}
                  color={position === 0 || position === path.length - 1 ? "paper.50" : "ink.900"}
                  px={3}
                  py={1}
                  borderRadius="2px"
                  borderLeftWidth="3px"
                  borderLeftColor={
                    position === 0 ? "rust.500" : position === path.length - 1 ? "moss.500" : "rust.500/60"
                  }
                  fontFamily="heading"
                  fontSize="sm"
                  lineHeight="1.6"
                >
                  {step.name}
                </Box>
              </Flex>
            ))}
          </Flex>
        </Box>

        {stats && !practice ? (
          <HStack
            gap={4}
            borderY="1px solid"
            borderColor="ink.900/15"
            py={3}
            flexWrap="wrap"
            textStyle="stat"
            color="ink.600"
          >
            <Text as="span">
              <Box as="span" color="rust.600">
                ✦
              </Box>{" "}
              {stats.streak} streak
            </Text>
            <Text as="span">{stats.solved} solved</Text>
            <Text as="span">best {stats.maxStreak}</Text>
          </HStack>
        ) : null}

        {!practice ? (
          <Text textStyle="stat" color="ink.500">
            Next puzzle in{" "}
            <Box as="span" color="ink.900">
              {countdown}
            </Box>{" "}
            UTC
          </Text>
        ) : null}

        <Stack gap={2}>
          <Button
            type="button"
            onClick={copy}
            w="full"
            px={5}
            py={3}
            borderRadius="full"
            bg="ink.900"
            color="paper.50"
            fontFamily="mono"
            fontSize="10px"
            letterSpacing="0.16em"
            textTransform="uppercase"
            _hover={{ bg: "rust.600" }}
          >
            {copied ? "Copied to clipboard ✓" : "Copy result"}
          </Button>
          <SimpleGrid columns={2} gap={2}>
            <Button
              type="button"
              onClick={onPractice}
              variant="outline"
              borderColor="ink.900/30"
              bg="paper.50"
              borderRadius="full"
              fontFamily="mono"
              fontSize="9px"
              letterSpacing="0.14em"
              textTransform="uppercase"
              color="ink.800"
              _hover={{ borderColor: "rust.500", color: "rust.700", bg: "rust.50" }}
            >
              Practice pair
            </Button>
            <Button
              type="button"
              onClick={onClose}
              variant="outline"
              borderColor="ink.900/25"
              bg="paper.50"
              borderRadius="full"
              fontFamily="mono"
              fontSize="9px"
              letterSpacing="0.14em"
              textTransform="uppercase"
              color="ink.600"
              _hover={{ borderColor: "ink.900", color: "ink.900", bg: "ink.900/6" }}
            >
              Back to board
            </Button>
          </SimpleGrid>
        </Stack>
      </Stack>
    </Dialog>
  );
}
