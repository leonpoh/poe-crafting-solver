// A Chaos Orb is a removal and then an add on what the removal left; an Omen of Greater Exaltation is an add
// and then another on what the first left; an Orb of Alchemy is several adds in a row. The lattice build asks
// for every state's Chaos (plain, under each Erasure omen, Whittled at each strength) and two-add Exalts, and
// those all land the second half on the same in-between items: the same item, the same add, worked out again.
//
// This cache hands back the very distribution the plain call builds: the same function, called the first time
// a key is seen, with the same arguments, so the same entries with the same probabilities in the same order.
// Callers only read it. Nothing is rounded or reordered, which keeps every cost identical to the last bit (the
// maintainer's rule: a speed-up never changes a craft's cost). One cache lives per action space; its key
// carries everything else the answer reads that can change inside one (the floor, and the state's unknown
// flag, which `encodeState` stamps on every successor; the fracture code is in the item's own key). It is
// emptied when full, so memory stays bounded on the biggest lattices.
import type { Dist } from './markovState.ts';

export interface DistMemo {
  /** `compute()`'s answer for `key`: computed the first time, the same map after. Never mutate it. */
  readonly get: (key: string, compute: () => Dist) => Dist;
}

/** How many answers one cache holds before it starts over (~a few hundred bytes each). 0: none, every call computes. */
export const ADD_MEMO_CAP = 20_000;

export function createDistMemo(cap: number = ADD_MEMO_CAP): DistMemo {
  let byKey = new Map<string, Dist>();
  const get = (key: string, compute: () => Dist): Dist => {
    if (cap <= 0) return compute();
    let d = byKey.get(key);
    if (d === undefined) {
      d = compute();
      if (byKey.size >= cap) byKey = new Map();
      byKey.set(key, d);
    }
    return d;
  };
  return { get };
}
