import { readFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { UM_PER_CM } from "@/lib/measure/units";
import { shaOf } from "@/lib/server/closet/disk";
import { ProviderError } from "@/lib/server/providers/types";
import { LIMITS, MAX_ASKS, MINUTE } from "@/lib/server/rate-limit";
import { handle } from "@/lib/server/routes";
import { MAX_SESSIONS } from "@/lib/server/session-store";
import { toUiError } from "@/lib/shared/errors";
import { TERMS_DATE, type AskedResponse, type ClosetResponse, type CounterDone, type FamilyDTO, type SmallResponse, type TagDTO, type TryOnResponse } from "@/lib/shared/contract";

import { ScriptedProvider, Visitor, cm, fixture, labelled, makeHarness, sessionOf } from "../helpers/harness";

/** The coat swap as people live it, through the app's own addresses. */

const um = (value: number) => value * UM_PER_CM;

async function said(response: Response): Promise<CounterDone["said"]> {
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return ((await response.json()) as CounterDone).said;
}

/** A real closet with a volunteer behind the counter and a live, scripted engine. */
async function closet() {
  const provider = new ScriptedProvider();
  const harness = makeHarness({ config: { mode: "live", apiKey: "k", volunteerCode: "rack-code" }, provider });
  const staff = new Visitor(harness.ctx);
  await staff.post("/api/volunteer", { code: "rack-code" });
  const bring = async (sleeve: number, width: number, extra: { no?: string | null; already?: boolean | null; picture?: Uint8Array | null } = {}) => {
    const meta = { title: "Yellow puffer", color: "#f2b705", lengths: cm(sleeve, width), no: extra.no ?? null, already: extra.already ?? null, example: null };
    return said(await staff.form("/api/closet/counter/small", "coat", meta, extra.picture ?? null));
  };
  const ask = async (visitor: Visitor, sleeve: number, width: number, extra: { show?: boolean; coat?: string | null } = {}) => {
    const response = await visitor.post("/api/closet/small/ask", { sleeveReach: um(sleeve), flatWidth: um(width), show: extra.show ?? true, coat: extra.coat ?? null });
    if (response.status !== 201) throw new Error(`ask failed: ${response.status} ${await response.text()}`);
    return (await response.json()) as AskedResponse;
  };
  const family = async (key: string, act = "look") => (await (await new Visitor(harness.ctx).post("/api/closet/small/family", { key, act })).json()) as FamilyDTO;
  /** Let the rail be dressed, by turning the desk and the clock by hand. */
  const dressed = async () => {
    const { run, desk } = harness.ctx.closet;
    for (let turn = 0; run.busy && turn < 2000; turn += 1) {
      await desk.tick();
      await new Promise((resolve) => setTimeout(resolve, run.view()?.items.some((item) => item.state === "saving") ? 2 : 0));
      harness.clock.advance(500);
    }
  };
  return { ...harness, provider, staff, bring, ask, family, dressed };
}

describe("a coat swap in the practice closet, the way a judge tries it", () => {
  it("goes all the way round with nothing typed and nothing sent", async () => {
    const { ctx } = makeHarness();
    const judge = new Visitor(ctx);
    const rail = await judge.get<ClosetResponse>("/api/practice/rail");
    const at = rail.coats.findIndex((coat) => coat.no === "27");
    const first = rail.coats[at]!;
    expect(first).toMatchObject({ no: "27", state: "rail" });
    expect(first.worn).toMatchObject({ ai: false, checked: true });
    expect(first.ask).toEqual({ from: 62, to: 68 });

    const tag = (await (await judge.post(`/api/practice/coats/${first.id}/take`, {})).json()) as TagDTO;
    expect(tag).toMatchObject({ no: "27", status: "aside", other: "closet", ask: first.ask });
    expect((await judge.get<ClosetResponse>("/api/practice/rail")).coats[at]).toMatchObject({ id: first.id, state: "mine" });

    const counter = await judge.counter("practice");
    expect(counter).toMatchObject({ practice: true, staff: { available: true, locked: false }, openHalves: ["27"] });
    const example = counter.examples.find((one) => one.audience === "child")!;
    const handed = await said(await judge.form("/api/practice/counter/small", "coat", { title: example.title, color: null, lengths: example.lengths, no: "27", already: false, example: example.id }, null));
    expect(handed).toMatchObject({ kind: "handed-in", no: "27", code: "EXA-101" });

    const { id } = handed as { id: string };
    // However it is typed, and only with the very coat that is kept under it.
    expect((await judge.post("/api/practice/counter/act", { act: "collected", code: "exa 101", id: first.id, how: "fits" })).status).toBe(404);
    expect((await judge.act({ act: "collected", code: "exa 101", id, how: "fits" }, "practice")).said).toEqual({ kind: "collected", how: "fits", old: null });
    const after = await judge.act({ act: "hand-over", no: "27", kept: true }, "practice");
    expect(after.state.counts).toMatchObject({ smallIn: 1, smallOut: 1, coatsOut: 1, waiting: 2 });
    expect(await judge.get<TagDTO>(`/api/practice/tags/${tag.key}`)).toMatchObject({ status: "taken", other: "home", ask: null });
  });

  it("is private to each visitor", async () => {
    const { ctx } = makeHarness();
    const [one, two] = [new Visitor(ctx), new Visitor(ctx)];
    const id = (await one.get<ClosetResponse>("/api/practice/rail")).coats[0]!.id;
    const tag = (await (await one.post(`/api/practice/coats/${id}/take`, {})).json()) as TagDTO;
    expect((await two.get<ClosetResponse>("/api/practice/rail")).coats[0]!.state).toBe("rail");
    expect((await two.fetch(`/api/practice/tags/${tag.key}`)).status).toBe(404);
    // And it never reaches the real closet.
    expect((await one.get<ClosetResponse>("/api/closet/rail")).coats).toEqual([]);
  });

  it("keeps the coats that are kept for a visitor who removes their photo", async () => {
    const { ctx } = makeHarness();
    const visitor = new Visitor(ctx);
    const id = (await visitor.get<ClosetResponse>("/api/practice/rail")).coats[0]!.id;
    await visitor.post(`/api/practice/coats/${id}/take`, {});
    await visitor.post("/api/closet/clear", {});
    expect((await visitor.get<ClosetResponse>("/api/practice/rail")).coats[0]!.state).toBe("mine");
  });

  it("will not take a real photo of a volunteer, or an example in the real closet", async () => {
    const { ctx } = makeHarness();
    const visitor = new Visitor(ctx);
    const refused = await visitor.form("/api/practice/counter/model", "release", { release: true, terms: TERMS_DATE, until: "2027-06-30" }, fixture("figure.jpg"));
    expect(refused.status).toBe(403);
    const smuggled = await visitor.form("/api/closet/counter/coats", "coat", { title: "Rust puffer", no: null, lengths: cm(84, 60), asks: true, example: "rust-puffer" }, null);
    expect(smuggled.status).toBe(400);
  });
});

describe("a practice closet", () => {
  const person = fixture("figure.jpg");

  it("starts again as it was, and a real one never does", async () => {
    const { ctx } = makeHarness({ config: { volunteerCode: null } });
    const judge = new Visitor(ctx);
    const before = await judge.get<ClosetResponse>("/api/practice/rail");
    await judge.act({ act: "hand-over", no: "27", kept: false }, "practice");
    expect((await judge.get<ClosetResponse>("/api/practice/rail")).coats).toHaveLength(before.coats.length - 1);
    const { state, said: answer } = await judge.act({ act: "start-again" }, "practice");
    expect(answer).toEqual({ kind: "started-again" });
    expect(state.coats).toHaveLength(before.coats.length);
    const again = await judge.get<ClosetResponse>("/api/practice/rail");
    expect(again.coats.map((coat) => [coat.no, coat.title, coat.state, coat.ask])).toEqual(before.coats.map((coat) => [coat.no, coat.title, coat.state, coat.ask]));
    expect(again.counts).toEqual(before.counts);

    const coat = await judge.hang("Camel wool overcoat");
    const refused = await judge.post("/api/closet/counter/act", { act: "start-again" });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: "PRACTICE_ONLY" });
    expect((await judge.get<ClosetResponse>("/api/closet/rail")).coats).toMatchObject([{ id: coat }]);
  });

  it("puts somebody else in the visitor's place than the volunteer, and a real closet has no stand-in", async () => {
    const { ctx, clock } = makeHarness();
    const visitor = new Visitor(ctx);
    const rail = await visitor.get<ClosetResponse>("/api/practice/rail");
    expect(rail.standIn!.url).toBe("/closet/you/bare.jpg");
    expect(rail.bare!.url).toBe("/closet/worn/bare.jpg");
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).standIn).toBeNull();

    const coat = rail.coats[0]!;
    const { job } = (await (await visitor.see(await visitor.uploadOk(person, "practice"), coat.id, 1, "practice")).json()) as TryOnResponse;
    const { run, desk } = ctx.practice.known(sessionOf(visitor))!;
    // On a busy computer it has not started yet.
    await desk.get(job)!.started;
    clock.advance(8000);
    const { resultUrl, kind } = await visitor.get<TryOnResponse>(`/api/practice/tryons/${job}`);
    expect(kind).toBe("simulation");
    expect(resultUrl).toBe(coat.worn!.picture.url.replace("/worn/", "/you/"));

    // The rail is dressed on the volunteer, as in a real closet.
    await visitor.act({ act: "dress", ids: [coat.id] }, "practice");
    for (let turn = 0; run.busy && turn < 200; turn += 1) {
      await desk.tick();
      await new Promise((resolve) => setTimeout(resolve, 1));
      clock.advance(500);
    }
    const dressed = (await visitor.counter("practice")).coats.find((each) => each.id === coat.id)!;
    const volunteer = shaOf(readFileSync(path.join(process.cwd(), "public", coat.worn!.picture.url)));
    expect(dressed.worn).toMatchObject({ picture: { url: `/api/practice/pictures/${volunteer}` }, ai: false, checked: null });
  });

  it("gets one picture wrong on purpose, until somebody who checks has said so", async () => {
    const { ctx, clock } = makeHarness();
    const judge = new Visitor(ctx);
    const right = (await judge.counter("practice")).coats;
    const [parka, other] = [right.find((coat) => coat.no === "29")!, right.find((coat) => coat.no === "28")!];
    const pictureOf = (file: string) => `/api/practice/pictures/${shaOf(readFileSync(path.join(process.cwd(), "public", file)))}`;
    /** Dresses these coats and says which pictures came. */
    const dress = async (...ids: string[]) => {
      await judge.act({ act: "dress", ids }, "practice");
      const { run, desk } = ctx.practice.known(sessionOf(judge))!;
      for (let turn = 0; run.busy && turn < 400; turn += 1) {
        await desk.tick();
        await new Promise((resolve) => setTimeout(resolve, 1));
        clock.advance(500);
      }
      const { coats, trick, trickNext } = await judge.counter("practice");
      // Whoever makes them once more is only promised a wrong one while there is none to find.
      expect(trickNext).toBe(trick === null);
      return { trick, urls: ids.map((id) => coats.find((coat) => coat.id === id)!.worn!.picture.url) };
    };
    const say = async (id: string, picture: string, wrong: string | null) => judge.act(wrong ? { act: "not-true", id, picture, wrong } : { act: "true", id, picture }, "practice");

    // Nothing is wrong before anything is made: what is on the rail at the start was looked at.
    expect(await judge.counter("practice")).toMatchObject({ trick: null, trickNext: true });
    const first = await dress(parka.id, other.id);
    expect(first.urls).toEqual([pictureOf("/closet/worn/olive-parka-wrong.jpg"), pictureOf("/closet/worn/navy-peacoat.jpg")]);
    expect(first.trick).toEqual({ no: "29", part: "colour", said: null });

    // Whoever lets it pass hears about it, and gets the same one until they have seen it.
    expect((await say(parka.id, first.urls[0]!, null)).state.trick).toEqual({ no: "29", part: "colour", said: true });
    const second = await dress(parka.id);
    expect(second.urls).toEqual([first.urls[0]]);

    const caught = await say(parka.id, second.urls[0]!, "colour");
    expect(caught.state.trick).toEqual({ no: "29", part: "colour", said: false });
    expect(caught.state.coats.find((coat) => coat.id === parka.id)!.worn).toMatchObject({ checked: false, wrong: "colour" });
    // It is off the rail for everybody who only looks.
    expect((await judge.get<ClosetResponse>("/api/practice/rail")).coats.find((coat) => coat.id === parka.id)!.worn).toBeNull();

    const third = await dress(parka.id);
    expect(third).toEqual({ trick: null, urls: [pictureOf("/closet/worn/olive-parka.jpg")] });
  });

  it("promises no wrong picture to somebody who has refused the right one", async () => {
    const { ctx } = makeHarness();
    const judge = new Visitor(ctx);
    const parka = (await judge.counter("practice")).coats.find((coat) => coat.no === "29")!;
    const { state } = await judge.act({ act: "not-true", id: parka.id, picture: parka.worn!.picture.url, wrong: "length" }, "practice");
    // To the closet that was the catch, so the next one is right, and nobody looks for a mistake that is not there.
    expect(state).toMatchObject({ trick: null, trickNext: false });
    expect((await judge.act({ act: "true", id: parka.id, picture: parka.worn!.picture.url }, "practice")).state.trickNext).toBe(true);
  });

  it("lets go of photos taken for it when it starts again or its visit ends, and of nobody else's", async () => {
    const { ctx, clock } = makeHarness();
    const [one, two] = [new Visitor(ctx), new Visitor(ctx)];
    const own = new Uint8Array(await sharp(fixture("coat.jpg")).modulate({ hue: 90 }).jpeg().toBuffer());
    const hang = async (visitor: Visitor, title: string, picture: Uint8Array) => {
      const response = await visitor.form("/api/practice/counter/coats", "coat", { title, no: null, lengths: cm(84, 56, 108), asks: true, example: null }, picture);
      expect(response.status).toBe(201);
      const { said } = (await response.json()) as CounterDone;
      const closet = ctx.practice.known(sessionOf(visitor))!;
      return closet.store.piece(said.kind === "hung" ? said.id : "")!.photo!.sha;
    };
    const shared = await hang(one, "The same coat", fixture("coat.jpg"));
    expect(await hang(two, "The same coat", fixture("coat.jpg"))).toBe(shared);
    const alone = await hang(one, "Only one of them", own);
    const { pictures } = ctx.practice.untouched;
    expect([pictures.get(shared), pictures.get(alone)].every((picture) => picture !== null)).toBe(true);

    await one.act({ act: "start-again" }, "practice");
    expect(pictures.get(alone)).toBeNull();
    expect(pictures.get(shared)).not.toBeNull();
    // The other visit ends by itself.
    clock.advance(7 * 60 * MINUTE);
    await new Visitor(ctx).get("/api/practice/rail");
    expect(pictures.get(shared)).toBeNull();
  });

  it("lets go of a photo as soon as its coat is taken off, unless somebody else's is the same", async () => {
    const { ctx } = makeHarness();
    const [one, two] = [new Visitor(ctx), new Visitor(ctx)];
    const hang = async (visitor: Visitor) => {
      const response = await visitor.form("/api/practice/counter/coats", "coat", { title: "My own coat", no: null, lengths: cm(84, 56, 108), asks: true, example: null }, fixture("coat.jpg"));
      const { said } = (await response.json()) as CounterDone;
      return ctx.practice.known(sessionOf(visitor))!.store.piece(said.kind === "hung" ? said.id : "")!;
    };
    const { pictures } = ctx.practice.untouched;
    const [first, second] = [await hang(one), await hang(two)];
    expect(first.photo!.sha).toBe(second.photo!.sha);
    await one.act({ act: "remove", id: first.id }, "practice");
    expect(pictures.get(first.photo!.sha)).not.toBeNull();
    await two.act({ act: "remove", id: second.id }, "practice");
    expect([pictures.get(second.photo!.sha), pictures.get(second.cut!.sha)]).toEqual([null, null]);
  });

  it("stays for as long as its visit does, however many others look in", async () => {
    const { ctx, clock } = makeHarness();
    const judge = new Visitor(ctx);
    const id = (await judge.get<ClosetResponse>("/api/practice/rail")).coats[0]!.id;
    const tag = (await (await judge.post(`/api/practice/coats/${id}/take`, {})).json()) as TagDTO;
    clock.advance(1000);
    await judge.get("/api/practice/rail");
    // A crawler throws its cookies away, so to this server every request is somebody new.
    for (let n = 0; n < MAX_SESSIONS + 50; n += 1) await new Visitor(ctx).get("/api/practice/rail");
    expect(await judge.get<TagDTO>(`/api/practice/tags/${tag.key}`)).toMatchObject({ no: tag.no, status: "aside" });
    expect(ctx.practice.size).toBeLessThanOrEqual(MAX_SESSIONS);
  });

  it("is not swapped for a new one by a link on another site", async () => {
    const { ctx } = makeHarness();
    const visitor = new Visitor(ctx);
    await visitor.get("/api/practice/rail");
    // A browser leaves the cookie out when another site sends somebody here.
    const sent = await handle(ctx, new Request("http://localhost:3000/api/practice/rail", { headers: { "sec-fetch-site": "cross-site" } }));
    expect([sent.status, sent.headers.get("set-cookie")]).toEqual([200, null]);
    const direct = await handle(ctx, new Request("http://localhost:3000/api/practice/rail", { headers: { "sec-fetch-site": "none" } }));
    expect(direct.headers.get("set-cookie")).toContain("sametag_sid=");
  });

  it("uses up nothing that belongs to the real one", async () => {
    const t = await closet();
    // Everybody in the world practises at once: photos of coats, and sizes.
    for (let n = 0; n < LIMITS.coatPhotosGlobal; n += 1) expect(t.ctx.limiter.take("shoot:practice", LIMITS.coatPhotosGlobal, MINUTE).ok).toBe(true);
    let asked = 0;
    const people: Visitor[] = [];
    while (asked < LIMITS.smallActsGlobal) {
      const visitor = new Visitor(t.ctx);
      people.push(visitor);
      for (let n = 0; n < 5; n += 1, asked += 1) expect((await visitor.post("/api/practice/small/ask", { sleeveReach: um(59), flatWidth: um(40), show: true, coat: null })).status).toBe(201);
    }
    const late = new Visitor(t.ctx);
    expect((await late.post("/api/practice/small/ask", { sleeveReach: um(59), flatWidth: um(40), show: true, coat: null })).status).toBe(429);
    expect((await late.form("/api/practice/counter/coats", "coat", { title: "One more", no: null, lengths: cm(84, 56), asks: true, example: null }, fixture("coat.jpg"))).status).toBe(429);
    // A family and a volunteer at the real closet notice nothing, also when that family has practised.
    expect(await t.ask(new Visitor(t.ctx), 59, 40)).toMatchObject({ family: { status: "asked" } });
    expect(await t.ask(people[0]!, 59, 40)).toMatchObject({ family: { status: "asked" } });
    await t.staff.hang("Camel wool overcoat");
  });
});

describe("a coat swap in a real closet", () => {
  it("follows both halves of the tag", async () => {
    const t = await closet();
    const { said: missing } = await t.staff.act({ act: "missing", size: "10", sleeveReach: um(59), flatWidth: um(40), show: true });
    if (missing.kind !== "missing") throw new Error("not written down");
    const coat = await t.staff.hang("Camel wool overcoat", { no: "27" });

    const grownUp = new Visitor(t.ctx);
    const rail = await grownUp.get<ClosetResponse>("/api/closet/rail");
    expect(rail.coats[0]).toMatchObject({ no: "27", ask: { from: 59, to: 65 }, worn: null });
    const tag = (await (await grownUp.post(`/api/closet/coats/${coat}/take`, {})).json()) as TagDTO;
    await t.staff.act({ act: "hand-over", no: "27", kept: true });
    expect((await grownUp.get<ClosetResponse>("/api/closet/rail")).coats).toEqual([]);
    expect(await grownUp.get<TagDTO>(`/api/closet/tags/${tag.key}`)).toMatchObject({ status: "taken", other: "closet", ask: { from: 59, to: 65 } });

    expect(await t.bring(62, 41, { no: "27", already: false })).toMatchObject({ kind: "handed-in", no: "27", code: missing.code });
    expect(await grownUp.get<TagDTO>(`/api/closet/tags/${tag.key}`)).toMatchObject({ other: "small-coat" });
    expect(await t.family(missing.key)).toMatchObject({ status: "ready", code: missing.code, coat: { title: "Yellow puffer" } });

    await t.staff.collected(missing.code);
    expect(await grownUp.get<TagDTO>(`/api/closet/tags/${tag.key}`)).toMatchObject({ other: "home" });
    expect((await t.staff.counter()).counts).toMatchObject({ smallIn: 1, smallOut: 1, coatsOut: 1, extra: 1 });
  });

  it("treats both buttons the same: it is never told which one was pressed", async () => {
    const t = await closet();
    const [one, two] = [await t.staff.hang("Navy peacoat"), await t.staff.hang("Olive parka")];
    const tags: TagDTO[] = [];
    // Even a page that tried to say it would change nothing.
    for (const [coat, body] of [[one, {}], [two, { bringing: true }]] as const) {
      tags.push((await (await new Visitor(t.ctx).post(`/api/closet/coats/${coat}/take`, body)).json()) as TagDTO);
    }
    expect(Object.keys(tags[0]!)).toEqual(Object.keys(tags[1]!));
    expect(JSON.stringify(t.ctx.closet.store.snapshot())).not.toContain("bringing");
  });

  it("always has half of the rail for whoever comes, however many keep one from home", async () => {
    const t = await closet();
    const { store } = t.ctx.closet;
    const hang = (n: number) => store.hang({ title: `Coat ${n}`, color: "#27477a", lengths: cm(84, 56), photo: null, cut: null, no: null, asks: true })!.id;
    const coats = Array.from({ length: 9 }, (_, n) => hang(n));
    // One program without a cookie, so every request is somebody new.
    const answers: number[] = [];
    for (const coat of coats) answers.push((await new Visitor(t.ctx).post(`/api/closet/coats/${coat}/take`, {})).status);
    expect(answers).toEqual([200, 200, 200, 200, 200, 409, 409, 409, 409]);
    const late = await new Visitor(t.ctx).post(`/api/closet/coats/${coats[8]}/take`, {});
    expect(await late.json()).toMatchObject({ code: "KEPT_ENOUGH" });
    // Somebody at the closet simply takes one of the others home.
    const free = store.piece(coats[8]!)!;
    expect((await t.staff.act({ act: "hand-over", no: free.no, kept: false })).said).toMatchObject({ kind: "handed-over", title: "Coat 8" });

    // Asking for what is not there, as often as you like, is in nobody's way.
    for (const coat of [coats[0]!, coats[1]!]) store.letGo(store.tagOf(coat)!.key);
    for (let n = 0; n < 60; n += 1) expect((await new Visitor(t.ctx).post(`/api/closet/coats/made-up-${n}/take`, {})).status).toBe(404);
    expect((await new Visitor(t.ctx).post(`/api/closet/coats/${coats[7]}/take`, {})).status).toBe(200);
  });

  it("lets two be kept from a closet that has only a few", async () => {
    const t = await closet();
    const { store } = t.ctx.closet;
    const coats = ["One", "Two", "Three"].map((title) => store.hang({ title, color: "#27477a", lengths: cm(84, 56), photo: null, cut: null, no: null, asks: true })!.id);
    const answers: number[] = [];
    for (const coat of coats) answers.push((await new Visitor(t.ctx).post(`/api/closet/coats/${coat}/take`, {})).status);
    expect(answers).toEqual([200, 200, 409]);
  });

  it("says what leaves: with a half here or simply free, and a link only for somebody who has none", async () => {
    const t = await closet();
    const free = await t.staff.hang("Navy peacoat");
    expect((await t.staff.act({ act: "hand-over", no: "1", kept: false })).said).toEqual({ kind: "handed-over", no: "1", title: "Navy peacoat", asked: false, torn: false, key: expect.any(String) });
    expect(t.ctx.closet.store.piece(free)).toBeNull();
    expect((await t.staff.counter()).openHalves).toEqual([]);

    await t.staff.act({ act: "missing", size: "10", sleeveReach: um(59), flatWidth: um(40), show: true });
    const kept = await t.staff.hang("Camel wool overcoat");
    const grownUp = new Visitor(t.ctx);
    await grownUp.post(`/api/closet/coats/${kept}/take`, {});
    // It is on their phone. The volunteer does not need to see their link.
    expect((await t.staff.act({ act: "hand-over", no: "2", kept: true })).said).toEqual({ kind: "handed-over", no: "2", title: "Camel wool overcoat", asked: true, torn: false, key: null });
    const { state } = await t.staff.act({ act: "missing", size: "", sleeveReach: um(70), flatWidth: um(47), show: true });
    expect(state.openHalves).toEqual(["2"]);
  });

  it("knows when the other half is on a small coat already, so there is nothing left to tear", async () => {
    const t = await closet();
    const coat = await t.staff.hang("Camel wool overcoat");
    await t.staff.act({ act: "missing", size: "", sleeveReach: um(59), flatWidth: um(40), show: true });
    await new Visitor(t.ctx).post(`/api/closet/coats/${coat}/take`, {});
    expect(await t.bring(62, 41, { no: "1" })).toMatchObject({ kind: "handed-in", no: "1" });
    expect((await t.staff.act({ act: "hand-over", no: "1", kept: true })).said).toMatchObject({ kind: "handed-over", asked: true, torn: true });
  });

  it("puts a coat back that went home under the wrong number, and only while nothing hangs on its other half", async () => {
    const t = await closet();
    await t.staff.act({ act: "missing", size: "", sleeveReach: um(59), flatWidth: um(40), show: true });
    const coat = await t.staff.hang("Camel wool overcoat");
    await t.staff.act({ act: "hand-over", no: "1", kept: false });
    const { state } = await t.staff.act({ act: "take-back", no: "1" });
    expect(state.openHalves).toEqual([]);
    expect(state.coats).toMatchObject([{ id: coat, no: "1", state: "rail", ask: { from: 59, to: 65 } }]);
    const twice = await t.staff.post("/api/closet/counter/act", { act: "take-back", no: "1" });
    expect([twice.status, await twice.json()]).toEqual([404, expect.objectContaining({ code: "ALREADY_DONE" })]);

    await t.staff.act({ act: "hand-over", no: "1", kept: false });
    await t.bring(62, 41, { no: "1" });
    expect((await t.staff.post("/api/closet/counter/act", { act: "take-back", no: "1" })).status).toBe(404);
    // And never by somebody who is not a volunteer.
    expect((await new Visitor(t.ctx).post("/api/closet/counter/act", { act: "take-back", no: "1" })).status).toBe(401);
  });

  it("brings everybody their own halves with the rail, and keeps nothing for whoever only looks", async () => {
    const t = await closet();
    const [coat, other] = [await t.staff.hang("Navy peacoat"), await t.staff.hang("Olive parka")];
    const [one, two] = [new Visitor(t.ctx), new Visitor(t.ctx)];
    const rail = (visitor: Visitor) => visitor.get<ClosetResponse>("/api/closet/rail");
    const tag = (await (await one.post(`/api/closet/coats/${coat}/take`, {})).json()) as TagDTO;
    await two.post(`/api/closet/coats/${other}/take`, {});
    expect((await rail(one)).yours).toEqual([tag]);
    expect((await rail(two)).yours.map(({ no }) => no)).toEqual(["2"]);
    expect((await rail(new Visitor(t.ctx))).yours).toEqual([]);
    // They let go of it on the page of their half. The rail finds out by looking, and looking does not keep it again.
    expect((await one.fetch(`/api/closet/tags/${tag.key}`, { method: "DELETE" })).status).toBe(200);
    for (let look = 0; look < 2; look += 1) {
      const now = await rail(one);
      expect(now.yours).toEqual([]);
      expect(now.coats.find(({ id }) => id === coat)?.state).toBe("rail");
    }
    // It went home with them. The page they come back to has nothing to keep.
    await t.staff.act({ act: "hand-over", no: "2", kept: true });
    expect((await rail(two)).yours).toEqual([]);
  });

  it("does not hand a coat to whoever stands there when somebody at home has just kept it", async () => {
    const t = await closet();
    const coat = await t.staff.hang("Navy peacoat");
    const atHome = new Visitor(t.ctx);
    const tag = (await (await atHome.post(`/api/closet/coats/${coat}/take`, {})).json()) as TagDTO;
    // The counter's page last looked before that, and said: kept for nobody.
    const refused = await t.staff.post("/api/closet/counter/act", { act: "hand-over", no: "1", kept: false });
    expect([refused.status, await refused.json()]).toEqual([404, expect.objectContaining({ code: "ALREADY_DONE" })]);
    expect(await atHome.get<TagDTO>(`/api/closet/tags/${tag.key}`)).toMatchObject({ status: "aside" });
    // The page has looked again and says so. If it is them after all, they take it.
    expect((await t.staff.act({ act: "hand-over", no: "1", kept: true })).said).toMatchObject({ kind: "handed-over", key: null });
  });

  it("gives a coat to whoever stands there when the one who had kept it has let go of it meanwhile", async () => {
    const t = await closet();
    const coat = await t.staff.hang("Navy peacoat");
    const atHome = new Visitor(t.ctx);
    const tag = (await (await atHome.post(`/api/closet/coats/${coat}/take`, {})).json()) as TagDTO;
    expect((await atHome.fetch(`/api/closet/tags/${tag.key}`, { method: "DELETE" })).status).toBe(200);
    // They get a half of their own, and the link to it.
    expect((await t.staff.act({ act: "hand-over", no: "1", kept: true })).said).toMatchObject({ kind: "handed-over", no: "1", key: expect.any(String) });
  });

  it("lets a child walk out in a coat from the rail for kids", async () => {
    const t = await closet();
    const coat = await t.bring(62, 41);
    if (coat.kind !== "handed-in") throw new Error("not handed in");
    const { state } = await t.staff.act({ act: "small-home", id: coat.id });
    expect(state.small).toEqual([]);
    expect(state.counts).toMatchObject({ smallIn: 1, smallOut: 1 });
    // Pressed twice, or on two devices: said once, counted once.
    const again = await t.staff.post("/api/closet/counter/act", { act: "small-home", id: coat.id });
    expect(again.status).toBe(404);
    expect(await again.json()).toMatchObject({ code: "ALREADY_DONE" });
    expect((await t.staff.counter()).counts.smallOut).toBe(1);
  });

  it("lets a volunteer who counts wrong start over, and keeps the number", async () => {
    const t = await closet();
    await t.staff.hang("Camel wool overcoat", { no: "27" });
    const again = await t.staff.form("/api/closet/counter/coats", "coat", { title: "Navy peacoat", no: "27", lengths: cm(84, 56), asks: true, example: null }, fixture("coat.jpg"));
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "NUMBER_TAKEN" });
    // Also when two of them type the same number at the same time, and one is a moment quicker.
    const hang = (title: string) => t.staff.form("/api/closet/counter/coats", "coat", { title, no: "12", lengths: cm(84, 56), asks: true, example: null }, fixture("coat.jpg"));
    const both = await Promise.all([hang("Rust puffer"), hang("Navy peacoat")]);
    expect(both.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await both.find(({ status }) => status === 409)!.json()).toMatchObject({ code: "NUMBER_TAKEN" });
    expect((await t.staff.post("/api/closet/counter/act", { act: "hand-over", no: "99", kept: false })).status).toBe(404);
    expect((await t.staff.post("/api/closet/counter/act", { act: "collected", code: "AAA-000", id: "x", how: "fits" })).status).toBe(404);
    expect((await t.staff.post("/api/closet/counter/act", { act: "invent", id: "x" })).status).toBe(400);
  });
});

describe("the volunteer's pictures", () => {
  it("are never more than the button said, when somebody hangs another coat meanwhile", async () => {
    const t = await closet();
    await t.staff.model();
    await t.staff.hang("Camel wool overcoat");
    // The page says "Dress 1 coat, 1 credit". Then a second one comes on the rail.
    await t.staff.hang("Navy peacoat");
    const more = await t.staff.post("/api/closet/counter/act", { act: "dress", ids: null, offered: 1 });
    expect([more.status, await more.json()]).toEqual([409, expect.objectContaining({ code: "ALREADY_DONE" })]);
    expect((await t.staff.counter()).run).toBeNull();
    await t.dressed();
    expect(t.provider.creates).toHaveLength(0);

    expect((await t.staff.act({ act: "dress", ids: null, offered: 2 })).state.run!.items).toHaveLength(2);
    await t.dressed();
    expect(t.provider.creates).toHaveLength(2);
  });

  it("are paid for once, and the counter knows it before anybody presses again", async () => {
    const t = await closet();
    await t.staff.model();
    await t.staff.hang("Camel wool overcoat");
    const coat = async () => (await t.staff.counter()).coats[0];
    expect(await coat()).toMatchObject({ worn: null, paid: false });
    // It was made, but the file came without Clothsy's AI label, so nobody has it yet.
    const labelledFile = t.provider.onFetch;
    t.provider.onFetch = () => fixture("coat.jpg");
    await t.staff.act({ act: "dress", ids: null, offered: 1 });
    await t.dressed();
    expect(await coat()).toMatchObject({ worn: null, paid: true });
    t.provider.onFetch = labelledFile;
    await t.staff.act({ act: "dress", ids: null, offered: 1 });
    await t.dressed();
    expect(await coat()).toMatchObject({ worn: { checked: null }, paid: false });
    expect(t.provider.creates).toHaveLength(1);
  });

  it("are not offered for a coat whose photo Clothsy has refused", async () => {
    const t = await closet();
    await t.staff.model();
    await t.staff.hang("Camel wool overcoat");
    t.provider.onCreate = () => {
      throw new ProviderError(422, "GARMENT_REJECTED", "This item isn't available for virtual try-on.");
    };
    expect((await t.staff.counter()).coats[0]).toMatchObject({ photographed: true, worn: null });
    await t.staff.act({ act: "dress", ids: null, offered: 1 });
    await t.dressed();
    expect((await t.staff.counter()).coats[0]).toMatchObject({ photographed: false, worn: null });
    const again = await t.staff.post("/api/closet/counter/act", { act: "dress", ids: null, offered: 0 });
    expect([again.status, await again.json()]).toEqual([409, expect.objectContaining({ code: "NOTHING_TO_DRESS" })]);
    expect(t.provider.creates).toHaveLength(1);
  });

  it("are shown to nobody but volunteers until somebody has checked them, and go with one button", async () => {
    const t = await closet();
    const [one, two] = [await t.staff.hang("Camel wool overcoat"), await t.staff.hang("Navy peacoat")];
    expect((await t.staff.post("/api/closet/counter/act", { act: "dress", ids: null })).status).toBe(409);
    expect((await t.staff.model()).status).toBe(201);
    expect((await t.staff.act({ act: "dress", ids: null })).state.run).not.toBeNull();
    await t.dressed();

    const counter = await t.staff.counter();
    const worn = counter.coats.find((coat) => coat.id === one)!.worn!;
    expect(worn).toMatchObject({ ai: true, checked: null });
    expect(counter.run).toMatchObject({ creditsBefore: 100, items: [{ state: "done" }, { state: "done" }] });

    const visitor = new Visitor(t.ctx);
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).coats.every((coat) => coat.worn === null)).toBe(true);
    expect((await visitor.fetch(worn.picture.url)).status).toBe(404);

    // Served exactly as Clothsy made it, with its own AI label inside.
    const picture = await t.staff.fetch(worn.picture.url);
    const bytes = new Uint8Array(await picture.arrayBuffer());
    expect(picture.headers.get("content-type")).toBe("image/jpeg");
    expect(picture.headers.get("x-content-type-options")).toBe("nosniff");
    expect(worn.picture.url.endsWith(shaOf(bytes))).toBe(true);
    expect(Buffer.from(bytes).equals(Buffer.from(labelled(t.provider.fetched.find((url) => labelledSha(url) === shaOf(bytes))!)))).toBe(true);

    await t.staff.act({ act: "true", id: one, picture: worn.picture.url });
    await t.staff.act({ act: "not-true", id: two, picture: counter.coats.find((coat) => coat.id === two)!.worn!.picture.url, wrong: "collar" });
    const rail = await visitor.get<ClosetResponse>("/api/closet/rail");
    expect(rail.coats.find((coat) => coat.id === one)!.worn).toMatchObject({ ai: true, checked: true });
    expect(rail.coats.find((coat) => coat.id === two)!.worn).toBeNull();
    expect(rail.counts).toMatchObject({ checked: 2, true: 1 });
    expect((await visitor.fetch(worn.picture.url)).status).toBe(200);

    const { state } = await t.staff.act({ act: "remove-model" });
    expect(state.model).toBeNull();
    expect((await visitor.fetch(worn.picture.url)).status).toBe(404);
    expect((await visitor.fetch(rail.bare!.url)).status).toBe(404);
    expect((await visitor.get<ClosetResponse>("/api/closet/rail")).coats.every((coat) => coat.worn === null)).toBe(true);
  });

  const labelledSha = (url: string) => shaOf(labelled(url));

  it("are not made any more once the release or the photo no longer holds", async () => {
    const t = await closet();
    await t.staff.hang("Camel wool overcoat");
    const dress = async () => {
      const response = await t.staff.post("/api/closet/counter/act", { act: "dress", ids: null });
      return { status: response.status, ...((await response.json()) as { code?: string }) };
    };
    expect(await dress()).toMatchObject({ status: 409, code: "NO_MODEL" });
    await t.staff.model();
    const { photo, until } = t.ctx.closet.store.model!;
    t.ctx.closet.store.setModel({ photo, until, terms: "2026-01-01" });
    expect(await dress()).toMatchObject({ status: 409, code: "RELEASE_OLD" });
    expect(t.provider.uploads).toHaveLength(0);

    await t.staff.model();
    t.provider.onCreate = () => {
      throw new ProviderError(422, "PERSON_PHOTO_REJECTED", "Two people are in it.");
    };
    expect((await dress()).status).toBe(202);
    await t.dressed();
    expect((await t.staff.counter()).run).toMatchObject({ items: [{ state: "failed" }] });
    const sent = t.provider.uploads.length;
    // Sending the same photo again would change nothing.
    expect(await dress()).toMatchObject({ status: 422, code: "PERSON_PHOTO_REJECTED" });
    expect(t.provider.uploads).toHaveLength(sent);
  });

  it("are judged coat by coat, also when two of them are the same file", async () => {
    const t = await closet();
    // A simulation answers with the volunteer's own photo, whatever the coat.
    t.provider.onFetch = () => labelled("the same for every coat");
    const [one, two] = [await t.staff.hang("Camel wool overcoat"), await t.staff.hang("Navy peacoat")];
    await t.staff.model();
    await t.staff.act({ act: "dress", ids: null });
    await t.dressed();
    const { url } = (await t.staff.counter()).coats[0]!.worn!.picture;
    const visitor = new Visitor(t.ctx);
    const status = async () => (await visitor.fetch(url)).status;

    await t.staff.act({ act: "not-true", id: one, picture: url, wrong: "collar" });
    expect(await status()).toBe(404);
    await t.staff.act({ act: "true", id: two, picture: url });
    expect(await status()).toBe(200);
    await t.staff.act({ act: "not-true", id: two, picture: url, wrong: "colour" });
    expect(await status()).toBe(404);
  });

  it("are only true if they are the ones somebody has looked at", async () => {
    const t = await closet();
    const coat = await t.staff.hang("Navy peacoat");
    await t.staff.model();
    const make = async () => {
      await t.staff.act({ act: "dress", ids: [coat] });
      await t.dressed();
      return (await t.staff.counter()).coats[0]!.worn!.picture.url;
    };
    const first = await make();
    // On another phone it is not true, and is made again. This one still shows the first.
    await t.staff.act({ act: "not-true", id: coat, picture: first, wrong: "pockets" });
    const second = await make();
    expect(second).not.toBe(first);
    for (const verdict of [{ act: "true" }, { act: "not-true", wrong: "collar" }]) {
      const late = await t.staff.post("/api/closet/counter/act", { ...verdict, id: coat, picture: first });
      expect([late.status, await late.json()]).toEqual([404, expect.objectContaining({ code: "ALREADY_DONE" })]);
    }
    expect((await t.staff.counter()).coats[0]!.worn).toMatchObject({ checked: null });
    expect((await new Visitor(t.ctx).fetch(second)).status).toBe(404);
  });

  it("need a signed release and an end date before a photo is even looked at", async () => {
    const t = await closet();
    const send = (release: Record<string, unknown>, picture = fixture("figure.jpg")) => t.staff.form("/api/closet/counter/model", "release", release, picture);
    expect((await send({ release: false, terms: TERMS_DATE, until: "2027-06-30" })).status).toBe(403);
    expect((await send({ release: true, terms: "2026-01-01", until: "2027-06-30" })).status).toBe(403);
    expect((await send({ release: true, terms: TERMS_DATE, until: "2020-01-01" })).status).toBe(400);
    expect((await send({ release: true, terms: TERMS_DATE, until: "2027-06-30" }, fixture("not-an-image.jpg"))).status).toBe(400);
    expect(t.ctx.closet.store.model).toBeNull();
    expect(t.provider.uploads).toHaveLength(0);
  });
});

describe("a photo of a coat", () => {
  it("is cut off its background, hung to scale and kept as it will be sent", async () => {
    const t = await closet();
    await t.staff.hang("Blue coat", { lengths: cm(84, 56, 108) });
    const coat = (await t.staff.counter()).coats[0]!;
    expect(coat.hung).toMatchObject({ hanger: false });
    expect(coat.color).toBe("#27477a");
    // 624 of 800 units tall is the coat, and it is 108 cm from collar to hem.
    expect(coat.hung!.height / coat.hung!.ppcm).toBeCloseTo(112, 0);
    const cut = await new Visitor(t.ctx).fetch(coat.hung!.url);
    expect(cut.headers.get("content-type")).toBe("image/webp");
    expect((await sharp(new Uint8Array(await cut.arrayBuffer())).metadata()).hasAlpha).toBe(true);
  });

  it("is needed for a grown-up's coat, and never for a small one", async () => {
    const t = await closet();
    const none = await t.staff.form("/api/closet/counter/coats", "coat", { title: "Blue coat", no: null, lengths: cm(84, 56), asks: true, example: null }, null);
    expect(none.status).toBe(400);
    expect(await none.json()).toMatchObject({ code: "PHOTO_NEEDED" });
    expect(await t.bring(62, 41)).toMatchObject({ kind: "handed-in" });
    const shelf = await new Visitor(t.ctx).get<SmallResponse>("/api/closet/small");
    expect(shelf.coats).toMatchObject([{ title: "Yellow puffer", color: "#f2b705", hung: null }]);
  });
});

describe("where and when a coat can be picked up", () => {
  const pickup = "12 Main Street, side door. Saturdays, 10 am to 2 pm.";

  it("is told to whoever a coat is kept for until it has gone home, and to nobody else", async () => {
    const { ctx } = makeHarness({ config: { volunteerCode: "rack-code", closetPickup: pickup } });
    const staff = new Visitor(ctx);
    await staff.post("/api/volunteer", { code: "rack-code" });
    const coat = await staff.hang("Camel wool overcoat");
    const grownUp = new Visitor(ctx);
    const tag = (await (await grownUp.post(`/api/closet/coats/${coat}/take`, {})).json()) as TagDTO;
    expect(tag).toMatchObject({ status: "aside", pickup });
    // The link shows it on any phone.
    const again = () => new Visitor(ctx).get<TagDTO>(`/api/closet/tags/${tag.key}`);
    expect(await again()).toMatchObject({ status: "aside", pickup });
    await staff.act({ act: "hand-over", no: tag.no, kept: true });
    expect(await again()).toMatchObject({ status: "taken", pickup: null });

    const told = async (response: Response) => ((await response.json()) as AskedResponse).family;
    const ask = (coat: string | null) => grownUp.post("/api/closet/small/ask", { sleeveReach: um(59), flatWidth: um(40), show: false, coat });
    expect(await told(await ask(null))).toMatchObject({ status: "asked", pickup: null });
    ctx.closet.store.handIn({ title: "Yellow puffer", color: "#f2b705", lengths: cm(62, 41), photo: null, cut: null, no: null, already: null });
    const shelf = await grownUp.get<SmallResponse>("/api/closet/small");
    expect(JSON.stringify(shelf)).not.toContain("Main Street");
    expect(await told(await ask(shelf.coats[0]!.id))).toMatchObject({ status: "ready", pickup });
  });

  it("is no business of a practice closet", async () => {
    const { ctx } = makeHarness({ config: { closetPickup: pickup } });
    const judge = new Visitor(ctx);
    const [first] = (await judge.get<ClosetResponse>("/api/practice/rail")).coats;
    const tag = (await (await judge.post(`/api/practice/coats/${first!.id}/take`, {})).json()) as TagDTO;
    expect(tag.pickup).toBeNull();
    const [small] = (await judge.get<SmallResponse>("/api/practice/small")).coats;
    const response = await judge.post("/api/practice/small/ask", { sleeveReach: um(58), flatWidth: um(44), show: false, coat: small!.id });
    expect(((await response.json()) as AskedResponse).family).toMatchObject({ status: "ready", pickup: null });
  });
});

describe("the children's side", () => {
  it("answers a family with a private link and puts nothing on a tag before a volunteer has read it", async () => {
    const t = await closet();
    await t.staff.hang("Camel wool overcoat");
    const parent = new Visitor(t.ctx);
    const { key, family } = await t.ask(parent, 59, 40);
    expect(family).toEqual({ code: expect.stringMatching(/^[A-Z]{3}-\d{3}$/), status: "asked", show: true, sleeveReach: um(59), flatWidth: um(40), coat: null, until: null, pickup: null, pool: false });
    expect((await parent.get<ClosetResponse>("/api/closet/rail")).coats[0]!.ask).toBeNull();

    const waiting = (await t.staff.counter()).waiting[0]!;
    expect(waiting).toMatchObject({ status: "asked", tags: [] });
    await t.staff.act({ act: "hang-up", id: waiting.id });
    expect((await parent.get<ClosetResponse>("/api/closet/rail")).coats[0]!.ask).toEqual({ from: 59, to: 65 });
    // The link works on another phone, and the family can change its mind.
    expect(await t.family(key, "keep-private")).toMatchObject({ show: false, status: "waiting" });
    expect((await parent.get<ClosetResponse>("/api/closet/rail")).coats[0]!.ask).toBeNull();
    expect(await t.family(key, "show")).toMatchObject({ show: true });
    expect(await t.family(key, "take-down")).toEqual({ gone: true });
    expect(await t.family(key)).toMatchObject({ code: "FAMILY_UNKNOWN" });
  });

  it("keeps a coat on the rail for whoever asked first", async () => {
    const t = await closet();
    await t.bring(62, 41);
    const id = (await new Visitor(t.ctx).get<SmallResponse>("/api/closet/small")).coats[0]!.id;
    const { family } = await t.ask(new Visitor(t.ctx), 59, 40, { coat: id });
    expect(family).toMatchObject({ status: "ready", coat: { id } });
    expect((await new Visitor(t.ctx).get<SmallResponse>("/api/closet/small")).coats).toEqual([]);
    const late = await new Visitor(t.ctx).post("/api/closet/small/ask", { sleeveReach: um(59), flatWidth: um(40), show: true, coat: id });
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({ code: "COAT_TAKEN" });
    // Nothing is left behind by the one that came too late.
    expect(t.ctx.closet.store.hangers()).toHaveLength(1);
    // A kid with no hook has no page that could ask how it went, so nobody takes one home to try it on.
    expect((await t.staff.post("/api/closet/counter/act", { act: "collected", code: family.code, id, how: "tries" })).status).toBe(404);
    expect((await t.staff.collected(family.code)).said).toEqual({ kind: "collected", how: "fits", old: null });
  });

  it("always has half of the small coats for whoever comes", async () => {
    const t = await closet();
    const { store } = t.ctx.closet;
    const coats = Array.from({ length: 6 }, (_, n) => store.handIn({ title: `Small ${n}`, color: "#f2b705", lengths: cm(62, 41), photo: null, cut: null, no: null, already: null })!.piece.id);
    const answers: number[] = [];
    for (const coat of coats) answers.push((await new Visitor(t.ctx).post("/api/closet/small/ask", { sleeveReach: um(59), flatWidth: um(40), show: true, coat })).status);
    expect(answers).toEqual([201, 201, 201, 409, 409, 409]);
    const late = await new Visitor(t.ctx).post("/api/closet/small/ask", { sleeveReach: um(59), flatWidth: um(40), show: true, coat: coats[5] });
    expect(await late.json()).toMatchObject({ code: "KEPT_ENOUGH" });
    // Their size is not on the list for a coat they did not get, and the others hang there.
    expect(store.hangers()).toHaveLength(3);
    expect((await new Visitor(t.ctx).get<SmallResponse>("/api/closet/small")).coats).toHaveLength(3);
    // A volunteer has met the child, so what is kept for them there is not counted.
    await t.staff.act({ act: "missing", size: "10", sleeveReach: um(59), flatWidth: um(40), show: true });
    expect((await new Visitor(t.ctx).get<SmallResponse>("/api/closet/small")).coats).toHaveLength(2);
  });

  it("takes two lengths and nothing else about a child", async () => {
    const t = await closet();
    const parent = new Visitor(t.ctx);
    for (const extra of [{ name: "Sam" }, { age: 9 }, { phone: "555" }, { photo: "x" }, { size: "10" }]) {
      const response = await parent.post("/api/closet/small/ask", { sleeveReach: um(59), flatWidth: um(40), show: true, coat: null, ...extra });
      expect(response.status, JSON.stringify(extra)).toBe(400);
    }
    expect(t.ctx.closet.store.hangers()).toHaveLength(0);
  });

  it("stops one visit from filling the list", async () => {
    const t = await closet();
    const visitor = new Visitor(t.ctx);
    for (let n = 0; n < MAX_ASKS; n += 1) await t.ask(visitor, 59 + n, 40);
    const more = await visitor.post("/api/closet/small/ask", { sleeveReach: um(59), flatWidth: um(40), show: true, coat: null });
    expect(more.status).toBe(409);
    expect(await more.json()).toMatchObject({ code: "ASK_LIMIT" });
  });

  it("does not let a stranger with many visits shut the counter out of it", async () => {
    const t = await closet();
    const size = { sleeveReach: um(59), flatWidth: um(40), show: true, coat: null };
    let last = await new Visitor(t.ctx).post("/api/closet/small/ask", size);
    for (let n = 0; last.status === 201 && n < 500; n += 1) {
      t.clock.advance(MINUTE / 60);
      last = await new Visitor(t.ctx).post("/api/closet/small/ask", size);
    }
    expect([last.status, await last.json()]).toMatchObject([503, { code: "LIST_FULL" }]);
    // What the family reads is something they can do.
    expect(toUiError({ code: "LIST_FULL" }).detail).toContain("ask at the closet");
    // The volunteer still writes one down.
    const missing = await t.staff.act({ act: "missing", size: "10", sleeveReach: um(62), flatWidth: um(41), show: true });
    expect(missing.state.waiting.filter((one) => one.status === "waiting")).toHaveLength(1);
  });
});

describe("after a visit", () => {
  it("nothing is left of it: not the id of their photo, and not the link to their picture", async () => {
    const t = await closet();
    const coat = await t.staff.hang("Camel wool overcoat");
    const visitor = new Visitor(t.ctx);
    const { job } = (await (await visitor.see(await visitor.uploadOk(fixture("figure.jpg")), coat, 1)).json()) as TryOnResponse;
    t.clock.advance(20_000);
    expect(await visitor.get<TryOnResponse>(`/api/closet/tryons/${job}`)).toMatchObject({ status: "success" });
    const { desk } = t.ctx.closet;
    expect(desk.get(job)).toMatchObject({ order: { person: { imageId: expect.stringMatching(/^img_/) } }, resultUrl: expect.stringContaining("https://") });
    // They closed the page and nobody else ever came.
    t.clock.advance(7 * 60 * MINUTE);
    t.ctx.sessions.sweep();
    expect(desk.get(job)).toBeNull();
    // The coat itself is still here, and still theirs to take.
    expect(t.ctx.closet.store.piece(coat)).not.toBeNull();
  });
});

describe("what leaves the server", () => {
  it("has no private link, no holder and nothing about who is waiting in anything public", async () => {
    const t = await closet();
    const { key, family } = await t.ask(new Visitor(t.ctx), 59, 40);
    await t.staff.act({ act: "hang-up", id: (await t.staff.counter()).waiting[0]!.id });
    const coat = await t.staff.hang("Camel wool overcoat");
    const tag = (await (await new Visitor(t.ctx).post(`/api/closet/coats/${coat}/take`, {})).json()) as TagDTO;
    const stranger = new Visitor(t.ctx);
    const everything = JSON.stringify([await stranger.get("/api/closet/rail"), await stranger.get("/api/closet/small")]);
    for (const secret of [key, family.code, tag.key, t.ctx.closet.store.tag(tag.key)!.holder]) expect(everything).not.toContain(secret);
    // Volunteers see the code a coat is kept under, but no family's link.
    const counter = JSON.stringify(await t.staff.counter());
    expect(counter).toContain(family.code);
    expect(counter).not.toContain(key);
    expect(counter).not.toContain(tag.key);
  });
});
