import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { ColorSchemeScript, mantineHtmlProps } from "@mantine/core";
import "@mantine/core/styles.layer.css";
import "./globals.css";
import Providers from "./providers";

export const metadata: Metadata = {
  title: "Lineage — the daily influence chain",
  description:
    "Connect two artists through the music that shaped them. A daily puzzle about influence, not spelling.",
  openGraph: {
    title: "Lineage — the daily influence chain",
    description: "Connect two artists through the music that shaped them.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#0c0b09",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" {...mantineHtmlProps}>
      <head>
        <ColorSchemeScript defaultColorScheme="dark" />
      </head>
      <body className="paper min-h-screen">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
