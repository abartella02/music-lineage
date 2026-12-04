import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#0c0b09",
        coal: "#141310",
        ash: "#1d1b17",
        smoke: "#2a2721",
        bone: "#f2ead8",
        parchment: "#d9cfb8",
        ember: "#e8a33d",
        acid: "#b6e36b",
        rust: "#c2542f",
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        card: "0 1px 0 rgba(242,234,216,0.06) inset, 0 18px 40px rgba(0,0,0,0.35)",
      },
    },
  },
  plugins: [],
};

export default config;
