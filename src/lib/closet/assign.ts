/**
 * The assignment problem, solved exactly: everybody gets one place, no place
 * is given twice, and all of them together are worth as much as they can be.
 *
 * It is the Hungarian method in its shortest-path form, which takes at most
 * people × people × places steps. Nothing in here knows what a coat is.
 */

/** What a place is worth to somebody. The first number decides, and the second only between equals. */
export type Worth = readonly [first: number, then: number];

export interface Assignment {
  /** The place of each person. */
  given: number[];
  /**
   * What if this person went away, and left their place to the others? Who
   * then moves where, each into the place that the one before has just left,
   * so that all of them together are again as well off as they can be. Nobody
   * moves for nothing. Answered from what is known already, so it is quick.
   */
  without: (person: number) => Array<readonly [person: number, place: number]>;
}

/**
 * `worth[person][place]`, and null where that place is not for them. There
 * has to be a way to give everybody a place, so whoever may also go without
 * needs one of their own that stands for it.
 *
 * Whole numbers only: then every sum in here is exact. The same question
 * always gets the same answer, also when there are several that are as good.
 */
export function assign(worth: ReadonlyArray<ReadonlyArray<Worth | null>>): Assignment {
  const people = worth.length;
  const places = worth[0]?.length ?? 0;
  // Row 0 and column 0 are where a new person stands until they have a place.
  const holds = new Int32Array(places + 1);
  const from = new Int32Array(places + 1);
  // What each person and each place has been charged so far, in both numbers.
  const [person1, person2] = [new Float64Array(people + 1), new Float64Array(people + 1)];
  const [place1, place2] = [new Float64Array(places + 1), new Float64Array(places + 1)];

  for (let next = 1; next <= people; next += 1) {
    holds[0] = next;
    let at = 0;
    const [least1, least2] = [new Float64Array(places + 1).fill(Infinity), new Float64Array(places + 1).fill(Infinity)];
    const seen = new Uint8Array(places + 1);
    // Until a place is reached that nobody holds, each holder on the way is asked where else they could go.
    do {
      seen[at] = 1;
      const person = holds[at]!;
      const row = worth[person - 1]!;
      let [step1, step2, to] = [Infinity, Infinity, 0];
      for (let place = 1; place <= places; place += 1) {
        if (seen[place]) continue;
        const value = row[place - 1];
        if (value) {
          const cost1 = -value[0] - person1[person]! - place1[place]!;
          const cost2 = -value[1] - person2[person]! - place2[place]!;
          if (cost1 < least1[place]! || (cost1 === least1[place] && cost2 < least2[place]!)) {
            least1[place] = cost1;
            least2[place] = cost2;
            from[place] = at;
          }
        }
        if (least1[place]! < step1 || (least1[place] === step1 && least2[place]! < step2)) {
          step1 = least1[place]!;
          step2 = least2[place]!;
          to = place;
        }
      }
      if (to === 0) throw new Error("Somebody here has no place at all.");
      for (let place = 0; place <= places; place += 1) {
        if (seen[place]) {
          person1[holds[place]!]! += step1;
          person2[holds[place]!]! += step2;
          place1[place]! -= step1;
          place2[place]! -= step2;
        } else {
          least1[place]! -= step1;
          least2[place]! -= step2;
        }
      }
      at = to;
    } while (holds[at] !== 0);
    // Everybody on the way moves on by one.
    while (at !== 0) {
      const before = from[at]!;
      holds[at] = holds[before]!;
      at = before;
    }
  }

  const given = new Array<number>(people).fill(-1);
  for (let place = 1; place <= places; place += 1) if (holds[place]) given[holds[place]! - 1] = place - 1;

  /*
   * After what everybody has been charged, no other place is worth more to
   * anybody than the one they have. So the way from the free place to the last
   * one that is left is a shortest path between people, and what it is worth
   * in the end is how much less the last place was charged than the first.
   */
  const without = (gone: number) => {
    const empty = given[gone]! + 1;
    const [far1, far2] = [new Float64Array(people).fill(Infinity), new Float64Array(people).fill(Infinity)];
    /** Who has left the place that this person moves into. */
    const after = new Int32Array(people).fill(-1);
    const seen = new Uint8Array(people);
    seen[gone] = 1;
    let [free, way1, way2, last] = [empty, 0, 0, -1];
    let [best1, best2, end] = [-place1[empty]!, -place2[empty]!, -1];
    for (;;) {
      let to = -1;
      for (let person = 0; person < people; person += 1) {
        if (seen[person]) continue;
        const value = worth[person]![free - 1];
        if (value) {
          const cost1 = way1 - value[0] - person1[person + 1]! - place1[free]!;
          const cost2 = way2 - value[1] - person2[person + 1]! - place2[free]!;
          if (cost1 < far1[person]! || (cost1 === far1[person] && cost2 < far2[person]!)) {
            far1[person] = cost1;
            far2[person] = cost2;
            after[person] = last;
          }
        }
        if (far1[person]! < Infinity && (to < 0 || far1[person]! < far1[to]! || (far1[person] === far1[to] && far2[person]! < far2[to]!))) to = person;
      }
      if (to < 0) break;
      seen[to] = 1;
      [free, way1, way2, last] = [given[to]! + 1, far1[to]!, far2[to]!, to];
      const [all1, all2] = [way1 - place1[free]!, way2 - place2[free]!];
      if (all1 < best1 || (all1 === best1 && all2 < best2)) [best1, best2, end] = [all1, all2, to];
    }
    const moves: Array<readonly [number, number]> = [];
    for (let person = end; person >= 0; person = after[person]!) moves.unshift([person, after[person]! < 0 ? given[gone]! : given[after[person]!]!]);
    return moves;
  };
  return { given, without };
}
