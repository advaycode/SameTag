/**
 * Films the real app, one frame after the other, on a clock that stands still in between.
 *   node film/record.mjs <shot> --still 1.5,4,7        pictures to look at
 *   node film/record.mjs <shot> --still 4 --boxes "main p, main button"     and where these are, in pixels of the page
 *   node film/record.mjs <shot> [--fps 30] [--size 1920x1080] [--crf 12] [--from 31.8 --as back]
 * The shots are in film/shots.mjs.
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

import { SHOTS } from "./shots.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name, otherwise) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? otherwise : args[i + 1];
};
const name = args[0];
const shot = SHOTS[name];
if (!shot) throw new Error(`no shot ${name}: ${Object.keys(SHOTS).join(", ")}`);
const [W, H] = flag("size", "1920x1080").split("x").map(Number);
const fps = Number(flag("fps", "30"));
const stills = flag("still", "")?.split(",").filter(Boolean).map(Number) ?? [];
const view = shot.view ?? { width: 1280, height: 720 };
const out = path.join(here, "out");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: "msedge", args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--force-color-profile=srgb", "--hide-scrollbars", `--force-device-scale-factor=${W / (shot.view ?? { width: 1280 }).width}`] });
const context = await browser.newContext({ viewport: view, deviceScaleFactor: W / view.width, reducedMotion: "no-preference", locale: "en-US", ...shot.context });
// Behind the real rail there is a server with a clock of its own (film/slow.cjs). Both have to go at the same pace.
const pace = shot.pace ?? 0;
await context.addInitScript({ content: `window.__filmBase = ${pace ? Date.now() : 1798300800000};\n${readFileSync(path.join(here, "clock.js"), "utf8")}` });
const page = await context.newPage();
const problems = [];
page.on("pageerror", (error) => problems.push(String(error).slice(0, 400)));
page.on("console", (message) => message.type() === "error" && problems.push(message.text().slice(0, 300)));
const cdp = await context.newCDPSession(page);

/** Every frame of the page has a clock of its own. All of them go on together. */
let gone = 0;
let since = Date.now();
const on = async (ms) => {
  await Promise.all(page.frames().map((frame) => frame.evaluate((step) => window.__film?.on(step), ms).catch(() => null)));
  if (!pace) return;
  gone += ms;
  const early = since + gone * pace - Date.now();
  if (early > 1) await new Promise((resolve) => setTimeout(resolve, early));
  // Late: the server is further than the film. From here on they go together again.
  else if (early < -400) since -= early;
};
const hold = () => Promise.all(page.frames().map((frame) => frame.evaluate(() => window.__film?.hold()).catch(() => null)));
/** The film stands still until every picture on the page is there. On a busy computer one can be on its way for many of our frames. */
const there = async () => {
  const all = Promise.all(page.frames().map((frame) => frame.evaluate(() => Promise.all([...document.images].filter((one) => one.complete || one.loading !== "lazy").map((one) => one.decode().catch(() => null)))).catch(() => null)));
  let bell;
  const late = await Promise.race([all.then(() => false), new Promise((resolve) => (bell = setTimeout(() => resolve(true), 20_000)))]);
  clearTimeout(bell);
  if (late) problems.push("a picture did not come within 20 seconds");
};
const film = {
  page,
  context,
  on,
  /** Time goes by without anybody watching. */
  async skip(seconds, step = 40) {
    for (let t = 0; t < seconds * 1000; t += step) await on(step);
  },
  async settle() {
    for (let i = 0; i < 3; i += 1) {
      await on(16);
      await new Promise((resolve) => setTimeout(resolve, 120));
      for (const frame of page.frames()) {
        await frame.evaluate(() => Promise.race([Promise.all([...document.images].filter((one) => !one.complete && one.loading !== "lazy").map((one) => one.decode().catch(() => null))), new Promise((resolve) => setTimeout(resolve, 0))])).catch(() => null);
      }
    }
  },
  /** A page of our own at the address of the app, so that the app can be shown in it. */
  async stage(site, html) {
    await context.route((url) => url.href.startsWith(site), async (route) => {
      const request = route.request();
      if (request.url() === `${site}/film-stage`) return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
      if (request.resourceType() !== "document") return route.fallback();
      const answer = await route.fetch();
      const headers = { ...answer.headers() };
      delete headers["x-frame-options"];
      if (headers["content-security-policy"]) headers["content-security-policy"] = headers["content-security-policy"].replace(/frame-ancestors[^;]*;?/, "");
      return route.fulfill({ response: answer, headers });
    });
    await page.goto(`${site}/film-stage`);
  },
  /** (x, y): the point of the page in the middle of the picture. below: how far it may look past the lower edge of the window, where the page goes on. */
  async camera({ x: toX = view.width / 2, y: toY = view.height / 2, zoom = 1, turn = 0, below = 0 } = {}) {
    // Never past the edge of the page.
    const inside = (v, whole, more = 0) => Math.min(whole + more - whole / 2 / zoom, Math.max(whole / 2 / zoom, v));
    const [x, y] = [inside(toX, view.width), inside(toY, view.height, below)];
    await page.evaluate(([x, y, zoom, turn, w, h]) => {
      const root = document.documentElement;
      root.style.transformOrigin = "0 0";
      root.style.transform = zoom === 1 && !turn && x === w / 2 && y === h / 2 ? "" : `translate(${w / 2}px, ${h / 2}px) rotate(${turn}deg) scale(${zoom}) translate(${-x}px, ${-y}px)`;
    }, [x, y, zoom, turn, view.width, view.height]);
  },
};

const snap = async () => Buffer.from((await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 96, optimizeForSpeed: true })).data, "base64");

try {
  await shot.open(film);
  const total = Math.round(shot.seconds * fps);
  const wanted = new Set(stills.map((t) => Math.round(t * fps)));
  let child = null;
  let done = null;
  if (!stills.length) {
    child = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-r", String(fps), "-i", "-", "-vf", `scale=${W}:${H}:flags=lanczos:in_range=full:out_range=tv,format=yuv420p`, "-c:v", "libx264", "-preset", "medium", "-crf", flag("crf", "12"), "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", path.join(out, `${flag("as", name)}.mp4`)], { stdio: ["pipe", "inherit", "inherit"] });
    done = new Promise((resolve, reject) => child.on("close", (code) => (code ? reject(new Error(`ffmpeg ${code}`)) : resolve())));
  }
  const due = [...(shot.does ?? [])].sort((a, b) => a[0] - b[0]);
  // The part before this is played, but nobody films it.
  const first = Math.round(Number(flag("from", "0")) * fps);
  const start = Date.now();
  const last = stills.length ? Math.max(...wanted) + 1 : total;
  for (let i = 0; i < last; i += 1) {
    const t = i / fps;
    const acts = due.length && due[0][0] <= t + 1e-6;
    while (due.length && due[0][0] <= t + 1e-6) await due.shift()[1](film, t);
    // What was just pressed has begun something. In this picture it is still at its beginning.
    if (acts) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      await hold();
    }
    if (shot.camera && !process.argv.includes("--wide")) await film.camera(shot.camera(t));
    await shot.each?.(film, t);
    if (stills.length ? wanted.has(i) : i >= first) {
      await there();
      // An answer may have come while the picture was set up. What it began on the page has not begun in the film yet.
      await hold();
      const picture = await snap();
      if (child) {
        if (!child.stdin.write(picture)) await new Promise((resolve) => child.stdin.once("drain", resolve));
      } else writeFileSync(path.join(out, `${name}_${t.toFixed(2)}.jpg`), picture);
    }
    await on((1000 / fps) * (shot.speed?.(t) ?? 1));
  }
  if (child) {
    child.stdin.end();
    await done;
  }
  if (flag("boxes")) {
    for (const frame of page.frames()) {
      const boxes = await frame.evaluate((which) => {
        document.documentElement.style.transform = "";
        return [...document.querySelectorAll(which)].flatMap((one) => {
          const range = document.createRange();
          range.selectNodeContents(one);
          const { x, y, right, bottom } = one.matches("button, img, figure, svg") ? one.getBoundingClientRect() : range.getBoundingClientRect();
          return bottom > y ? [[one.localName, (one.textContent || one.alt || "").trim().slice(0, 44), ...[x, y, right, bottom].map(Math.round)].join(" | ")] : [];
        });
      }, flag("boxes")).catch(() => []);
      if (boxes.length) console.log(`--- ${frame.url()}\n${boxes.join("\n")}`);
    }
  }
  await shot.close?.(film);
  if (child && shot.cues && !first) {
    // What was seen when, for the sound.
    const file = path.join(here, "cues.json");
    const cues = JSON.parse(readFileSync(file, "utf8"));
    const short = (v) => (Array.isArray(v) ? v.map(short) : typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([key, one]) => [key, short(one)])) : Math.round(v * 1000) / 1000);
    cues[name] = Object.fromEntries(Object.entries(shot.cues).map(([key, v]) => [key, short(v)]));
    writeFileSync(file, `${JSON.stringify(cues, null, 2)}\n`);
  }
  console.log(`${name}: ${last} frames in ${((Date.now() - start) / 1000).toFixed(1)} s${problems.length ? `\nproblems: ${[...new Set(problems)].slice(0, 4).join(" | ")}` : ""}`);
} finally {
  await browser.close();
}
