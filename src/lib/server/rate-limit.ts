import "server-only";

export type LimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

/** Sliding-window counter, in memory, with a bounded number of keys. */
export class RateLimiter {
  readonly #hits = new Map<string, number[]>();
  readonly #now: () => number;
  readonly #maxKeys: number;

  constructor(options: { now?: () => number; maxKeys?: number } = {}) {
    this.#now = options.now ?? Date.now;
    this.#maxKeys = options.maxKeys ?? 100_000;
  }

  /** Would one more hit be allowed? Does not record it. */
  peek(key: string, limit: number, windowMs: number): LimitResult {
    const now = this.#now();
    const recent = (this.#hits.get(key) ?? []).filter((time) => now - time < windowMs);
    if (recent.length < limit) return { ok: true };
    const oldest = recent[0] ?? now;
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) };
  }

  /** Record a hit if allowed. */
  take(key: string, limit: number, windowMs: number): LimitResult {
    const now = this.#now();
    const recent = (this.#hits.get(key) ?? []).filter((time) => now - time < windowMs);
    if (recent.length >= limit) {
      this.#hits.set(key, recent);
      const oldest = recent[0] ?? now;
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) };
    }
    recent.push(now);
    this.#hits.set(key, recent);
    if (this.#hits.size > this.#maxKeys) this.#evict(now);
    return { ok: true };
  }

  #evict(now: number): void {
    for (const [key, times] of this.#hits) {
      const last = times[times.length - 1];
      if (last === undefined || now - last > 10 * 60 * 1000) this.#hits.delete(key);
    }
    // Still too many: drop the oldest keys outright.
    while (this.#hits.size > this.#maxKeys) {
      const first = this.#hits.keys().next();
      if (first.done) break;
      this.#hits.delete(first.value);
    }
  }
}

export const MINUTE = 60_000;

/**
 * What one visitor, or everybody together, may ask of this server in a
 * minute. What this server asks of Clothsy is the desk's business: see
 * DESK_LIMITS.
 */
export const LIMITS = {
  uploadsPerSession: 10,
  /** Photos only. The desk adds at most 11 coats and the volunteer: 30 of 30. */
  uploadsGlobal: 18,
  startsPerSession: 6,
  /** Nothing is paid for in practice, and everybody wants to see the whole rail on. */
  practiceStartsPerSession: 20,
  /** Answered from memory, so these can be generous. */
  readsPerJob: 90,
  readsPerSession: 280,
  codeTriesPerSession: 5,
  codeTriesGlobal: 30,
  /** Keeping a coat, asking for a size, looking at a private link. */
  smallActsPerSession: 20,
  smallActsGlobal: 200,
  /** Photos of coats. Cutting one out takes this server about a second. */
  coatPhotosPerSession: 20,
  coatPhotosGlobal: 40,
} as const;

/** Sizes one visitor may leave with the closet. A family rarely has more. */
export const MAX_ASKS = 5;
/** Kids one visitor may bring into the coat pool. As many as go on one link: somebody may look after a whole house, and nobody asks who they are. */
export const MAX_HOOKS = 12;
