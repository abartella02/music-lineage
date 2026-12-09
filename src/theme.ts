import { createSystem, defaultConfig, defineConfig } from "@chakra-ui/react";

/**
 * The broadsheet system: warm paper, dark ink, rust and moss accents.
 * Type is deliberately editorial — a serif for display and names, a
 * monospace for the small-caps furniture of the page.
 */
const config = defineConfig({
  globalCss: {
    "html, body": {
      bg: "paper.200",
      color: "ink.900",
    },
    body: {
      fontFamily: "body",
      backgroundImage:
        "radial-gradient(120% 85% at 8% 0%, rgba(180, 85, 45, 0.07), transparent 56%), radial-gradient(95% 70% at 100% 0%, rgba(95, 119, 66, 0.08), transparent 58%), linear-gradient(180deg, #faf6ec 0%, #f3eee3 100%)",
      backgroundAttachment: "fixed",
      minHeight: "100vh",
      textRendering: "optimizeLegibility",
    },
    "::selection": {
      bg: "rust.500",
      color: "paper.50",
    },
    "input::placeholder, textarea::placeholder": {
      color: "ink.400",
      opacity: 1,
    },
  },
  theme: {
    tokens: {
      colors: {
        paper: {
          50: { value: "#fdfaf3" },
          100: { value: "#faf6ec" },
          200: { value: "#f3eee3" },
          300: { value: "#e9dfcf" },
          400: { value: "#d9c9b2" },
          500: { value: "#bfae93" },
          600: { value: "#9c8a70" },
        },
        ink: {
          50: { value: "#f0ece3" },
          100: { value: "#ded7ca" },
          200: { value: "#c2b8a7" },
          300: { value: "#9c9080" },
          400: { value: "#776c5d" },
          500: { value: "#5a5247" },
          600: { value: "#443d33" },
          700: { value: "#2e2921" },
          800: { value: "#232019" },
          900: { value: "#1b1813" },
        },
        rust: {
          50: { value: "#fbf0e9" },
          100: { value: "#f4ddce" },
          200: { value: "#e7bba0" },
          300: { value: "#d9956d" },
          400: { value: "#c97445" },
          500: { value: "#b4552d" },
          600: { value: "#96441f" },
          700: { value: "#74351a" },
          800: { value: "#572a17" },
          900: { value: "#3d1f12" },
        },
        moss: {
          50: { value: "#eef2e7" },
          100: { value: "#dde6cf" },
          200: { value: "#c2d1a9" },
          300: { value: "#a1b681" },
          400: { value: "#81995f" },
          500: { value: "#647c45" },
          600: { value: "#4f6436" },
          700: { value: "#3e4f2b" },
          800: { value: "#303d22" },
          900: { value: "#242e1a" },
        },
        ochre: {
          50: { value: "#fbf4df" },
          500: { value: "#a67c24" },
        },
      },
      fonts: {
        heading: {
          value:
            'var(--font-display), "Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
        },
        body: {
          value:
            'var(--font-display), "Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
        },
        mono: {
          value:
            'var(--font-mono), "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace',
        },
      },
      shadows: {
        ticket: {
          value:
            "0 1px 0 rgba(255, 255, 255, 0.65) inset, 0 10px 22px -16px rgba(27, 24, 19, 0.6)",
        },
        card: {
          value:
            "0 1px 2px rgba(27, 24, 19, 0.07), 0 28px 60px -46px rgba(27, 24, 19, 0.65)",
        },
        rail: {
          value: "0 1px 0 rgba(255, 255, 255, 0.55) inset, 0 16px 40px -34px rgba(27, 24, 19, 0.55)",
        },
      },
    },
    textStyles: {
      eyebrow: {
        value: {
          fontFamily: "mono",
          fontSize: "10px",
          fontWeight: "500",
          letterSpacing: "0.24em",
          textTransform: "uppercase",
          lineHeight: "1.4",
        },
      },
      label: {
        value: {
          fontFamily: "mono",
          fontSize: "9px",
          fontWeight: "500",
          letterSpacing: "0.2em",
          textTransform: "uppercase",
          lineHeight: "1.4",
        },
      },
      stat: {
        value: {
          fontFamily: "mono",
          fontSize: "11px",
          fontWeight: "500",
          letterSpacing: "0.14em",
          textTransform: "uppercase",
          lineHeight: "1.5",
        },
      },
    },
  },
});

export const system = createSystem(defaultConfig, config);
