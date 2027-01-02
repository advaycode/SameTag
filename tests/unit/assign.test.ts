import { describe, expect, it } from "vitest";

import { assign, type Worth } from "@/lib/closet/assign";

/** The same numbers every time, so a failure can be looked at again. */
function dice(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

type Table = Array<Array<Worth | null>>;

const sum = (table: Table, given: readonly number[]): Worth =>
  given.reduce<Worth>(([a, b], place, person) => [a + table[person]![place]![0], b + table[person]![place]![1]], [0, 0]);

const better = (a: Worth, b: Worth) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);

/** Every way there is, one after the other. */
function best(table: Table): Worth {
  const places = table[0]!.length;
  let found: Worth | null = null;
  const used = new Set<number>();
  const given: number[] = [];
  const go = (person: number): void => {
    if (person === table.length) {
      const worth = sum(table, given);
      if (!found || better(worth, found)) found = worth;
      return;
    }
    for (let place = 0; place < places; place += 1) {
      if (used.has(place) || table[person]![place] === null) continue;
      used.add(place);
      given.push(place);
      go(person + 1);
      given.pop();
      used.delete(place);
    }
  };
  go(0);
  return found!;
}

describe("assign", () => {
  it("finds what trying everything finds, 1500 times", () => {
    const roll = dice(20261231);
    for (let round = 0; round < 1500; round += 1) {
      const people = 1 + roll(5);
      const shared = roll(6);
      const table: Table = Array.from({ length: people }, (_, person) => [
        ...Array.from({ length: shared }, (): Worth | null => (roll(3) === 0 ? null : [roll(4), roll(9) - 4])),
        // A place of their own, for going without.
        ...Array.from({ length: people }, (_, own): Worth | null => (own === person ? [0, 0] : null)),
      ]);
      const { given } = assign(table);
      expect(new Set(given).size).toBe(people);
      expect(given.every((place, person) => table[person]![place] !== null)).toBe(true);
      expect(sum(table, given)).toEqual(best(table));
    }
  });

  it("knows who moves up when one of them goes, as well as doing it all again, 4000 times", () => {
    const roll = dice(99);
    let longest = 0;
    for (let round = 0; round < 4000; round += 1) {
      const people = 2 + roll(5);
      const shared = 1 + roll(5);
      const table: Table = Array.from({ length: people }, (_, person) => [
        ...Array.from({ length: shared }, (): Worth | null => (roll(3) === 0 ? null : [roll(4), roll(9) - 4])),
        ...Array.from({ length: people }, (_, own): Worth | null => (own === person ? [0, 0] : roll(4) === 0 ? [roll(3), roll(5)] : null)),
      ]);
      const { given, without } = assign(table);
      const gone = roll(people);
      const moves = without(gone);
      const after = [...given];
      let free = given[gone]!;
      for (const [person, place] of moves) {
        // Each goes where the one before has just left.
        expect(person).not.toBe(gone);
        expect(place).toBe(free);
        free = after[person]!;
        after[person] = place;
      }
      const rest = (of: readonly number[]) => of.filter((_, person) => person !== gone);
      const others = table.filter((_, person) => person !== gone);
      expect(new Set(rest(after)).size).toBe(people - 1);
      expect(sum(others, rest(after))).toEqual(best(others));
      if (moves.length > 0) expect(better(sum(others, rest(after)), sum(others, rest(given)))).toBe(true);
      longest = Math.max(longest, moves.length);
    }
    expect(longest).toBeGreaterThan(2);
  });

  it("looks at the second number only between equals", () => {
    const table: Table = [
      [[1, -100], [0, 50]],
      [[1, 0], [0, 0]],
    ];
    // Either of them in the first place is worth 1. Together with the second number, it is the one who loses less.
    expect(assign(table).given).toEqual([1, 0]);
  });

  it("answers the same question the same way", () => {
    const table: Table = [
      [[1, 0], [1, 0], [0, 0], null],
      [[1, 0], [1, 0], null, [0, 0]],
    ];
    expect(assign(table).given).toEqual(assign(table).given);
  });

  it("has nothing to do for nobody, and says so when somebody has no place", () => {
    expect(assign([]).given).toEqual([]);
    expect(() => assign([[[1, 0]], [[1, 0]]])).toThrow();
  });

  it("is quick enough for a whole town", () => {
    const roll = dice(7);
    const people = 200;
    const table: Table = Array.from({ length: people }, (_, person) => [
      ...Array.from({ length: 300 }, (): Worth | null => (roll(5) === 0 ? [7 + roll(300), -roll(180)] : null)),
      ...Array.from({ length: people }, (_, own): Worth | null => (own === person ? [0, 0] : null)),
    ]);
    const started = performance.now();
    expect(new Set(assign(table).given).size).toBe(people);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
