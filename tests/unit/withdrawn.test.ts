import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { Budget } from "@/lib/server/budget";
import { Desk } from "@/lib/server/desk";
import { intakeImage } from "@/lib/server/image-intake";
import { ClothsyProvider } from "@/lib/server/providers/clothsy";
import { ProviderError } from "@/lib/server/providers/types";
import { Uploads } from "@/lib/server/uploads";

import { Clock, ScriptedProvider } from "../helpers/harness";

/** "Remove my photo" is a promise. Nothing of theirs is sent after it. */

function setup() {
  const clock = new Clock();
  const provider = new ScriptedProvider();
  const budget = new Budget({ provider, now: clock.read, cap: 100, floor: 0 });
  const desk = new Desk({ provider, uploads: new Uploads({ now: clock.read }), budget, now: clock.read, log: () => undefined, timers: false });
  const see = (n: number) =>
    desk.submit({
      lane: "visitor",
      idempotencyKey: `key-visitor-${n}-xxxx`,
      person: { imageId: `img_visitor_${n}` },
      garment: { key: "coat", load: async () => ({ bytes: new Uint8Array(8), contentType: "image/jpeg" }) },
      title: "Coat",
    });
  return { clock, provider, budget, desk, see };
}

describe("somebody takes their yes back", () => {
  it("while they wait for a free slot: their photo is never used", async () => {
    const t = setup();
    for (let n = 0; n < 11; n += 1) t.see(n);
    const last = t.see(11);
    await t.desk.tick();
    expect(last.phase).toBe("queued");
    t.desk.forget([last.id]);
    t.clock.advance(5 * 60_000);
    await t.desk.tick();
    expect(t.provider.creates).toHaveLength(11);
    expect(t.provider.creates.some(({ input }) => input.personImageId === "img_visitor_11")).toBe(false);
    expect(t.desk.get(last.id)).toBeNull();
  });

  it("while a failed start waits to be repeated: it is not repeated", async () => {
    const t = setup();
    t.provider.onCreate = () => {
      throw new ProviderError(503, "UNAVAILABLE", "busy");
    };
    const job = t.see(1);
    await t.desk.tick();
    expect(t.provider.creates).toHaveLength(1);
    t.desk.forget([job.id]);
    t.clock.advance(60_000);
    await t.desk.tick();
    expect(t.provider.creates).toHaveLength(1);
    expect(t.budget.started).toBe(0);
  });

  it("while the coat is still being sent: the try-on is not started", async () => {
    const t = setup();
    let arrive = () => {};
    const slow = new Promise<void>((resolve) => (arrive = resolve));
    const upload = t.provider.onUpload;
    t.provider.onUpload = async (index) => {
      await slow;
      return upload(index);
    };
    const job = t.see(1);
    const work = t.desk.tick();
    t.desk.forget([job.id]);
    arrive();
    await work;
    expect(t.provider.creates).toHaveLength(0);
    expect(job.phase).toBe("refused");
  });

  it("while it is being made: nobody asks for the picture any more", async () => {
    const t = setup();
    const job = t.see(1);
    await t.desk.tick();
    expect(job.phase).toBe("making");
    t.desk.forget([job.id]);
    t.clock.advance(60_000);
    await t.desk.tick();
    expect(t.provider.gets).toEqual([]);
    expect(job.resultUrl).toBeNull();
    await job.finished;
  });

  it("while the photo is being sent: it is not sent a second time", async () => {
    const left = new AbortController();
    let sent = 0;
    const clothsy = new ClothsyProvider({
      apiKey: "test",
      sleep: async () => undefined,
      fetch: async () => {
        sent += 1;
        left.abort();
        return new Response("{}", { status: 503 });
      },
    });
    await expect(clothsy.uploadImage(new Uint8Array(4), "image/png", left.signal)).rejects.toMatchObject({ code: "WITHDRAWN" });
    expect(sent).toBe(1);
  });
});

it("refuses a small file that unpacks to a very big picture", async () => {
  const flat = async (side: number) => new Uint8Array(await sharp({ create: { width: side, height: side, channels: 3, background: "#888" } }).png().toBuffer());
  const big = await flat(4400);
  expect(big.byteLength).toBeLessThan(400_000);
  expect(await intakeImage(big)).toMatchObject({ ok: false, code: "IMAGE_TOO_LARGE" });
  expect(await intakeImage(await flat(3900))).toMatchObject({ ok: true, width: 2000 });
});
