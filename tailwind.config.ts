import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#070c16",
        night: "#0b1220",
        coal: "#101a2c",
        ash: "#16233a",
        smoke: "#1f2d45",
        line: "#22314b",
        bone: "#e8eef8",
        parchment: "#a7b6cd",
        steel: "#7d8ea9",
        ember: "#f5a524",
        cyan: "#38d6d0",
        acid: "#57d9a3",
        rust: "#ff6b6b",
      },
      fontFamily: {
        display: ["var(--font-display)", "Bahnschrift", "Segoe UI", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "Cascadia Mono", "Consolas", "ui-monospace", "monospace"],
      },
      boxShadow: {
        card: "0 0 0 1px rgba(31, 45, 69, 0.55), 0 18px 44px rgba(0, 0, 0, 0.42)",
        amber: "0 0 22px rgba(245, 165, 36, 0.14)",
        cyan: "0 0 22px rgba(56, 214, 208, 0.14)",
      },
    },
  },
  plugins: [],
};

export default config;
