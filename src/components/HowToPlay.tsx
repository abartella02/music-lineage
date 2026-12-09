"use client";

import { Box, Flex, Heading, Stack, Text } from "@chakra-ui/react";
import Dialog from "./Dialog";

type HowToPlayProps = {
  open: boolean;
  onClose: () => void;
};

const steps = [
  {
    title: "Read the two names",
    body: "Every daily puzzle drops you between two artists who seem worlds apart. Your job is to build a bridge of influence between them.",
  },
  {
    title: "Add an artist",
    body: "Type any artist you know. If they have a real influence link — in either direction — to someone already on the board, the line draws itself. If not, the name still lands on the board, unattached, and still counts as a move.",
  },
  {
    title: "Close the chain",
    body: "When your additions connect the two starting artists, the puzzle is solved. Fewer moves is better; par is the shortest route we know of.",
  },
];

function Chip({ children, accent = false }: { children: string; accent?: boolean }) {
  return (
    <Box
      as="span"
      display="inline-flex"
      alignItems="center"
      px={3}
      py={1}
      border="1px solid"
      borderColor={accent ? "moss.500/45" : "ink.900/20"}
      bg={accent ? "moss.50" : "paper.50"}
      color={accent ? "moss.700" : "ink.800"}
      borderRadius="full"
      fontSize="13px"
      lineHeight="1.5"
    >
      {children}
    </Box>
  );
}

export default function HowToPlay({ open, onClose }: HowToPlayProps) {
  return (
    <Dialog open={open} onClose={onClose} eyebrow="The rules" title="How to play">
      <Stack gap={5}>
        <Text fontSize="sm" lineHeight="1.7" color="ink.700">
          <Box as="span" fontWeight="600" color="ink.900">
            Lineage
          </Box>{" "}
          is a daily chain puzzle about musical influence. You do not need to spell anything
          cleverly — you need to know who borrowed from whom.
        </Text>

        <Stack gap={4}>
          {steps.map((step, index) => (
            <Flex key={step.title} gap={3}>
              <Flex
                mt="2px"
                h={7}
                w={7}
                flexShrink={0}
                align="center"
                justify="center"
                border="1px solid"
                borderColor="rust.500/45"
                borderRadius="full"
                bg="rust.50"
                fontFamily="mono"
                fontSize="11px"
                color="rust.700"
              >
                {index + 1}
              </Flex>
              <Box>
                <Heading as="h3" fontFamily="heading" fontWeight="600" fontSize="sm" color="ink.900">
                  {step.title}
                </Heading>
                <Text mt={1} fontSize="13px" lineHeight="1.7" color="ink.600">
                  {step.body}
                </Text>
              </Box>
            </Flex>
          ))}
        </Stack>

        <Box border="1px solid" borderColor="ink.900/15" bg="paper.200" p={4}>
          <Text mb={3} textStyle="eyebrow" color="ink.500">
            Example
          </Text>
          <Flex flexWrap="wrap" align="center" gap={2}>
            <Chip>Metallica</Chip>
            <Text as="span" fontFamily="mono" color="rust.600">
              →
            </Text>
            <Chip accent>Black Sabbath</Chip>
            <Text as="span" fontFamily="mono" color="rust.600">
              →
            </Text>
            <Chip>The Beatles</Chip>
          </Flex>
          <Text mt={3} fontSize="13px" lineHeight="1.7" color="ink.600">
            Sabbath were inspired by the Beatles, and Sabbath inspired Metallica. One name is
            enough to connect the two corners.
          </Text>
        </Box>

        <Stack gap={2} fontSize="13px" lineHeight="1.7" color="ink.600">
          <Text>
            <Box as="span" textStyle="label" color="rust.700">
              Direction
            </Box>{" "}
            — a link counts whichever way the influence flowed. Each arrow points from the
            influencer to the artist they shaped.
          </Text>
          <Text>
            <Box as="span" textStyle="label" color="rust.700">
              Board
            </Box>{" "}
            — drag any placed name to rearrange the web. The two ends stay pinned to their sides.
          </Text>
          <Text>
            <Box as="span" textStyle="label" color="rust.700">
              Hints
            </Box>{" "}
            — three per puzzle. A hint points to a real next step, not necessarily the shortest
            one.
          </Text>
          <Text>
            <Box as="span" textStyle="label" color="rust.700">
              Practice
            </Box>{" "}
            — unlimited random pairs, no streak, no waiting for midnight. Pick a difficulty from{" "}
            <Box as="span" color="ink.800">
              household
            </Box>{" "}
            down to{" "}
            <Box as="span" color="ink.800">
              impossible
            </Box>
            ; deeper buckets draw from artists far fewer people could name.
          </Text>
        </Stack>

        <Text
          borderTop="1px solid"
          borderColor="ink.900/15"
          pt={4}
          fontSize="11px"
          lineHeight="1.7"
          color="ink.500"
        >
          Links come from published interviews, liner notes, and music histories — a small curated
          core plus a larger dataset of documented influence claims. The graph is deliberately
          opinionated; if a connection feels missing, it probably is.
        </Text>
      </Stack>
    </Dialog>
  );
}
