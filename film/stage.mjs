/**
 * Draws the film's own scenes.
 *   node film/stage.mjs still  <scene> <t,t,t> [--size 1920x1080] [--moments 8] [--opt seconds=9]
 *   node film/stage.mjs clip   <scene> --out film/out/x.mp4 [--fps 30] [--from 0] [--to 9] [--opt seconds=9]
 */
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name, otherwise) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? otherwise : args[i + 1];
};
const options = Object.fromEntries(args.flatMap((a, i) => (a === "--opt" ? [args[i + 1].split("=")] : [])).map(([k, v]) => [k, Number(v)]));
const [what, scene] = args;
const [W, H] = flag("size", "1920x1080").split("x").map(Number);
const fps = Number(flag("fps", "30"));
const moments = Number(flag("moments", "8"));

const bundle = await build({ entryPoints: [path.join(root, "film/stage/main.ts")], bundle: true, write: false, format: "iife", target: "es2022", tsconfig: path.join(root, "tsconfig.json"), define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_BASE_PATH": '""' } });
const script = bundle.outputFiles[0].contents;
const font = path.join(root, "node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2");
let take = null;
let had = "";
const TYPES = { ".html": "text/html", ".webp": "image/webp", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".png": "image/png", ".json": "application/json" };
const server = createServer((request, response) => {
  const { pathname: url, search } = new URL(request.url, "http://x");
  if (request.method === "POST") {
    const parts = [];
    request.on("data", (part) => parts.push(part));
    request.on("end", async () => {
      // The same picture twice: the answer to the first one got lost.
      if (!search || search !== had) await take?.(Buffer.concat(parts));
      had = search;
      response.end("ok");
    });
    return;
  }
  if (url === "/stage.js") return void response.setHeader("content-type", "text/javascript").end(script);
  const file = url === "/" ? path.join(root, "film/stage/index.html") : url === "/font.woff2" ? font : path.join(root, "public", path.normalize(url));
  if (!existsSync(file) || !file.startsWith(root)) return void response.writeHead(404).end();
  response.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream");
  createReadStream(file).pipe(response);
});
// A picture may take longer than a server usually waits for the next question.
server.keepAliveTimeout = 0;
server.requestTimeout = 0;
server.headersTimeout = 0;
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({ channel: "msedge", args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
page.on("pageerror", (error) => console.error(String(error).slice(0, 4000)));
page.on("console", (message) => (message.type() === "error" ? console.error(message.text().slice(0, 4000)) : message.type() === "info" && console.log(message.text().slice(0, 200))));
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const about = await page.evaluate(async ([W, H, scene, options]) => {
    window.stage = new window.Stage(document.querySelector("canvas"), W, H);
    const seconds = await window.stage.open(scene, options);
    return { seconds, gpu: window.stage.gpu() };
  }, [W, H, scene, options]);
  console.log(scene, `${about.seconds} s`, about.gpu);
  mkdirSync(path.join(root, "film/out"), { recursive: true });
  const ffmpeg = (more, to) => {
    const child = spawn("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "-", "-vf", "vflip", ...more, to], { stdio: ["pipe", "inherit", "inherit"] });
    const done = new Promise((resolve, reject) => child.on("close", (code) => (code ? reject(new Error(`ffmpeg ${code}`)) : resolve())));
    take = (bytes) => new Promise((resolve) => (child.stdin.write(bytes) ? resolve() : child.stdin.once("drain", resolve)));
    return async () => {
      child.stdin.end();
      await done;
    };
  };
  if (what === "still") {
    for (const t of args[2].split(",").map(Number)) {
      const to = path.join(root, `film/out/${scene}_${t.toFixed(2)}.jpg`);
      const end = ffmpeg(["-frames:v", "1", "-q:v", "2"], to);
      const ms = await page.evaluate(async ([t, fps, moments]) => {
        const start = performance.now();
        window.stage.frame(t, { fps, moments });
        await window.stage.send("/frame");
        return performance.now() - start;
      }, [t, fps, moments]);
      await end();
      console.log(to, `${Math.round(ms)} ms`);
    }
  } else {
    const [from, to] = [Number(flag("from", "0")), Number(flag("to", String(about.seconds)))];
    const count = Math.round((to - from) * fps);
    const end = ffmpeg(["-c:v", "libx264", "-preset", "medium", "-crf", flag("crf", "14"), "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart"], path.resolve(root, flag("out", `film/out/${scene}.mp4`)));
    const start = Date.now();
    await page.evaluate(async ([from, count, fps, moments]) => {
      const start = performance.now();
      for (let i = 0; i < count; i += 1) {
        window.stage.frame(from + i / fps, { fps, moments });
        await window.stage.send(`/frame?${i}`);
        if (i % 30 === 29) console.info(`${i + 1} of ${count}, ${Math.round((performance.now() - start) / (i + 1))} ms each`);
      }
    }, [from, count, fps, moments]);
    await end();
    console.log(`${count} frames in ${((Date.now() - start) / 1000).toFixed(1)} s`);
  }
} finally {
  await browser.close();
  server.close();
}
