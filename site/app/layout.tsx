import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { WAY_IN, asset } from "@/lib/client/address";

import "@fontsource-variable/archivo/wdth.css";

import "@/app/globals.css";

import { InThisPage } from "./InThisPage";
import { HIDDEN, WHOSE } from "./was-here";

const description = "Take a free coat. Bring a small one for a kid, if you have one. A coat swap for free clothing closets, to try out in your browser.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SAMETAG_SITE ?? "http://localhost"),
  title: { default: "SameTag", template: "%s, SameTag" },
  description,
  icons: { icon: { url: asset("/icon.svg"), type: "image/svg+xml", sizes: "any" } },
  openGraph: { title: "SameTag", description, type: "website", url: asset("/"), images: [{ url: asset("/card.jpg"), width: 1200, height: 630, alt: "Take a coat. Bring a small one. Four steps, next to a paper tag with a small coat cut out of it" }] },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#8fc0dc",
};

/** The same rules the server sends with every page, and one more: this copy asks nobody else for anything. */
const RULES = [
  "default-src 'self'",
  "img-src 'self' blob: data:",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "connect-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The script adds an attribute that React did not write.
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta httpEquiv="Content-Security-Policy" content={RULES} />
        <meta name="referrer" content="no-referrer" />
        <style dangerouslySetInnerHTML={{ __html: HIDDEN }} />
      </head>
      <body>
        <script dangerouslySetInnerHTML={{ __html: WAY_IN + WHOSE }} />
        <InThisPage>{children}</InThisPage>
      </body>
    </html>
  );
}
