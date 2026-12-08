import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";

import "../styles.css";

export const metadata: Metadata = {
  title: "SAR Mapper",
  appleWebApp: { title: "SAR Mapper" },
  icons: {
    icon: [
      { url: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    shortcut: "/favicon.ico",
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
  manifest: "/site.webmanifest",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@300;400;500&family=Hanken+Grotesk:wght@300;400;500;600;700&family=Instrument+Serif:ital@0;1&display=swap"
        />
        {/* Machine-readable entry points for LLMs and agents (see /llms.txt). */}
        <link
          rel="alternate"
          type="text/markdown"
          href="/data.md"
          title="Lost-person behavior data (Markdown)"
        />
        <link
          rel="help"
          type="text/plain"
          href="/llms.txt"
          title="Instructions for LLMs and agents"
        />
      </head>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
