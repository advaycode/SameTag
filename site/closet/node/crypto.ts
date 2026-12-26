/**
 * The few things the closet wants from node:crypto. The browser has a SHA-256
 * of its own, but only one that answers later, and the closet asks at once.
 */
import { newId } from "@/lib/client/id";

import { Bytes } from "./bytes";

const primes: number[] = [];
for (let n = 2; primes.length < 64; n += 1) if (primes.every((prime) => n % prime !== 0)) primes.push(n);
/** The first 32 bits behind the point, which is how SHA-256 chose its constants. */
const behindThePoint = (value: number) => ((value % 1) * 2 ** 32) >>> 0;
const START = primes.slice(0, 8).map((prime) => behindThePoint(Math.sqrt(prime)));
const K = Uint32Array.from(primes, (prime) => behindThePoint(Math.cbrt(prime)));

const turn = (value: number, by: number) => (value >>> by) | (value << (32 - by));

function sha256(message: Uint8Array): Bytes {
  const tail = message.length % 64;
  const whole = message.length - tail;
  const end = new Uint8Array(tail < 56 ? 64 : 128);
  end.set(message.subarray(whole));
  end[tail] = 0x80;
  const bits = new DataView(end.buffer);
  bits.setUint32(end.length - 8, Math.floor(message.length / 2 ** 29));
  bits.setUint32(end.length - 4, (message.length << 3) >>> 0);

  const h = Uint32Array.from(START);
  const w = new Uint32Array(64);
  const blocks = (bytes: Uint8Array, length: number) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let at = 0; at < length; at += 64) {
      for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(at + i * 4);
      for (let i = 16; i < 64; i += 1) {
        const a = w[i - 15]!;
        const b = w[i - 2]!;
        w[i] = w[i - 16]! + (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) + w[i - 7]! + (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10));
      }
      let [a, b, c, d, e, f, g, last] = h as unknown as [number, number, number, number, number, number, number, number];
      for (let i = 0; i < 64; i += 1) {
        const one = (last + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0;
        const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        [last, g, f, e, d, c, b, a] = [g, f, e, (d + one) | 0, c, b, a, (one + two) | 0];
      }
      [a, b, c, d, e, f, g, last].forEach((value, i) => (h[i] = h[i]! + value));
    }
  };
  blocks(message, whole);
  blocks(end, end.length);

  const out = new Bytes(32);
  const view = new DataView(out.buffer);
  h.forEach((value, i) => view.setUint32(i * 4, value));
  return out;
}

const bytesOf = (data: string | Uint8Array) => (typeof data === "string" ? new TextEncoder().encode(data) : data);

function joined(parts: readonly Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0]!;
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

class Digest {
  readonly #parts: Uint8Array[] = [];
  readonly #finish: (message: Uint8Array) => Bytes;

  constructor(finish: (message: Uint8Array) => Bytes) {
    this.#finish = finish;
  }

  update(data: string | Uint8Array): this {
    this.#parts.push(bytesOf(data));
    return this;
  }

  digest(): Bytes;
  digest(as: "hex" | "base64url"): string;
  digest(as?: "hex" | "base64url"): Bytes | string {
    const out = this.#finish(joined(this.#parts));
    return as ? out.toString(as) : out;
  }
}

/** SHA-256 is the only one anybody asks for here, and the types see to it that it stays that way. */
export const createHash = (...[]: ["sha256"]) => new Digest(sha256);

export function createHmac(_: "sha256", secret: string): Digest {
  const given = bytesOf(secret);
  const key = new Uint8Array(64);
  key.set(given.length > 64 ? sha256(given) : given);
  const pad = (value: number) => key.map((byte) => byte ^ value);
  return new Digest((message) => sha256(joined([pad(0x5c), sha256(joined([pad(0x36), message]))])));
}

export const randomBytes = (length: number): Bytes => crypto.getRandomValues(new Bytes(length));
export const randomUUID = newId;

export function randomInt(from: number, to?: number): number {
  const [least, end] = to === undefined ? [0, from] : [from, to];
  const range = end - least;
  // What is left over at the top would make the first few numbers more likely.
  const fair = 2 ** 32 - (2 ** 32 % range);
  for (;;) {
    const [value = 0] = crypto.getRandomValues(new Uint32Array(1));
    if (value < fair) return least + (value % range);
  }
}

export const timingSafeEqual = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.reduce((off, value, i) => off | (value ^ b[i]!), 0) === 0;
