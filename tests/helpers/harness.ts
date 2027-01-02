/**
 * Test harness: runs the real backend handlers in memory, behind a stand-in
 * "browser" that keeps cookies and sends the headers a real page would.
 * No network is involved anywhere. Nothing here can reach Clothsy.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import type { Lengths } from "@/lib/closet/match";
import { UM_PER_CM } from "@/lib/measure/units";
import { readConfig, type ServerConfig } from "@/lib/server/config";
import { createAppContext, type AppContext } from "@/lib/server/context";
import { SimulationProvider } from "@/lib/server/providers/simulation";
import type { Account, CreateTryOnInput, ImageContentType, TryOnProvider, TryOnState, UploadedImage } from "@/lib/server/providers/types";
import { handle } from "@/lib/server/routes";
import { CONSENT_HEADER, TERMS_DATE, WRITE_HEADER, type CounterDone, type CounterResponse } from "@/lib/shared/contract";

export const ORIGIN = "http://localhost:3000";

export function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(process.cwd(), "tests", "fixtures", name)));
}

export class Clock {
  now = Date.UTC(2026, 11, 24, 12, 0, 0);
  readonly read = () => this.now;
  advance(ms: number): void {
    this.now += ms;
  }
}

export function testConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return { ...readConfig({ NODE_ENV: "test", SAMETAG_SESSION_SECRET: "test-secret" }), ...overrides };
}

export interface Harness {
  ctx: AppContext;
  clock: Clock;
  logs: Array<{ event: string; data: unknown }>;
}

export function makeHarness(options: { config?: Partial<ServerConfig>; provider?: TryOnProvider | null; delayMs?: number; credits?: number; holdMs?: number } = {}): Harness {
  const clock = new Clock();
  const logs: Harness["logs"] = [];
  const config = testConfig(options.config);
  const provider =
    options.provider !== undefined
      ? options.provider
      : new SimulationProvider({ now: clock.read, delayMs: options.delayMs ?? 3500, credits: options.credits ?? 100 });
  // The desk moves only when a test asks something of it: no background timer.
  const ctx = createAppContext({ config, provider, now: clock.read, log: (event, data) => logs.push({ event, data }), deskTimers: false, startWaitMs: 60, holdMs: options.holdMs ?? 0 });
  return { ctx, clock, logs };
}

/** One visitor: a cookie jar plus the headers a same-origin page sends. */
export class Visitor {
  cookie = "";
  readonly requests: Array<{ method: string; path: string }> = [];

  constructor(private readonly ctx: AppContext) {}

  readonly fetch: typeof fetch = async (input, init = {}) => {
    const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init.method ?? "GET").toUpperCase();
    this.requests.push({ method, path: target });
    const headers = new Headers(init.headers);
    if (this.cookie) headers.set("cookie", this.cookie);
    if (method !== "GET") {
      if (!headers.has(WRITE_HEADER)) headers.set(WRITE_HEADER, "1");
      headers.set("origin", ORIGIN);
      headers.set("sec-fetch-site", "same-origin");
    }
    const request = new Request(new URL(target, ORIGIN), { method, headers, body: init.body ?? null });
    const response = await handle(this.ctx, request);
    const set = response.headers.get("set-cookie");
    if (set) {
      const pair = set.split(";")[0]!;
      this.cookie = pair.endsWith("=") ? "" : pair;
    }
    return response;
  };

  /** Low-level call with full control over headers, for the refusal tests. */
  async raw(pathname: string, init: RequestInit & { headers?: Record<string, string> } = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.cookie && !headers.has("cookie")) headers.set("cookie", this.cookie);
    const response = await handle(this.ctx, new Request(new URL(pathname, ORIGIN), { ...init, headers }));
    const set = response.headers.get("set-cookie");
    if (set) {
      const pair = set.split(";")[0]!;
      this.cookie = pair.endsWith("=") ? "" : pair;
    }
    return response;
  }

  async upload(bytes: Uint8Array, options: { terms?: string | null; type?: string; where?: string; coat?: string } = {}): Promise<Response> {
    const form = new FormData();
    form.append("file", new Blob([bytes as BlobPart], { type: options.type ?? "image/jpeg" }), "photo");
    if (options.coat) form.append("coat", options.coat);
    const headers: Record<string, string> = { [WRITE_HEADER]: "1" };
    const terms = options.terms === undefined ? TERMS_DATE : options.terms;
    if (terms !== null) headers[CONSENT_HEADER] = terms;
    return this.fetch(`/api/${options.where ?? "closet"}/photo`, { method: "POST", headers, body: form });
  }

  async uploadOk(bytes: Uint8Array, where = "closet"): Promise<string> {
    const response = await this.upload(bytes, { where });
    if (response.status !== 201) throw new Error(`upload failed: ${response.status} ${await response.text()}`);
    return ((await response.json()) as { photo: string }).photo;
  }

  post(path: string, body: unknown): Promise<Response> {
    return this.fetch(path, { method: "POST", headers: { [WRITE_HEADER]: "1", "content-type": "application/json" }, body: JSON.stringify(body) });
  }

  see(photo: string, coat: string, request: number, where = "closet", extra: Record<string, unknown> = {}): Promise<Response> {
    return this.post(`/api/${where}/tryons`, { photo, coat, terms: TERMS_DATE, requestId: uuid(request), ...extra });
  }

  poll(job: string, where = "closet"): Promise<Response> {
    return this.fetch(`/api/${where}/tryons/${job}`);
  }

  async get<T>(path: string): Promise<T> {
    const response = await this.fetch(path);
    if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
    return (await response.json()) as T;
  }

  /** A volunteer fetches what is kept under this code, and it is put on. */
  async collected(code: string, how: "fits" | "no" | "tries" = "fits", where = "closet"): Promise<CounterDone> {
    const coat = (await this.counter(where)).small.find(({ keptFor }) => keptFor === code);
    return this.act({ act: "collected", code, id: coat!.id, how }, where);
  }

  /** Anything a volunteer does that needs no picture. */
  async act(body: Record<string, unknown>, where = "closet"): Promise<CounterDone> {
    const response = await this.post(`/api/${where}/counter/act`, body);
    if (!response.ok) throw new Error(`${String(body.act)}: ${response.status} ${await response.text()}`);
    return (await response.json()) as CounterDone;
  }

  counter(where = "closet"): Promise<CounterResponse> {
    return this.get<CounterResponse>(`/api/${where}/counter`);
  }

  /** Send a multipart form to the counter, with a picture or without one. */
  form(path: string, name: string, meta: unknown, picture: Uint8Array | null): Promise<Response> {
    const form = new FormData();
    if (picture) form.append("file", new Blob([picture as BlobPart], { type: "image/jpeg" }), "coat");
    form.append(name, JSON.stringify(meta));
    return this.fetch(path, { method: "POST", headers: { [WRITE_HEADER]: "1" }, body: form });
  }

  /** Hang a photographed coat on the real rail and return its id. */
  async hang(title: string, options: { no?: string | null; asks?: boolean; lengths?: Lengths; picture?: Uint8Array | null } = {}): Promise<string> {
    const meta = { title, no: options.no ?? null, lengths: options.lengths ?? cm(84, 56, 108), asks: options.asks ?? true, example: null };
    const response = await this.form("/api/closet/counter/coats", "coat", meta, options.picture === undefined ? fixture("coat.jpg") : options.picture);
    if (response.status !== 201) throw new Error(`hang failed: ${response.status} ${await response.text()}`);
    const done = (await response.json()) as CounterDone;
    return done.said.kind === "hung" ? done.said.id : "";
  }

  async model(until = "2027-06-30"): Promise<Response> {
    return this.form("/api/closet/counter/model", "release", { release: true, terms: TERMS_DATE, until }, fixture("figure.jpg"));
  }
}

/** Under which name the server knows this visit. */
export function sessionOf(visitor: Visitor): string {
  return visitor.cookie.slice(visitor.cookie.indexOf("=") + 1).split(".")[0]!;
}

/** Lengths in centimetres. null: not taped. */
export function cm(sleeve: number | null, width: number | null, back: number | null = null): Lengths {
  const um = (value: number | null) => (value === null ? null : Math.round(value * UM_PER_CM));
  return { sleeveReach: um(sleeve), flatWidth: um(width), backLength: um(back) };
}

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A provider whose every answer the test decides. Stands in for live Clothsy. */
export class ScriptedProvider implements TryOnProvider {
  readonly kind = "live" as const;
  readonly uploads: Array<{ bytes: number; contentType: ImageContentType }> = [];
  readonly creates: Array<{ input: CreateTryOnInput; key: string }> = [];
  readonly gets: string[] = [];
  accountCalls = 0;
  credits = 100;
  private count = 0;

  onUpload: (index: number) => UploadedImage | Promise<UploadedImage> = (index) => ({
    id: `img_${index}`,
    expiresAt: new Date(Date.UTC(2026, 11, 25, 12, 0, 0)).toISOString(),
  });
  onCreate: (input: CreateTryOnInput, key: string, index: number) => TryOnState | Promise<TryOnState> = (_input, _key, index) => ({
    id: `tryon-${index}`,
    status: "pending",
    resultUrl: null,
    message: null,
  });
  onGet: (id: string, index: number) => TryOnState | Promise<TryOnState> = (id) => ({
    id,
    status: "success",
    resultUrl: `https://api.clothsyai.fabricvton.com/i/${id}`,
    message: null,
  });

  async uploadImage(bytes: Uint8Array, contentType: ImageContentType): Promise<UploadedImage> {
    this.uploads.push({ bytes: bytes.byteLength, contentType });
    return this.onUpload(this.uploads.length);
  }

  async createTryOn(input: CreateTryOnInput, key: string): Promise<TryOnState> {
    this.creates.push({ input, key });
    return this.onCreate(input, key, this.creates.length);
  }

  async getTryOn(id: string): Promise<TryOnState> {
    this.gets.push(id);
    this.count += 1;
    return this.onGet(id, this.count);
  }

  async getAccount(): Promise<Account> {
    this.accountCalls += 1;
    return { credits: this.credits, scope: "key" };
  }

  readonly fetched: string[] = [];
  /** By default a small picture that carries Clothsy's label, like the real ones. */
  onFetch: (url: string) => Uint8Array | Promise<Uint8Array> = (url) => labelled(url);

  async fetchResult(url: string): Promise<Uint8Array> {
    this.fetched.push(url);
    return this.onFetch(url);
  }
}

/**
 * A JPEG with an XMP block that says it was made with AI, in the place and
 * the words Clothsy documents. `seed` makes each one a different file.
 */
export function labelled(seed: string, source = "http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia"): Uint8Array {
  const plain = fixture("figure.jpg");
  const xmp = Buffer.from(
    `http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="${source}" test="${seed}"/></rdf:RDF></x:xmpmeta>`,
    "latin1",
  );
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(xmp.length + 2, 2);
  return new Uint8Array(Buffer.concat([plain.subarray(0, 2), head, xmp, plain.subarray(2)]));
}
