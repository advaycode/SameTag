import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { WAY_IN } from "@/lib/client/address";

import "@fontsource-variable/archivo/wdth.css";

import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SameTag", template: "%s, SameTag" },
  description: "Take a free coat. Bring a small one for a kid, if you have one. A coat swap for free clothing closets.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#8fc0dc",
};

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
