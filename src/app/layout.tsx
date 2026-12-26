import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "@fontsource-variable/archivo/wdth.css";

import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SameTag", template: "%s, SameTag" },
  description: "This coat costs a smaller one. Or nothing. Just take it. A coat swap for free clothing closets.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#8fc0dc",
};

/**
 * The front page starts inside the hole of a tag, once per visit. That has to
 * be known before the first picture is painted, so it cannot wait for React.
 */
const WAY_IN = `try{if(/^\\/(practice)?$/.test(location.pathname)&&!location.hash&&!sessionStorage.getItem("sametag:opened")&&!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.dataset.opening=""}catch{}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The script adds an attribute that React did not write.
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: WAY_IN }} />
        {children}
      </body>
    </html>
  );
}
