import * as node from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readConfig } from "@/lib/server/config";
import { PracticeClosets } from "@/lib/server/closet/closet";
import { MemoryPictures } from "@/lib/server/closet/disk";

import { Buffer as OwnBuffer, Bytes } from "../../site/closet/node/bytes";
import { createHash, createHmac, randomInt, timingSafeEqual } from "../../site/closet/node/crypto";
import { PageDisk } from "../../site/closet/shelf";
import { Clock } from "../helpers/harness";

/** The copy without a server runs the server's code in a browser. What Node does for that code, these files do there. */
describe("what stands in for Node in a browser", () => {
  const some = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 197 + length * 31) % 256);

  it("has the same SHA-256, however long the message is", () => {
    // 55, 56, 63 and 64 are where the end of a message needs a block of its own.
    for (const length of [0, 1, 3, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 1000, 70_001]) {
      const message = some(length);
      expect(createHash("sha256").update(message).digest("hex"), `${length} bytes`).toBe(node.createHash("sha256").update(message).digest("hex"));
    }
    expect(createHash("sha256").update("Größe 104, ein Mantel").digest("base64url")).toBe(node.createHash("sha256").update("Größe 104, ein Mantel").digest("base64url"));
    // A message in pieces is the same message.
    expect(createHash("sha256").update(some(70)).update("and more").digest("hex")).toBe(node.createHash("sha256").update(some(70)).update("and more").digest("hex"));
  });

  it("signs as Node does, with a short secret and with a long one", () => {
    for (const secret of ["", "short", "x".repeat(64), "y".repeat(65), "z".repeat(300)]) {
      expect(createHmac("sha256", secret).update("a visit").digest("base64url"), `${secret.length} letters`).toBe(node.createHmac("sha256", secret).update("a visit").digest("base64url"));
    }
  });

  it("writes bytes as Node writes them", () => {
    const bytes = some(300);
    const [own, theirs] = [new Bytes(bytes), Buffer.from(bytes)];
    for (const as of ["hex", "base64url", "latin1"] as const) expect(own.toString(as), as).toBe(theirs.toString(as));
    expect(own.toString("latin1", 10, 20)).toBe(theirs.toString("latin1", 10, 20));
    expect(new Bytes(new TextEncoder().encode("Zwölf Mäntel")).toString()).toBe("Zwölf Mäntel");
    expect(own.readUInt32BE(5)).toBe(theirs.readUInt32BE(5));
    expect(own.equals(bytes)).toBe(true);
    expect(own.equals(some(301))).toBe(false);
    // Looking at a part of a picture does not copy it.
    const part = OwnBuffer.from(bytes.buffer, 100, 10);
    bytes[100] = 7;
    expect([part.length, part[0]]).toEqual([10, 7]);
  });

  it("tells equal from different, and draws every number", () => {
    expect(timingSafeEqual(some(32), some(32))).toBe(true);
    expect(timingSafeEqual(some(32), some(33))).toBe(false);
    const drawn = new Set(Array.from({ length: 2000 }, () => randomInt(3, 10)));
    expect([...drawn].sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 8, 9]);
  });
});

describe("the closet that lies in a browser", () => {
  const clock = new Clock();
  let kept: Map<string, string>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: clock.now });
    kept = new Map();
    vi.stubGlobal("localStorage", { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: string) => void kept.set(name, value) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** One tab: a page of its own, over the same storage. */
  const tab = () => {
    const env = { config: readConfig({ NODE_ENV: "test", SAMETAG_SESSION_SECRET: "test-secret" }), now: Date.now, log: () => undefined, deskTimers: false };
    const closets = new PracticeClosets(env, undefined, { disk: new PageDisk(), pictures: new MemoryPictures(1_000_000) });
    return { closets, store: () => closets.for("the only visitor").store };
  };
  const numbers = (one: ReturnType<typeof tab>) => one.store().pieces("adult").map(({ no }) => no);

  it("is the same in two tabs, whoever changes it", () => {
    const [here, there] = [tab(), tab()];
    const all = numbers(here);
    expect(numbers(there)).toEqual(all);
    const [first, second] = here.store().pieces("adult");
    here.store().remove(first!.id);
    expect(numbers(there)).toEqual(all.slice(1));
    there.store().remove(second!.id);
    expect(numbers(here)).toEqual(all.slice(2));
    // A tab that is opened later finds it so.
    expect(numbers(tab())).toEqual(all.slice(2));
  });

  it("starts again in every tab, and the old one is written down nowhere", () => {
    const [here, there] = [tab(), tab()];
    const all = numbers(here);
    const old = here.store();
    old.remove(old.pieces("adult")[0]!.id);
    expect(numbers(there)).toEqual(all.slice(1));
    here.closets.startAgain("the only visitor");
    // Something was still at work on the closet that is over.
    old.remove(old.pieces("adult")[1]!.id);
    expect(numbers(here)).toEqual(all);
    expect(numbers(there)).toEqual(all);
  });

  it("is forgotten after a day, and when the copy comes with other coats", () => {
    const here = tab();
    const all = numbers(here);
    here.store().remove(here.store().pieces("adult")[0]!.id);
    vi.setSystemTime(Date.now() + 23 * 3_600_000);
    expect(numbers(tab())).toEqual(all.slice(1));
    vi.setSystemTime(Date.now() + 3_600_000 + 1);
    expect(numbers(tab())).toEqual(all);

    here.store().remove(here.store().pieces("adult")[1]!.id);
    kept.set("sametag:practice", kept.get("sametag:practice")!.replace(/"coats":"\w+"/, '"coats":"older"'));
    expect(numbers(tab())).toEqual(all);
  });

  it("is still a closet where a browser keeps nothing", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("not allowed"); }, setItem: () => { throw new Error("not allowed"); } });
    const here = tab();
    const all = numbers(here);
    here.store().remove(here.store().pieces("adult")[0]!.id);
    expect(numbers(here)).toEqual(all.slice(1));
  });
});
