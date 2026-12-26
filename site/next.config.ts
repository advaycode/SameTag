import path from "node:path";

import type { NextConfig } from "next";

/**
 * The copy on GitHub Pages: files only. It has no server, so it is always the
 * practice closet, and that runs in the page (see closet/). `npm run site:build`
 * makes it, and sets the two names below.
 */
const config: NextConfig = {
  output: "export",
  basePath: process.env.NEXT_PUBLIC_SAMETAG_BASE,
  // A folder for each page, which every plain web server understands.
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: { root: path.resolve(process.cwd()) },
  reactStrictMode: true,
  env: { NEXT_PUBLIC_SAMETAG_NO_SERVER: "1" },
};

export default config;
