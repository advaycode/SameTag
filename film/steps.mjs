/**
 * Where we are, or the number of the step, on a paper tag that comes down on its yarn, stays while the voice says it,
 * and goes up again. And at the very end the four coats of the pool, which come down the same way and stay.
 * One clip with alpha for each, for film/cut.py to lay over the picture.
 *   node film/steps.mjs [1 drive …] [--still 1.2]     all, or only these; --still: one picture, film/out/steps/<name>.png
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const font = readFileSync(path.join(here, "../node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2")).toString("base64");
const { fps, scenes } = JSON.parse(readFileSync(path.join(here, "plan.json"), "utf8"));
/** The four steps in the words of the website itself, and places. */
const TAGS = {
  1: { words: "Pick a coat.", seconds: 3.6 },
  2: { words: "See it on you.", seconds: 3.6 },
  3: { words: "Take it.", seconds: 3.6 },
  4: { words: "Bring a small one.", seconds: 3.6 },
  closet: { words: "Your closet", seconds: 3.4 },
  kansas: { words: "A coat drive", seconds: 3.4 },
  drive: { words: "Your coat drive", seconds: 2.4 },
  mom: { words: "Her mom, earlier", seconds: 2.7 },
  pool: { words: "The coat pool", seconds: 2.5 },
  home: { words: "A children’s home", seconds: 3 },
  volunteers: { words: "The volunteers", seconds: 3.6 },
  winter: { words: "Another winter", seconds: 2.6 },
  four: { page: fourPage, place: fourPlace, ...fourTimes() },
};
/** The upper right corner of a picture of 1920 x 1080. */
const [W, H] = [1000, 480];
const page_ = (no, words) => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Archivo;src:url(data:font/woff2;base64,${font});font-weight:100 900;font-stretch:62% 125%}
*{margin:0;box-sizing:border-box}html,body{width:${W}px;height:${H}px;overflow:hidden;background:transparent;font-family:Archivo;-webkit-font-smoothing:antialiased}
#on{position:absolute;right:62px;top:0;transform-origin:50% -420px}
#yarn{position:absolute;left:50%;top:-520px;width:8px;height:584px;margin-left:-4px;border-radius:4px;background:repeating-linear-gradient(160deg,#c5221c 0 9px,#ea5a50 9px 12px,#8f1510 12px 15px);box-shadow:3px 8px 9px #0b1a2a3d}
#shade{margin-top:34px;filter:drop-shadow(0 2px 2px #0b1a2a40) drop-shadow(14px 22px 24px #0b1a2a4d)}
#card{position:relative;display:flex;align-items:baseline;gap:26px;padding:50px 46px 20px 42px;background:linear-gradient(172deg,#fbfaf7,#f1efe8);clip-path:polygon(40px 0,calc(100% - 40px) 0,100% 40px,100% calc(100% - 6px),calc(100% - 6px) 100%,6px 100%,0 calc(100% - 6px),0 40px);color:#15171c;white-space:nowrap}
b{font-size:104px;line-height:.86;font-weight:840;font-stretch:112%;letter-spacing:-.03em;color:#c8241d}
span{font-size:58px;line-height:1;font-weight:780;font-stretch:112%;letter-spacing:-.025em}
i{position:absolute;left:50%;top:12px;width:32px;height:32px;margin-left:-16px;border-radius:50%;border:9px solid #c5221c;background:#5d1a16;box-shadow:inset 0 2px 3px #0007,0 1px 2px #0004}
#end{position:absolute;left:50%;top:34px;width:8px;height:29px;margin-left:-4px;border-radius:4px;background:repeating-linear-gradient(160deg,#c5221c 0 9px,#ea5a50 9px 12px,#8f1510 12px 15px)}
</style><div id="on"><div id="yarn"></div><div id="shade"><div id="card">${no ? `<b>${no}</b>` : ""}<span>${words}</span><i></i></div></div><div id="end"></div></div>`;

/** When each of the four is at the end of its yarn, in seconds of the clip, which begins a little before the first. */
function fourTimes() {
  const end = scenes.find(({ name }) => name === "end");
  const from = end.cues.kids[0] - 0.3;
  return { seconds: end.seconds - from + 0.1, lands: end.cues.kids.map((t) => t - from) };
}

/** The coats as they hang in the pool when everybody has one: the same pictures, the same scale for all, and the mittens as far out as there. */
function fourPage() {
  const file = (name) => `data:image/webp;base64,${readFileSync(path.join(here, "../public", name)).toString("base64")}`;
  const coats = JSON.parse(readFileSync(path.join(here, "../src/lib/practice/pool.json"), "utf8"));
  const shapes = readFileSync(path.join(here, "../src/lib/closet/cards.ts"), "utf8");
  const cm = 4.1;
  const mittens = { l: { w: 279, at: [119.8, 9.1], ppcm: 26.97 }, r: { w: 295, at: [206.5, 9.2], ppcm: 26.84 } };
  // Room for the first one to swing.
  let x = 30;
  const kids = [["yellow", "moon", 62], ["gray", "boat", 54], ["blue", "leaf", 46], ["mint", "star", 38]].map(([id, card, sleeve]) => {
    const coat = coats.find((one) => one.id === id);
    const { ppcm, hook, width, url, cuffL, cuffR } = coat.hung;
    const k = cm / ppcm;
    x += hook[0] * k;
    const at = x;
    x += (width - hook[0]) * k + 2.2 * cm;
    const mitten = (side, cuff) => {
      const { w, at: [ax, ay], ppcm: own } = mittens[side];
      return `<img class="mitten" src="${file(`closet/props/mitten-${side}.webp`)}" style="width:${(w * cm) / own}px;left:${(cuff[0] - hook[0]) * k - (ax * cm) / own}px;top:${(cuff[1] - hook[1]) * k + (sleeve - coat.sleeve) * cm - (ay * cm) / own}px;transform-origin:${(ax * cm) / own}px ${(ay * cm) / own}px">`;
    };
    return `<div class="kid" style="left:${at}px;top:${112 + at * 0.055}px"><i></i><svg viewBox="-16 -16 132 132"><path d="${new RegExp(`${card}: \\{ fill: "([^"]+)"`).exec(shapes)[1]}"/></svg>${mitten("l", cuffL)}${mitten("r", cuffR)}<img src="${file(url)}" style="width:${width * k}px;left:${-hook[0] * k}px;top:${-hook[1] * k}px"></div>`;
  });
  return `<!doctype html><meta charset="utf-8"><style>
*{margin:0;box-sizing:border-box}html,body{width:${W}px;height:${H}px;overflow:hidden;background:transparent}
.kid{position:absolute;transform-origin:0 -420px;filter:brightness(.93) saturate(.97) drop-shadow(0 8px 14px #050b1480)}
.kid>*{position:absolute}
i{left:-3px;top:-900px;width:6px;height:905px;border-radius:3px;background:repeating-linear-gradient(160deg,#c5221c 0 7px,#ea5a50 7px 9px,#8f1510 9px 12px)}
svg{left:-29px;top:-82px;width:58px;height:58px;border-radius:3px;background:linear-gradient(172deg,#fbfaf7,#f1efe8);fill:#15171c}
</style>${kids.join("")}`;
}

/** Each comes down on its yarn, a little too far, and back. Then they only move as much as the air does. */
function fourPlace(t, { lands }) {
  return lands.map((land, i) => {
    const on = Math.max(0, t - land + 0.26);
    const away = Math.exp(-9 * on) * (Math.cos(9 * on) + Math.sin(9 * on));
    const turn = 2.6 * Math.exp(-1.15 * on) * Math.sin(5.1 * on + 0.4 + i * 0.9) + 0.32 * Math.sin(t * 1.25 + i * 1.7);
    const swing = (side) => -turn + 5 * Math.exp(-0.95 * on) * Math.sin(6.6 * on + side) + 0.9 * Math.sin(t * 1.6 + i * 2.1 + side);
    return { y: -560 * away, turn, left: swing(0), right: swing(0.7) };
  });
}

const at = process.argv.indexOf("--still");
const still = at > 0 ? Number(process.argv[at + 1]) : null;
const only = process.argv.slice(2, at > 0 ? at : undefined);
const out = path.join(here, "out/steps");
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: W, height: H } });
/** Down with a bounce, and up again as somebody pulls at the yarn. */
const place = (t, seconds) => {
  const down = 1 - Math.exp(-7.5 * t) * (Math.cos(11 * t) + 0.35 * Math.sin(11 * t));
  const up = Math.max(0, (t - (seconds - 0.42)) / 0.42) ** 2.2;
  return { y: (1 - down) * -300 - up * 320, turn: 3.4 * Math.exp(-1.5 * t) * Math.sin(5.4 * t + 0.7) + up * -1.5 };
};
for (const [name, tag] of Object.entries(TAGS)) {
  const { words, seconds } = tag;
  if (only.length && !only.includes(name)) continue;
  await page.setContent(tag.page ? tag.page() : page_(Number(name) || null, words));
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((one) => one.decode())]));
  const shoot = async (t, to) => {
    const all = tag.place ? tag.place(t, tag) : [place(t, seconds)];
    await page.evaluate((all) => document.querySelectorAll("#on, .kid").forEach((one, i) => {
      const { y, turn, left, right } = all[i];
      one.style.transform = `translateY(${y}px) rotate(${turn}deg)`;
      one.querySelectorAll(".mitten").forEach((mitten, side) => { mitten.style.transform = `rotate(${side ? right : left}deg)`; });
    }), all);
    await page.screenshot({ path: to, omitBackground: true });
  };
  mkdirSync(out, { recursive: true });
  if (still !== null) {
    await shoot(still, path.join(out, `${name}.png`));
    continue;
  }
  const frames = path.join(out, `frames-${name}`);
  mkdirSync(frames, { recursive: true });
  for (let f = 0; f < seconds * fps; f += 1) await shoot(f / fps, path.join(frames, `${String(f).padStart(4, "0")}.png`));
  const made = spawnSync("ffmpeg", ["-v", "error", "-y", "-r", String(fps), "-i", path.join(frames, "%04d.png"), "-c:v", "png", "-pix_fmt", "rgba", path.join(out, `${name}.mov`)], { stdio: "inherit" });
  if (made.status) throw new Error(`ffmpeg ${made.status}`);
  rmSync(frames, { recursive: true });
  console.log(`tag ${name}`);
}
await browser.close();
