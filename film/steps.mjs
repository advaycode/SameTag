/**
 * Where we are, or the number of the step, on a paper tag that comes down on its yarn, stays while the voice says it,
 * and goes up again. One clip with alpha for each, for film/cut.py to lay over the picture.
 *   node film/steps.mjs [1 drive …] [--still 1.2]     all, or only these; --still: one picture, film/out/steps/<name>.png
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const font = readFileSync(path.join(here, "../node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2")).toString("base64");
const { fps } = JSON.parse(readFileSync(path.join(here, "plan.json"), "utf8"));
/** The four steps in the words of the website itself, and places. */
const TAGS = {
  1: { words: "Pick a coat.", seconds: 3.6 },
  2: { words: "See it on you.", seconds: 3.6 },
  3: { words: "Take it.", seconds: 3.6 },
  4: { words: "Bring a small one.", seconds: 3.6 },
  closet: { words: "Your closet", seconds: 3.4 },
  kansas: { words: "A coat drive", seconds: 3.4 },
  drive: { words: "Your coat drive", seconds: 2.4 },
  mom: { words: "Her mom", seconds: 2.7 },
  volunteers: { words: "The volunteers", seconds: 3.6 },
};
/** The upper right corner of a picture of 1920 x 1080. */
const [W, H] = [1000, 300];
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
for (const [name, { words, seconds }] of Object.entries(TAGS)) {
  if (only.length && !only.includes(name)) continue;
  await page.setContent(page_(Number(name) || null, words));
  await page.evaluate(() => document.fonts.ready);
  const shoot = async (t, to) => {
    const { y, turn } = place(t, seconds);
    await page.evaluate(([y, turn]) => { document.querySelector("#on").style.transform = `translateY(${y}px) rotate(${turn}deg)`; }, [y, turn]);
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
