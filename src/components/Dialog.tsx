"use client";

import type { ReactNode } from "react";
import { Box, CloseButton, Dialog as ChakraDialog, Portal, Text } from "@chakra-ui/react";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
};

/**
 * Paper-surface dialog. Chakra owns the focus trap, escape handling and
 * scroll lock, so the shell only supplies the broadsheet furniture.
 */
export default function Dialog({ open, onClose, title, eyebrow, children }: DialogProps) {
  return (
    <ChakraDialog.Root
      open={open}
      onOpenChange={(details) => {
        if (!details.open) onClose();
      }}
      placement="center"
      lazyMount
      unmountOnExit
    >
      <Portal>
        <ChakraDialog.Backdrop
          bg="rgba(27, 24, 19, 0.55)"
          backdropFilter="blur(4px)"
        />
        <ChakraDialog.Positioner padding={4}>
          <ChakraDialog.Content
            w="full"
            maxW="lg"
            maxH="90vh"
            overflowY="auto"
            className="scrollbar-thin"
            bg="paper.100"
            border="1px solid"
            borderColor="ink.900/30"
            borderRadius="sm"
            boxShadow="0 40px 90px -50px rgba(27, 24, 19, 0.9)"
            p={0}
          >
            <Box
              position="relative"
              px={6}
              pt={5}
              pb={4}
              borderBottom="3px double"
              borderColor="ink.900/40"
              bg="linear-gradient(180deg, rgba(253, 250, 243, 0.95), rgba(250, 246, 236, 0.7))"
            >
              {eyebrow ? (
                <Text textStyle="eyebrow" color="rust.600">
                  {eyebrow}
                </Text>
              ) : null}
              <ChakraDialog.Title
                mt={1}
                fontFamily="heading"
                fontWeight="normal"
                fontSize="3xl"
                lineHeight="1"
                letterSpacing="-0.02em"
                color="ink.900"
              >
                {title}
              </ChakraDialog.Title>
              <ChakraDialog.CloseTrigger asChild>
                <CloseButton
                  position="absolute"
                  top={4}
                  right={4}
                  size="sm"
                  borderRadius="full"
                  border="1px solid"
                  borderColor="ink.900/20"
                  color="ink.600"
                  _hover={{ borderColor: "ink.900", color: "ink.900", bg: "ink.900/6" }}
                />
              </ChakraDialog.CloseTrigger>
            </Box>
            <ChakraDialog.Body px={6} py={5}>
              {children}
            </ChakraDialog.Body>
          </ChakraDialog.Content>
        </ChakraDialog.Positioner>
      </Portal>
    </ChakraDialog.Root>
  );
}
