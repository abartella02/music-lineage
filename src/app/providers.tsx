"use client";

import type { ReactNode } from "react";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider, createTheme } from "@mui/material/styles";

/**
 * MUI owns the visual system on this branch: the palette, type scale, surfaces,
 * form controls, buttons, chips and global CSS all come from this theme. Tailwind
 * is still present for layout utilities in a few graph-specific components.
 */

const display =
  '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';
const mono = '"SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace';
const sans =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

const paperBorder = "rgba(242,234,216,0.12)";
const muted = "rgba(242,234,216,0.62)";
const faint = "rgba(242,234,216,0.38)";

const theme = createTheme({
  palette: {
    mode: "dark",
    primary: { main: "#e8a33d", light: "#f2c57a", dark: "#c9821f", contrastText: "#0c0b09" },
    secondary: { main: "#b6e36b", light: "#d0f09a", dark: "#8fbb43", contrastText: "#0c0b09" },
    error: { main: "#c2542f", light: "#d97a5a" },
    success: { main: "#b6e36b" },
    background: { default: "#0c0b09", paper: "#141310" },
    text: { primary: "#f2ead8", secondary: muted, disabled: faint },
    divider: paperBorder,
  },
  typography: {
    fontFamily: sans,
    h1: { fontFamily: display, fontWeight: 400, letterSpacing: "-0.02em", lineHeight: 1 },
    h2: { fontFamily: display, fontWeight: 400, letterSpacing: "-0.015em" },
    h3: { fontFamily: display, fontWeight: 400 },
    h4: { fontFamily: display, fontWeight: 400, letterSpacing: "-0.01em" },
    h5: { fontFamily: display, fontWeight: 400 },
    h6: { fontFamily: display, fontWeight: 400 },
    subtitle1: { fontWeight: 600 },
    subtitle2: { fontWeight: 600 },
    body2: { lineHeight: 1.65 },
    button: {
      fontFamily: mono,
      textTransform: "uppercase",
      letterSpacing: "0.12em",
      fontWeight: 600,
      fontSize: "0.65rem",
    },
    overline: {
      fontFamily: mono,
      textTransform: "uppercase",
      letterSpacing: "0.24em",
      fontSize: "0.6rem",
      lineHeight: 1.8,
    },
    caption: { fontFamily: mono, letterSpacing: "0.08em" },
  },
  shape: { borderRadius: 14 },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          minHeight: "100vh",
          margin: 0,
          color: "#f2ead8",
          backgroundColor: "#0c0b09",
          backgroundImage:
            "radial-gradient(120% 90% at 15% 0%, rgba(232,163,61,0.09), transparent 55%), radial-gradient(90% 70% at 90% 10%, rgba(109,132,96,0.08), transparent 60%), linear-gradient(180deg, #141310 0%, #0c0b09 100%)",
          WebkitFontSmoothing: "antialiased",
          textRendering: "optimizeLegibility",
        },
        "::selection": { backgroundColor: "#e8a33d", color: "#0c0b09" },
        "input::placeholder, textarea::placeholder": { color: "rgba(217,207,184,0.38)" },
        "*::-webkit-scrollbar": { width: 8, height: 8 },
        "*::-webkit-scrollbar-thumb": { background: "#2a2721", borderRadius: 999 },
        "*::-webkit-scrollbar-track": { background: "transparent" },
      },
    },
    MuiAppBar: {
      defaultProps: { color: "transparent", elevation: 0 },
      styleOverrides: {
        root: { backgroundImage: "none", backgroundColor: "transparent", boxShadow: "none" },
      },
    },
    MuiToolbar: {
      styleOverrides: {
        root: { minHeight: 64, paddingLeft: 0, paddingRight: 0 },
      },
    },
    MuiContainer: {
      defaultProps: { maxWidth: "lg" },
    },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: {
          backgroundImage: "none",
          backgroundColor: "#141310",
          border: `1px solid ${paperBorder}`,
          borderRadius: 16,
        },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          borderRadius: 999,
          paddingInline: 16,
          paddingBlock: 7,
          minWidth: 0,
          fontFamily: mono,
          textTransform: "uppercase",
          letterSpacing: "0.12em",
          fontWeight: 600,
          fontSize: "0.65rem",
        },
        contained: {
          backgroundColor: "#e8a33d",
          color: "#0c0b09",
          "&:hover": { backgroundColor: "#f2c57a" },
        },
        outlined: {
          borderColor: "rgba(242,234,216,0.16)",
          color: "rgba(242,234,216,0.72)",
          "&:hover": {
            borderColor: "rgba(242,234,216,0.35)",
            backgroundColor: "rgba(242,234,216,0.04)",
          },
        },
        text: {
          color: "rgba(242,234,216,0.55)",
          "&:hover": { color: "#f2ead8", backgroundColor: "rgba(242,234,216,0.04)" },
        },
        sizeSmall: { paddingInline: 12, paddingBlock: 5, fontSize: "0.6rem" },
        sizeLarge: { paddingInline: 22, paddingBlock: 11, fontSize: "0.75rem" },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          border: `1px solid ${paperBorder}`,
          color: "rgba(242,234,216,0.72)",
          "&:hover": { color: "#f2ead8", backgroundColor: "rgba(242,234,216,0.06)" },
        },
      },
    },
    MuiToggleButtonGroup: {
      styleOverrides: {
        root: {
          border: `1px solid ${paperBorder}`,
          borderRadius: 999,
          padding: 2,
          gap: 2,
          backgroundColor: "rgba(20,19,16,0.85)",
        },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          border: 0,
          borderRadius: 999,
          padding: "6px 12px",
          fontFamily: mono,
          fontSize: "0.6rem",
          letterSpacing: "0.12em",
          color: "rgba(242,234,216,0.5)",
          "&:hover": { color: "#f2ead8", backgroundColor: "rgba(242,234,216,0.06)" },
          "&.Mui-selected": {
            backgroundColor: "#f2ead8",
            color: "#0c0b09",
            "&:hover": { backgroundColor: "#f2ead8" },
          },
        },
      },
    },
    MuiTextField: {
      defaultProps: { variant: "outlined" },
    },
    MuiInputBase: {
      styleOverrides: {
        input: { fontFamily: mono, letterSpacing: "0.06em" },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 999,
          backgroundColor: "rgba(20,19,16,0.9)",
          "& .MuiOutlinedInput-notchedOutline": { borderColor: paperBorder },
          "&:hover .MuiOutlinedInput-notchedOutline": {
            borderColor: "rgba(242,234,216,0.28)",
          },
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: "#e8a33d" },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          backgroundImage: "none",
          backgroundColor: "#141310",
          border: `1px solid ${paperBorder}`,
          boxShadow: "0 32px 100px rgba(0,0,0,0.62)",
        },
      },
    },
    MuiDialogTitle: { styleOverrides: { root: { padding: "24px 28px 12px" } } },
    MuiDialogContent: { styleOverrides: { root: { padding: "20px 28px 28px" } } },
    MuiDivider: {
      styleOverrides: { root: { borderColor: paperBorder } },
    },
    MuiChip: {
      defaultProps: { size: "small" },
      styleOverrides: {
        root: {
          height: 26,
          borderRadius: 999,
          border: `1px solid ${paperBorder}`,
          backgroundColor: "rgba(20,19,16,0.9)",
          color: "rgba(242,234,216,0.72)",
          fontFamily: mono,
          textTransform: "uppercase",
          letterSpacing: "0.1em",
          fontSize: "0.6rem",
        },
        outlined: { backgroundColor: "transparent" },
      },
    },
    MuiTypography: {
      styleOverrides: { root: { textWrap: "pretty" } },
    },
    MuiLink: {
      defaultProps: { underline: "none" },
      styleOverrides: { root: { color: "inherit" } },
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
