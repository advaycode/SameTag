import "server-only";

import type { TryOnProvider } from "./providers/types";

export type BudgetAnswer = "ok" | "cap" | "reserve";

/** How long an answer about the balance, or no answer, counts. */
const FRESH = 30_000;

/**
 * Guards the key's credits. Everything that can start a try-on asks here
 * first: one visitor's picture and a whole rail being dressed alike.
 *
 * - The cap is a ceiling on starts for the life of this process.
 * - The reserve is checked against the real balance, so it also holds after
 *   a restart. Starts made since the balance was last read are subtracted,
 *   and so is every picture that is still being made: whether its credit has
 *   gone already is not documented, and the reserve must hold either way.
 */
export class Budget {
  readonly #provider: TryOnProvider | null;
  readonly #now: () => number;
  readonly #cap: number;
  readonly #floor: number;
  #started = 0;
  /** Started and not finished yet. */
  #open = 0;
  #balance: { credits: number; fetchedAt: number; startedSince: number } | null = null;
  #reading: Promise<void> | null = null;
  #failedAt = -Infinity;

  constructor(options: { provider: TryOnProvider | null; now: () => number; cap: number; floor: number }) {
    this.#provider = options.provider;
    this.#now = options.now;
    this.#cap = options.cap;
    this.#floor = options.floor;
  }

  get started(): number {
    return this.#started;
  }

  /** Pictures that can still be made: by the cap, and by the balance above the reserve once it is known. */
  get left(): number {
    const cap = this.#cap - this.#started;
    return Math.max(0, this.#balance ? Math.min(cap, this.#balance.credits - this.#balance.startedSince - this.#floor) : cap);
  }

  /** A page is being shown. If it would say that nothing is left, or nobody knows, ask in the background. */
  look(): void {
    if (!this.#balance || this.left === 0) void this.credits();
  }

  /** May one more try-on start? Counts it at once when the answer is yes. */
  async reserveOne(): Promise<BudgetAnswer> {
    if (this.#started >= this.#cap) return "cap";
    if (this.#floor > 0) {
      await this.#refresh();
      if (this.#started >= this.#cap) return "cap";
      if (!this.#balance || this.#balance.credits - this.#balance.startedSince <= this.#floor) return "reserve";
    }
    this.#started += 1;
    this.#open += 1;
    if (this.#balance) this.#balance.startedSince += 1;
    return "ok";
  }

  /**
   * Could one more start? Counts nothing. Asked before somebody's photo is
   * sent on, because without a picture to make it has no reason to leave. A
   * balance that cannot be read is not a no.
   */
  async mayStart(): Promise<BudgetAnswer | "empty"> {
    if (this.#started >= this.#cap) return "cap";
    await this.credits();
    if (!this.#balance) return "ok";
    const left = this.#balance.credits - this.#balance.startedSince;
    if (this.#floor > 0 && left <= this.#floor) return "reserve";
    return left <= 0 ? "empty" : "ok";
  }

  /** One that was started before a restart is still being made. */
  resumed(): void {
    this.#open += 1;
  }

  /** A picture that was started has its final answer. */
  finished(): void {
    this.#open = Math.max(0, this.#open - 1);
  }

  /** Give a counted start back, when it never reached the provider. */
  giveBack(): void {
    this.#started = Math.max(0, this.#started - 1);
    this.#open = Math.max(0, this.#open - 1);
    if (this.#balance) this.#balance.startedSince = Math.max(0, this.#balance.startedSince - 1);
  }

  /** The balance as Clothsy last gave it, for the counter. null when unknown. */
  async credits(): Promise<number | null> {
    // When it did not answer a moment ago, nobody waits for it again right away.
    if (!this.#provider || this.#now() - this.#failedAt < FRESH) return null;
    try {
      // A page is not held up when the account is slow. The answer is there the next time.
      await Promise.race([this.#refresh(), new Promise((resolve) => setTimeout(resolve, 1500).unref())]);
    } catch {
      return null;
    }
    return this.#balance?.credits ?? null;
  }

  /** Ask the provider now and return exactly what it says. null when it does not answer. */
  async read(): Promise<number | null> {
    if (!this.#provider) return null;
    try {
      const account = await this.#provider.getAccount();
      this.#balance = { credits: account.credits, fetchedAt: this.#now(), startedSince: this.#open };
      return account.credits;
    } catch {
      return null;
    }
  }

  async #refresh(): Promise<void> {
    if (this.#balance && this.#now() - this.#balance.fetchedAt < FRESH) return;
    this.#reading ??= (async () => {
      try {
        const account = await this.#provider!.getAccount();
        this.#balance = { credits: account.credits, fetchedAt: this.#now(), startedSince: this.#open };
        this.#failedAt = -Infinity;
      } catch (error) {
        this.#failedAt = this.#now();
        throw error;
      }
    })().finally(() => {
      this.#reading = null;
    });
    await this.#reading;
  }
}
