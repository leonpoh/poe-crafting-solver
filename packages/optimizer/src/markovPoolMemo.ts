// The lattice build asks, for every state and every move that adds a mod, which exclusion groups the item
// holds (`occupiedFamilies`) and how much weight each pool has left (`poolTotalWeight`). Both depend on the
// state only through which positions are taken (`present | blocked`), and a lattice has thousands of states
// for each such mask, so the same answer was worked out again and again.
//
// These caches hand back the very value the plain call computes: the same function, called the first time a
// key is seen, with the same arguments, so the same additions in the same order. Nothing is rounded or
// reordered, which is what keeps every cost identical to the last bit (the maintainer's rule: a speed-up
// never changes a craft's cost). One cache lives per action space: `data`, `level` and the position list
// are fixed there.
import type { PatchData } from '../../engine/src/types.ts';
import { poolTotalWeight } from '../../engine/src/pool.ts';
import { occupiedFamilies, type McTarget } from './markovState.ts';

export interface PoolMemo {
  /** `occupiedFamilies(present, blocked, list)`, shared by every state with the same taken positions.
   *  The set is shared: callers only read it. */
  readonly occupied: (present: number, blocked: number) => ReadonlySet<string>;
  /** `poolTotalWeight(data, ids, floor, level, occupied(present, blocked))`, by pool, floor and mask. */
  readonly poolWeight: (ids: readonly string[], floor: number, present: number, blocked: number) => number;
}

export function createPoolMemo(data: PatchData, level: number, list: readonly McTarget[]): PoolMemo {
  const occByMask = new Map<number, Set<string>>();
  const occupied = (present: number, blocked: number): ReadonlySet<string> => {
    const mask = (present | blocked) >>> 0;
    let occ = occByMask.get(mask);
    if (occ === undefined) {
      occ = occupiedFamilies(mask, 0, list);
      occByMask.set(mask, occ);
    }
    return occ;
  };
  // Keyed by the pool's own array (the action space reuses the same arrays), then floor and mask.
  const byPool = new Map<readonly string[], Map<string, number>>();
  const poolWeight = (ids: readonly string[], floor: number, present: number, blocked: number): number => {
    let byKey = byPool.get(ids);
    if (byKey === undefined) {
      byKey = new Map();
      byPool.set(ids, byKey);
    }
    const key = `${floor}:${(present | blocked) >>> 0}`;
    let w = byKey.get(key);
    if (w === undefined) {
      w = poolTotalWeight(data, ids, floor, level, occupied(present, blocked));
      byKey.set(key, w);
    }
    return w;
  };
  return { occupied, poolWeight };
}
