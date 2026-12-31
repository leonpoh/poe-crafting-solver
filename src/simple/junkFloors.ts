import { rollFloorOf } from '../../packages/optimizer/src/markovRolls.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { decodeState, FLAG_JUNK_PREFIX, FLAG_JUNK_SUFFIX, FRAC_JUNK_PREFIX, FRAC_JUNK_SUFFIX, has, popcount } from '../../packages/optimizer/src/markovState.ts';

// THE FLOORS A STEP'S ORBS ROLLED ITS JUNK AT (2026-12-29), on the side the step asks nothing of, followed along the walk of
// its endings (carry.ts `endingRounds`). A Perfect Exalted Orb's junk is far more often a high Life than a plain one's, and
// step 2 reads from it how often that junk is a mod it wants. The junk on that side is all alike to the step's plan, so a
// removal takes each as likely as the next, and the shares stay as they were.
//
// A Chaos Orb that takes such a mod off and rolls another in its place leaves an item that reads the same, though one of its mods
// is now the orb's own roll (`swapped`). Unread until 2026-12-30: a bow's part 1 left the Attack Speed part 2 wants 4 times in 100,
// and was said to 3.

type Shares = readonly (readonly [number, number])[];

/** Follows the walk: `from` a state, `to` each state its move lands on, `next` round, and the shares `at` a finished one. */
interface Floors {
  readonly from: (i: number, mass: number) => void;
  readonly to: (j: number, mass: number, reached: boolean) => void;
  readonly next: () => void;
  readonly at: (i: number, mass: number) => Shares | undefined;
}

/** Undefined where the step asks for mods on both sides, or for none: no side is left to read. */
export function junkFloors(t: RouteTable): Floors | undefined {
  if (t.suffixes === undefined) return undefined;
  const wanted = t.positions.flatMap((_, p) => (has(t.obstacles.prefix | t.obstacles.suffix, p) ? [] : [has(t.suffixes!, p)]));
  if (wanted.length === 0 || wanted.some((x) => x !== wanted[0])) return undefined;
  const suffix = !wanted[0];
  const n = t.keys.length;
  const junk = new Int8Array(n).fill(-1);
  // What the orbs rolled there: the bone's and the locked mod are read by their own marks.
  const count = (i: number): number => {
    if (junk[i]! < 0) {
      const s = decodeState(t.keys[i]!);
      junk[i] = Math.max(0, suffix ? s.js - (s.flagged === FLAG_JUNK_SUFFIX ? 1 : 0) - (s.frac === FRAC_JUNK_SUFFIX ? 1 : 0)
        : s.jp - (s.flagged === FLAG_JUNK_PREFIX ? 1 : 0) - (s.frac === FRAC_JUNK_PREFIX ? 1 : 0));
    }
    return junk[i]!;
  };
  const floorOf = t.actions.map(rollFloorOf);
  const mine = suffix ? 'suffix' as const : 'prefix' as const;
  // Each state by what it holds, the levels of its junk left out, worked out once: the walk asks for every move of every round.
  const looks = new Int32Array(n).fill(-1), ids = new Map<string, number>();
  const lookOf = (i: number): number => {
    if (looks[i]! < 0) {
      const s = decodeState(t.keys[i]!), k = [s.present, s.blocked, s.jp, s.js, s.flagged, s.frac ?? 0].join();
      looks[i] = ids.get(k) ?? ids.set(k, ids.size).size - 1;
    }
    return looks[i]!;
  };
  /**
   * How often a Chaos Orb whose result has as much junk here as before swapped one of these mods for another: never where it changed
   * the wanted side, always where it may only touch this one, else by the mods on each side and how often a roll lands there.
   */
  const swaps = new Float64Array(n).fill(-1);
  const swapped = (i: number, j: number): number => {
    const a = t.actions[t.act[i]!];
    const orb = a?.currency === 'lock' ? a.orb : a;
    if (orb?.currency !== 'chaos' || lookOf(i) !== lookOf(j)) return 0;
    if (swaps[i]! < 0) swaps[i] = orb.side ? (orb.side === mine ? 1 : 0) : chaosHere(i, rollFloorOf(orb));
    return swaps[i]!;
  };
  const chaosHere = (i: number, floor: number): number => {
    const s = decodeState(t.keys[i]!);
    const other = suffix ? s.jp - (s.flagged === FLAG_JUNK_PREFIX ? 1 : 0) - (s.frac === FRAC_JUNK_PREFIX ? 1 : 0)
      : s.js - (s.flagged === FLAG_JUNK_SUFFIX ? 1 : 0) - (s.frac === FRAC_JUNK_SUFFIX ? 1 : 0);
    if (other < 1) return 1;
    const f = t.rolls?.floors.indexOf(floor) ?? -1;
    const prefix = t.rolls?.prefix?.[f] ?? 0.5;
    const here = suffix ? 1 - prefix : prefix;
    // A roll of the wanted side that is none of its mods.
    const junkThere = f < 0 ? 1 : Math.max(0, 1 - t.positions.reduce((w, _, p) => w + (has(t.suffixes!, p) === suffix ? 0 : t.rolls!.hit[f]![p]! + t.rolls!.low[f]![p]!), 0));
    // Room is made on the side the orb took its mod off: with the other side full, the new mod lands there for sure.
    const held = (side: boolean): number => popcount((s.present | s.blocked) & (side ? t.suffixes! : ~t.suffixes!)) + (side ? s.js : s.jp);
    const mineBack = held(!suffix) >= 3 ? 1 : here, otherBack = held(suffix) >= 3 ? 1 : 1 - here;
    return (count(i) * mineBack) / (count(i) * mineBack + other * otherBack * junkThere);
  };
  const floors = [...new Set(floorOf)].sort((a, b) => a - b);
  const F = floors.length;
  const at = floorOf.map((f) => floors.indexOf(f));
  const list = (share: (f: number) => number): Shares => floors.flatMap((floor, f): [number, number][] => { const s = share(f); return s > 1e-9 ? [[floor, s]] : []; });
  if (F === 1) return { from: () => undefined, to: () => undefined, next: () => undefined, at: (i) => (count(i) > 0 ? [[floors[0]!, 1]] : undefined) };
  // By state, the mass whose junk was rolled at each floor.
  let now = new Float64Array(n * F);
  let then = new Float64Array(n * F);
  const done = new Float64Array(n * F);
  const share = new Float64Array(F);
  let was = 0;
  let floor = 0;
  let state = 0;
  return {
    from(i, mass) {
      state = i;
      // An Orb of Alchemy keeps none of the item's own mods.
      was = t.actions[t.act[i]!]?.currency === 'alchemy' ? 0 : count(i);
      floor = at[t.act[i]!] ?? 0;
      for (let f = 0; f < F; f++) { share[f] = was > 0 && mass > 0 ? now[i * F + f]! / mass : 0; }
    },
    to(j, mass, reached) {
      const goal = t.goal[j] === 1;
      const into = goal ? done : then;
      if (!reached) into.fill(0, j * F, j * F + F);
      const n1 = count(j);
      if (n1 === 0) return;
      const more = n1 === was ? swapped(state, j) : Math.max(0, n1 - was);
      for (let f = 0; f < F; f++) into[j * F + f]! += (mass * (share[f]! * (n1 - more) + (f === floor ? more : 0))) / n1;
    },
    next() { [now, then] = [then, now]; },
    at: (i, mass) => (count(i) > 0 && mass > 0 ? list((f) => done[i * F + f]! / mass) : undefined),
  };
}

/** Two sets of shares as one, each by its weight. */
export function blend(a: Shares | undefined, wa: number, b: Shares | undefined, wb: number): Shares | undefined {
  if (!a || !(wa > 0)) return b;
  if (!b) return a;
  const out = new Map(a.map(([f, s]) => [f, (s * wa) / (wa + wb)]));
  for (const [f, s] of b) out.set(f, (out.get(f) ?? 0) + (s * wb) / (wa + wb));
  return [...out].sort((x, y) => x[0] - y[0]);
}
