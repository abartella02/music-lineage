import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        // Studio light palette. The Fluent theme carries the same values.
        mist: "#f7f8fa",
        cloud: "#fbfcfd",
        paper: "#ffffff",
        fog: "#eef1f5",
        ink: "#1f2328",
        graphite: "#414750",
        slate: "#69707a",
        faint: "#6b7480",
        line: "#e3e7ec",
        "line-soft": "#eef1f5",
        azure: "#1f6feb",
        "azure-deep": "#1557c0",
        "azure-soft": "#eaf2ff",
        teal: "#0f766e",
        "teal-soft": "#e6f7f4",
        lavender: "#7c6fd6",
        "lavender-deep": "#5b4eb8",
        "lavender-soft": "#f1effc",
        amber: "#b45309",
        "amber-soft": "#fff7e6",
        rose: "#b4263c",
        "rose-soft": "#fdf0f2",
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(31,35,40,0.04), 0 12px 32px rgba(31,35,40,0.06)",
        soft: "0 1px 1px rgba(31,35,40,0.03), 0 6px 18px rgba(31,35,40,0.05)",
        lift: "0 2px 4px rgba(31,35,40,0.05), 0 20px 48px rgba(31,35,40,0.10)",
      },
      borderRadius: {
        "4xl": "2rem",
      },
    },
  },
  plugins: [],
};

export default config;
