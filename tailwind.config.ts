import type { Config } from "tailwindcss";
import { heroui } from "@heroui/react";

const config: Config = {
  content: [
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
    "./node_modules/@heroui/theme/dist/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        ink: "#080711",
        void: "#0e0b1f",
        panel: "#120f26",
        panel2: "#191435",
        fog: "#f4efff",
        muted: "#a49bce",
        magenta: "#ff2fa8",
        hot: "#ff3dbb",
        cyan: "#24e5ff",
        lime: "#c6ff4a",
        violet: "#8b5cf6",
        rust: "#ff5470",
        // Legacy aliases keep the remaining surfaces on the same palette.
        coal: "#120f26",
        ash: "#1b1636",
        bone: "#f4efff",
        parchment: "#cfc7ef",
        ember: "#ff2fa8",
        acid: "#c6ff4a",
      },
      fontFamily: {
        display: [
          "var(--font-display)",
          "Arial Black",
          "Helvetica Neue",
          "Segoe UI",
          "system-ui",
          "sans-serif",
        ],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "Consolas", "monospace"],
      },
      boxShadow: {
        card: "0 1px 0 rgba(255,255,255,0.06) inset, 0 24px 60px rgba(0,0,0,0.55)",
        neon: "0 0 0 1px rgba(255,47,168,0.35), 0 0 34px rgba(255,47,168,0.22)",
        cyan: "0 0 0 1px rgba(36,229,255,0.35), 0 0 34px rgba(36,229,255,0.18)",
        lime: "0 0 0 1px rgba(198,255,74,0.32), 0 0 30px rgba(198,255,74,0.16)",
      },
      backgroundImage: {
        "arcade-glow":
          "radial-gradient(90% 120% at 15% 0%, rgba(255,47,168,0.16), transparent 60%), radial-gradient(80% 100% at 90% 8%, rgba(36,229,255,0.12), transparent 62%)",
      },
      keyframes: {
        "pulse-dot": {
          "0%, 100%": { opacity: "1", transform: "scale(1)" },
          "50%": { opacity: "0.45", transform: "scale(0.72)" },
        },
        "float-slow": {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-6px)" },
        },
        shimmer: {
          "0%": { backgroundPosition: "0% 50%" },
          "100%": { backgroundPosition: "200% 50%" },
        },
      },
      animation: {
        "pulse-dot": "pulse-dot 1.8s ease-in-out infinite",
        "float-slow": "float-slow 6s ease-in-out infinite",
        shimmer: "shimmer 3.5s linear infinite",
      },
    },
  },
  plugins: [
    heroui({
      themes: {
        dark: {
          layout: {
            radius: {
              small: "0.5rem",
              medium: "0.85rem",
              large: "1.35rem",
            },
            boxShadow: {
              small: "0 0 0 1px rgba(255,255,255,0.05), 0 8px 24px rgba(0,0,0,0.45)",
              medium: "0 0 0 1px rgba(255,255,255,0.06), 0 18px 42px rgba(0,0,0,0.5)",
              large: "0 0 0 1px rgba(255,255,255,0.07), 0 34px 80px rgba(0,0,0,0.6)",
            },
          },
          colors: {
            background: "#080711",
            foreground: "#f4efff",
            focus: "#24e5ff",
            overlay: "#080711",
            divider: "rgba(244,239,255,0.12)",
            content1: "#100c22",
            content2: "#16112e",
            content3: "#1d1738",
            content4: "#261e4a",
            default: {
              DEFAULT: "#241d44",
              foreground: "#f4efff",
            },
            primary: {
              DEFAULT: "#ff2fa8",
              foreground: "#080711",
            },
            secondary: {
              DEFAULT: "#24e5ff",
              foreground: "#080711",
            },
            success: {
              DEFAULT: "#c6ff4a",
              foreground: "#080711",
            },
            warning: {
              DEFAULT: "#ffd166",
              foreground: "#080711",
            },
            danger: {
              DEFAULT: "#ff5470",
              foreground: "#080711",
            },
          },
        },
      },
    }),
  ],
};

export default config;
