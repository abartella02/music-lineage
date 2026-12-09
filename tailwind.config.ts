import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  corePlugins: {
    // Chakra owns the reset. Tailwind's unlayered preflight otherwise overrides
    // Chakra's layered recipe padding and borders (e.g. button padding -> 0).
    preflight: false,
  },
  theme: {
    extend: {
      colors: {
        paper: "#f3eee3",
        "paper-50": "#fdfaf3",
        "paper-100": "#faf6ec",
        "paper-200": "#f3eee3",
        ink: "#1b1813",
        rust: "#b4552d",
        moss: "#647c45",
        ochre: "#a67c24",
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(27,24,19,0.07), 0 28px 60px -46px rgba(27,24,19,0.55)",
      },
    },
  },
  plugins: [],
};

export default config;
