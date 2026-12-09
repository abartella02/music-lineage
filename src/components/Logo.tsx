import { Box, Flex } from "@chakra-ui/react";

/** A small printer's mark: two crossed rules inside a double-ruled roundel. */
export default function Logo() {
  return (
    <Flex
      position="relative"
      h="38px"
      w="38px"
      flexShrink={0}
      align="center"
      justify="center"
      border="1px solid"
      borderColor="ink.900"
      borderRadius="full"
      bg="paper.50"
      boxShadow="0 0 0 3px rgba(250, 246, 236, 0.9), 0 0 0 4px rgba(27, 24, 19, 0.18)"
      aria-hidden="true"
    >
      <Box position="absolute" h="1px" w="20px" transform="rotate(-45deg)" bg="rust.500" opacity={0.9} />
      <Box position="absolute" h="1px" w="20px" transform="rotate(45deg)" bg="ink.700" opacity={0.6} />
      <Box h="5px" w="5px" borderRadius="full" bg="ink.900" />
    </Flex>
  );
}
