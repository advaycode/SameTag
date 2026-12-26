import { afterEach, describe, expect, it, vi } from "vitest";

import { createApi } from "@/lib/client/api";
import { UM_PER_CM } from "@/lib/measure/units";
import { MINUTE } from "@/lib/server/rate-limit";
import { PRESS_HEADER, type AskRequest, type HandInRequest, type HangRequest } from "@/lib/shared/contract";

import { ScriptedProvider, Visitor, cm, fixture, makeHarness, uuid } from "../helpers/harness";

/**
 * A page says "Trying again sends the same request, so nothing counts twice"
 * when a connection drops. The server may have done it by then. So here every
 * answer gets lost once, after the fact, and somebody presses again.
 */

const um = (value: number) => value * UM_PER_CM;
const smallCoat = (extra: Partial<HandInRequest> = {}): HandInRequest => ({ title: "Yellow puffer", color: "#f2b705", lengths: cm(78, 52), no: null, already: null, example: null, ...extra });
const bigCoat = (extra: Partial<HangRequest> = {}): HangRequest => ({ title: "Camel overcoat", no: null, lengths: cm(84, 56, 108), asks: true, example: null, ...extra });
const size = (extra: Partial<AskRequest> = {}): AskRequest => ({ sleeveReach: um(76), flatWidth: um(48), show: true, coat: null, ...extra });
const photo = () => new Blob([fixture("coat.jpg") as BlobPart], { type: "image/jpeg" });

async function closet() {
  const provider = new ScriptedProvider();
  const harness = makeHarness({ config: { mode: "live", apiKey: "k", volunteerCode: "rack-code", creditFloor: 0 }, provider });
  /** Somebody with a page open, and that page's own way to the server. */
  const open = async (staff: boolean) => {
    const visitor = new Visitor(harness.ctx);
    const presses: string[] = [];
    let losing = false;
    const api = createApi("closet", async (input, init) => {
      const press = new Headers(init?.headers).get(PRESS_HEADER);
      if (press) presses.push(press);
      const response = await visitor.fetch(input, init);
      if (!losing) return response;
      losing = false;
      throw new TypeError("connection reset");
    });
    if (staff) await api.volunteer("rack-code");
    else await api.small();
    /** The server does it, nobody hears of it, and they press again. */
    const twice = async <T>(press: () => Promise<T>, meanwhile: () => Promise<void> = async () => undefined): Promise<T> => {
      losing = true;
      await expect(press()).rejects.toMatchObject({ code: "NETWORK" });
      await meanwhile();
      return press();
    };
    const session = () => harness.ctx.sessions.get(visitor.cookie.split("=")[1])!;
    return { api, visitor, presses, twice, session };
  };
  const dressed = async () => {
    const { run, desk } = harness.ctx.closet;
    for (let turn = 0; run.busy && turn < 2000; turn += 1) {
      await desk.tick();
      await new Promise((resolve) => setTimeout(resolve, run.view()?.items.some((item) => item.state === "saving") ? 2 : 0));
      harness.clock.advance(500);
    }
  };
  return { ...harness, provider, open, dressed };
}

describe("a press whose answer got lost", () => {
  it("takes one small coat in, and promises it to one family", async () => {
    const t = await closet();
    const { api, twice } = await t.open(true);
    for (let family = 0; family < 2; family += 1) await api.act({ act: "missing", size: "", sleeveReach: um(76), flatWidth: um(48), show: true });
    const { said, state } = await twice(() => api.handIn(smallCoat(), null));
    expect(state.small).toHaveLength(1);
    expect(state.counts.smallIn).toBe(1);
    expect(state.waiting.map(({ status }) => status).sort()).toEqual(["ready", "waiting"]);
    expect(said).toMatchObject({ kind: "handed-in", code: state.waiting.find(({ status }) => status === "ready")!.code });
  });

  it("hangs one coat, under one number", async () => {
    const t = await closet();
    const { api, twice } = await t.open(true);
    const picture = photo();
    const { said, state } = await twice(() => api.hang(bigCoat(), picture));
    expect(state.coats).toHaveLength(1);
    expect(said).toMatchObject({ kind: "hung", no: "1", id: state.coats[0]!.id });
  });

  it("gives a family the link to the coat that is kept for them", async () => {
    const t = await closet();
    const counter = await t.open(true);
    await counter.api.handIn(smallCoat(), null);
    const home = await t.open(false);
    const [coat] = (await home.api.small()).coats;
    const { key, family } = await home.twice(() => home.api.ask(size({ coat: coat!.id })));
    expect(family).toMatchObject({ status: "ready", coat: { title: "Yellow puffer" } });
    expect(await home.api.look(key)).toMatchObject({ code: family.code });
    expect((await counter.api.counter()).waiting).toHaveLength(1);
  });

  it("gives whoever takes a coat at the counter the link to their half", async () => {
    const t = await closet();
    const { api, twice } = await t.open(true);
    await api.hang(bigCoat(), photo());
    const { said } = await twice(() => api.act({ act: "hand-over", no: "1", kept: false }));
    expect(said).toMatchObject({ kind: "handed-over", key: expect.any(String) });
  });

  it("orders one picture, also when it is there before they press again", async () => {
    const t = await closet();
    const { api, visitor, twice } = await t.open(true);
    const id = await visitor.hang("Camel overcoat");
    await visitor.model();
    await api.act({ act: "dress", ids: null });
    await t.dressed();
    expect(t.provider.creates).toHaveLength(1);
    // "Make its picture again", and the connection comes back when all is done.
    await twice(() => api.act({ act: "dress", ids: [id] }), t.dressed);
    await t.dressed();
    expect(t.provider.creates).toHaveLength(2);
  });

  it("gives a coat back, and says so", async () => {
    const t = await closet();
    const counter = await t.open(true);
    const coat = await counter.visitor.hang("Camel overcoat");
    const { api, twice } = await t.open(false);
    const { key } = await twice(() => api.take(coat));
    expect(await twice(() => api.letGo(key))).toEqual({ gone: true });
    expect((await api.rail()).coats[0]!.state).toBe("rail");
  });

  it("is still the same one a quarter of an hour later, on the same page", async () => {
    const t = await closet();
    const counter = await t.open(true);
    await counter.api.handIn(smallCoat(), null);
    const home = await t.open(false);
    const [coat] = (await home.api.small()).coats;
    const { family } = await home.twice(
      () => home.api.ask(size({ coat: coat!.id })),
      async () => t.clock.advance(15 * MINUTE),
    );
    expect(family).toMatchObject({ status: "ready", coat: { title: "Yellow puffer" } });
  });
});

describe("another press", () => {
  it("is another coat, however much it looks like the last one", async () => {
    const t = await closet();
    const { api, presses } = await t.open(true);
    await api.handIn(smallCoat(), null);
    await api.handIn(smallCoat(), null);
    expect((await api.counter()).small).toHaveLength(2);
    expect(new Set(presses).size).toBe(2);
  });

  it("is one with another photo, or with something else typed", async () => {
    const t = await closet();
    const { api, presses, twice } = await t.open(true);
    const [one, two] = [photo(), photo()];
    const pictures = [one, two];
    await twice(() => api.hang(bigCoat(), pictures.shift()!));
    const titles = ["Rust puffer", "Rust parka"];
    await twice(() => api.hang(bigCoat({ title: titles.shift()! }), one));
    expect(new Set(presses).size).toBe(4);
    expect((await api.counter()).coats).toHaveLength(4);
  });

  it("is one for a coat they have given back meanwhile, on the page of their half", async () => {
    const t = await closet();
    const counter = await t.open(true);
    const coat = await counter.visitor.hang("Camel overcoat");
    const { api, visitor, twice } = await t.open(false);
    await twice(
      () => api.take(coat),
      async () => {
        const [mine] = (await api.rail()).yours;
        await createApi("closet", visitor.fetch).letGo(mine!.key);
        expect((await api.rail()).coats[0]!.state).toBe("rail");
      },
    );
    // Not the old answer about a tag that is gone: it is really kept again.
    const { coats, yours } = await api.rail();
    expect(coats[0]!.state).toBe("mine");
    expect(yours).toHaveLength(1);
  });

  it("starts anew after a no", async () => {
    const t = await closet();
    const { api, visitor } = await t.open(true);
    const first = await visitor.hang("Navy peacoat", { no: "27" });
    const again = () =>
      visitor.fetch("/api/closet/counter/act", { method: "POST", headers: { "content-type": "application/json", [PRESS_HEADER]: uuid(1) }, body: JSON.stringify({ act: "hand-over", no: "28", kept: false }) });
    expect((await again()).status).toBe(404);
    await visitor.hang("Rust puffer", { no: "28" });
    expect((await again()).status).toBe(200);
    // And the same press once more is the same answer, not "there is no such coat".
    expect(await (await again()).json()).toMatchObject({ said: { kind: "handed-over", no: "28" } });
    expect((await api.counter()).coats.map(({ id }) => id)).toEqual([first]);
  });

  it("does not join what somebody else pressed", async () => {
    const t = await closet();
    const [one, two] = [await t.open(false), await t.open(false)];
    const ask = async (visitor: Visitor) => {
      const response = await visitor.fetch("/api/closet/small/ask", { method: "POST", headers: { "content-type": "application/json", [PRESS_HEADER]: uuid(1) }, body: JSON.stringify(size()) });
      return ((await response.json()) as { key: string }).key;
    };
    const key = await ask(one.visitor);
    expect(await ask(one.visitor)).toBe(key);
    expect(await ask(two.visitor)).not.toBe(key);
  });

  it("waits for the first one while that is still being done", async () => {
    const t = await closet();
    const { visitor, api } = await t.open(true);
    const hang = () => {
      const form = new FormData();
      form.append("file", photo(), "photo");
      form.append("coat", JSON.stringify(bigCoat()));
      return visitor.fetch("/api/closet/counter/coats", { method: "POST", headers: { [PRESS_HEADER]: uuid(1) }, body: form });
    };
    const [one, two] = await Promise.all([hang(), hang()]);
    expect([one.status, two.status]).toEqual([201, 201]);
    expect(await one.json()).toEqual(await two.json());
    expect((await api.counter()).coats).toHaveLength(1);
  });
});

describe("the answers a visit is given", () => {
  afterEach(() => void vi.useRealTimers());

  it("last as long as the visit, and go when a family takes its size back", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const t = await closet();
    const { api, session } = await t.open(false);
    const { key } = await api.ask(size());
    vi.advanceTimersByTime(60 * MINUTE);
    expect(session().presses.size).toBe(1);
    await api.family({ key, act: "take-down" });
    expect([...session().presses.keys()].some((press) => press.includes("/small/ask"))).toBe(false);
  });

  it("are the last few only", async () => {
    const t = await closet();
    const { api, session } = await t.open(true);
    for (let n = 0; n < 9; n += 1) await api.handIn(smallCoat(), null);
    expect(session().presses.size).toBeLessThanOrEqual(4);
  });
});
