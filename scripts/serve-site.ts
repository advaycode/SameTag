/**
 * Serves site/out the way GitHub Pages does: in its folder, files only, and
 * 404.html for everything that is not there. For looking at the copy, and for
 * its tests.
 *
 *   npm run site:serve          -> http://localhost:3220/SameTag/
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

const OUT = path.resolve(__dirname, "..", "site", "out");
const BASE = new URL(process.env.SAMETAG_SITE_URL || "https://advaycode.github.io/SameTag").pathname.replace(/\/+$/, "");
const PORT = Number(process.env.PORT ?? 3220);

const TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

createServer((request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const send = (status: number, file: string) => {
    response.writeHead(status, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream", "Cache-Control": "max-age=600" });
    response.end(request.method === "HEAD" ? undefined : readFileSync(file));
  };
  const inside = pathname === BASE || pathname.startsWith(`${BASE}/`) ? path.join(OUT, decodeURIComponent(pathname.slice(BASE.length))) : null;
  if (inside === null || path.relative(OUT, inside).startsWith("..") || !existsSync(inside)) return send(404, path.join(OUT, "404.html"));
  if (!statSync(inside).isDirectory()) return send(200, inside);
  if (!pathname.endsWith("/")) return void response.writeHead(301, { Location: `${pathname}/` }).end();
  const page = path.join(inside, "index.html");
  send(existsSync(page) ? 200 : 404, existsSync(page) ? page : path.join(OUT, "404.html"));
}).listen(PORT, () => console.log(`http://localhost:${PORT}${BASE}/`));
