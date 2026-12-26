import { afterEach, describe, expect, it, vi } from "vitest";

import { Budget } from "@/lib/server/budget";

import { Clock, ScriptedProvider } from "../helpers/harness";

function setup(options: { cap?: number; floor?: number; credits?: number } = {}) {
  const clock = new Clock();
  const provider = new ScriptedProvider();
  provider.credits = options.credits ?? 100;
  const budget = new Budget({ provider, now: clock.read, cap: options.cap ?? 1000, floor: options.floor ?? 0 });
  return { clock, provider, budget };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("asking before somebody's photo leaves", () => {
  it("says no at the cap, at the reserve and without credits, and counts nothing", async () => {
    expect(await setup({ cap: 0 }).budget.mayStart()).toBe("cap");
    expect(await setup({ floor: 50, credits: 50 }).budget.mayStart()).toBe("reserve");
    expect(await setup({ credits: 0 }).budget.mayStart()).toBe("empty");

    const { budget } = setup({ cap: 1, credits: 5 });
    for (let n = 0; n < 5; n += 1) expect(await budget.mayStart()).toBe("ok");
    expect(budget.started).toBe(0);
    expect(await budget.reserveOne()).toBe("ok");
    expect(await budget.mayStart()).toBe("cap");
  });

  it("takes off what was started since the balance was read", async () => {
    const { budget } = setup({ credits: 2 });
    expect(await budget.mayStart()).toBe("ok");
    await budget.reserveOne();
    await budget.reserveOne();
    expect(await budget.mayStart()).toBe("empty");
  });

  it("does not turn a balance nobody could read into a no", async () => {
    const { provider, budget } = setup();
    provider.getAccount = async () => {
      throw new Error("down");
    };
    expect(await budget.mayStart()).toBe("ok");
  });
});

describe("the credits on the counter", () => {
  it("does not hold a page up when the account does not answer, and shows it as soon as it does", async () => {
    vi.useFakeTimers();
    const { provider, budget } = setup();
    let answer = () => {};
    provider.getAccount = () =>
      new Promise((resolve) => {
        answer = () => resolve({ credits: 77, scope: "key" });
      });
    let shown: number | null | undefined;
    const page = budget.credits().then((credits) => (shown = credits));
    await vi.advanceTimersByTimeAsync(1499);
    expect(shown).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await page;
    expect(shown).toBeNull();
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(await budget.credits()).toBe(77);
  });

  it("asks the account once in half a minute, however many look", async () => {
    const { clock, provider, budget } = setup();
    await Promise.all([budget.credits(), budget.credits(), budget.mayStart()]);
    clock.advance(29_000);
    await budget.credits();
    expect(provider.accountCalls).toBe(1);
    clock.advance(1000);
    await budget.credits();
    expect(provider.accountCalls).toBe(2);
  });
});

describe("how many pictures are left, for the page", () => {
  it("is the smaller of what the cap and the balance above the reserve leave", async () => {
    const { budget } = setup({ cap: 40, floor: 50, credits: 53 });
    // Nobody has asked Clothsy yet.
    expect(budget.left).toBe(40);
    await budget.credits();
    expect(budget.left).toBe(3);
    await budget.reserveOne();
    expect(budget.left).toBe(2);
    expect(setup({ cap: 0 }).budget.left).toBe(0);
  });

  it("asks when it does not know, or when nothing is left, and otherwise leaves Clothsy alone", async () => {
    const { clock, provider, budget } = setup({ credits: 1 });
    budget.look();
    await vi.waitFor(() => expect(budget.left).toBe(1));
    clock.advance(60_000);
    budget.look();
    expect(provider.accountCalls).toBe(1);
    await budget.reserveOne();
    expect(budget.left).toBe(0);
    provider.credits = 20;
    budget.look();
    budget.look();
    await vi.waitFor(() => expect(budget.left).toBeGreaterThan(10));
    expect(provider.accountCalls).toBe(2);
  });

  it("does not ask an account that is down more than twice a minute", async () => {
    const { clock, provider, budget } = setup();
    let calls = 0;
    provider.getAccount = async () => {
      calls += 1;
      throw new Error("down");
    };
    for (let n = 0; n < 10; n += 1) expect(await budget.credits()).toBeNull();
    expect(calls).toBe(1);
    clock.advance(30_000);
    expect(await budget.credits()).toBeNull();
    expect(calls).toBe(2);
    expect(budget.left).toBe(1000);
  });
});

describe("the reserve", () => {
  it("counts a picture that was started before a restart, until it is finished", async () => {
    const { clock, budget } = setup({ floor: 50, credits: 52 });
    budget.resumed();
    // 52 are left, and one of them is already spoken for.
    expect(await budget.reserveOne()).toBe("ok");
    expect(await budget.reserveOne()).toBe("reserve");
    budget.finished();
    budget.finished();
    clock.advance(30_000);
    expect(await budget.reserveOne()).toBe("ok");
  });
});
