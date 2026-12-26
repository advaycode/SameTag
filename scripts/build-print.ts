/**
 * Builds the two things that have to exist on paper:
 *
 *   docs/print/tag.pdf      the tag, life size, with blanks for a marker
 *   docs/print/release.pdf  the photo and film release, one page
 *
 *   npm run print:build
 *
 * Uses a browser already on this machine to make the PDF. Set PW_CHANNEL to
 * chrome or msedge (the default here).
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { chromium } from "@playwright/test";

import { COAT_CUFF, COAT_PATH, MITTEN_CUFF_PATH, MITTEN_PATH, TAG, tagOutline } from "../src/lib/tag/shape";

const root = process.cwd();
const out = path.join(root, "docs", "print");
const RED = "#c5221c";

async function fontFace(): Promise<string> {
  const file = path.join(root, "node_modules", "@fontsource-variable", "archivo", "files", "archivo-latin-wdth-normal.woff2");
  const data = (await readFile(file)).toString("base64");
  return `@font-face{font-family:"Archivo";src:url(data:font/woff2;base64,${data}) format("woff2");font-weight:100 900;font-stretch:62% 125%;}`;
}

/* ---------------------------------- tag ---------------------------------- */

const PAGE = { width: 215.9, height: 279.4 };

function mitten(x: number, y: number, flip: boolean): string {
  const turn = flip ? "scale(-1 1)" : "";
  return `<g transform="translate(${x} ${y}) ${turn} rotate(4)"><path d="${MITTEN_PATH}" fill="${RED}"/><path d="${MITTEN_CUFF_PATH}" fill="#a51913"/></g>`;
}

function blank(x: number, y: number, width: number): string {
  return `<line x1="${x}" y1="${y}" x2="${x + width}" y2="${y}" stroke="#15171a" stroke-width=".9"/>`;
}

function tagSvg(): string {
  const { coat, eyelet, lowerEyelet, tear, width, height } = TAG;
  const cuffY = coat.y + COAT_CUFF.y;
  const left = coat.x - COAT_CUFF.x;
  const right = coat.x + COAT_CUFF.x;
  const line = (text: string, y: number, extra = "") => `<text x="14" y="${y}" class="words">${text}</text>${extra}`;
  const ring = (at: { x: number; y: number; r: number }) =>
    `<circle cx="${at.x}" cy="${at.y}" r="${at.r + 3}" fill="${RED}"/><circle cx="${at.x}" cy="${at.y}" r="${at.r}" fill="#fff" stroke="#15171a" stroke-width=".25"/>`;
  return `
  <g transform="translate(${(PAGE.width - width) / 2} ${(PAGE.height - height) / 2})">
    <path d="${tagOutline()}" fill="#fff" stroke="#15171a" stroke-width=".3"/>
    ${ring(eyelet)}
    <!-- yarn from each cuff, and the mittens that make it a child's coat -->
    <path d="M${left - 1} ${cuffY + 1}q-3 5 -1.5 9" fill="none" stroke="${RED}" stroke-width="1.3" stroke-linecap="round"/>
    <path d="M${right + 1} ${cuffY + 1}q3 5 1.5 9" fill="none" stroke="${RED}" stroke-width="1.3" stroke-linecap="round"/>
    ${mitten(left - 2.4, cuffY + 9.6, false)}
    ${mitten(right + 2.4, cuffY + 9.6, true)}
    <g transform="translate(${coat.x} ${coat.y})">
      <path d="${COAT_PATH}" fill="url(#cut)" stroke="#15171a" stroke-width=".35"/>
      <text x="0" y="66" text-anchor="middle" class="note">cut this out</text>
    </g>
    <text x="14" y="${tear - 6}" class="no">No.</text>${blank(35, tear - 5, 40)}
    <line x1="0" y1="${tear}" x2="${width}" y2="${tear}" stroke="#15171a" stroke-width=".45" stroke-dasharray="2.4 1.8"/>
    <text x="14" y="${tear + 16}" class="no">No.</text>${blank(35, tear + 17, 40)}
    ${ring(lowerEyelet)}
    ${line("This coat costs", tear + 36)}
    ${line("a smaller one.", tear + 51)}
    ${line("Sleeve", tear + 66, `${blank(71, tear + 67, 24)}<text x="98" y="${tear + 66}" class="words">to</text>${blank(116, tear + 67, 24)}<text x="143" y="${tear + 66}" class="words">cm.</text>`)}
    ${line("Or nothing.", tear + 81)}
    ${line("Just take it.", tear + 96)}
  </g>
  <!-- outside the cut line: a check that the printer did not shrink the page -->
  <g transform="translate(8 90)"><line x1="0" y1="0" x2="0" y2="50" stroke="#15171a" stroke-width=".4"/><line x1="-1.5" y1="0" x2="1.5" y2="0" stroke="#15171a" stroke-width=".4"/><line x1="-1.5" y1="50" x2="1.5" y2="50" stroke="#15171a" stroke-width=".4"/>
  <text transform="translate(4.6 48) rotate(-90)" class="note">5 cm. If it is shorter, print again at 100%.</text></g>`;
}

const STEPS: Array<[string, string]> = [
  ["Print page 1 five times.", "Choose “Actual size” or 100%. The line at the left edge of the page should measure 5 cm."],
  ["Glue each one to stiff white card.", "Let it dry flat under a book, or it curls."],
  ["Cut the outline and the coat shape.", "Use a craft knife and a ruler, on something you don't mind scratching."],
  ["Punch the two red rings.", "The top one holds the yarn. The lower one keeps the bottom half on the big coat after the tear."],
  ["Prick the dashed line.", "A row of pin holes about 2 mm apart, so it tears clean. Practise on a spare."],
  ["Write the number twice.", "The same number above and below the dashed line. In the app, type that number when you hang the coat."],
  ["Write the sleeve range.", "The size a child is waiting for, then 6 cm more. For a 62 cm sleeve: 62 to 68."],
  ["Hang it on red yarn.", "On the front of the coat, so its cloth shows through the hole. Only tag coats the closet can spare."],
];

async function tagHtml(): Promise<string> {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SameTag: the paper tag</title><style>
  ${await fontFace()}
  @page{size:${PAGE.width}mm ${PAGE.height}mm;margin:0}
  *{box-sizing:border-box}html,body{margin:0;padding:0;font-family:"Archivo",sans-serif;color:#15171a}
  .page{width:${PAGE.width}mm;height:${PAGE.height}mm;overflow:hidden;break-after:page;position:relative}
  .page:last-child{break-after:auto}
  svg{display:block;width:100%;height:100%}
  text{font-family:"Archivo",sans-serif;fill:#15171a}
  .words{font-size:14.6px;font-weight:720;font-stretch:108%;letter-spacing:-.25px}
  .no{font-size:11px;font-weight:720;font-stretch:108%}
  .note{font-size:3.1px;font-weight:500;fill:#5b6066}
  .how{padding:20mm 20mm}
  h1{font-size:30pt;line-height:1.02;font-weight:760;font-stretch:112%;margin:0 0 9mm;letter-spacing:-.01em}
  ol{list-style:none;margin:0;padding:0;counter-reset:s}
  li{counter-increment:s;position:relative;padding:0 0 5.4mm 14mm;font-size:12pt;line-height:1.38}
  li:before{content:counter(s);position:absolute;left:0;top:-.6mm;font-size:20pt;font-weight:760;font-stretch:112%;color:${RED}}
  li b{display:block;font-weight:720;font-size:13.5pt}
  li,p,.tick div{text-wrap:pretty}
  </style></head><body>
  <section class="page"><svg viewBox="0 0 ${PAGE.width} ${PAGE.height}" xmlns="http://www.w3.org/2000/svg">
    <defs><pattern id="cut" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="3" fill="#fff"/><line x1="0" y1="0" x2="0" y2="3" stroke="#c9ccd0" stroke-width=".5"/></pattern></defs>
    ${tagSvg()}</svg></section>
  <section class="page how"><h1>How to make the tag</h1><ol>${STEPS.map(([title, text]) => `<li><b>${title}</b>${text}</li>`).join("")}</ol></section>
  </body></html>`;
}

/* -------------------------------- release -------------------------------- */

const field = (label: string, width = "100%") => `<div class="field" style="width:${width}"><span></span><small>${label}</small></div>`;

async function releaseHtml(): Promise<string> {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SameTag: photo and film release</title><style>
  ${await fontFace()}
  @page{size:${PAGE.width}mm ${PAGE.height}mm;margin:0}
  *{box-sizing:border-box}html,body{margin:0;padding:0;font-family:"Archivo",sans-serif;color:#15171a;font-size:10.9pt;line-height:1.4}
  main{width:${PAGE.width}mm;height:${PAGE.height}mm;padding:14mm 17mm 10mm;overflow:hidden}
  h1{font-size:26pt;line-height:1;font-weight:760;font-stretch:112%;margin:0 0 2mm;letter-spacing:-.01em}
  h2{font-size:12pt;font-weight:760;font-stretch:106%;margin:4.2mm 0 .8mm}
  p,.tick div{text-wrap:pretty}
  p{margin:0 0 1.4mm}
  .lead{margin-bottom:0}
  .tick{display:grid;grid-template-columns:6.5mm 1fr;margin:0 0 1.3mm}
  .tick i{display:block;width:4.2mm;height:4.2mm;border:.35mm solid #15171a;margin-top:.45mm}
  .field{display:inline-block;vertical-align:bottom;padding-right:5mm}
  .field span{display:block;border-bottom:.3mm solid #15171a;height:7.4mm}
  .field small{display:block;font-size:7.6pt;color:#4b5056;margin-top:.5mm}
  .row{display:flex}
  .fine{font-size:8.6pt;color:#4b5056;margin:2.6mm 0 0}
  b{font-weight:720}
  </style></head><body><main>
  <h1>Photo and film release</h1>
  <p class="lead">For adults only. Fill in two copies: one for you, one for us. SameTag helps free clothing closets swap a grown-up's coat for a small one a kid has outgrown. It is an entry in the HackTheFashion Global '26 contest.</p>

  <h2>I agree to (tick each one you say yes to)</h2>
  <div class="tick"><i></i><div><b>Photos and film of me,</b> including my face and voice, made between ____________ and ____________ (dates).</div></div>
  <div class="tick"><i></i><div><b>My photo being sent to Clothsy AI</b> (run by Celeby Private Limited, a company in India), which makes pictures of me wearing real coats that I may not have put on.</div></div>
  <div class="tick"><i></i><div><b>All of it being shown in public:</b> in the contest video on YouTube, on the SameTag website and on the project's Devpost page.</div></div>

  <h2>What Clothsy AI does with my photo</h2>
  <p>It keeps my photo, the picture of the coat and the result for 90 days. Its staff can see them, to check quality and safety, and it uses them to train its AI. That includes tries that fail. It may keep an uploaded photo it never used for up to 35 days. Deleting a picture later does not undo what its AI has already learned. To ask for earlier deletion: support@fabricvton.com. Terms: clothsyai.fabricvton.com/tos (as of 24 December 2026).</p>

  <h2>What the contest may do</h2>
  <p>Its rules let the organiser and Devpost promote the project, and use the names, likenesses and voices in it, in contest materials for 3 years after the contest. The winners are due around 31 January 2027.</p>

  <h2>When it ends</h2>
  <p>SameTag stops showing me on ______________________ (date). I can ask for that sooner, at any time and without giving a reason, by contacting ________________________________________. My pictures and the film then come off the website and YouTube within 7 days. Nobody can take back copies other people made, or what Clothsy AI and the contest may do, described above.</p>

  <h2>What SameTag promises</h2>
  <p>Every AI picture of me is labelled “AI-generated”. I'm shown only in coats, and never to sell anything, mislead anyone or make fun of me. My name isn't shown, unless I write one here: ______________________________</p>

  <h2>I confirm</h2>
  <p>I am 18 or older. I am saying yes freely. I am not being paid, and saying no would not have stopped me from getting a coat.</p>
  <div class="row">${field("My name, printed", "42%")}${field("Signature", "38%")}${field("Date", "20%")}</div>

  <h2 style="margin-top:5mm">For SameTag</h2>
  <p style="margin:0">Signed by the adult who enters the contest and holds the Clothsy key.</p>
  <div class="row">${field("Name, printed", "42%")}${field("Signature", "38%")}${field("Date", "20%")}</div>
  <p class="fine">Written in plain words, not by a lawyer. If anything here worries you, don't sign it.</p>
  </main></body></html>`;
}

/* ---------------------------------- run ---------------------------------- */

async function main(): Promise<void> {
  await mkdir(out, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "msedge" });
  try {
    for (const [name, html] of [
      ["tag", await tagHtml()],
      ["release", await releaseHtml()],
    ] as const) {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const pdf = await page.pdf({ width: `${PAGE.width}mm`, height: `${PAGE.height}mm`, printBackground: true, preferCSSPageSize: true });
      await writeFile(path.join(out, `${name}.pdf`), pdf);
      await page.close();
      console.log(`docs/print/${name}.pdf  ${(pdf.length / 1000).toFixed(0)} KB`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
