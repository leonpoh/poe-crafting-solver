// Another solve's plan, read in this solve's states — the seed a solve with bones takes from the same
// craft solved without them (TODO 20, `MarkovOptions.seedFrom`).
//
// The two lattices differ in two ways. The flag axis: a state whose flag marks a Desecration's mod has
// no counterpart, since nothing without bones can put one there (it is looked up, and not found). The same
// craft's own plan, sent to be checked (src/lib/planSeed.ts), has every flagged state, so its flag is read
// at the matching position too. And the positions: siblings from the
// carved pool exist only where bones do, and the order may differ — so positions are matched on the mod
// ids they hold, and a state with one of the extra positions filled has no counterpart either. Every
// other state reads the other plan's move at the same present / blocked / junk / rarity.

import type { McAction } from './markovActions.ts';
import type { RouteTable } from './markovRoute.ts';
import type { StateKey } from './markovState.ts';
import { FLAG_TARGET, bit, decodeState, encodeState, flaggedTarget, has, withFrac, withMark, withPend } from './markovState.ts';

/**
 * What a seed needs of another solve's table: its states, the move played at each, and what each position
 * holds. Just these four, so a player's browser can send its plan to the server without the rest.
 */
export type PlanSeed = Pick<RouteTable, 'keys' | 'act' | 'actions' | 'positions'>;

/** For each of this solve's states (by index into `keys`), the move `seed` plays there — or undefined. */
export function projectPlan(
  seed: PlanSeed, positions: readonly (readonly string[])[], keys: readonly StateKey[],
): (i: number) => McAction | undefined {
  const at = new Map<StateKey, number>(seed.keys.map((k, j) => [k, j]));
  const name = (ids: readonly string[]): string => [...ids].sort().join(',');
  const theirs = new Map(seed.positions.map((ids, j) => [name(ids), j]));
  const to = positions.map((ids) => theirs.get(name(ids)) ?? -1);
  const remap = (mask: number): number | undefined => {
    let m = 0;
    for (let p = 0; p < to.length; p++) {
      if (!has(mask, p)) continue;
      if (to[p]! < 0) return undefined;
      m |= bit(to[p]!);
    }
    return m;
  };
  return (i) => {
    const s = decodeState(keys[i]!);
    const present = remap(s.present);
    const blocked = remap(s.blocked);
    if (present === undefined || blocked === undefined) return undefined;
    // A flagged target is flagged by its position, which may sit elsewhere in the other table.
    const ft = flaggedTarget(s.flagged);
    const flag = ft < 0 ? s.flagged : to[ft]! < 0 ? undefined : FLAG_TARGET + to[ft]!;
    if (flag === undefined) return undefined;
    // A locked state (the Fracturing Orb's `frac`) reads the plan's move for that lock where the plan has
    // one — a plan made with the orb — and else the move it plays on the same item unlocked. A plan solved
    // without the Omen of Whittling has no junk-level axis either: its twin (no `lo`) stands in.
    const lo = s.lo ?? 0;
    const plain = encodeState(present, blocked, s.jp, s.js, flag, s.rarity, s.extra ?? 0, lo);
    const bare = lo ? encodeState(present, blocked, s.jp, s.js, flag, s.rarity, s.extra ?? 0) : plain;
    // A marked item (Essence of the Abyss) reads the plan's move for that marked item, never the unmarked one's.
    const mk = (k: StateKey): StateKey => (s.pend !== undefined ? withPend(k, s.pend) : s.mark ? withMark(k) : k);
    const j = (s.frac ? at.get(mk(withFrac(plain, s.frac))) ?? at.get(mk(withFrac(bare, s.frac))) : undefined) ?? at.get(mk(plain)) ?? at.get(mk(bare));
    const a = j === undefined ? -1 : seed.act[j]!;
    return a < 0 ? undefined : seed.actions[a];
  };
}
