/**
 * What is filmed in the real app, and when who does what. Times are seconds of the finished shot and come
 * from film/plan.json, where the voice decides.
 * SITE is the copy that is live on github.io, served from site/out. SERVER is the version with a server, in
 * its simulation mode, with a rail that film/fill.mjs filled through the counter.
 */
import { readFileSync } from "node:fs";

const SITE = process.env.FILM_SITE ?? "http://localhost:3220/SameTag";
const SERVER = process.env.FILM_SERVER ?? "http://localhost:3225";
/** How much slower the clock of that server runs: film/slow.cjs has to be started with the same number. */
const SLOW = Number(process.env.FILM_SLOW ?? 6);
const PLAN = JSON.parse(readFileSync(new URL("./plan.json", import.meta.url), "utf8"));
const scene = (name) => PLAN.scenes.find((one) => one.name === name);
/** Past the end of a scene, so that a join has something to work with. */
const PAST = 0.4;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => {
  const u = clamp(t);
  return u * u * u * (u * (u * 6 - 15) + 10);
};
/** Between the marks of a list: [time, value]. */
const between = (marks, t) => {
  if (t <= marks[0][0]) return marks[0][1];
  for (let i = 1; i < marks.length; i += 1) {
    const [a, from] = marks[i - 1];
    const [b, to] = marks[i];
    if (t <= b) return typeof from === "number" ? lerp(from, to, ease((t - a) / (b - a))) : Object.fromEntries(Object.keys(from).map((k) => [k, lerp(from[k], to[k], ease((t - a) / (b - a)))]));
  }
  return marks.at(-1)[1];
};
const button = (page, name) => page.getByRole("button", { name });
/** One of the two paper arrows beside the coat. */
const arrow = (page, by) => page.locator(`button[data-side=${by > 0 ? "right" : "left"}]`);
/** The rail as somebody finds it who has been here before: no flight through the hole. */
const seenBefore = (context) => context.addInitScript(() => { try { sessionStorage.setItem("sametag:opened", "1"); } catch { /* no storage */ } });
/** Pressed without a mouse, so that no pointer is in the picture. */
const press = (one) => one.evaluate((node) => node.click());
/** The coat in front is taken, off camera. */
const taken = async (film, page) => {
  await press(page.getByRole("button", { name: "Take it", exact: true }));
  await film.skip(1);
  await press(button(page, TAKES));
  await film.skip(4);
};
/** Time goes by until something is there. */
const until = async (film, one, seconds = 40, step = 40) => {
  for (let t = 0; t < seconds * 1000; t += step) {
    if (await one.isVisible()) return;
    await film.on(step);
  }
  throw new Error(`it never came: ${one}`);
};

/* ------------------------------- a closet, a home, and a phone in it ------------------------------ */
const PHONE = { width: 390, height: 800, bar: 44 };
/** Where its middle is, and how large it is. */
const phoneAt = ([x, y, size]) => `translate(${x}px,${y}px) scale(${size}) translate(-50%,-50%)`;
const PHONE_CSS = `*{box-sizing:border-box}
#phone{position:absolute;left:0;top:0;width:${PHONE.width}px;height:${PHONE.height + PHONE.bar}px;transform-origin:0 0}
#body{position:absolute;inset:-12px;border-radius:64px;background:linear-gradient(125deg,#43464e,#17181c 38%,#26282e 72%,#53565f);box-shadow:0 1px 2px #0006,18px 26px 44px #0b1a2a55,50px 80px 120px #0b1a2a33}
#glass{position:absolute;inset:-4px;border-radius:56px;background:#000}
#screen{position:absolute;inset:0;border-radius:52px;overflow:hidden;background:#8fc1dc}
#b{position:absolute;left:0;top:${PHONE.bar}px;width:${PHONE.width}px;height:${PHONE.height}px;border:0;background:transparent}
#bar{position:absolute;left:0;right:0;top:0;height:${PHONE.bar + 1}px;font:650 16px/1 Archivo,system-ui,sans-serif;color:#15171c;padding:17px 30px 0 34px;display:flex;justify-content:space-between}
#bar i{position:absolute;left:50%;top:17px;width:14px;height:14px;margin-left:-7px;border-radius:50%;background:#08090b}
#sig{display:flex;gap:3px;align-items:flex-end;height:15px}#sig b{width:4.5px;background:currentColor;border-radius:1px}
#sig b:nth-child(1){height:5px}#sig b:nth-child(2){height:8px}#sig b:nth-child(3){height:11.5px}#sig b:nth-child(4){height:15px}`;
const phoneOf = (src, at) => `<div id="phone" style="transform:${phoneAt(at)}"><div id="body"></div><div id="glass"></div><div id="screen"><iframe id="b" src="${src}"></iframe><div id="bar"><span>11:12</span><i></i><div id="sig"><b></b><b></b><b></b><b></b></div></div></div></div>`;
const props = (site) => `${site}/closet`;
const LETTERS = `@font-face{font-family:Archivo;src:url(data:font/woff2;base64,${readFileSync(new URL("../node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2", import.meta.url)).toString("base64")});font-weight:100 900;font-stretch:62% 125%}`;
/** What the website asks Clothsy for a picture, in plain words, and in small letters beside them by the names they have in the API. Which line is lit comes from the server's own list of its calls. */
const ASKS = [
  ["photo", "Here is a photo of you.", "POST /images"],
  ["piece", "Here is a photo of the coat.", "POST /images"],
  ["start", "Put them together, please.", "POST /tryons"],
  ["check", "Is it ready yet?", "GET /tryons/{id}"],
];
const PAPER = { left: 1126, top: 92, width: 466 };
const PAPER_CSS = `#paper{position:absolute;left:${PAPER.left}px;top:${PAPER.top}px;width:${PAPER.width}px;opacity:0;font-family:Archivo,system-ui,sans-serif;color:#15171c;transform-origin:50% -420px}
#paper::before{content:"";position:absolute;left:50%;top:-520px;width:5px;height:545px;margin-left:-2.5px;border-radius:3px;background:repeating-linear-gradient(160deg,#c5221c 0 6px,#ea5a50 6px 8px,#8f1510 8px 10px)}
#paper>div{filter:drop-shadow(0 2px 2px #0b1a2a33) drop-shadow(12px 20px 26px #0b1a2a44)}
#paper section{padding:60px 28px 22px;background:#f8f7f3;clip-path:polygon(44px 0,calc(100% - 44px) 0,100% 44px,100% calc(100% - 5px),calc(100% - 5px) 100%,5px 100%,0 calc(100% - 5px),0 44px)}
#paper i.ring{position:absolute;left:50%;top:17px;width:22px;height:22px;margin-left:-11px;border-radius:50%;border:6px solid #c5221c;background:#a9cdb1;box-shadow:inset 0 1px 2px #0005}
#paper h3{margin:0 0 13px;font-size:25px;line-height:1.1;font-weight:820;font-stretch:112%;letter-spacing:-.02em}
#paper p{display:flex;align-items:baseline;margin:0;padding:12px 0 13px;border-top:2px dotted #15171c44;font-size:20.5px;line-height:1.24;font-weight:700;letter-spacing:-.005em;opacity:.26;white-space:nowrap}
#paper code{margin-left:auto;padding-left:12px;font:600 14px/1 ui-monospace,Consolas,monospace;letter-spacing:-.02em;color:#3b3d36}
#paper b.st{display:inline-block;width:10px;height:4.5px;margin:0 0 5px 5px;border-radius:3px;background:#c8241d}
#say{position:absolute;left:1112px;top:236px;font:820 33px/1.04 Archivo,system-ui,sans-serif;font-stretch:114%;letter-spacing:-.03em;color:#15171c;opacity:0;white-space:nowrap}`;
const paper = `<div id="paper"><div><section><h3>What SameTag asks Clothsy:</h3>${ASKS.map(([what, words, call]) => `<p data-call="${what}">${words}<span></span><code>${call}</code></p>`).join("")}</section></div><i class="ring"></i></div><div id="say">Let\u2019s say<br>this is you.</div>`;
/** The glass of the phone has round corners. What sits at the bottom of the page keeps clear of them, as it does on a real one. */
const INSET = `:root{--tabs:calc(3.75rem + 20px)!important}nav[class*=places]{padding:0 14px 20px!important}`;
/** More rules for a page that is on the phone. Runs in it. */
const dressed = (body, css) => void body.ownerDocument.head.append(Object.assign(body.ownerDocument.createElement("style"), { textContent: css }));
const rooms = (site, { src, wall = "#8fc1dc", home = "#a9cdb1", seam = 640, phone = [930, 372, 0.8], coat = true, asks = false }) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>film</title><style>
${LETTERS}
*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;background:${home}}
#world{position:absolute;inset:0;transform-origin:0 0;--cm:5.35px}
#closet{position:absolute;left:-400px;top:-300px;bottom:-300px;width:${seam + 400}px;background:linear-gradient(90deg,${wall},${wall} 60%,color-mix(in srgb,${wall},#000 7%));overflow:hidden}
#home{position:absolute;left:${seam}px;right:-400px;top:-300px;bottom:-300px;background:linear-gradient(90deg,color-mix(in srgb,${home},#000 9%),${home} 14%)}
#steel{position:absolute;left:-60px;width:${seam + 60}px;top:26px;height:calc(3.15*var(--cm));background:url(${props(site)}/props/rail.webp) 0 50%/auto 100% repeat-x;filter:drop-shadow(0 16px 12px #0b223355)}
#hang{position:absolute;left:330px;top:27px;transform-origin:0 0}
#hang img{position:absolute;max-width:none;filter:drop-shadow(26px 30px 26px #0b223366)}
${PHONE_CSS}
${asks ? PAPER_CSS : ""}
#dot{position:absolute;left:0;top:0;width:44px;height:44px;margin:-22px;border-radius:50%;background:#fff7;box-shadow:0 0 0 2px #fffd,0 3px 14px #0007;opacity:0;pointer-events:none}
</style><div id="world"><div id="home"></div><div id="closet"></div><div id="steel"></div>${asks ? paper : ""}${coat ? `<div id="hang"><img src="${props(site)}/props/hanger.webp" style="width:calc(44.4*var(--cm));left:calc(-22.2*var(--cm));top:calc(-.58*var(--cm))"><img src="${props(site)}/coats/camel-overcoat.webp" style="width:calc(64.85*var(--cm));left:calc(-32.63*var(--cm));top:calc(-1.02*var(--cm))"></div>` : ""}
${phoneOf(src, phone)}</div><div id="dot"></div></html>`;

/** The camera, the finger, the coat on its hanger, the colour above the app on the phone, and a red line under words while they are said. */
class Stage {
  constructor(film, { fingers = [], marks = [], look, sway = () => 0 }) {
    Object.assign(this, { film, fingers, marks, look, sway });
  }
  get app() {
    return this.film.page.frameLocator("#b");
  }
  async each(t) {
    const { x, y, zoom } = this.look(t);
    await this.film.page.evaluate(([x, y, zoom, sway]) => {
      document.querySelector("#world").style.transform = `translate(640px,360px) scale(${zoom}) translate(${-x}px,${-y}px)`;
      const hang = document.querySelector("#hang");
      if (hang) hang.style.transform = `rotate(${sway}deg)`;
      const main = document.querySelector("#b").contentDocument?.querySelector("main");
      const wall = main && getComputedStyle(main).backgroundColor;
      if (wall && wall !== "rgba(0, 0, 0, 0)") {
        document.querySelector("#screen").style.background = wall;
      }
    }, [x, y, zoom, this.sway(t)]);
    const said = this.marks.filter(({ gone }) => t < gone).map(({ words, from, to, gone }) => [words, clamp((t - from) / (to - from)), clamp((gone - t) / 0.2)]).filter(([, much]) => much > 0);
    if (this.marks.some(({ gone }) => t >= gone)) await this.film.page.evaluate(() => document.querySelector("#b").contentDocument.querySelectorAll("[data-said]").forEach((one) => one.remove()));
    if (said.length) {
      await this.film.page.evaluate((said) => {
        const inside = document.querySelector("#b").contentDocument;
        for (const [words, much, there] of said) {
          // Once found it is known where they stand, one box for every line they go over.
          let boxes = inside.querySelectorAll(`[data-said="${words}"]`);
          if (!boxes.length) {
            const walker = inside.createTreeWalker(inside.querySelector("main"), NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
              const at = walker.currentNode.data.replace(/[\u00a0\u202f]/g, " ").indexOf(words);
              if (at < 0 || !walker.currentNode.parentElement.getClientRects().length) continue;
              const range = inside.createRange();
              range.setStart(walker.currentNode, at);
              range.setEnd(walker.currentNode, at + words.length);
              const high = parseFloat(inside.defaultView.getComputedStyle(walker.currentNode.parentElement).fontSize);
              for (const r of range.getClientRects()) {
                if (r.width < 2) continue;
                const line = inside.createElement("div");
                line.dataset.said = words;
                line.style.cssText = `position:absolute;z-index:9;pointer-events:none;left:${r.left + inside.defaultView.scrollX - 1}px;top:${(r.top + r.bottom) / 2 + inside.defaultView.scrollY + high * (/[gjpqy]/.test(words) ? 0.56 : 0.46)}px;width:${r.width + 2}px;height:${Math.max(2.6, high * 0.135)}px;border-radius:9px;background:#c8241d;transform-origin:0 50%;transform:scaleX(0)`;
                inside.body.append(line);
              }
              break;
            }
            boxes = inside.querySelectorAll(`[data-said="${words}"]`);
          }
          const long = [...boxes].map((one) => parseFloat(one.style.width));
          let left = much * long.reduce((a, b) => a + b, 0);
          boxes.forEach((one, i) => {
            one.style.transform = `scaleX(${Math.min(1, Math.max(0, left / long[i]))})`;
            one.style.opacity = String(there);
            left -= long[i];
          });
        }
      }, said);
    }
    const one = this.fingers.find((f) => t >= f.at - 0.45 && t <= f.at + 0.32);
    if (one && t <= one.at + 1e-6) {
      const box = await one.on(this).boundingBox({ timeout: 400 }).catch(() => null);
      if (box) one.seen = { x: box.x + box.width * (one.fx ?? 0.5), y: box.y + box.height * (one.fy ?? 0.5) };
    }
    await this.film.page.evaluate(([p, d, zoom]) => {
      const dot = document.querySelector("#dot");
      if (!p) return void (dot.style.opacity = "0");
      const before = Math.min(1, (d + 0.45) / 0.36);
      const after = Math.max(0, d / 0.32);
      dot.style.transform = `translate(${p.x + (1 - before) ** 2 * 46}px, ${p.y + (1 - before) ** 2 * 64}px) scale(${(after > 0 ? 0.76 + after * 0.55 : 1.1 - before * 0.34) * zoom})`;
      dot.style.opacity = String(Math.min(before * 1.5, 1) * (1 - after));
    }, [one?.seen ?? null, one ? t - one.at : 0, lerp(1, zoom, 0.7)]);
    if (one && !one.done && t >= one.at - 1e-6) {
      one.done = true;
      await (one.press ? one.press(this) : press(one.on(this)));
    }
  }
}

/** The same finger for a shot of the page itself. The dot lies in the page, so the camera takes it along. It is gone after `lifts` seconds. */
const finger = (taps, lifts = 0.32) => async ({ page }, t) => {
  const one = taps.find(({ at }) => t >= at - 0.45 && t <= at + lifts);
  if (one && t < one.at - 1e-3) {
    const box = await one.on(page).boundingBox({ timeout: 400 }).catch(() => null);
    if (box) one.seen = { x: box.x + box.width * (one.fx ?? 0.5), y: box.y + box.height * (one.fy ?? 0.6) };
  }
  await page.evaluate(([p, d, lifts]) => {
    let dot = document.querySelector("#film-dot");
    if (!dot) {
      if (!p) return;
      dot = document.createElement("div");
      dot.id = "film-dot";
      dot.style.cssText = "position:fixed;left:0;top:0;width:44px;height:44px;margin:-22px;border-radius:50%;background:#fff7;box-shadow:0 0 0 2px #fffd,0 3px 14px #0007;pointer-events:none;z-index:999";
      document.body.append(dot);
    }
    if (!p) return void (dot.style.opacity = "0");
    const { a, e, f } = new DOMMatrix(getComputedStyle(document.documentElement).transform);
    const before = Math.min(1, (d + 0.45) / 0.36);
    const after = Math.max(0, d / lifts);
    dot.style.transform = `translate(${(p.x - e) / a + (1 - before) ** 2 * 46}px, ${(p.y - f) / a + (1 - before) ** 2 * 64}px) scale(${after > 0 ? 0.76 + after * 0.55 : 1.1 - before * 0.34})`;
    dot.style.opacity = String(Math.min(before * 1.5, 1) * (1 - after));
  }, [one?.seen ?? null, one ? t - one.at : 0, lifts]);
};

/**
 * Red lines under words of the page itself. They are looked for once, while nothing is enlarged. The lines lie
 * in the page, so the camera takes them along, and below the tail of a g. all: [name, words, not further to the left than].
 */
const findWords = (page, all) =>
  page.evaluate((all) => {
    const { a, e, f } = new DOMMatrix(getComputedStyle(document.documentElement).transform);
    for (const [name, words, left = 0] of all) {
      const walker = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const at = walker.currentNode.data.replace(/[\u00a0\u202f]/g, " ").indexOf(words);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(walker.currentNode, at);
        range.setEnd(walker.currentNode, at + words.length);
        // One for every line of text they go over.
        const seen = [...range.getClientRects()].map((one) => ({ left: (one.left - e) / a, bottom: (one.bottom - f) / a, width: one.width / a, height: one.height / a })).filter(({ width }) => width > 3);
        if (!seen.length || seen[0].left < left) continue;
        for (const r of seen) {
          const line = document.createElement("div");
          line.dataset.film = name;
          line.style.cssText = `position:fixed;z-index:990;pointer-events:none;left:${r.left}px;top:${r.bottom - r.height * (seen.length > 1 ? 0.14 : /[gjpqy]/.test(words) ? -0.03 : 0.1)}px;width:${r.width}px;height:${Math.max(seen.length > 1 ? 2 : 3, r.height * 0.12)}px;border-radius:9px;background:#c8241d;transform-origin:0 50%;transform:scaleX(0)`;
          document.body.append(line);
        }
        break;
      }
      if (!document.querySelector(`[data-film="${name}"]`)) throw new Error(`nowhere: ${words}`);
    }
  }, all);
/** name -> [how much of it is drawn, how much of it is still there] */
const underline = (page, values) =>
  page.evaluate((values) => {
    for (const [name, [much, there]] of Object.entries(values)) {
      const lines = [...document.querySelectorAll(`[data-film="${name}"]`)];
      const long = lines.map((one) => parseFloat(one.style.width));
      let left = much * long.reduce((a, b) => a + b, 0);
      lines.forEach((one, i) => {
        Object.assign(one.style, { transform: `scaleX(${Math.min(1, Math.max(0, left / long[i]))})`, opacity: String(there) });
        left -= long[i];
      });
    }
  }, values);
const drawn = (t, from, to, gone = 1e3) => [ease((t - from) / (to - from)), 1 - ease((t - gone) / 0.3)];

/** A phone over the page of the app, with a page of the app in it. Gives back what puts it somewhere. */
const overlaid = async ({ page }, src, css = "") => {
  await page.evaluate(([css, html]) => {
    const host = document.createElement("div");
    host.id = "film-phone";
    host.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;z-index:998;pointer-events:none";
    host.attachShadow({ mode: "open" }).innerHTML = `<style>${css}</style>${html}`;
    document.body.append(host);
  }, [PHONE_CSS, phoneOf(src, [-900, -900, 1])]);
  const inside = page.locator("#film-phone").frameLocator("#b");
  // Only its own clock goes on until everything in it is at rest. In the shot no time passes.
  for (let i = 0, still = 0; still < 60; i += 1) {
    if (i > 900) throw new Error("the page on the phone never came");
    const frame = page.frames().find((one) => one.parentFrame());
    await frame?.evaluate(() => window.__film?.on(40)).catch(() => null);
    // "One moment." is what it says until it has its answer.
    if (still || (await inside.getByRole("heading", { level: 1 }).filter({ hasNotText: "One moment" }).isVisible().catch(() => false))) still += 1;
    else await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await inside.locator("body").evaluate(dressed, INSET + css);
  return (at) =>
    page.evaluate((transform) => {
      const root = document.querySelector("#film-phone").shadowRoot;
      root.querySelector("#phone").style.transform = transform;
      const main = root.querySelector("#b").contentDocument?.querySelector("main");
      const wall = main && getComputedStyle(main).backgroundColor;
      if (wall && wall !== "rgba(0, 0, 0, 0)") root.querySelector("#screen").style.background = wall;
    }, phoneAt(at));
};

const [HOW, RAIL] = ["how", "rail"].map(scene);
/** One take goes through two scenes of the film. This is where in it the second one begins. */
const R = HOW.seconds;
const WIDE = { x: 640, y: 360, zoom: 1 };
/** The words of the tag on the first page, as large and where they were at the coat drive a moment ago: see `drive` in film/stage/rail.ts. */
const WORDS = { x: 846, y: 582.6, zoom: 2.62 };
const NAME = { x: 0, y: 0, zoom: 5.6 };
/** What the practice counter asks about every picture. */
const MATCHES = "It matches";
const NOT = "It doesn\u2019t";
/** Two to the right, and two back to the camel coat: that is the one. When in the take, and which way. */
const STEPS = RAIL.cues.swings.map((t, i, all) => [R + t - 0.12, i < all.length / 2 ? 1 : -1]);
/** On the phone of the film the half of the tag is what is looked at. What the page says below it is left out. */
const KEEP = "[class*=keep]{visibility:hidden}";

/** The take begins a beat before its scene: CLIP in film/cut.py leaves that out. */
const EARLY = scene("tear").cues.first;
const RIP = scene("tear").cues.rip + EARLY;
const LIFTS = 0.17;
/** Two numbers, each while it is spoken of. Seconds of the scene. */
const KEYS = scene("kids").cues.keys;
const COATS = "Kids\u2019 coats";
const TAKES = "I\u2019ll take it";
const ASK = "Yes, put the size on a tag";
/** A kid's two lengths on the page with the small coats: what there is in this size comes to the front, or it is asked for. */
const lengths = async (film, page, sleeve, width) => {
  await page.goto(`${SITE}/practice/small/`);
  await film.skip(1);
  await film.settle();
  await page.getByRole("textbox", { name: /^Sleeve/ }).fill(sleeve);
  await page.getByRole("textbox", { name: /^Width/ }).fill(width);
  await film.skip(1);
};
/** In the practice closet hangs another yellow coat, and the story has only one. And one that is a centimetre too short for her: "no coat in that size" would need a second sentence. Others keep them. */
const without = async (film, page) => {
  for (const [sleeve, coat] of [["57", "Yellow raincoat"], ["58", "Navy duffle coat"]]) {
    await lengths(film, page, sleeve, "42");
    await press(button(page, `Keep the ${coat} for us`));
    await film.skip(1);
  }
};
/** What her mom sees after that press, and when she comes back: from the rail on down, without the menu. */
const HERS = { x: 640, y: 387, zoom: 1.06, below: 8 };
/** What she says at the counter is another word in every run. In the story it is one mom, so it is one word. */
const oneCode = (page) =>
  page.evaluate(() => {
    const words = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      const one = words.currentNode;
      const same = one.nodeValue.replace(/\b[A-Z]{3}-\d{3}\b/, "DUW-863");
      if (same !== one.nodeValue) one.nodeValue = same;
    }
  });

/* ------------------------------- the coat pool ------------------------------ */
const GET = "Get a coat for a kid";
const PASS = "Pass them down";
/** How long a coat is on its way along the rail, and the wait until the next one sets off: SLIDE_MS and STEP_MS in src/components/pool/Wall.tsx. */
const SLIDE = 0.56;
const STEP_MS = 900;
const LANDS = scene("pool").cues.lands;
const HOOKS = "main ol > li[data-at]";
/** The card with the star on it, in the form. */
const STAR = (page) => page.locator("label").filter({ has: page.getByRole("radio", { name: "star", exact: true }) });
/** The practice closet's page of the coat pool. */
const openPool = async (film) => {
  const { page } = film;
  await film.context.addInitScript((step) => {
    const wait = window.setTimeout;
    window.setTimeout = (what, ms, ...more) => wait(what, ms === step && window.__gaps?.length ? window.__gaps.shift() * 1000 : ms, ...more);
  }, STEP_MS);
  await page.goto(`${SITE}/practice/pool/`);
  await button(page, PASS).waitFor();
  await film.skip(2);
  await film.settle();
  return page.evaluate((hooks) => [...document.querySelectorAll(hooks)].map((one) => { const r = one.firstElementChild.getBoundingClientRect(); return { x: r.left + r.width / 2, top: r.top }; }), HOOKS);
};
/**
 * The film takes a coat along the rail itself, or gives it back to the page (null). `x`: where, in centimetres of the wall, as in
 * src/components/pool/pool.module.css. `over`: in front of all the others.
 */
const carried = (page, name, how) =>
  page.evaluate(([name, how]) => {
    const one = document.querySelector(`main img[src*="/pool/${name}."]`).closest("[data-at]");
    const sway = one.firstElementChild;
    const say = (what, values) => {
      for (const [key, v] of Object.entries(values)) {
        if (v === null) what.style.removeProperty(key);
        else what.style.setProperty(key, String(v));
      }
    };
    say(one, how ? { "--x": how.x, "--push": 0, transition: "none", "z-index": how.over ? 9 : null } : { "--x": null, "--push": null, transition: null, "z-index": null });
    say(sway, how ? { rotate: `${how.turn}deg`, animation: "none" } : { rotate: null, animation: null });
  }, [name, how]);
/** How long the arms of a kid are, seen through the coat in front of them: the yarn and the mittens. 0: nothing of it. null: as on the page, behind the coat. */
const through = (page, n, v) =>
  page.evaluate(([hooks, n, v]) => {
    const hook = document.querySelectorAll(hooks)[n];
    const [, left, right, hanger] = hook.children;
    hook.style.zIndex = v === null ? "" : "10";
    for (const one of [left, right]) one.style.opacity = v === null ? "" : String(v);
    hanger.style.opacity = v === null ? "" : "0";
  }, [HOOKS, n, v]);
/** How a coat hangs while its hanger is taken along, in degrees: it stays behind, and then it goes on. `x`: where the hanger is at every moment, in centimetres. */
const following = (x, seconds) => {
  const RATE = 240;
  const all = [0];
  let [a, v] = [0, 0];
  for (let i = 1; i <= seconds * RATE; i += 1) {
    const t = i / RATE;
    const push = (x(t + 0.02) - 2 * x(t) + x(t - 0.02)) / 0.0004;
    v += (-32 * a - 2.4 * v + push * 1.05) / RATE;
    a += v / RATE;
    all.push(a);
  }
  return (t) => all[Math.round(clamp(t * RATE, 0, all.length - 1))];
};
/**
 * A press that takes the page to another place. The camera of the film only knows a page that stands at its top, so what
 * is over that place is pushed out of the picture, and nothing can scroll any more. What is seen stays the same.
 */
const pressAndGo = async (film, one) => {
  const { page } = film;
  await page.evaluate(() => {
    const go = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (how) {
      go.call(this, { ...how, behavior: "instant" });
    };
  });
  await press(one);
  await film.skip(2);
  await page.evaluate(() => {
    const far = window.scrollY;
    if (!far) throw new Error("the page stayed where it was");
    window.scrollTo(0, 0);
    document.body.style.marginTop = `${-far}px`;
    Object.assign(document.documentElement.style, { height: "720px", overflow: "clip" });
  });
};
/** One press, and the coats move on. `gaps`: seconds from one landing to the next. Only the waits are changed, not how fast a coat goes. */
const passDown = async (page, gaps) => {
  await page.evaluate((gaps) => { window.__gaps = gaps; }, gaps);
  await press(button(page, PASS));
};
/** Whose hook it is, above its card, on a small paper tag of the film. They lie in the page, so the camera takes them along. name: [which hook, words, how far to the side] */
const named = (page, all) =>
  page.evaluate(([all, hooks]) => {
    for (const [name, [n, words, aside = 0]] of Object.entries(all)) {
      const r = document.querySelectorAll(hooks)[n].firstElementChild.getBoundingClientRect();
      const one = document.createElement("div");
      one.dataset.called = name;
      one.style.cssText = `position:fixed;z-index:60;left:${r.left + r.width / 2 + aside}px;top:${r.top - 37}px;translate:-50% 0;opacity:0;pointer-events:none;filter:drop-shadow(0 1px 1px #0b1a2a40) drop-shadow(4px 7px 8px #0b1a2a40)`;
      const paper = Object.assign(document.createElement("div"), { textContent: words });
      paper.style.cssText = "padding:7px 12px 7px 28px;background:#f8f7f3;clip-path:polygon(9px 0,100% 0,100% 100%,9px 100%,0 calc(100% - 9px),0 9px);color:#15171c;font-size:16px;line-height:1;font-weight:780;font-stretch:108%;letter-spacing:-.015em;white-space:nowrap";
      const ring = document.createElement("i");
      ring.style.cssText = "position:absolute;left:10px;top:50%;width:11px;height:11px;margin-top:-5.5px;border-radius:50%;border:3px solid #c5221c;background:#5d1a16;box-sizing:border-box";
      one.append(paper, ring);
      document.body.append(one);
    }
  }, [all, HOOKS]);
/**
 * Who gets which coat, in red yarn from card to card, one after the other. They lie in the page, so the camera takes them
 * along. all: [from which hook, to which]
 */
const yarns = (page, all) =>
  page.evaluate(([all, hooks]) => {
    const spots = [...document.querySelectorAll(hooks)].map((one) => one.firstElementChild.getBoundingClientRect());
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.id = "film-yarns";
    svg.style.cssText = "position:fixed;left:0;top:0;width:1280px;height:720px;z-index:58;pointer-events:none;overflow:visible;filter:drop-shadow(0 2px 2px #0b1a2a33)";
    svg.innerHTML = all.map(([from, to]) => {
      const [a, b] = [spots[from], spots[to]];
      const [x0, y0, x1, y1] = [a.right + 11, a.top + a.height * 0.5, b.left - 12, b.top + b.height * 0.5];
      const [c0, c1, up] = [x0 + (x1 - x0) * 0.3, x1 - (x1 - x0) * 0.3, Math.min(y0, y1) - 13];
      const to_ = Math.atan2(y1 - up, x1 - c1);
      const barb = (side) => `${x1 - 19 * Math.cos(to_ + side)} ${y1 - 19 * Math.sin(to_ + side)}`;
      return `<g fill="none" stroke="#c8241d" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M${x0} ${y0}C${c0} ${up} ${c1} ${up} ${x1 - 2} ${y1 - 1}" pathLength="1" stroke-dasharray="1 2"/><path d="M${barb(0.62)}L${x1} ${y1}L${barb(-0.62)}"/></g>`;
    }).join("");
    document.body.append(svg);
  }, [all, HOOKS]);
/** How much of each is there, and how much of it still is. */
const yarned = (page, much, there) =>
  page.evaluate(([much, there]) => {
    [...document.querySelector("#film-yarns").children].forEach((one, i) => {
      one.style.opacity = String(much[i] > 0 ? there[i] : 0);
      one.children[0].style.strokeDashoffset = String(1 - much[i]);
      one.children[1].style.opacity = String(Math.max(0, much[i] * 6 - 5));
    });
  }, [much, there]);
const called = (page, values) => page.evaluate((values) => { for (const [name, v] of Object.entries(values)) Object.assign(document.querySelector(`[data-called="${name}"]`).style, { opacity: String(v), transform: `translateY(${(1 - v) * 8}px)` }); }, values);

export const SHOTS = {
  /**
   * The first page. The tag is where it was at the coat drive. The camera goes back to all of the page, and the
   * page says the same in four steps. Then the rail: coats, one after the other, on the volunteer.
   */
  how: {
    seconds: R + RAIL.seconds + PAST,
    async open(film) {
      await seenBefore(film.context);
      const { page } = film;
      await page.goto(`${SITE}/#how`);
      await page.getByRole("button", { name: "See the coats" }).waitFor();
      await film.skip(3);
      await film.settle();
      await findWords(page, [["name", "SameTag"]]);
      this.taps = finger([{ at: HOW.cues.go, on: (page) => button(page, "See the coats") }, ...STEPS.map(([at, by]) => ({ at, on: (page) => arrow(page, by), fy: 0.5 }))]);
    },
    camera(t) {
      const { back, name, steps } = HOW.cues;
      return between(
        [
          [back, WORDS],
          [back + 1.2, WIDE],
          // Its name is on the page, small, at the top. While it is said, it is large.
          [name - 0.6, WIDE],
          [name + 0.12, NAME],
          [steps[0] - 0.5, NAME],
          [steps[0] + 0.32, WIDE],
          [R + RAIL.cues.swings.at(-1) - 0.2, WIDE],
          [R + RAIL.seconds + PAST, { x: 712, y: 340, zoom: 1.28 }],
        ],
        t,
      );
    },
    does: [
      [HOW.cues.go, ({ page }) => press(button(page, "See the coats"))],
      ...STEPS.map(([at, by]) => [at, ({ page }) => press(arrow(page, by))]),
    ],
    async each(film, t) {
      const { page } = film;
      await this.taps(film, t);
      if (t > R) return;
      const { back, name, steps, go } = HOW.cues;
      const up = (at, long = 0.4) => ease((t - at) / long);
      // Nothing is on the page before it is spoken of: the headline, the four steps, and then the button.
      await page.evaluate(([values, yarn]) => {
        const main = document.querySelector("main");
        const parts = [...main.querySelectorAll("h2 > span"), ...main.querySelectorAll("ol > li"), main.querySelector("ol ~ p")];
        parts.forEach((one, i) => {
          if (one) Object.assign(one.style, { opacity: String(values[i]), translate: `0 ${(1 - values[i]) * 16}px` });
        });
        // The yarn comes down with them.
        const list = main.querySelector("ol");
        if (list) list.style.clipPath = `inset(-20px -40px ${(1 - yarn) * 112}% -20px)`;
      }, [[up(back + 0.7), up(back + 1), ...steps.map((at) => up(at - 0.1, 0.32)), up(steps[3] + 0.35)], steps.reduce((sum, at) => sum + up(at - 0.36, 0.3), 0) / 4]);
      await underline(page, { name: drawn(t, name, name + 0.5, go - 0.9) });
    },
  },
  /** Does the picture match the coat? */
  check: {
    seconds: scene("check").seconds + PAST,
    async open(film) {
      const { page } = film;
      await page.goto(`${SITE}/practice/counter/#dress`);
      await film.skip(1);
      await film.settle();
      await press(button(page, /^Make all \d+ once more$/));
      await film.skip(46, 200);
      // On a busy computer they take longer, and the clock would stand still by then.
      await until(film, page.getByRole("link", { name: "Check the pictures" }), 90, 200);
      await press(page.getByRole("link", { name: "Check the pictures" }));
      await film.skip(1.5);
      // While the camera moves a page, what sits at the bottom of the window sits at the bottom of the page. So the page ends there.
      await page.evaluate(() => Object.assign(document.documentElement.style, { height: "720px", overflow: "hidden" }));
      // The list of what can be wrong is longer than the picture is high. Its last lines would be cut through.
      await page.addStyleTag({ content: '[aria-label="What is wrong?"] button:nth-of-type(n+5){visibility:hidden}' });
      await film.settle();
    },
    /** The next pictures are there at once, as they are for whoever has looked at the rail before. */
    async each(film, t) {
      const { true: yes, olive, wrong, colour } = scene("check").cues;
      await film.page.evaluate(() => Promise.all([...document.images].map((one) => one.decode().catch(() => null))));
      // What the practice closet says about itself is not in the picture. What the picture is made of stays, and that one of them
      // is wrong on purpose.
      await film.page.evaluate((all) => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) if (all.some((one) => walker.currentNode.data.trim() === one)) walker.currentNode.data = "";
      }, ["This is a practice closet with made-up coats."]);
      this.taps ??= finger([
        { at: yes, on: (page) => button(page, MATCHES) },
        { at: wrong, on: (page) => button(page, NOT) },
        { at: colour, on: (page) => button(page, "The color") },
      ], LIFTS);
      await this.taps(film, t);
      // The tag says olive. The coat in the picture is not.
      if (t > yes + 0.9 && !this.found) {
        this.found = true;
        await findWords(film.page, [["olive", "Olive"]]);
      }
      if (this.found) await underline(film.page, { olive: drawn(t, olive, olive + 0.4, wrong + 0.2) });
    },
    // Towards the lower right corner, where the app says what the picture is.
    camera: (t) => ({ x: 1280, y: 720, zoom: lerp(1.0001, 1.01, t / (scene("check").seconds + PAST)) }),
    // On the beat, like everything while there is music.
    cues: { true: [scene("check").cues.true], wrong: scene("check").cues.wrong, colour: scene("check").cues.colour },
    // The finger is off the button when the next picture comes. Otherwise it seems to say yes to that one.
    does: [
      [scene("check").cues.true + LIFTS, ({ page }) => press(button(page, MATCHES))],
      [scene("check").cues.wrong + LIFTS, ({ page }) => press(button(page, NOT))],
      [scene("check").cues.colour + LIFTS, ({ page }) => press(button(page, "The color"))],
    ],
  },
  /**
   * At home, on a phone, with a photo: the real rail, and behind it a simulation. Next to the phone hangs what the
   * website asks Clothsy for. The lines are the server's own list of its calls, as it gives it to the page: a line
   * is lit once its call is on that list, and there is a stitch for every time it asked whether the picture is ready.
   */
  you: {
    seconds: scene("you").seconds + PAST,
    pace: SLOW,
    speed(t) {
      const { agree, start } = scene("you").cues;
      // The simulation takes about as long as a real picture, and never twice the same. In the film the wait is a few
      // seconds. When the picture is made, time goes on as usual until it is let through.
      if (this.made || t < agree + 0.3) return 1;
      return t < start - 0.4 ? 5 : 6;
    },
    async open(film) {
      await seenBefore(film.context);
      const { see, pick, use, keeps, days, trains, you4, yes, agree, photo, piece, start, check, worn } = scene("you").cues;
      // The whole phone, with room beside it for the tag that comes down. The closet's wall is just out of the picture.
      const room = { x: 1204, y: 366, zoom: 1 };
      // What Clothsy keeps, in large letters, and the photo it is about. Then the two answers.
      const words = { x: 930, y: 238, zoom: 3 };
      const answers = { x: 930, y: 603, zoom: 3.6 };
      const both = { x: 1186, y: 250, zoom: 1.5 };
      const coat = { x: 930, y: 206, zoom: 1.9 };
      const stage = (this.stage = new Stage(film, {
        look: (t) =>
          between(
            [
              [1.1, room],
              [see - 0.1, { x: 990, y: 420, zoom: 1.5 }],
              [pick - 0.75, { x: 990, y: 420, zoom: 1.5 }],
              [pick + 0.3, { x: 968, y: 330, zoom: 1.72 }],
              [use + 0.1, { x: 968, y: 330, zoom: 1.72 }],
              [use + 1.15, words],
              [you4 - 0.3, words],
              [you4 + 0.6, answers],
              [agree - 0.02, answers],
              [agree + 0.9, both],
              [worn - 0.25, both],
              [worn + 0.75, coat],
            ],
            t,
          ),
        sway: (t) => Math.sin(t * 1.05) * 0.5,
        marks: [
          { words: "Clothsy, the AI service, keeps your photo", from: keeps, to: keeps + 0.9, gone: yes - 0.1 },
          { words: "90 days", from: days, to: days + 0.5, gone: yes - 0.1 },
          { words: "trains its AI on them", from: trains, to: trains + 0.95, gone: yes - 0.1 },
          // First the one answer, then the other. The finger comes to that one.
          { words: "No, skip this", from: you4 + 0.26, to: you4 + 0.75, gone: yes - 0.1 },
          { words: "I am 18 or older and I agree", from: yes, to: yes + 0.45, gone: agree + 0.1 },
        ],
        fingers: [
          { at: see, on: (s) => button(s.app, "See it on me") },
          { at: pick, on: (s) => s.app.locator("label", { hasText: "Pick a photo" }), press: (s) => s.app.locator("input[type=file]").setInputFiles("public/closet/you/bare.jpg") },
          { at: use, on: (s) => button(s.app, "Use this one") },
          { at: agree, on: (s) => button(s.app, "I am 18 or older and I agree") },
        ],
      }));
      await film.stage(SERVER, rooms(SERVER, { src: "/", seam: 560, phone: [930, 366, 0.77], asks: true }));
      this.calls = [];
      const spoken = new Promise((resolve) => { this.letThrough = resolve; });
      await film.page.route(/\/tryons\/[^/?]+$/, async (route) => {
        // The server holds its answer until there is news, and its clock is slow.
        const answer = await route.fetch({ timeout: 0 });
        const said = await answer.json().catch(() => null);
        if (Array.isArray(said?.calls)) this.calls = said.calls;
        if (said?.status === "success") {
          this.made = true;
          await spoken;
        }
        await route.fulfill({ response: answer });
      });
      film.page.on("response", async (answer) => {
        if (!answer.url().includes("/api/")) return;
        const said = await answer.json().catch(() => null);
        if (Array.isArray(said?.calls)) this.calls = said.calls;
      });
      await film.skip(1);
      await film.settle();
      await until(film, stage.app.getByRole("heading", { name: "Camel wool overcoat" }), 5);
      // The simulation is faster than any real picture. A clock would promise something, so it is not in the film.
      await film.page.evaluate(() => {
        const inside = document.querySelector("#b").contentDocument;
        inside.head.append(Object.assign(inside.createElement("style"), { textContent: "[data-clock]{visibility:hidden}" }));
      });
      await stage.app.locator("body").evaluate(dressed, INSET);
      await film.skip(2);
      await film.settle();
      this.cues = { see, pick, use, agree, lines: {}, polls: [] };
      this.when = { photo, piece, start, check };
    },
    async each(film, t) {
      const { pick, use, agree, worn } = scene("you").cues;
      await this.stage.each(t);
      if (t >= worn - 0.1) this.letThrough();
      if (!this.ready && t > agree) this.ready = await this.stage.app.getByRole("img", { name: /\byou in / }).first().isVisible().catch(() => false);
      if (this.ready) this.cues.worn ??= t;
      // A line lights up when it is spoken of, and never before the server has made that call.
      const { lines, polls } = this.cues;
      for (const [what, from] of Object.entries(this.when)) if (t >= from && this.calls.some((one) => one.what === what)) lines[what] ??= t;
      const asked = this.calls.filter((one) => one.what === "check").length;
      if (lines.check !== undefined && polls.length < asked && !this.ready && t - (polls.at(-1) ?? 0) > 0.44) polls.push(t);
      const there = between([[agree + 0.35, 0], [agree + 0.95, 1], [worn - 0.05, 1], [worn + 0.6, 0]], t);
      await film.page.evaluate(([there, swing, lit, stitches, say]) => {
        const paper = document.querySelector("#paper");
        Object.assign(paper.style, { opacity: there > 0 ? "1" : "0", transform: `translateY(${(1 - there) * -640}px) rotate(${swing}deg)` });
        for (const line of paper.querySelectorAll("p")) line.style.opacity = String(0.26 + 0.74 * (lit[line.dataset.call] ?? 0));
        const row = paper.querySelector("[data-call=check] span");
        while (row.childElementCount < stitches) row.append(Object.assign(document.createElement("b"), { className: "st" }));
        Object.assign(document.querySelector("#say").style, { opacity: String(say), translate: `${(1 - say) * 14}px 0` });
      }, [
        there,
        1.5 * Math.exp(-Math.max(0, t - agree - 0.9) * 1.6) * Math.sin((t - agree - 0.9) * 5.2) * (t > agree + 0.3 ? 1 : 0),
        Object.fromEntries(Object.entries(lines).map(([what, at]) => [what, ease((t - at) / 0.22)])),
        polls.length,
        ease((t - pick - 0.3) / 0.35) * (1 - ease((t - use - 0.45) / 0.3)),
      ]);
    },
  },
  /** The tag, close up: the coat is taken, and the tag tears. */
  tear: {
    seconds: EARLY + scene("tear").seconds + PAST,
    async open(film) {
      await seenBefore(film.context);
      const { page } = film;
      await page.goto(`${SITE}/`);
      await film.skip(1);
      await film.settle();
      await press(button(page, "See it on me"));
      await until(film, page.getByRole("img", { name: /stands in for you in / }).first(), 40, 100);
      await film.skip(4);
      await film.settle();
      await press(page.getByRole("button", { name: "Take it", exact: true }));
      await film.skip(2.5);
      await film.settle();
    },
    /** The tear takes 0.72 s in the app. Here it takes twice as long, so that it can be seen. */
    speed: (t) => between([[RIP - 0.02, 1], [RIP, 0.5], [RIP + 1.45, 0.5], [RIP + 1.7, 1]], t),
    camera(t) {
      // First all of it, with the buttons. Then the half that goes home, also on their phone. The half that stays has a scene of its own.
      return between(
        [
          [RIP + 1.25, WIDE],
          [EARLY + scene("tear").cues.phone, { x: 928, y: 508, zoom: 1.84 }],
          [EARLY + scene("tear").seconds + PAST, { x: 928, y: 508, zoom: 1.88 }],
        ],
        t,
      );
    },
    cues: { rip: RIP },
    async each(film, t) {
      const [tear1, phone] = [EARLY + scene("tear").cues.tear1, EARLY + scene("tear").cues.phone];
      if (!this.found) {
        this.found = true;
        await findWords(film.page, [["yours", "yours to keep"]]);
      }
      await underline(film.page, { yours: drawn(t, tear1 + 1.58, tear1 + 2.28, RIP - 0.3) });
      this.taps ??= finger([{ at: RIP - 0.34, on: (page) => button(page, TAKES) }]);
      await this.taps(film, t);
      // The words have been read. They go before the tag tears, so that there is only the tag to look at. Their phone says the rest.
      await film.page.evaluate((there) => { Object.assign(document.querySelector("section[data-for=tag]").style, { opacity: String(there), visibility: there > 0 ? "" : "hidden" }); }, 1 - ease((t - RIP + 0.28) / 0.24));
      if (t < RIP + 1.2) return;
      this.phone ??= await overlaid(film, await film.page.locator("a", { hasText: "Open my pickup page" }).getAttribute("href"), `h1~p{visibility:hidden}${KEEP}`);
      // It comes with the word.
      const up = 1 - (1 - clamp((t - phone) / 0.7)) ** 3;
      await this.phone([1175, 509 + (1 - up) * 420, 0.42]);
    },
    does: [[RIP - 0.03, ({ page }) => press(button(page, TAKES))]],
  },
  /**
   * The size on the tag. Then, for two beats, the coat that is too small for her: that is the film's own picture (BETWEEN in
   * film/cut.py), and behind it the page changes. Her mom types in two lengths, and there is no such coat today. What is seen
   * last is a bare hanger, and how far her arms reach.
   */
  kids: {
    seconds: scene("kids").seconds + PAST,
    async open(film) {
      await seenBefore(film.context);
      const { page } = film;
      await without(film, page);
      // The page on which the tag hangs large, as the film saw it first.
      await page.goto(`${SITE}/#how`);
      await page.getByRole("button", { name: "See the coats" }).waitFor();
      await film.skip(3);
      await film.settle();
      // The bar that shows where one types has a beat of its own, which is not the film's.
      // And only the tag is spoken of: what is written beside it would be cut through.
      await page.addStyleTag({ content: "input{caret-color:transparent}[class*=_reading]{visibility:hidden}" });
      await film.skip(3);
      await findWords(page, [["size", "sleeve 62 to 68 cm"]]);
      this.taps = finger([{ at: scene("kids").cues.ask, on: (page) => button(page, ASK) }]);
    },
    camera(t) {
      const { hers, see } = scene("kids").cues;
      // The next page is there at once, and so is the camera.
      if (this.asked !== undefined) return HERS;
      if (t < hers) return { ...WORDS, below: 0 };
      // The answers above it push it down a little. The camera goes along.
      const form = { x: 1006, y: 534 + (this.slid ?? 0), zoom: 2.5, below: 0 };
      // That there is none today, the button her mom presses, and what it says under it.
      const ask = { x: 342, y: 566, zoom: 2.05, below: 40 };
      return between([[see - 0.1, form], [see + 0.75, ask]], t);
    },
    cues: { keys: KEYS, size: scene("kids").cues.size, line: scene("kids").cues.kids3 + 0.1, ask: scene("kids").cues.ask },
    async each(film, t) {
      const { page } = film;
      const { size, hers, see, kids3, ask } = scene("kids").cues;
      if (t < hers) await underline(page, { size: drawn(t, size, size + 0.6) });
      const at = await page.evaluate(() => document.querySelector("main form")?.offsetTop ?? null);
      if (at !== null && this.asked === undefined) {
        this.from ??= at;
        if (at - this.from !== (this.slid ?? 0)) {
          this.slid = at - this.from;
          await film.camera(this.camera(t));
        }
      }
      // In the story there is something to pick up.
      await page.evaluate(() => document.querySelectorAll("main p").forEach((one) => { if (one.textContent.startsWith("Practice:")) one.style.visibility = "hidden"; }));
      if (t >= ask && this.asked === undefined && (await page.getByRole("heading", { name: "We will look for this one." }).isVisible())) {
        this.asked = t;
        await oneCode(page);
        await page.evaluate(() => document.querySelectorAll("[data-film], #film-dot").forEach((one) => one.remove()));
        await film.camera(this.camera(t));
      }
      if (this.asked !== undefined) return;
      if (t > see - 0.3) {
        if (!this.found) {
          this.found = true;
          await findWords(page, [["nothing", "No name, no age, no photo."]]);
        }
        await underline(page, { nothing: drawn(t, kids3 + 0.1, kids3 + 1.1) });
      }
      await this.taps(film, t);
    },
    does: [
      [
        scene("kids").cues.hers + 0.05,
        async (film) => {
          await film.page.evaluate(() => document.querySelectorAll("[data-film]").forEach((one) => one.remove()));
          await press(film.page.getByRole("link", { name: COATS }));
          await film.skip(3);
          await film.settle();
          // It would be cut through by the edge of the picture.
          await button(film.page, "Use inches").evaluate((one) => { one.style.visibility = "hidden"; });
        },
      ],
      ...KEYS.map((at, i) => [at, async ({ page }) => { if (i % 2 === 0) await page.getByRole("textbox", { name: i ? /^Width/ : /^Sleeve/ }).focus({ preventScroll: true }); await page.keyboard.type("6242"[i]); }]),
      [scene("kids").cues.ask + 0.1, ({ page }) => press(button(page, ASK))],
    ],
  },
  /** The same page a day later. The yellow coat came in, and it is kept for the one who asked. */
  here: {
    seconds: scene("here").seconds + PAST,
    async open(film) {
      await seenBefore(film.context);
      const { page } = film;
      await without(film, page);
      await lengths(film, page, "62", "42");
      await press(button(page, ASK));
      await film.skip(1);
      const hers = page.url();
      await page.goto(`${SITE}/`);
      await film.skip(1);
      await film.settle();
      await taken(film, page);
      // A volunteer reads the new size and puts it on the list. Then the coat comes in, with its half of the tag.
      await page.goto(`${SITE}/practice/counter/#sizes`);
      await film.skip(1);
      await film.settle();
      await press(button(page, /^Put it on the list/).first());
      await film.skip(1);
      await page.goto("about:blank");
      await page.goto(`${SITE}/practice/counter/#small/27`);
      await film.skip(1);
      await film.settle();
      await press(button(page, /Yellow puffer coat/).first());
      await film.skip(0.5);
      const no = page.getByLabel("Number on their half of the tag");
      if ((await no.inputValue()) !== "27") await no.fill("27");
      await press(button(page, "Take it in"));
      await film.skip(1);
      await page.goto("about:blank");
      await page.goto(hers);
      await until(film, page.getByRole("heading", { name: "A coat is here for you." }), 10);
      await film.skip(2);
      await film.settle();
      await oneCode(page);
      await page.evaluate(() => document.querySelectorAll("main p").forEach((one) => { if (one.textContent.startsWith("Practice:")) one.style.visibility = "hidden"; }));
    },
    camera(t) {
      const { fits } = scene("here").cues;
      // Both sleeves, and the mittens at the end of them: that is how far her arms reach.
      return between([[fits - 0.25, HERS], [fits + 1.05, { x: 327, y: 384, zoom: 1.96 }], [scene("here").seconds + PAST, { x: 327, y: 384, zoom: 2 }]], t);
    },
  },
  /** Somebody puts up a hook for a kid. First the two lengths, and then the picture that everybody else sees. */
  form: {
    seconds: scene("form").seconds + PAST,
    async open(film) {
      const { page } = film;
      this.hooks = await openPool(film);
      await pressAndGo(film, button(page, GET));
      await film.settle();
      await page.addStyleTag({ content: "input{caret-color:transparent}" });
      await film.skip(1);
      this.spots = Object.fromEntries(await Promise.all([["star", STAR(page)], ["sleeve", page.getByRole("textbox", { name: /^Sleeve/ })], ["width", page.getByRole("textbox", { name: /^Width/ })]].map(async ([name, one]) => { const b = await one.boundingBox(); return [name, { x: b.x + b.width / 2, y: b.y + b.height / 2 }]; })));
      this.taps = finger([{ at: scene("form").cues.star, on: STAR, fy: 0.5 }]);
    },
    camera(t) {
      const { star, sleeve, width } = this.spots;
      const { look } = scene("form").cues;
      // The column with the two lengths. Then the hook that is put up, and the pictures beside it. One of them goes on its card.
      const two = { x: (sleeve.x + width.x) / 2, y: sleeve.y - 3, zoom: 2.5 };
      const hook = { x: star.x + 45, y: star.y - 60, zoom: 1.6 };
      return between([[look, two], [look + 1, hook], [scene("form").seconds + PAST, { ...hook, zoom: 1.63 }]], t);
    },
    cues: { keys: scene("form").cues.keys, star: scene("form").cues.star },
    async each(film, t) {
      await this.taps(film, t);
      // Only the hook and the pictures are spoken of then. The rest of what is asked would be cut through.
      const rest = 1 - ease((t - scene("form").cues.look - 0.15) / 0.55);
      await film.page.evaluate((rest) => {
        const [about, , picks, sizes] = document.querySelector("main form").children;
        for (const one of [about.querySelector("p"), picks.lastElementChild, sizes]) one.style.opacity = String(rest);
      }, rest);
    },
    does: [
      ...scene("form").cues.keys.map((at, i) => [at, async ({ page }) => { if (i % 2 === 0) await page.getByRole("textbox", { name: i ? /^Width/ : /^Sleeve/ }).focus({ preventScroll: true }); await page.keyboard.type("3829"[i]); }]),
      [scene("form").cues.star, ({ page }) => page.getByRole("radio", { name: "star", exact: true }).evaluate((one) => one.click())],
    ],
  },
  /**
   * The coat pool. The yellow coat has just come to the girl's hook. The coat she had goes along the rail, past everybody, to the
   * kid it is too big for, and back: the film takes it there, so that one sees what is said. Then who gets what. In the app the
   * coats follow each other closely, after one press. Here each one waits for its sentence, and the last one lands with the cut.
   */
  pool: {
    seconds: scene("pool").seconds + PAST,
    async open(film) {
      const { page } = film;
      this.hooks = await openPool(film);
      await named(page, { girl: [0, "the girl"], boy: [1, "a smaller boy"], small: [2, "a smaller girl", -7], star: [3, "the kid with the star", 5] });
      await yarns(page, [[0, 1], [1, 2], [2, 3]]);
      // Nobody is to read the headline now, and it would be cut through.
      await page.addStyleTag({ content: "main section [class*=say]{visibility:hidden}" });
      const { goes, big, works } = scene("pool").cues;
      const [girl, boy, small, star] = await page.evaluate((hook) => { const all = getComputedStyle(document.querySelector(hook)); return [1, 2, 3, 4].map((n) => Number(all.getPropertyValue(`--x${n}`))); }, HOOKS);
      this.way = (t) => between([[-0.04, { x: girl }], [0.5, { x: girl + 31 }], [goes, { x: girl + 31 }], [big - 0.1, { x: star }], [works, { x: star }], [works + 1.6, { x: girl + 20 }]], t).x;
      this.turn = following(this.way, works + 2);
      // Who it goes by, and when.
      const by = (x) => { let t = goes; while (this.way(t) < x && t < big) t += 1 / 30; return t; };
      this.by = { boy: by(boy - 16), small: by(small - 16), star: by(star - 8) };
      // One press. The first coat of the app's chain lands with the cut to this scene.
      await passDown(page, LANDS.slice(1).map((t, i) => t - LANDS[i]));
      await film.skip(SLIDE - LANDS[0]);
    },
    camera(t) {
      const [girl, , , star] = this.hooks;
      const [, , , green] = LANDS;
      const { goes } = scene("pool").cues;
      // Her hook, from what is said over her card down to the mittens, and the coat beside it.
      const hers = { x: girl.x + 28, y: girl.top + 139, zoom: 1.97 };
      // All four, from what is said over the first card down to what is said about the last coat, and not the buttons under that.
      const all = { x: (girl.x + star.x) / 2, y: (girl.top - 48 + 626) / 2, zoom: 1.62 };
      // At the end the coat is as large, and in the same place, as in the first picture of the hallway: GREEN in film/render.sh.
      return between([
        [0, hers],
        [goes - 0.3, { ...hers, zoom: 2.01 }],
        [goes + 1.4, all],
        [green - 2.0, all],
        [green - 0.1, { x: star.x - 153, y: star.top + 113, zoom: 2.34 }],
      ], t);
    },
    cues: { lands: LANDS, goes: scene("pool").cues.goes, big: scene("pool").cues.big, works: scene("pool").cues.works },
    async each(film, t) {
      const { page } = film;
      const { goes, big, works, plan } = scene("pool").cues;
      const [, gray, blue, green] = LANDS;
      if (t <= works + 1.7) await carried(page, "gray", t < works + 1.65 ? { x: this.way(t), turn: this.turn(t), over: t < works } : null);
      // It hides her mittens, or his. They shine through: that is how little of it somebody so small would fill.
      if (t < works + 0.1) await through(page, 3, t > big - 0.08 && t < works ? 0.5 * ease((t - big + 0.02) / 0.4) * (1 - ease((t - works + 0.22) / 0.2)) : null);
      // What the page says about a coat as long as this one, 56 cm, on a kid who needs 38: see reachLine in src/lib/closet/words.ts.
      if (t < works + 0.5) await page.evaluate((long) => { const one = document.querySelector('main ol > li[data-at="4"] [class*=fit] strong'); window.__said ??= one.textContent; one.textContent = long ? "18\u00a0cm too long" : window.__said; }, t > big - 0.1 && t < works + 0.25);
      // What the page says under each coat is read when all of them are seen. Nearer to them it would be cut through.
      const last = 1 - ease((t - green + 2.05) / 0.5);
      await page.evaluate((seen) => document.querySelectorAll("main ol [class*=fit]").forEach((one) => { one.style.opacity = String(seen); }), ease((t - goes - 0.45) / 0.6) * last);
      const there = (from) => ease((t - from) / 0.3) * last;
      await called(page, { girl: there(0.05), boy: there(this.by.boy), small: there(this.by.small), star: there(this.by.star) });
      // Each of them until its coat is where it points.
      await yarned(page, plan.map((at) => ease((t - at) / 0.42)), [gray, blue, green - 1.9].map((at) => 1 - ease((t - at + 0.1) / 0.3)));
    },
  },
};
