"use client";

import type { ReactNode } from "react";
import { createTheme, MantineProvider, type MantineColorsTuple } from "@mantine/core";

/**
 * Mantine theme that keeps the Lineage palette: coal surfaces, bone type and
 * an ember accent. The rest of the app still uses Tailwind; Mantine owns the
 * components we have migrated.
 */

const ember: MantineColorsTuple = [
  "#fdf4e6",
  "#f8e6c8",
  "#eed3a2",
  "#e5bf79",
  "#ddaf58",
  "#e8a33d",
  "#cf8f2e",
  "#b27924",
  "#94631c",
  "#764e14",
];

const bone: MantineColorsTuple = [
  "#faf6ee",
  "#f2ead8",
  "#e4dac5",
  "#d5c8ae",
  "#c8b89b",
  "#b9a785",
  "#a08f70",
  "#86775c",
  "#6c5f4a",
  "#544a3a",
];

const dark: MantineColorsTuple = [
  "#d8d4cb",
  "#bdb8ad",
  "#9d988d",
  "#77736a",
  "#56534c",
  "#2a2721",
  "#1d1b17",
  "#141310",
  "#0c0b09",
  "#050504",
];

const theme = createTheme({
  primaryColor: "ember",
  fontFamily:
    'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  headings: {
    fontFamily:
      '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
  },
  colors: { ember, bone, dark },
  defaultRadius: "md",
});

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <MantineProvider theme={theme} defaultColorScheme="dark">
      {children}
    </MantineProvider>
  );
}
