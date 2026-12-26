import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Hosts the browser may load AI result images from: Clothsy's own, and those
 * in SAMETAG_RESULT_HOSTS. Read when the app is built, so set it before that.
 */
function resultImageSources(): string {
  return ["*.fabricvton.com", ...(process.env.SAMETAG_RESULT_HOSTS ?? "").split(",")]
    .map((host) => host.trim().toLowerCase())
    .filter((host) => /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host))
    .map((host) => `https://${host}`)
    .join(" ");
}

const contentSecurityPolicy = [
  "default-src 'self'",
  `img-src 'self' blob: data: ${resultImageSources()}`,
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // This project is the root, even when a parent folder has its own lockfile.
  turbopack: { root: process.cwd() },
  reactStrictMode: true,
  // The app gets filmed, sometimes from the dev server.
  devIndicators: false,
  // The address of half a tag is the key to it, and no log should hold one. Only the dev server writes them down.
  logging: { incomingRequests: false },
  // AI results are shown with a plain <img>. Nothing here may re-encode them.
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
