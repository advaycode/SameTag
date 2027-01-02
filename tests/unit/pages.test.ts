import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { halvesLine } from "@/components/counter/door";
import { toldThere, toRewrite, write, type Paper } from "@/components/counter/useCounter";
import { HalfPage, headOf } from "@/components/half/HalfPage";
import { inOrder } from "@/components/small/useSmall";
import { CoatPicture } from "@/components/ui/Coat";
import { createApi } from "@/lib/client/api";
import { UM_PER_CM } from "@/lib/measure/units";
import type { AskDTO, CounterResponse, SmallCoatDTO, StaffCoatDTO, TagDTO } from "@/lib/shared/contract";

const tag = (over: Partial<TagDTO>): TagDTO => ({
  key: "k",
  no: "27",
  title: "Camel overcoat",
  color: "#b28e6a",
  hung: null,
  printed: { from: 62, to: 68 },
  ask: { from: 62, to: 68 },
  status: "taken",
  until: null,
  pickup: null,
  other: "closet",
  moved: 0,
  ...over,
});

describe("what a grown-up's half of the tag says", () => {
  it("has news only about the other half", () => {
    expect(headOf(tag({ other: "home" }))).toBe("The other half went home. It fit.");
    expect(headOf(tag({ other: "small-coat" }))).toBe("The other half hangs on a small coat now.");
    expect(headOf(tag({}))).toBe("The other half is still at the closet.");
  });

  it("does not leave somebody waiting for a coat nobody asked for", () => {
    expect(headOf(tag({ ask: null }))).toBe("It is yours. Wear it.");
  });

  it("says how long a coat is kept, and that an unknown link keeps nothing", () => {
    expect(headOf(tag({ status: "aside", until: "2026-12-26T17:39:00Z" }))).toMatch(/^Kept for you until \w{3}, \w{3}\u00a0\d+, .+\.$/);
    expect(headOf(null)).toBe("Nothing is being kept under this link.");
  });

  it("says in the practice closet that it is practice, whatever became of the tag, and never in the real one", () => {
    const read = (where: "practice" | "closet", data: TagDTO | null) => renderToStaticMarkup(createElement(HalfPage, { where, wall: "#dfe3e5", tagKey: "k", data })).replace(/<[^>]+>/g, "");
    for (const data of [tag({ status: "aside" }), tag({}), tag({ other: "small-coat" }), tag({ other: "home" }), tag({ ask: null }), null]) {
      expect(read("practice", data)).toContain("Practice: nothing here is real.");
      expect(read("closet", data)).not.toContain("Practice");
    }
    // While there is something left to do, it says who does it.
    expect(read("practice", tag({}))).toContain("Next, be the volunteer.");
    expect(read("practice", tag({ other: "home" }))).not.toContain("Next, be the volunteer.");
    expect(read("practice", null)).toContain("Each browser has a practice closet of its own");
  });

  it("always has a way back to the coats of its own closet", () => {
    for (const [where, href] of [["closet", "/"], ["practice", "/practice"]] as const) {
      for (const data of [tag({ status: "aside" }), tag({}), tag({ other: "small-coat" }), tag({ other: "home" }), null]) {
        const page = renderToStaticMarkup(createElement(HalfPage, { where, wall: "#dfe3e5", tagKey: "k", data }));
        expect(page).toMatch(new RegExp(`<a[^>]* href="${href}"[^>]*>Back to the coats</a>`));
      }
    }
  });

  it("says what to say when it is picked up for as long as the coat is kept, whatever became of the other half", () => {
    const read = (data: TagDTO) => renderToStaticMarkup(createElement(HalfPage, { where: "closet", wall: "#dfe3e5", tagKey: "k", data })).replace(/<[^>]+>/g, "");
    const until = "2026-12-26T17:39:00Z";
    for (const other of ["small-coat", "home"] as const) {
      const text = read(tag({ status: "aside", until, other }));
      expect(text).toContain("When you pick it up, say 27.");
      // There are two coats on this page now, so the button says which one.
      expect(text).toContain("Let the big coat go");
      // The hour is the reader's own, and the server does not know it.
      expect(text).not.toMatch(/kept (for you )?until/i);
    }
    const text = read(tag({ status: "aside", until }));
    expect(text).toContain("When you pick it up, say 27.");
    expect(text).toContain("Change my mind");
    expect(read(tag({ other: "home" }))).not.toContain("pick it up");
  });

  it("says where and when to come in the closet's own words, and in the practice closet that a real one would", () => {
    const read = (where: "practice" | "closet", over: Partial<TagDTO>) => renderToStaticMarkup(createElement(HalfPage, { where, wall: "#dfe3e5", tagKey: "k", data: tag(over) })).replace(/<[^>]+>/g, "");
    const pickup = "12 Main Street, side door. Saturdays, 10 am to 2 pm.";
    expect(read("closet", { status: "aside", pickup })).toContain(`Where and when: ${pickup}`);
    // A closet that has not said it promises nothing, and once the coat is at home there is nothing to come for.
    expect(read("closet", { status: "aside" })).not.toMatch(/where and when|address/i);
    expect(read("closet", { status: "taken", pickup })).not.toContain(pickup);
    expect(read("practice", { status: "aside" })).toContain("Demo: a real closet shows its address and hours here.");
    expect(read("practice", { status: "taken" })).not.toContain("address and hours");
  });

  it("says where to lay the tape for as long as a small coat is asked for", () => {
    const read = (over: Partial<TagDTO>) => renderToStaticMarkup(createElement(HalfPage, { where: "closet", wall: "#dfe3e5", tagKey: "k", data: tag(over) })).replace(/<[^>]+>/g, "");
    const how = "Measure from the middle of the back of the neck, over the shoulder, to the end of the sleeve.";
    expect(read({ status: "aside" })).toContain(how);
    expect(read({})).toContain(how);
    for (const over of [{ ask: null }, { status: "aside", ask: null }, { other: "small-coat" }, { other: "home" }] as const) expect(read(over)).not.toContain("Measure");
  });

  it("has its link to copy for as long as there is something to come back for", () => {
    const read = (over: Partial<TagDTO>, where: "practice" | "closet" = "closet") => renderToStaticMarkup(createElement(HalfPage, { where, wall: "#dfe3e5", tagKey: "k", data: tag(over) })).replace(/<[^>]+>/g, "");
    for (const over of [{ status: "aside" }, { status: "aside", ask: null }, {}, { other: "small-coat" }, { other: "home", moved: 1 }] as const) {
      expect(read(over)).toContain("Copy this page’s link");
      // "Your tag" on the rail leads back here as well, but only until the visit ends or the coat has left.
      expect(read(over)).toContain("Save this page. Its link is the only sure way back.");
      // A practice closet lives in one browser. On another phone its link would open nothing.
      expect(read(over, "practice")).toContain("In this demo its link opens only in this browser.");
    }
    expect(read({ ask: null })).not.toContain("Copy this page’s link");
  });
});

describe("the children's rail", () => {
  const small = (id: string, sleeve: number | null, width: number | null): SmallCoatDTO => ({
    id,
    title: id,
    color: "#ffffff",
    lengths: { sleeveReach: sleeve === null ? null : sleeve * UM_PER_CM, flatWidth: width === null ? null : width * UM_PER_CM, backLength: null },
    hung: null,
  });
  const coats = [small("untaped", null, 44), small("loose", 65, 48), small("short", 54, 39), small("close", 61, 43)];

  it("hangs as it is until two numbers are typed", () => {
    expect(inOrder(coats, null).map(({ coat, reach }) => [coat.id, reach])).toEqual([["untaped", null], ["loose", null], ["short", null], ["close", null]]);
  });

  it("then puts what fits in front, closest first, and hides nothing", () => {
    const hanging = inOrder(coats, { sleeveReach: 60 * UM_PER_CM, flatWidth: 42 * UM_PER_CM });
    expect(hanging.map(({ coat, reach }) => [coat.id, reach?.answer])).toEqual([["close", "reaches"], ["loose", "reaches"], ["untaped", "unknown"], ["short", "short"]]);
  });

  it("puts what is only a little too small next, the least first", () => {
    const more = [...coats, small("two", 59, 40), small("one", 59, 43)];
    const hanging = inOrder(more, { sleeveReach: 60 * UM_PER_CM, flatWidth: 42 * UM_PER_CM });
    expect(hanging.map(({ coat }) => coat.id)).toEqual(["close", "loose", "one", "two", "untaped", "short"]);
  });
});

describe("a coat that nobody took a photo of", () => {
  it("is a coat in its own colour, and is named once", () => {
    const shown = (title: string) => renderToStaticMarkup(createElement(CoatPicture, { hung: null, title, color: "#8d9296" }));
    expect(shown("The real olive parka")).toMatch(/^<svg [^>]*role="img" aria-label="The real olive parka, no picture"><path d="M0 0C[^"]+Z" fill="#8d9296"><\/path><\/svg>$/);
    // Its name stands beside it.
    expect(shown("")).toMatch(/^<svg [^>]*aria-hidden="true"><path /);
    expect(shown("")).not.toContain("no picture");
  });
});

describe("which paper tags have to be written again", () => {
  const coat = (id: string, ask: AskDTO | null, state: StaffCoatDTO["state"] = "rail") => ({ id, no: id, ask, state }) as StaffCoatDTO;
  const counter = (...coats: StaffCoatDTO[]) => ({ coats }) as CounterResponse;
  const nos = (coats: readonly StaffCoatDTO[]) => coats.map((each) => each.no);
  const [ten, twelve] = [{ from: 59, to: 65 }, { from: 66, to: 72 }];
  /** The paper of these coats, as it was written when they were hung. */
  const hung = (...coats: StaffCoatDTO[]): Paper => {
    const paper: Paper = new Map();
    expect(toRewrite(paper, counter(...coats))).toEqual([]);
    return paper;
  };

  it("are those whose words are others now", () => {
    const paper = hung(coat("1", ten), coat("2", ten), coat("3", null), coat("4", twelve), coat("5", ten));
    const after = counter(coat("1", null), coat("2", twelve), coat("3", null), coat("4", twelve), coat("5", null, "aside"), coat("6", twelve));
    // 3 and 4 say the same as before, 6 was hung just now. Whoever kept 5 reads the new words on their phone, and takes this paper home.
    expect(nos(toRewrite(paper, after))).toEqual(["1", "2", "5"]);
    // Nobody wanted 5 after all. It hangs there again, still with the old words on it.
    expect(nos(toRewrite(paper, counter(coat("5", null))))).toEqual(["5"]);
  });

  it("are not those that were kept with the words that are on them", () => {
    const paper = hung(coat("1", ten), coat("2", ten));
    // The size is filled meanwhile. What was promised to them stays as it is.
    expect(nos(toRewrite(paper, counter(coat("1", ten, "aside"), coat("2", null))))).toEqual(["2"]);
  });

  it("stay on the list whatever happens next, until they are written, or right again by themselves", () => {
    const paper = hung(coat("1", ten), coat("2", ten));
    expect(nos(toRewrite(paper, counter(coat("1", null), coat("2", ten))))).toEqual(["1"]);
    // The next thing may be done here, on another device, or by a family on a phone.
    const now = counter(coat("1", null), coat("2", twelve));
    expect(nos(toRewrite(paper, now))).toEqual(["1", "2"]);
    write(paper, now.coats.slice(0, 1));
    expect(nos(toRewrite(paper, now))).toEqual(["2"]);
    expect(toRewrite(paper, counter(coat("1", null), coat("2", ten)))).toEqual([]);
  });

  it("are not named twice when a new size was written down: that screen lists its own", () => {
    const paper = hung(coat("1", null), coat("2", ten));
    const state = { coats: [coat("1", ten), coat("2", null)], waiting: [{ code: "ABC-123", tags: ["1"] }] } as CounterResponse;
    write(paper, toldThere({ state, said: { kind: "missing", code: "ABC-123", key: "k" } }));
    // It did not say anything about 2.
    expect(nos(toRewrite(paper, state))).toEqual(["2"]);
    expect(toldThere({ state, said: { kind: "ok" } })).toEqual([]);
  });
});

describe("which half a small coat is for", () => {
  const counter = (openHalves: string[], ...kept: string[]) => ({ openHalves, coats: kept.map((no) => ({ no })) }) as CounterResponse;

  it("is the oldest one if nobody knows, but only once its coat has gone home", () => {
    const oldest = "If they left their half at home, leave this empty and it gets number 24.";
    expect(halvesLine(counter(["24", "26"]))).toBe(`Waiting for a small coat: 24 and 26. ${oldest}`);
    expect(halvesLine(counter(["27"], "27", "28"))).toBe("27 is still being kept. If this coat is for it, type that number.");
    expect(halvesLine(counter(["24", "27", "28"], "27", "28"))).toBe(`Waiting for a small coat: 24. ${oldest} 27 and 28 are still being kept. If this coat is for one of them, type its number.`);
    expect(halvesLine(counter([], "27"))).toBe("Not needed. No tag is waiting for its other half.");
  });

  it("is the one they say, once it is typed", () => {
    expect(halvesLine(counter(["24", "27"], "27"), "27")).toBe("Number 27 is waiting for a small coat.");
    expect(halvesLine(counter(["27"], "27"), "2")).toBe("27 is still being kept. If this coat is for it, type that number.");
    expect(halvesLine(counter(["24"]), "99")).toBe("No tag 99 is waiting for one. Waiting for a small coat: 24. If they left their half at home, leave this empty and it gets number 24.");
  });
});

describe("becoming one visitor", () => {
  it("lets the first request finish before any other leaves, so there is one cookie", async () => {
    const order: string[] = [];
    let answer: (() => void) | null = null;
    const fetchImpl = vi.fn(async (path: string | URL | Request) => {
      order.push(`ask ${String(path)}`);
      if (order.length === 1) await new Promise<void>((resolve) => (answer = resolve));
      return Response.json({});
    });
    const api = createApi("practice", fetchImpl as unknown as typeof fetch);
    const all = Promise.all([api.rail(), api.take("coat"), api.small()]);
    await vi.waitFor(() => expect(answer).not.toBeNull());
    await Promise.resolve();
    expect(order).toEqual(["ask /api/practice/rail"]);
    answer!();
    await all;
    expect(order).toHaveLength(3);
  });

  it("does not hold everything up when the first one never arrives", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("offline");
      return Response.json({});
    };
    const api = createApi("practice", fetchImpl as unknown as typeof fetch);
    await expect(api.rail()).rejects.toMatchObject({ code: "NETWORK" });
    await expect(api.rail()).resolves.toEqual({});
  });
});
