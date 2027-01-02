/**
 * The few words on the picture, and the last card: letters on nothing, one PNG each, for film/cut.py to lay over it.
 *   node film/titles.mjs [name …]      all of them, or only these
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const font = readFileSync(path.join(here, "../node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2")).toString("base64");
const { small, card } = JSON.parse(readFileSync(path.join(here, "titles.json"), "utf8"));
mkdirSync(path.join(here, "out/titles"), { recursive: true });
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>");
const sheet = (body) => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Archivo;src:url(data:font/woff2;base64,${font});font-weight:100 900;font-stretch:62% 125%}
*{margin:0;box-sizing:border-box}html,body{width:1920px;height:1080px;overflow:hidden;background:transparent;font-family:Archivo;-webkit-font-smoothing:antialiased}
.small{position:absolute;font-size:33px;line-height:1.27;font-weight:640;font-stretch:104%;letter-spacing:-.005em;color:#15171c;white-space:nowrap}
.name{line-height:1.02;font-weight:820;font-stretch:116%;letter-spacing:-.03em}
.large{line-height:1.08;font-weight:780;font-stretch:108%;letter-spacing:-.018em}
.light{color:#fff;text-shadow:0 1px 10px #0b111c99}
.card{position:absolute;color:#fff;text-shadow:0 2px 16px #0b111c80}
.note{right:0;bottom:0;height:62px;padding:12px 36px 0 24px;font-size:27px;font-weight:460;font-stretch:104%;letter-spacing:0;background:#7ba7bf}
h1{font-size:172px;line-height:.95;font-weight:820;font-stretch:116%;letter-spacing:-.035em}
.at{font-size:50px;font-weight:720;margin-top:26px}
.what{font-size:42px;line-height:1.38;font-weight:600;color:#dbe4ee}
</style>${body}`;
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const only = process.argv.slice(2);
const save = async (name, body) => {
  if (only.length && !only.includes(name)) return;
  await page.setContent(sheet(body));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(here, `out/titles/${name}.png`), omitBackground: true });
};
const px = (rules) => Object.entries(rules).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}:${v}px`).join(";");
for (const [name, { text, light, note, name: big, x, top, bottom, size }] of Object.entries(small)) {
  await save(name, `<p class="small${light ? " light" : ""}${note ? " note" : ""}${big ? " name" : size > 50 ? " large" : ""}" style="${px({ left: x, top, bottom, "font-size": size })}">${escape(text)}</p>`);
}
const place = (y) => `class="card" style="left:${card.x}px;top:${y}px;width:${card.w}px"`;
await save("card", `<div ${place(card.y)}><h1>${escape(card.name)}</h1><p class="at">${escape(card.at)}</p></div>`);
await save("card-small", `<div ${place(card.y + 352)}><div class="what">${card.what.map((one) => `<p>${escape(one)}</p>`).join("")}</div></div>`);
await browser.close();
console.log("titles made");
