import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Providers from "./providers";
import "./globals.css";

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
  themeColor: "#080711",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className="dark">
      <body className="arcade-shell min-h-screen">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
