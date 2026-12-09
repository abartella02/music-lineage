"use client";

import { useRef, useState, type ReactNode } from "react";
import { useServerInsertedHTML } from "next/navigation";
import {
  createDOMRenderer,
  RendererProvider,
  renderToStyleElements,
} from "@griffel/react";
import {
  createLightTheme,
  FluentProvider,
  type BrandVariants,
  type Theme,
} from "@fluentui/react-components";

/**
 * A calm, azure-led brand ramp. Fluent derives the interaction states from
 * these stops, so the ramp stays luminous instead of turning muddy.
 */
const studioBrand: BrandVariants = {
  10: "#031926",
  20: "#07293b",
  30: "#0a394f",
  40: "#0b4963",
  50: "#0c5977",
  60: "#0b6a8b",
  70: "#087b9f",
  80: "#078db2",
  90: "#119fc3",
  100: "#2fb0d1",
  110: "#55c0dc",
  120: "#7bcfe6",
  130: "#9ddcef",
  140: "#bee8f5",
  150: "#d9f2fa",
  160: "#eefafd",
};

const base = createLightTheme(studioBrand);

/**
 * The studio theme keeps Fluent's accessible defaults but softens the neutral
 * surfaces, rounds the cards and swaps in the Segoe UI / system stack.
 */
export const studioTheme: Theme = {
  ...base,
  fontFamilyBase:
    '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
  fontFamilyMonospace:
    '"Cascadia Code", "SFMono-Regular", Consolas, "Liberation Mono", monospace',
  borderRadiusSmall: "6px",
  borderRadiusMedium: "10px",
  borderRadiusLarge: "14px",
  borderRadiusXLarge: "20px",
  colorNeutralBackground1: "#ffffff",
  colorNeutralBackground2: "#f7f8fa",
  colorNeutralBackground3: "#eef1f5",
  colorNeutralBackground4: "#e6eaf0",
  colorNeutralForeground1: "#1f2328",
  colorNeutralForeground2: "#414750",
  colorNeutralForeground3: "#69707a",
  colorNeutralForeground4: "#8a929d",
  colorNeutralStroke1: "#dfe4ea",
  colorNeutralStroke2: "#e9edf1",
  colorNeutralStroke3: "#f0f3f6",
  colorNeutralStrokeAccessible: "#aeb6c1",
  colorNeutralShadowAmbient: "rgba(31, 35, 40, 0.08)",
  colorNeutralShadowKey: "rgba(31, 35, 40, 0.12)",
  shadow4: "0 2px 4px rgba(31, 35, 40, 0.05), 0 8px 24px rgba(31, 35, 40, 0.06)",
  shadow8: "0 4px 8px rgba(31, 35, 40, 0.05), 0 16px 42px rgba(31, 35, 40, 0.09)",
  shadow16: "0 8px 16px rgba(31, 35, 40, 0.06), 0 26px 60px rgba(31, 35, 40, 0.11)",
};

export default function Providers({ children }: { children: ReactNode }) {
  // One Griffel renderer per request/instance so SSR styles can be collected
  // and rehydrated instead of flashing unstyled components.
  const [renderer] = useState(() => createDOMRenderer());
  const didRenderRef = useRef(false);

  useServerInsertedHTML(() => {
    // Next calls this once per streaming flush; renderToStyleElements returns
    // the whole stylesheet every time, so only emit it on the first flush.
    if (didRenderRef.current) return;
    didRenderRef.current = true;
    return <>{renderToStyleElements(renderer)}</>;
  });

  return (
    <RendererProvider renderer={renderer}>
      <FluentProvider
        theme={studioTheme}
        style={{ minHeight: "100vh", backgroundColor: "transparent" }}
      >
        {children}
      </FluentProvider>
    </RendererProvider>
  );
}
