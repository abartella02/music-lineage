"use client";

import type { ReactNode } from "react";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider, createTheme } from "@mui/material/styles";

/**
 * MUI owns the component styling on this branch: the theme carries the Lineage
 * palette and type, and components keep their Material structure and spacing.
 */

const display =
  '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';
const sans =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

const theme = createTheme({
  palette: {
    mode: "dark",
    primary: { main: "#e8a33d", contrastText: "#0c0b09" },
    secondary: { main: "#b6e36b", contrastText: "#0c0b09" },
    error: { main: "#c2542f" },
    background: { default: "#0c0b09", paper: "#141310" },
    text: { primary: "#f2ead8", secondary: "#d9cfb8" },
    divider: "rgba(242,234,216,0.15)",
  },
  typography: {
    fontFamily: sans,
    h4: { fontFamily: display, fontWeight: 400, letterSpacing: "-0.01em" },
    h5: { fontFamily: display, fontWeight: 400 },
    h6: { fontFamily: display, fontWeight: 400 },
    button: {
      textTransform: "uppercase",
      letterSpacing: "0.12em",
      fontWeight: 600,
      fontSize: "0.7rem",
    },
  },
  shape: { borderRadius: 14 },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiDialog: {
      styleOverrides: {
        paper: {
          backgroundImage: "none",
          border: "1px solid rgba(242,234,216,0.15)",
        },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          textTransform: "uppercase",
          letterSpacing: "0.12em",
          fontSize: "0.65rem",
        },
      },
    },
    MuiTextField: {
      defaultProps: { variant: "outlined" },
    },
  },
});

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <AppRouterCacheProvider options={{ key: "mui" }}>
      <ThemeProvider theme={theme}>
        <CssBaseline enableColorScheme />
        {children}
      </ThemeProvider>
    </AppRouterCacheProvider>
  );
}
