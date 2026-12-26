import { describe, expect, it } from "vitest";

import { CLOTHSY_BASE_URL, ClothsyProvider } from "@/lib/server/providers/clothsy";
import { ProviderError } from "@/lib/server/providers/types";

/**
 * The network boundary is mocked. These tests never reach Clothsy and spend
 * no credit. They check the adapter against the documented contract.
 */

const KEY = "clothsy_live_TESTKEY_never_real";

interface Call {
  url: string;
  method: string;
  headers: Headers;
  body: BodyInit | null | undefined;
}

type Reply = Response | Error | (() => Response);

function mockFetch(replies: Reply[]) {
  const calls: Call[] = [];
  const impl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body });
    const reply = replies.shift();
    if (!reply) throw new Error("unexpected extra request");
    if (reply instanceof Error) throw reply;
    return typeof reply === "function" ? reply() : reply;
  }) as typeof fetch;
  return { impl, calls };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function provider(replies: Reply[], options: { maxInlineWaitSeconds?: number } = {}) {
  const { impl, calls } = mockFetch(replies);
  const sleeps: number[] = [];
  const instance = new ClothsyProvider({
    apiKey: KEY,
    fetch: impl,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0.5,
    ...options,
  });
  return { instance, calls, sleeps };
}

const INPUT = { personImageId: "img_person", garmentImageId: "img_garment", title: "Blue oxford button-up shirt", consent: true as const };
const IDEM = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("upload image", () => {
  it("posts one multipart field named file with the bearer key", async () => {
    const { instance, calls } = provider([json(201, { id: "img_abc", expiresAt: "2026-12-25T12:00:00.000Z" })]);
    const result = await instance.uploadImage(new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), "image/jpeg");
    expect(result).toEqual({ id: "img_abc", expiresAt: "2026-12-25T12:00:00.000Z" });

    const call = calls[0]!;
    expect(call.url).toBe(`${CLOTHSY_BASE_URL}/images`);
    expect(call.method).toBe("POST");
    expect(call.headers.get("authorization")).toBe(`Bearer ${KEY}`);
    // fetch must set the boundary itself, so no content-type is given by hand.
    expect(call.headers.has("content-type")).toBe(false);
    expect(call.body).toBeInstanceOf(FormData);
    const form = call.body as FormData;
    expect([...form.keys()]).toEqual(["file"]);
    const file = form.get("file") as File;
    expect(file.type).toBe("image/jpeg");
    expect(file.size).toBe(6);
  });

  it("rejects a response that is not in the documented shape", async () => {
    const { instance } = provider([json(201, { ok: true })]);
    await expect(instance.uploadImage(new Uint8Array(4), "image/png")).rejects.toMatchObject({ code: "BAD_PROVIDER_RESPONSE" });
  });

  it("does not retry an unsupported or oversized image", async () => {
    const first = provider([json(400, { error: "nope", code: "UNSUPPORTED_IMAGE" })]);
    await expect(first.instance.uploadImage(new Uint8Array(4), "image/png")).rejects.toMatchObject({ status: 400, code: "UNSUPPORTED_IMAGE" });
    expect(first.calls).toHaveLength(1);
    const second = provider([json(413, { error: "big", code: "IMAGE_TOO_LARGE" })]);
    await expect(second.instance.uploadImage(new Uint8Array(4), "image/png")).rejects.toMatchObject({ status: 413, code: "IMAGE_TOO_LARGE" });
    expect(second.calls).toHaveLength(1);
  });
});

describe("create try-on", () => {
  it("sends exactly the documented JSON with an Idempotency-Key", async () => {
    const { instance, calls } = provider([json(202, { id: "7f3c", status: "pending", pollUrl: "/api/v1/tryons/7f3c" })]);
    const result = await instance.createTryOn(INPUT, IDEM);
    expect(result).toEqual({ id: "7f3c" });

    const call = calls[0]!;
    expect(call.url).toBe(`${CLOTHSY_BASE_URL}/tryons`);
    expect(call.method).toBe("POST");
    expect(call.headers.get("idempotency-key")).toBe(IDEM);
    expect(call.headers.get("content-type")).toBe("application/json");
    expect(call.headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(call.body as string)).toEqual({
      personImageId: "img_person",
      garmentImageId: "img_garment",
      title: "Blue oxford button-up shirt",
      consent: true,
    });
  });

  it("takes nothing but the id, because an order that is sent again is answered with how it is doing today", async () => {
    for (const today of [{ status: "success", resultUrl: null }, { status: "success", resultUrl: "https://api.clothsyai.fabricvton.com/i/abc" }, { status: "failed", message: "It did not finish." }, {}]) {
      const { instance } = provider([json(200, { id: "7f3c", ...today })]);
      await expect(instance.createTryOn(INPUT, IDEM)).resolves.toEqual({ id: "7f3c" });
    }
    const { instance } = provider([json(202, { status: "pending" })]);
    await expect(instance.createTryOn(INPUT, IDEM)).rejects.toMatchObject({ status: 502, code: "BAD_PROVIDER_RESPONSE" });
  });

  it("refuses a malformed idempotency key before any request", async () => {
    const { instance, calls } = provider([]);
    await expect(instance.createTryOn(INPUT, "short")).rejects.toThrow(/Idempotency key/);
    await expect(instance.createTryOn(INPUT, "has spaces in the key")).rejects.toThrow(/Idempotency key/);
    expect(calls).toHaveLength(0);
  });

  it("refuses to send without consent", async () => {
    const { instance, calls } = provider([]);
    await expect(instance.createTryOn({ ...INPUT, consent: false as unknown as true }, IDEM)).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    expect(calls).toHaveLength(0);
  });

  it("retries 500, 502 and 503 with the same key and identical body, with bounded backoff", async () => {
    const { instance, calls, sleeps } = provider([
      json(503, { error: "busy", code: "UNAVAILABLE" }),
      json(502, { error: "start failed", code: "START_FAILED" }),
      json(202, { id: "ok", status: "pending", pollUrl: "/x" }),
    ]);
    await expect(instance.createTryOn(INPUT, IDEM)).resolves.toMatchObject({ id: "ok" });
    expect(calls).toHaveLength(3);
    expect(new Set(calls.map((call) => call.headers.get("idempotency-key")))).toEqual(new Set([IDEM]));
    expect(new Set(calls.map((call) => call.body))).toHaveProperty("size", 1);
    expect(sleeps).toEqual([750, 1500]); // 1 s and 2 s, jittered to 75%
    expect(Math.max(...sleeps)).toBeLessThanOrEqual(4000);
  });

  it("retries after a dropped connection with the same key, then gives up cleanly", async () => {
    const ok = provider([new TypeError("fetch failed"), json(202, { id: "ok", status: "pending" })]);
    await expect(ok.instance.createTryOn(INPUT, IDEM)).resolves.toMatchObject({ id: "ok" });
    expect(ok.calls.map((call) => call.headers.get("idempotency-key"))).toEqual([IDEM, IDEM]);

    const down = provider([new TypeError("fetch failed"), new TypeError("fetch failed"), new TypeError("fetch failed")]);
    const error = await down.instance.createTryOn(INPUT, IDEM).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ status: 504, code: "NETWORK" });
    expect(down.calls).toHaveLength(3);
    expect(String((error as Error).message)).not.toContain(KEY);
  });

  it("waits out a short Retry-After and hands a long one to the caller", async () => {
    const short = provider([json(429, { error: "slow down", code: "RATE_LIMITED" }, { "retry-after": "2" }), json(202, { id: "ok", status: "pending" })]);
    await expect(short.instance.createTryOn(INPUT, IDEM)).resolves.toMatchObject({ id: "ok" });
    expect(short.sleeps).toEqual([2000]);

    const long = provider([json(429, { error: "slow down", code: "RATE_LIMITED" }, { "retry-after": "30" })]);
    await expect(long.instance.createTryOn(INPUT, IDEM)).rejects.toMatchObject({ status: 429, code: "RATE_LIMITED", retryAfterSeconds: 30 });
    expect(long.calls).toHaveLength(1);
    expect(long.sleeps).toEqual([]);
  });

  it.each([
    [400, "INVALID_IMAGE_ID"],
    [401, "INVALID_API_KEY"],
    [402, "INSUFFICIENT_CREDITS"],
    [403, "CONSENT_REQUIRED"],
    [413, "IMAGE_TOO_LARGE"],
    [422, "PERSON_PHOTO_REJECTED"],
    [422, "GARMENT_REJECTED"],
    [422, "IMAGE_REJECTED"],
  ])("never retries %i %s unchanged", async (status, code) => {
    const { instance, calls, sleeps } = provider([json(status, { error: "no", code })]);
    await expect(instance.createTryOn(INPUT, IDEM)).rejects.toMatchObject({ status, code });
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("falls back to a code from the status when the body has none", async () => {
    const { instance } = provider([new Response("oops", { status: 402 })]);
    await expect(instance.createTryOn(INPUT, IDEM)).rejects.toMatchObject({ status: 402, code: "INSUFFICIENT_CREDITS" });
  });
});

describe("get try-on", () => {
  it("reads a pending, a finished and a failed try-on", async () => {
    const { instance, calls } = provider([
      json(200, { id: "t1", status: "pending", resultUrl: null }),
      json(200, { id: "t1", status: "success", resultUrl: "https://api.clothsyai.fabricvton.com/i/abc" }),
      json(200, { id: "t1", status: "failed", resultUrl: null, message: "That try-on did not finish. Your credit has been returned." }),
    ]);
    await expect(instance.getTryOn("t1")).resolves.toEqual({ id: "t1", status: "pending", resultUrl: null, message: null });
    await expect(instance.getTryOn("t1")).resolves.toEqual({ id: "t1", status: "success", resultUrl: "https://api.clothsyai.fabricvton.com/i/abc", message: null });
    // HTTP 200 with status failed is a failure, not a success.
    await expect(instance.getTryOn("t1")).resolves.toEqual({
      id: "t1",
      status: "failed",
      resultUrl: null,
      message: "That try-on did not finish. Your credit has been returned.",
    });
    expect(calls[0]!.url).toBe(`${CLOTHSY_BASE_URL}/tryons/t1`);
    expect(calls[0]!.method).toBe("GET");
  });

  it("treats success without a result link as a provider fault", async () => {
    const { instance } = provider([json(200, { id: "t1", status: "success", resultUrl: null })]);
    await expect(instance.getTryOn("t1")).rejects.toMatchObject({ code: "BAD_PROVIDER_RESPONSE" });
  });

  it("refuses ids that could change the request path", async () => {
    const { instance, calls } = provider([]);
    await expect(instance.getTryOn("../account")).rejects.toMatchObject({ status: 404 });
    await expect(instance.getTryOn("a/b")).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });

  it("reports 404 and 429 without retrying forever", async () => {
    const missing = provider([json(404, { error: "none", code: "NOT_FOUND" })]);
    await expect(missing.instance.getTryOn("gone")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
    const limited = provider([json(429, { error: "slow", code: "RATE_LIMITED" }, { "retry-after": "9" })]);
    await expect(limited.instance.getTryOn("t1")).rejects.toMatchObject({ status: 429, retryAfterSeconds: 9 });
    expect(limited.calls).toHaveLength(1);
  });
});

describe("a finished picture", () => {
  const LINK = "https://api.clothsyai.fabricvton.com/i/abc";
  const file = (status = 200, headers: Record<string, string> = {}) => new Response(status === 200 ? new Uint8Array([1, 2, 3]) : null, { status, headers });

  it("is fetched without the key, byte for byte", async () => {
    const { instance, calls } = provider([file()]);
    expect([...(await instance.fetchResult(LINK))]).toEqual([1, 2, 3]);
    expect(calls[0]!.url).toBe(LINK);
    expect(calls[0]!.headers.has("authorization")).toBe(false);
  });

  it("follows a link only as long as every step stays on an expected host", async () => {
    const good = provider([file(302, { location: "https://files.fabricvton.com/x.jpg" }), file()]);
    await expect(good.instance.fetchResult(LINK)).resolves.toHaveLength(3);
    const bad = provider([file(302, { location: "http://169.254.169.254/latest" })]);
    // Which host it was, for the log. The rest of a link is nobody's business.
    await expect(bad.instance.fetchResult(LINK)).rejects.toMatchObject({ code: "RESULT_BLOCKED", host: "169.254.169.254" });
    expect(bad.calls).toHaveLength(1);
    const other = provider([]);
    await expect(other.instance.fetchResult("https://evil.example/i/abc")).rejects.toMatchObject({ code: "RESULT_BLOCKED" });
    expect(other.calls).toHaveLength(0);
  });

  it("asks again when a link does not work yet, before it calls it expired", async () => {
    const soon = provider([file(404), file()]);
    await expect(soon.instance.fetchResult(LINK)).resolves.toHaveLength(3);
    expect(soon.sleeps).toEqual([750]);
    const dead = provider([file(410), file(410), file(410)]);
    await expect(dead.instance.fetchResult(LINK)).rejects.toMatchObject({ code: "RESULT_EXPIRED" });
    expect(dead.calls).toHaveLength(3);
    expect(dead.sleeps).toEqual([750, 1500]);
  });

  it("waits out a busy moment, and does not repeat what can only fail again", async () => {
    const busy = provider([file(503, { "retry-after": "3" }), file()]);
    await expect(busy.instance.fetchResult(LINK)).resolves.toHaveLength(3);
    expect(busy.sleeps).toEqual([3000]);
    const large = provider([file(200, { "content-length": "99000000" })]);
    await expect(large.instance.fetchResult(LINK)).rejects.toMatchObject({ code: "RESULT_TOO_LARGE" });
    expect(large.calls).toHaveLength(1);
  });
});

describe("account", () => {
  it("reads credits and scope", async () => {
    const { instance, calls } = provider([json(200, { credits: 42, scope: "key" })]);
    await expect(instance.getAccount()).resolves.toEqual({ credits: 42, scope: "key" });
    expect(calls[0]!.url).toBe(`${CLOTHSY_BASE_URL}/account`);
  });

  it("reports a bad key as 401 without leaking it", async () => {
    const { instance } = provider([json(401, { error: "The key is missing, malformed or revoked.", code: "INVALID_API_KEY" })]);
    const error = (await instance.getAccount().catch((caught: unknown) => caught)) as ProviderError;
    expect(error).toMatchObject({ status: 401, code: "INVALID_API_KEY" });
    expect(JSON.stringify({ ...error, message: error.message })).not.toContain(KEY);
  });

  it("will not be built without a key", () => {
    expect(() => new ClothsyProvider({ apiKey: "" })).toThrow();
  });
});
