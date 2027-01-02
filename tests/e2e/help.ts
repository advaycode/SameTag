import path from "node:path";

import { test as base, expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";

import { contrast } from "../../src/lib/client/wall";

export { expect, type Locator, type Page };

const PUBLIC = path.resolve(__dirname, "../../public/closet");

/** Set in playwright.config.ts for the test server only. */
const VOLUNTEER_CODE = "counter-test-code";

/** Somebody without a coat. An image model made this person, so nobody real is in the tests either. */
export const SOMEBODY = path.join(PUBLIC, "worn", "bare.jpg");

interface Picked {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** The same person late in the evening: a photo in front of a dark wall. */
export async function inTheDark(): Promise<Picked> {
  return { name: "evening.jpg", mimeType: "image/jpeg", buffer: await sharp(SOMEBODY).linear(0.3, 0).jpeg({ quality: 90 }).toBuffer() };
}

/** The same person in a room with a dark door on the left, a light wall on the right, and a dark floor. */
export async function betweenTwoWalls(): Promise<Picked> {
  const { width, height } = await sharp(SOMEBODY).metadata();
  const part = (left: number, top: number, w: number, h: number, grey: number) => ({ input: { create: { width: Math.round(w), height: Math.round(h), channels: 3 as const, background: { r: grey, g: grey, b: grey } } }, left: Math.round(left), top: Math.round(top) });
  const buffer = await sharp(SOMEBODY)
    .linear(1.2, 20)
    .composite([
      { ...part(0, 0, width * 0.3, height, 40), blend: "multiply" },
      { ...part(0, height * 0.87, width, height * 0.13, 60), blend: "multiply" },
    ])
    .jpeg({ quality: 90 })
    .toBuffer();
  return { name: "hall.jpg", mimeType: "image/jpeg", buffer };
}

/** The same person, by a phone that was held sideways. The file lies on its side, and says so. */
export async function sideways(): Promise<Picked> {
  return { name: "sideways.jpg", mimeType: "image/jpeg", buffer: await sharp(SOMEBODY).rotate(-90).withMetadata({ orientation: 6 }).jpeg({ quality: 90 }).toBuffer() };
}

/**
 * The copy without a server is made of files: it lies in a folder, each page
 * is a folder too, and the key of a half stands after the #. Everything else
 * is the same there, so the same tests visit it (playwright.site.config.ts).
 * A test with the tag @server needs the real one: it stands between the page
 * and the server, or goes to a closet that is not the practice closet.
 */
const FOLDER = process.env.SITE_FOLDER;

export const placed = (url: string): string => {
  if (FOLDER === undefined || !url.startsWith("/")) return url;
  const [, path, rest] = /^([^?#]*)(.*)$/.exec(url.replace(/^(\/practice\/t)\/([^/?#]+)/, "$1#$2"))!;
  return `${FOLDER}${path!.replace(/\/?$/, "/")}${rest}`;
};

/** What a browser writes down by itself when a server says no. In the copy nobody is asked over a network, so there it writes nothing. */
export const noted = (status: number) => (FOLDER === undefined ? [expect.stringContaining(`status of ${status}`)] : []);

/** A front page that somebody opens for the first time says how it all works before it shows its coats. Not here. */
export const notTheFirstVisit = (context: BrowserContext) =>
  context.addInitScript(() => {
    // An empty page has no such storage, and says so.
    if (window.location.origin !== "null") sessionStorage.setItem("sametag:opened", "1");
  });

interface Settings {
  /** Nobody has been here before in this browser. Most tests are about what comes after that. */
  firstVisit: boolean;
}

interface Extras {
  /** What the page complained about. A test that expects a complaint empties this. */
  troubles: string[];
  /** SHOTS=<folder> keeps a picture of every screen on the way. */
  shoot: (name: string, options?: { page?: Page; whole?: boolean }) => Promise<void>;
}

export const test = base.extend<Extras & Settings>({
  firstVisit: [false, { option: true }],
  context: async ({ context, firstVisit }, hand) => {
    if (!firstVisit) await notTheFirstVisit(context);
    context.on("page", (page) => {
      const goto = page.goto.bind(page);
      page.goto = (url, options) => goto(placed(url), options);
    });
    await hand(context);
  },
  troubles: [
    async ({ page }, hand) => {
      const troubles: string[] = [];
      page.on("console", (message) => {
        // In the copy every page is a file, so Next.js fetches the next one whole and ahead of time, and the browser wonders who that was for.
        if (FOLDER !== undefined && message.text().includes("was preloaded using link preload but not used")) return;
        // To keep a picture for its recording, Playwright sometimes fetches it once more. The page's own rules forbid that, and no line of ours stands behind it.
        if (message.location().url === "" && message.text().startsWith("Connecting to 'blob:")) return;
        if (message.type() === "error" || message.type() === "warning") troubles.push(`${message.type()}: ${message.text()}`);
      });
      page.on("pageerror", (error) => troubles.push(`error: ${error.message}`));
      await hand(troubles);
      // The driver's own chatter about pictures of a canvas is not ours.
      expect(troubles.filter((one) => !one.includes("GL Driver Message"))).toEqual([]);
    },
    { auto: true },
  ],
  /** Every place that is worth a picture is worth a look at its lines, with or without the picture. */
  shoot: async ({ page }, hand, info) => {
    await hand(async (name, { page: other = page, whole = false } = {}) => {
      await expect.poll(() => touching(other), { message: `lines on "${name}"`, timeout: 4000 }).toEqual([]);
      if (!process.env.SHOTS) return;
      await other.waitForTimeout(450);
      await other.screenshot({ path: path.join(process.env.SHOTS, `${info.project.name}-${name}.png`), fullPage: whole });
    });
  },
});

/** Everything where it belongs at once: for tests that are about what happens, not about how it moves. */
export const CALM = { contextOptions: { reducedMotion: "reduce" } } as const;

/** One of the app's own coats, lying on a floor and photographed from above. */
export async function onTheFloor(id: string, floor = { r: 122, g: 118, b: 112 }): Promise<Picked> {
  const [width, height] = [1200, 1600];
  const coat = await sharp(path.join(PUBLIC, "coats", `${id}.webp`)).resize({ width: Math.round(width * 0.82), height: Math.round(height * 0.86), fit: "inside" }).png().toBuffer();
  const buffer = await sharp({ create: { width, height, channels: 3, background: floor } }).composite([{ input: coat }]).jpeg({ quality: 90 }).toBuffer();
  return { name: `${id}.jpg`, mimeType: "image/jpeg", buffer };
}

export async function typeTheCode(page: Page): Promise<void> {
  await page.getByLabel("Volunteer code").fill(VOLUNTEER_CODE);
  await page.getByRole("button", { name: "Open the counter" }).click();
}

export async function openTheCounter(page: Page): Promise<void> {
  await page.goto("/counter");
  await typeTheCode(page);
  await expect(page.getByRole("heading", { name: "Pick what just happened." })).toBeVisible();
}

/** Somebody else, in a browser of their own. */
export async function somebody(browser: Browser, work: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext({ ...CALM.contextOptions, viewport: { width: 1280, height: 860 } });
  await notTheFirstVisit(context);
  try {
    await work(await context.newPage());
  } finally {
    await context.close();
  }
}

/** The front page, once the rail can be used. */
export async function atTheRail(page: Page, path = "/"): Promise<void> {
  await page.goto(path);
  await expect(page.locator("main[data-open]")).toBeVisible();
}

export const inFront = (page: Page) => page.getByRole("heading", { level: 2 });
export const slider = (page: Page) => page.getByRole("slider", { name: "Coats on the rail" });
export const place = async (page: Page) => Number(await slider(page).inputValue());

/** Until no coat is on its way any more. */
export async function atRest(page: Page): Promise<void> {
  await page.waitForTimeout(150);
  // The rail says that it moves when it is drawn, and a busy computer may not have drawn it yet.
  await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
  await expect(page.locator("main[data-flying]")).toHaveCount(0);
}

/** The name, the picture, the tag and the slider speak of the same coat. Answers with its number. */
export async function oneCoat(page: Page): Promise<string> {
  const { name, slide, tag, picture } = await page.evaluate(() => ({
    name: document.querySelector("main h2")?.textContent ?? "",
    slide: document.querySelector("input[type=range]")?.getAttribute("aria-valuetext") ?? "",
    tag: document.querySelector("button[aria-label^='Tag number']")?.getAttribute("aria-label") ?? "",
    picture: document.querySelector("img[data-on]")?.getAttribute("alt") ?? "",
  }));
  const [, no] = /^Number (\d+), /.exec(slide) ?? [];
  expect(slide).toBe(`Number ${no}, ${name}`);
  expect(tag).toMatch(new RegExp(`^Tag number ${no}\\.`));
  expect(picture).toContain(name);
  return no!;
}

export interface Hand {
  down: (x: number, y: number) => Promise<unknown>;
  move: (x: number, y: number) => Promise<unknown>;
  up: () => Promise<unknown>;
}

/**
 * A finger on a phone, and the mouse everywhere else. It has a clock of its
 * own, 12 ms for each step: on a slow machine a flick stays a flick.
 */
export async function handOn(page: Page): Promise<Hand> {
  const touches = await page.evaluate(() => navigator.maxTouchPoints > 0);
  const cdp = await page.context().newCDPSession(page);
  let timestamp = 0;
  let on = { x: 0, y: 0 };
  const begin = () => (timestamp = Math.max(timestamp + 0.001, Date.now() / 1000 - 0.1));
  const step = () => (timestamp += 0.012);
  if (touches) {
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints, timestamp });
    return {
      down: (x, y) => (begin(), touch("touchStart", [{ x, y }])),
      move: (x, y) => (step(), touch("touchMove", [{ x, y }])),
      up: () => (step(), touch("touchEnd", [])),
    };
  }
  const mouse = (type: "mousePressed" | "mouseMoved" | "mouseReleased", buttons: number) => cdp.send("Input.dispatchMouseEvent", { type, ...on, button: "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1, timestamp });
  return {
    down: (x, y) => ((on = { x, y }), begin(), mouse("mousePressed", 1)),
    move: (x, y) => ((on = { x, y }), step(), mouse("mouseMoved", 1)),
    up: () => (step(), mouse("mouseReleased", 0)),
  };
}

/** One quick push along the rail. 1: to the next coat, which comes from the right. */
export async function flick(page: Page, hand: Hand, by: 1 | -1): Promise<void> {
  const { width, height } = page.viewportSize()!;
  const [from, to] = by > 0 ? [0.62, 0.3] : [0.42, 0.74];
  const y = height * 0.3;
  await hand.down(width * from, y);
  for (let i = 1; i <= 5; i += 1) await hand.move(width * (from + ((to - from) * i) / 5), y);
  await hand.up();
}

/**
 * How well these words can be read, 1 to 21: their colour against the one
 * that is really behind them. Letters cover less than half of a line, so
 * that is the colour there is most of.
 */
export async function readable(words: Locator): Promise<number> {
  // Not only onto the screen: on a phone the menu lies over the last bit of it.
  await words.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const ink = await words.evaluate((element) => {
    const canvas = document.createElement("canvas").getContext("2d")!;
    canvas.fillStyle = getComputedStyle(element).color;
    return canvas.fillStyle;
  });
  const { data } = await sharp(await words.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const seen = new Map<number, number>();
  for (let i = 0; i < data.length; i += 3) {
    const colour = ((data[i]! >> 2) << 12) | ((data[i + 1]! >> 2) << 6) | (data[i + 2]! >> 2);
    seen.set(colour, (seen.get(colour) ?? 0) + 1);
  }
  const [most] = [...seen].reduce((a, b) => (b[1] > a[1] ? b : a));
  const behind = [most >> 12, (most >> 6) & 63, most & 63].map((value) => (value * 4 + 2).toString(16).padStart(2, "0")).join("");
  return contrast(ink, `#${behind}`);
}

/**
 * Lines that are written over each other, and what is wider than the screen.
 * Letters are measured, not the air around them. The paper of a tag hangs at
 * an angle, where the boxes round its lines say nothing. What has scrolled
 * behind the white menu of a phone is hidden, not written over: that all of
 * it can come out again is another test's business (places.spec.ts).
 */
export const touching = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    interface Line {
      of: Element;
      text: string;
      left: number;
      right: number;
      top: number;
      bottom: number;
    }
    const lines: Line[] = [];
    const menu = document.querySelector("nav[aria-label=SameTag]");
    const shut = menu && getComputedStyle(menu).position === "fixed" ? menu.getBoundingClientRect().top : Infinity;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode as Text;
      const of = text.parentElement!;
      if (!text.data.trim() || of.closest(".sr, script, style, noscript, [aria-hidden=true], [role=img]")) continue;
      if (!of.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const size = parseFloat(getComputedStyle(of).fontSize);
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const { left, right, top, bottom, width } of range.getClientRects()) {
        const end = menu?.contains(of) ? Infinity : shut;
        if (width > 2 && top < end) lines.push({ of, text: text.data.trim().slice(0, 40), left, right, top: top + size * 0.17, bottom: Math.min(end, bottom - size * 0.02) });
      }
    }
    const found = new Set<string>();
    lines.forEach((a, i) => {
      for (const b of lines.slice(i + 1)) {
        if (a.of === b.of) continue;
        const [w, h] = [Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)];
        if (w > 1 && h > 1) found.add(`"${a.text}" lies on "${b.text}"`);
      }
    });
    const { scrollWidth, clientWidth } = document.documentElement;
    if (scrollWidth > clientWidth) found.add(`the page is ${scrollWidth - clientWidth} pixels wider than the screen`);
    return [...found];
  });

/** Words on the wall that a coat on the rail covers. Its shadow may fall on them, and the clock may tick. */
export async function covered(page: Page): Promise<string[]> {
  const lines = await page.evaluate(() => {
    const found: { text: string; left: number; top: number; right: number; bottom: number }[] = [];
    const walker = document.createTreeWalker(document.querySelector("section[data-words]")!, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode as Text;
      if (!text.data.trim() || text.parentElement!.closest("[data-clock]")) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const { left, top, right, bottom } of range.getClientRects()) if (right - left > 2 && top >= 0 && bottom <= innerHeight) found.push({ text: text.data.trim(), left, top, right, bottom });
    }
    return found;
  });
  const look = async () => sharp(await page.screenshot({ scale: "css" })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const withCoats = await look();
  const hidden = await page.addStyleTag({ content: "main canvas { visibility: hidden !important }" });
  const without = await look();
  await hidden.evaluate((style) => (style as Element).remove());
  // Mittens swing on their own. Only what is the same before and after is a coat.
  const again = await look();
  const { width } = withCoats.info;
  const apart = (one: Buffer, other: Buffer, at: number) => [0, 1, 2].some((channel) => Math.abs(one[at + channel]! - other[at + channel]!) > 60);
  expect(lines.length, "lines on the wall").toBeGreaterThan(3);
  return lines
    .filter(({ left, top, right, bottom }) => {
      let other = 0;
      for (let y = Math.floor(top); y < bottom; y += 1) {
        for (let x = Math.floor(left); x < Math.min(width, right); x += 1) {
          const at = (y * width + x) * 3;
          if (apart(withCoats.data, without.data, at) && apart(again.data, without.data, at)) other += 1;
        }
      }
      return other > 8;
    })
    .map(({ text }) => text);
}

/** Nobody has a picture in any of these coats yet, as in a closet on its first day. `places`: only in these it is so. */
export async function nobodyWearsThem(page: Page, places?: readonly number[]): Promise<void> {
  await page.route("**/api/practice/rail", async (route) => {
    const answer = await route.fetch();
    const closet = (await answer.json()) as { coats: { worn: unknown }[] };
    for (const [i, coat] of closet.coats.entries()) if (!places || places.includes(i + 1)) coat.worn = null;
    await route.fulfill({ response: answer, json: closet });
  });
}

/** "See it on me", a photo, "Use this one". Nothing has been sent yet. */
export async function picks(page: Page, photo: string | Picked = SOMEBODY): Promise<void> {
  await page.getByRole("button", { name: "See it on me" }).click();
  await page.locator("input[type=file]").setInputFiles(photo);
  await page.getByRole("button", { name: "Use this one" }).click();
}
/** What they agree to. */
export const statement = (page: Page) => page.getByRole("heading", { name: /^Clothsy, the AI service, keeps your photo/ });
/** The yes, and the wait until they are in the picture. */
export async function agrees(page: Page): Promise<void> {
  await page.getByRole("button", { name: "I am 18 or older and I agree" }).click();
  await expect(page.getByRole("img", { name: /\byou in / })).toBeVisible();
}

/** Something on the page has the keyboard, so nobody starts at its top again. */
export async function keepsThePlace(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName ?? "BODY"), { message: "what has the keyboard" }).not.toBe("BODY");
}

/** Slides until this coat is in front. */
export async function slideTo(page: Page, title: string): Promise<void> {
  const rail = slider(page);
  await rail.focus();
  await page.keyboard.press("Home");
  const last = Number(await rail.getAttribute("max"));
  for (let at = 0; at <= last; at += 1) {
    await expect(rail).toHaveValue(String(at));
    if ((await rail.getAttribute("aria-valuetext"))?.endsWith(title)) {
      await expect(inFront(page)).toHaveText(title);
      return;
    }
    await page.keyboard.press("ArrowRight");
  }
  throw new Error(`${title} is not on the rail.`);
}
