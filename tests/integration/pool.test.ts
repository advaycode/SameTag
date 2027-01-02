import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { createApi } from "@/lib/client/api";
import { UM_PER_CM } from "@/lib/measure/units";
import { MAX_HOOKS } from "@/lib/server/rate-limit";
import { CARDS, PRESS_HEADER, type Card, type ClosetResponse, type CounterDone, type FamilyDTO, type HookDTO, type PoolResponse, type SmallResponse, type TagDTO } from "@/lib/shared/contract";

import { ScriptedProvider, Visitor, cm, makeHarness, uuid } from "../helpers/harness";

/** The coat pool as people use it, through the app's own addresses. */

const um = (value: number) => value * UM_PER_CM;

async function closet(where = "closet") {
  const provider = new ScriptedProvider();
  const harness = makeHarness({ config: { mode: "live", apiKey: "k", volunteerCode: "rack-code" }, provider });
  const { ctx } = harness;
  const staff = new Visitor(ctx);
  await staff.post("/api/volunteer", { code: "rack-code" });
  const join = (visitor: Visitor, card: Card, [sleeve, width]: readonly [number, number], extra: Record<string, unknown> = {}) =>
    visitor.post(`/api/${where}/pool/join`, { key: null, card, sleeveReach: um(sleeve), flatWidth: um(width), has: true, show: true, ...extra });
  const joined = async (...args: Parameters<typeof join>): Promise<PoolResponse> => {
    const response = await join(...args);
    if (response.status !== 201) throw new Error(`join failed: ${response.status} ${await response.text()}`);
    return (await response.json()) as PoolResponse;
  };
  const hooks = (visitor: Visitor, body: Record<string, unknown>) => visitor.post(`/api/${where}/pool/hooks`, body);
  const acted = async (body: Record<string, unknown>, visitor = new Visitor(ctx)) => (await (await hooks(visitor, body)).json()) as PoolResponse;
  const look = (key: string) => acted({ act: "look", key });
  const handIn = async (title: string, lengths: ReturnType<typeof cm>, extra: Record<string, unknown> = {}) => {
    const response = await staff.form("/api/closet/counter/small", "coat", { title, color: "#f2b705", lengths, no: null, already: null, example: null, ...extra }, null);
    return { status: response.status, done: (await response.json()) as CounterDone };
  };
  return { ...harness, provider, staff, join, joined, hooks, acted, look, handIn };
}

describe("a kid in the coat pool", () => {
  it("is a picture and two lengths behind a private link, on no tag before a volunteer has read it", async () => {
    const t = await closet();
    await t.staff.hang("Camel wool overcoat");
    const parent = new Visitor(t.ctx);
    const { key, hooks } = await t.joined(parent, "star", [50, 38]);
    expect(hooks).toEqual([
      { id: expect.any(String), card: "star", code: expect.stringMatching(/^[A-Z]{3}-\d{3}$/), status: "asked", show: true, sleeveReach: um(50), flatWidth: um(38), has: true, wears: null, coat: null, from: null, until: null, pickup: null, old: null, back: [] } satisfies Record<keyof HookDTO, unknown>,
    ]);
    const ask = async () => (await parent.get<ClosetResponse>("/api/closet/rail")).coats[0]!.ask;
    expect(await ask()).toBeNull();
    const [waiting] = (await t.staff.counter()).waiting;
    expect(waiting).toMatchObject({ status: "asked", has: true, rests: false });
    await t.staff.act({ act: "hang-up", id: waiting!.id });
    expect(await ask()).toEqual({ from: 50, to: 56 });
    // The link opens on another phone as well.
    expect((await t.look(key)).hooks).toMatchObject([{ card: "star", status: "waiting" }]);
  });

  it("gives a coat on when another one fits, all the way down and over the counter", async () => {
    const t = await closet();
    const [one, two] = [new Visitor(t.ctx), new Visitor(t.ctx)];
    const moon = await t.joined(one, "moon", [62, 41]);
    const star = await t.joined(two, "star", [54, 37], { has: false });
    for (const { id } of (await t.staff.counter()).waiting) await t.staff.act({ act: "hang-up", id });

    const { done } = await t.handIn("Yellow puffer", cm(65.7, 45.7), { already: false });
    const [{ code }] = moon.hooks as [HookDTO];
    expect(done.said).toMatchObject({ kind: "handed-in", code, moves: 1 });
    expect((await t.look(moon.key)).hooks[0]).toMatchObject({ status: "ready", coat: { title: "Yellow puffer" }, until: expect.any(String) });

    const fits = await t.staff.collected(code);
    const nameless = { id: expect.any(String), title: "", color: expect.any(String), lengths: cm(null, null), hung: null };
    expect(fits.said).toEqual({ kind: "collected", how: "fits", old: nameless });
    expect(fits.state.out).toEqual([{ code, coat: nameless }]);
    expect((await t.look(moon.key)).hooks[0]).toMatchObject({ status: "fits", sleeveReach: null, flatWidth: null, wears: { title: "Yellow puffer" }, old: { title: "" } });

    const back = await t.staff.act({ act: "old-back", code, id: fits.state.out[0]!.coat.id });
    expect([back.state.out, back.state.basket]).toMatchObject([[], [{ title: "", lengths: cm(null, null) }]]);
    // It is on no rail and nobody has heard of it yet.
    expect([back.state.small, (await one.get<SmallResponse>("/api/closet/small")).coats, (await t.look(star.key)).hooks[0]!.status]).toEqual([[], [], "waiting"]);
    const old = back.state.basket[0]!.id;
    await expect(t.staff.act({ act: "wearable", id: old })).rejects.toThrow("ALREADY_DONE");
    const taped = await t.handIn("Gray parka", cm(56, 40.8), { old });
    expect(taped).toMatchObject({ status: 201, done: { said: { kind: "wearable", title: "Gray parka", code: star.hooks[0]!.code, moves: 1 }, state: { basket: [], counts: { smallIn: 1 } } } });
    expect((await t.handIn("Gray parka", cm(56, 40.8), { old })).status).toBe(404);

    const last = await t.staff.collected(star.hooks[0]!.code);
    // They had none, so nobody asks for one.
    expect(last.said).toEqual({ kind: "collected", how: "fits", old: null });
    expect(last.state.counts).toMatchObject({ smallIn: 1, smallOut: 2, waiting: 0 });
  });

  it("gives back a coat from here, and the counter knows it again", async () => {
    const t = await closet("practice");
    const visitor = new Visitor(t.ctx);
    // In their own practice closet nobody else has to read it.
    const { key, hooks } = await t.joined(visitor, "star", [56, 44], { has: false });
    expect(hooks[0]).toMatchObject({ status: "ready", coat: { title: expect.stringMatching(/\w/) } });
    const act = (body: Record<string, unknown>) => visitor.act(body, "practice");
    const { id, code, coat } = hooks[0]!;
    await visitor.collected(code, "fits", "practice");
    const bigger = { act: "measure", key, id, sleeveReach: um(62), flatWidth: um(45), has: true };
    expect((await t.acted(bigger, visitor)).hooks[0]).toMatchObject({ status: "waiting", wears: { title: coat!.title }, sleeveReach: um(62) });
    // EXA-101 waits for the same size, too, but that one is made up.
    const title = "Navy parka";
    const example = (await visitor.counter("practice")).examples.find((one) => one.title === title)!;
    const handed = await visitor.form("/api/practice/counter/small", "coat", { title, color: null, lengths: example.lengths, no: null, already: null, example: example.id }, null);
    expect(((await handed.json()) as CounterDone).said).toMatchObject({ kind: "handed-in", code });
    const { said } = await visitor.collected(code, "fits", "practice");
    expect(said).toEqual({ kind: "collected", how: "fits", old: coat });
    const back = await act({ act: "old-back", code, id: coat!.id });
    expect(back.state.basket).toMatchObject([{ title: coat!.title, lengths: coat!.lengths }]);
    expect((await act({ act: "wearable", id: coat!.id })).said).toMatchObject({ kind: "wearable", title: coat!.title });
  });

  it("is asked about the old coat once, and keeps it if they say so", async () => {
    const t = await closet();
    const { hooks, key } = await t.joined(new Visitor(t.ctx), "moon", [62, 41]);
    await t.staff.act({ act: "hang-up", id: (await t.staff.counter()).waiting[0]!.id });
    await t.handIn("Yellow puffer", cm(65.7, 45.7));
    const { old } = (await t.staff.collected(hooks[0]!.code)).said as { old: { id: string } };
    expect((await t.staff.act({ act: "old-stays", code: hooks[0]!.code })).state.out).toEqual([]);
    expect((await t.look(key)).hooks[0]!.old).toBeNull();
    await expect(t.staff.act({ act: "old-back", code: hooks[0]!.code, id: old.id })).rejects.toThrow("ALREADY_DONE");
  });

  it("tries one on at home, and says on the page how it went", async () => {
    const t = await closet();
    const family = await t.joined(new Visitor(t.ctx), "star", [50, 38], { has: false });
    const [{ id, code }] = family.hooks as [HookDTO];
    await t.staff.act({ act: "hang-up", id });
    await t.handIn("Blue fleece", cm(52, 40));
    const taken = await t.staff.collected(code, "tries");
    expect(taken.said).toEqual({ kind: "collected", how: "tries", old: null });
    // It is not here, so nobody can fetch it. If they bring it back, the counter knows it.
    expect([taken.state.waiting, taken.state.small, taken.state.out]).toMatchObject([[], [], [{ code, coat: { title: "Blue fleece" } }]]);
    const [hook] = (await t.look(family.key)).hooks as [HookDTO];
    expect(hook).toMatchObject({ status: "tries", coat: { title: "Blue fleece" }, from: null, until: new Date(t.clock.now + 14 * 24 * 60 * 60 * 1000).toISOString(), pickup: null, sleeveReach: um(50) });

    const no = await t.acted({ act: "not-this-one", key: family.key, id, coat: hook.coat!.id });
    expect(no.hooks[0]).toMatchObject({ status: "waiting", coat: null, back: [{ title: "Blue fleece" }] });
    const back = await t.staff.act({ act: "old-back", code, id: hook.coat!.id });
    expect(back.state).toMatchObject({ out: [], basket: [{ title: "Blue fleece" }], counts: { smallOut: 0 } });
    expect((await t.look(family.key)).hooks[0]!.back).toEqual([]);

    await t.handIn("Gray parka", cm(53, 41));
    await t.staff.collected(code, "tries");
    const gray = (await t.look(family.key)).hooks[0]!.coat!;
    // Another coat than the one on their page is no answer.
    expect(await t.acted({ act: "it-fits", key: family.key, id, coat: hook.coat!.id })).toMatchObject({ code: "ALREADY_DONE" });
    expect((await t.acted({ act: "it-fits", key: family.key, id, coat: gray.id })).hooks[0]).toMatchObject({ status: "fits", wears: { title: "Gray parka" }, sleeveReach: null, until: null });
    expect((await t.staff.counter()).counts).toMatchObject({ smallOut: 1 });
  });

  it("gets what a bigger one on the same link has outgrown, without the closet hearing who they are", async () => {
    const t = await closet();
    const parent = new Visitor(t.ctx);
    const { key, hooks } = await t.joined(parent, "boat", [60, 41], { has: false });
    const [boat] = hooks as [HookDTO];
    await t.staff.act({ act: "hang-up", id: boat.id });
    await t.handIn("Gray parka", cm(60, 42));
    await t.staff.collected(boat.code);
    await t.acted({ act: "measure", key, id: boat.id, sleeveReach: um(66), flatWidth: um(45), has: true });
    await t.handIn("Green duffle", cm(70, 50));
    const gone = await t.staff.collected(boat.code);
    expect(gone.said).toMatchObject({ how: "fits", old: { title: "Gray parka" } });
    // A smaller one joins, and the page says at once what it can have.
    const both = await t.joined(parent, "moon", [55, 38], { key, has: false });
    expect(both.hooks).toMatchObject([
      { card: "boat", status: "fits", old: null },
      { card: "moon", status: "tries", from: "boat", coat: { title: "Gray parka" }, pickup: null },
    ]);
    const counter = await t.staff.counter();
    expect([counter.waiting, counter.out]).toMatchObject([[], [{ code: boat.code, coat: { title: "Gray parka" } }]]);
    expect(JSON.stringify(counter)).not.toContain(both.hooks[1]!.code);
    const { id, coat } = both.hooks[1]!;
    expect((await t.acted({ act: "it-fits", key, id, coat: coat!.id })).hooks[1]).toMatchObject({ status: "fits", wears: { title: "Gray parka" }, from: null });
    expect(await t.staff.counter()).toMatchObject({ out: [], counts: { smallIn: 2, smallOut: 3 } });
  });

  it("can take another coat from the rail than the one that was kept, and the wait is over", async () => {
    const t = await closet();
    const { key, hooks } = await t.joined(new Visitor(t.ctx), "star", [50, 38]);
    const [{ id, code }] = hooks as [HookDTO];
    await t.staff.act({ act: "hang-up", id });
    await t.handIn("Blue fleece", cm(51, 39));
    await t.handIn("Gray parka", cm(54, 41));
    const gray = (await t.staff.counter()).small.find(({ title }) => title === "Gray parka")!;
    const { said, state } = await t.staff.act({ act: "small-home", id: gray.id, code });
    expect(said).toMatchObject({ kind: "collected", how: "fits", old: { title: "" } });
    expect(state).toMatchObject({ waiting: [], small: [{ title: "Blue fleece", keptFor: null }] });
    expect((await t.look(key)).hooks[0]).toMatchObject({ status: "fits", wears: { title: "Gray parka" } });
    await expect(t.staff.act({ act: "small-home", id: gray.id, code })).rejects.toThrow("ALREADY_DONE");
  });

  it("counts on the half of whoever brought the first coat, and nobody can read there who it was", async () => {
    const t = await closet();
    const coat = await t.staff.hang("Camel wool overcoat");
    const { hooks, key } = await t.joined(new Visitor(t.ctx), "moon", [62, 41]);
    await t.staff.act({ act: "hang-up", id: (await t.staff.counter()).waiting[0]!.id });
    const giver = new Visitor(t.ctx);
    const tag = (await (await giver.post(`/api/closet/coats/${coat}/take`, {})).json()) as TagDTO;
    await t.staff.act({ act: "hand-over", no: tag.no, kept: true });
    await t.handIn("Yellow puffer", cm(65.7, 45.7), { no: tag.no });
    expect(await giver.get<TagDTO>(`/api/closet/tags/${tag.key}`)).toMatchObject({ other: "small-coat", moved: 0 });
    await t.staff.collected(hooks[0]!.code);
    const half = await giver.get<TagDTO>(`/api/closet/tags/${tag.key}`);
    expect(half).toMatchObject({ other: "home", moved: 1 });
    for (const secret of [key, hooks[0]!.code, hooks[0]!.id, "moon"]) expect(JSON.stringify(half)).not.toContain(secret);
  });
});

describe("what the volunteers should look out for", () => {
  it("is the one coat that sets off the most, and they hear it in two lengths", async () => {
    const t = await closet();
    const { key, hooks } = await t.joined(new Visitor(t.ctx), "moon", [54, 37]);
    await t.joined(new Visitor(t.ctx), "star", [50, 36], { has: false });
    const read = async () => {
      for (const { id, status } of (await t.staff.counter()).waiting) if (status === "asked") await t.staff.act({ act: "hang-up", id });
    };
    await read();
    expect((await t.staff.counter()).best).toBeNull();
    // The star comes first, since it has none. The next one is for the moon.
    for (const title of ["Mint puffer", "Gray parka"]) await t.handIn(title, title === "Gray parka" ? cm(56, 41) : cm(51, 38));
    await t.staff.collected(hooks[0]!.code);
    await t.joined(new Visitor(t.ctx), "fish", [52, 36], { has: false });
    await read();
    expect(await t.acted({ act: "measure", key, id: hooks[0]!.id, sleeveReach: um(62), flatWidth: um(41), has: true })).toMatchObject({ hooks: [{ status: "waiting" }] });
    expect((await t.staff.counter()).best).toEqual({ sleeveReach: um(62), flatWidth: um(41), helps: 2 });
  });
});

describe("the link to some hooks", () => {
  it("holds all kids of one home, and nobody at the counter can tell that they belong together", async () => {
    const t = await closet();
    const parent = new Visitor(t.ctx);
    const { key } = await t.joined(parent, "star", [50, 38]);
    const both = await t.joined(parent, "kite", [60, 42], { key, has: false });
    expect(both.key).toBe(key);
    expect(both.hooks.map(({ card, has }) => [card, has])).toEqual([["star", true], ["kite", false]]);
    expect(new Set(both.hooks.map(({ code }) => code)).size).toBe(2);
    const counter = JSON.stringify(await t.staff.counter());
    expect(counter).toContain(both.hooks[1]!.code);
    for (const secret of [key, "kite", '"star"', "card"]) expect(counter).not.toContain(secret);
    const stranger = new Visitor(t.ctx);
    const everything = JSON.stringify([await stranger.get("/api/closet/rail"), await stranger.get("/api/closet/small")]);
    for (const secret of [key, ...both.hooks.flatMap(({ code, id }) => [code, id])]) expect(everything).not.toContain(secret);
  });

  it("changes only what hangs on it", async () => {
    const t = await closet();
    const mine = await t.joined(new Visitor(t.ctx), "star", [50, 38]);
    const theirs = await t.joined(new Visitor(t.ctx), "moon", [50, 38]);
    const stranger = new Visitor(t.ctx);
    for (const act of [{ act: "take-down" }, { act: "show" }, { act: "not-this-one", coat: "x" }, { act: "it-fits", coat: "x" }, { act: "measure", sleeveReach: um(60), flatWidth: um(42), has: true }]) {
      const response = await t.hooks(stranger, { ...act, key: mine.key, id: theirs.hooks[0]!.id });
      expect([response.status, await response.json()], act.act).toMatchObject([404, { code: "ALREADY_DONE" }]);
    }
    for (const key of ["k".repeat(24), mine.key.slice(0, -1) + (mine.key.endsWith("0") ? "1" : "0")]) expect(await (await t.hooks(stranger, { act: "look", key })).json()).toMatchObject({ code: "FAMILY_UNKNOWN" });
    expect((await t.look(theirs.key)).hooks).toEqual(theirs.hooks);
  });

  it("can be changed for a new one, and every hook can be taken down", async () => {
    const t = await closet();
    const parent = new Visitor(t.ctx);
    const { key, hooks } = await t.joined(parent, "star", [50, 38]);
    await t.joined(parent, "moon", [60, 42], { key });
    const next = await t.acted({ act: "new-link", key });
    expect(next.key).not.toBe(key);
    expect(next.hooks.map(({ card }) => card)).toEqual(["star", "moon"]);
    expect(await t.look(key)).toMatchObject({ code: "FAMILY_UNKNOWN" });
    const left = await t.acted({ act: "take-down", key: next.key, id: hooks[0]!.id });
    expect(left.hooks.map(({ card }) => card)).toEqual(["moon"]);
    expect(await t.acted({ act: "take-down", key: next.key, id: left.hooks[0]!.id })).toEqual({ key: next.key, hooks: [] });
    expect(t.ctx.closet.store.snapshot().hangers).toEqual([]);
  });

  it("says no to one coat from home, and to being on a tag", async () => {
    const t = await closet();
    const { key, hooks } = await t.joined(new Visitor(t.ctx), "star", [50, 38], { show: false });
    const [{ id }] = hooks as [HookDTO];
    await t.staff.act({ act: "hang-up", id });
    await t.handIn("Blue fleece", cm(52, 40));
    const [{ status, coat }] = (await t.look(key)).hooks as [HookDTO];
    expect(status).toBe("ready");
    // It hangs here, so nobody at home can know that it fits.
    expect(await t.acted({ act: "it-fits", key, id, coat: coat!.id })).toMatchObject({ code: "ALREADY_DONE" });
    expect((await t.acted({ act: "not-this-one", key, id, coat: coat!.id })).hooks[0]).toMatchObject({ status: "waiting", coat: null, back: [] });
    expect(await t.acted({ act: "not-this-one", key, id, coat: coat!.id })).toMatchObject({ code: "ALREADY_DONE" });
    expect((await new Visitor(t.ctx).get<SmallResponse>("/api/closet/small")).coats).toMatchObject([{ title: "Blue fleece" }]);
    expect((await t.acted({ act: "show", key, id })).hooks[0]!.show).toBe(true);
    expect((await t.acted({ act: "keep-private", key, id })).hooks[0]!.show).toBe(false);
  });
});

describe("what the pool takes", () => {
  it("is a picture from its own list, two lengths, and whether they have a coat", async () => {
    const t = await closet();
    const parent = new Visitor(t.ctx);
    for (const extra of [{ name: "Sam" }, { age: 3 }, { photo: "x" }, { phone: "555" }, { size: "4T" }, { card: "unicorn" }, { card: null }, { has: null }, { sleeveReach: 3 }, { key: "short" }]) {
      const response = await t.join(parent, "star", [50, 38], extra);
      expect([response.status, JSON.stringify(extra)]).toEqual([400, JSON.stringify(extra)]);
    }
    expect(t.ctx.closet.store.hangers()).toEqual([]);
  });

  it("is no picture twice on one link, and no more hooks than one visit may bring", async () => {
    const t = await closet();
    const parent = new Visitor(t.ctx);
    const { key } = await t.joined(parent, "star", [50, 38]);
    expect(await (await t.join(parent, "star", [50, 38], { key })).json()).toMatchObject({ code: "CARD_TAKEN" });
    expect(await (await t.join(parent, "moon", [50, 38], { key: "k".repeat(24) })).json()).toMatchObject({ code: "FAMILY_UNKNOWN" });
    for (const card of CARDS.slice(1, MAX_HOOKS)) await t.joined(parent, card, [50, 38], { key });
    const more = await t.join(parent, "star", [50, 38]);
    expect([more.status, await more.json()]).toMatchObject([409, { code: "HOOKS_ENOUGH" }]);
    // And nobody else can put a thirteenth on this link.
    expect(await (await t.join(new Visitor(t.ctx), "star", [50, 38], { key })).json()).toMatchObject({ code: "HOOKS_ENOUGH" });
  });

  it("is nothing from another site", async () => {
    const t = await closet();
    const { key } = await t.joined(new Visitor(t.ctx), "star", [50, 38]);
    for (const [address, body] of [["join", { key: null, card: "moon", sleeveReach: um(50), flatWidth: um(38), has: true, show: true }], ["hooks", { act: "new-link", key }]] as const) {
      const response = await new Visitor(t.ctx).raw(`/api/closet/pool/${address}`, { method: "POST", headers: { "content-type": "application/json", origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" }, body: JSON.stringify(body) });
      expect([address, response.status]).toEqual([address, 403]);
    }
    expect((await t.look(key)).hooks).toHaveLength(1);
  });

  it("is one hook for one press, however often its answer gets lost", async () => {
    const t = await closet();
    const visitor = new Visitor(t.ctx);
    let losing = false;
    const ids = new Set<string>();
    const api = createApi("closet", async (input, init) => {
      const press = new Headers(init?.headers).get(PRESS_HEADER);
      if (press) ids.add(press);
      const response = await visitor.fetch(input, init);
      if (!losing || !press) return response;
      losing = false;
      throw new TypeError("connection reset");
    });
    // The very first thing that anybody does here. Nobody knows this visit yet, and still it counts once.
    losing = true;
    const press = () => api.join({ key: null, card: "star", sleeveReach: um(50), flatWidth: um(38), has: true, show: true });
    await expect(press()).rejects.toMatchObject({ code: "NETWORK" });
    const { key, hooks } = await press();
    expect([ids.size, hooks.length, t.ctx.closet.store.hangers().length]).toEqual([1, 1, 1]);
    // The answer with the old link in it is forgotten with the link.
    const next = await api.hooks({ act: "new-link", key });
    const again = await visitor.fetch("/api/closet/pool/join", { method: "POST", headers: { [PRESS_HEADER]: [...ids][0] ?? uuid(1), "content-type": "application/json" }, body: JSON.stringify({ key: null, card: "star", sleeveReach: um(50), flatWidth: um(38), has: true, show: true }) });
    expect(JSON.stringify(await again.json())).not.toContain(key);
    expect((await t.look(next.key)).hooks).toHaveLength(1);

    // The new link is known to nobody but the answer that brings it. So the same press again brings it, too.
    losing = true;
    const change = () => api.hooks({ act: "new-link", key: next.key });
    await expect(change()).rejects.toMatchObject({ code: "NETWORK" });
    const last = await change();
    expect(last.key).not.toBe(next.key);
    expect((await t.look(last.key)).hooks).toHaveLength(1);
  });
});

describe("a size from the kids' page", () => {
  it("goes on to a hook under the same link, and the old page sends them there", async () => {
    const t = await closet();
    const parent = new Visitor(t.ctx);
    const { key, family } = (await (await parent.post("/api/closet/small/ask", { sleeveReach: um(59), flatWidth: um(40), show: true, coat: null })).json()) as { key: string; family: FamilyDTO };
    const family_ = async (body: Record<string, unknown>) => (await (await parent.post("/api/closet/small/family", { key, ...body })).json()) as FamilyDTO;
    expect(await family_({ act: "keep-hook", card: "star" })).toMatchObject({ code: "ALREADY_DONE" });
    await t.staff.act({ act: "hang-up", id: (await t.staff.counter()).waiting[0]!.id });
    await t.handIn("Yellow puffer", cm(62, 41));
    await t.staff.collected(family.code);
    expect(await family_({ act: "keep-hook" })).toMatchObject({ code: "ALREADY_DONE" });
    expect(await family_({ act: "keep-hook", card: "star" })).toMatchObject({ status: "filled", pool: true });
    expect(await family_({ act: "look" })).toMatchObject({ pool: true });
    // From now on it is changed on the other page only.
    expect(await family_({ act: "take-down" })).toMatchObject({ code: "ALREADY_DONE" });
    expect((await t.look(key)).hooks).toMatchObject([{ card: "star", status: "fits", wears: { title: "Yellow puffer" } }]);
  });
});

describe("a kid and a try-on", () => {
  it("never meet: no photo, no size and no coat of a kid is ever sent anywhere", async () => {
    const t = await closet();
    const { key, hooks } = await t.joined(new Visitor(t.ctx), "star", [50, 38]);
    await t.staff.act({ act: "hang-up", id: hooks[0]!.id });
    await t.handIn("Blue fleece", cm(52, 40));
    await t.staff.collected(hooks[0]!.code);
    await t.look(key);
    expect([t.provider.uploads, t.provider.creates, t.provider.fetched]).toEqual([[], [], []]);
    for (const file of ["src/lib/server/handlers/pool.ts", "src/lib/server/handlers/small.ts", "src/lib/closet/pool.ts", "src/lib/closet/assign.ts"]) {
      const imports = [...readFileSync(path.join(process.cwd(), file), "utf8").matchAll(/from "([^"]+)"/g)].map(([, from]) => from!);
      expect(imports.filter((from) => /provider|tryon|desk|image|pictures|uploads/.test(from)), file).toEqual([]);
    }
  });
});
