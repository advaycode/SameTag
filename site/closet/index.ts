/**
 * The whole practice closet, in the page itself. It is the code that runs on
 * the server, with this file at the door instead of a network: a page asks as
 * it always does, and the answer comes from the same tab. Nothing is sent
 * anywhere, and there is nothing here that could reach Clothsy.
 *
 * scripts/build-site.ts packs it into one script.
 */
import type { Closet } from "@/lib/server/closet/closet";
import { createAppContext, type AppContext } from "@/lib/server/context";
import { handle } from "@/lib/server/routes";
import { newHandle } from "@/lib/server/session-store";

import { CONFIG } from "./config";
import { onNews, PageDisk, PagePictures } from "./shelf";

/** Every tab of theirs is the same visitor. Whose coat is whose hangs on this. */
function visitor(): string {
  const name = "sametag:visitor";
  try {
    const known = localStorage.getItem(name);
    if (known) return known;
    const id = newHandle(32);
    localStorage.setItem(name, id);
    return id;
  } catch {
    return newHandle(32);
  }
}

interface Open {
  ctx: AppContext;
  pictures: PagePictures;
  id: string;
}

/** Only one page at a time dresses the rail. Whoever holds this is at it, and lets go when it is closed. */
const AT_WORK = "sametag:dressing";
const inTurn = (work: () => Promise<void>): void => void (navigator.locks ? navigator.locks.request(AT_WORK, work) : work());

/** A page was closed in the middle of it. What was being made for it is gone, so it is asked for again. */
async function goOn({ run, store }: Closet): Promise<void> {
  const last = store.run;
  if (!last || last.finishedAt !== null || run.busy) return;
  last.begun = {};
  for (const item of last.items) if (item.state === "open") Object.assign(item, { providerId: null, startedAt: null });
  run.resume();
  await run.settled();
}

let opened: Open | null = null;
function open(): Open {
  if (opened) return opened;
  const disk = new PageDisk();
  const pictures = new PagePictures();
  if (disk.load() === null) pictures.empty();
  const ctx = createAppContext({ config: CONFIG, provider: null, shelf: { disk, pictures }, log: () => undefined });
  const id = visitor();
  // Every page looks again when somebody comes back to it. With two tabs side by side nobody has left, so this says it for them.
  onNews(() => document.dispatchEvent(new Event("visibilitychange")));
  inTurn(() => goOn(ctx.practice.for(id)));
  return (opened = { ctx, pictures, id });
}

const TAKEN = /^\/api\/practice\/pictures\/([0-9a-f]{64})$/;

/** The folder this script lies in. The closet knows its pictures from the root. */
const HERE = new URL(".", import.meta.url).pathname.replace(/\/$/, "");

/** An answer names pictures as the server would serve them. In this page they have other addresses. */
async function outside(text: string, pictures: PagePictures): Promise<string> {
  const named = /"(url|resultUrl)":"(\/[^"]+)"/g;
  await pictures.bring([...text.matchAll(named)].flatMap(([, , url]) => TAKEN.exec(url!)?.[1] ?? []));
  return text.replace(named, (whole, name: string, url: string) => {
    const sha = TAKEN.exec(url)?.[1];
    const there = sha ? pictures.url(sha) : HERE + url;
    return there ? `"${name}":${JSON.stringify(there)}` : whole;
  });
}

/** The other way round: which picture somebody has judged. */
function inside(text: string, pictures: PagePictures, shas: Iterable<string>): string {
  return text.replace(/"picture":"([^"]+)"/, (whole, url: string) => {
    if (HERE !== "" && url.startsWith(`${HERE}/`)) return `"picture":"${url.slice(HERE.length)}"`;
    for (const sha of shas) if (pictures.url(sha) === url) return `"picture":"/api/practice/pictures/${sha}"`;
    return whole;
  });
}

const dressing = new Set<Closet["run"]>();

async function answer(path: string, init: RequestInit): Promise<Response> {
  const { ctx, pictures, id } = open();
  // It may have ended while the page lay open. In here it is still the same person.
  if (!ctx.sessions.get(id)) ctx.sessions.create(id);
  const { store } = ctx.practice.for(id);
  const taken = new Set([...store.everything()].flatMap(({ photo, cut, worn }) => [photo, cut, worn?.picture].flatMap((one) => (one && one.file === null ? [one.sha] : []))));
  await pictures.bring(taken);

  const said = typeof init.body === "string" ? inside(init.body, pictures, taken) : init.body;
  // A Response turns a form into bytes in every browser. A Request keeps them to itself in some.
  const body = new Response(said ?? null);
  const headers = new Headers(init.headers);
  const type = body.headers.get("content-type");
  if (type && !headers.has("content-type")) headers.set("content-type", type);
  headers.set("cookie", `sametag_sid=${id}`);
  const request = { url: `http://closet.invalid${path}`, method: init.method ?? "GET", headers, body: body.body };

  const response = await handle(ctx, request as unknown as Request);
  await pictures.written();
  const { run } = ctx.practice.for(id);
  if (run.busy && !dressing.has(run)) {
    dressing.add(run);
    inTurn(() => run.settled().finally(() => dressing.delete(run)));
  }
  return new Response(await outside(await response.text(), pictures), { status: response.status, headers: response.headers });
}

export const ask: typeof fetch = (input, init = {}) => {
  const { signal } = init;
  const work = answer(String(input), init);
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const leave = () => reject(new DOMException("Not wanted any more.", "AbortError"));
    if (signal.aborted) return leave();
    signal.addEventListener("abort", leave, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener("abort", leave));
  });
};
