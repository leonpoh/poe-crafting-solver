import { describe, expect, it } from 'vitest';
import type { MarkovResult } from './markovFromItem.ts';
import { lowerCeiling } from './markovBoneFree.ts';
import { withGatedMoves } from './markovGate.ts';
import type { RouteTable } from './markovRoute.ts';
import { joinedAsWhole } from './markovSplit.ts';
import { withFields } from './withFields.ts';

/** A solve's answer whose `nodes`, worked out when read, count how often they are. */
function answer(more: Partial<MarkovResult> = {}): { r: MarkovResult; reads: () => number } {
  let reads = 0;
  const r = { expectedCost: 5, feasible: true, converged: true, bound: 'exact', edges: [], policy: new Map(), ...more } as unknown as MarkovResult;
  Object.defineProperty(r, 'nodes', { get: () => { reads++; return []; }, enumerable: true, configurable: true });
  return { r, reads: () => reads };
}

describe('a copy of a solve\'s answer', () => {
  it('has the patch over it and the dropped keys off, and reads none of its fields', () => {
    const { r, reads } = answer({ whittleCeiling: 3, lockCeiling: 4 });
    const copy = withFields(r, { expectedCost: 7, lockCeiling: 9 }, ['whittleCeiling', 'lockCeiling']);
    expect([copy.expectedCost, copy.feasible, copy.lockCeiling, 'whittleCeiling' in copy]).toEqual([7, true, 9, false]);
    expect(r.whittleCeiling).toBe(3);
    expect(reads()).toBe(0);
    expect(copy.nodes).toEqual([]);
    expect(reads()).toBe(1);
  });

  // How often each item is visited takes seconds on a big plan: only the answer kept is to pay for it.
  it('is made without working its visit rates out: the gate, the split, the plan without bones', () => {
    const gated = answer({ fractureCeiling: 1 });
    const out = withGatedMoves(() => gated.r, [], {});
    expect('fractureCeiling' in out).toBe(false);
    expect(gated.reads()).toBe(0);

    const joined = answer({ routes: { keys: [], outStart: [], outTo: [] } as unknown as RouteTable });
    expect(joinedAsWhole(joined.r, { keepRoutes: true })?.policyNext).toEqual({ keys: [], start: [], to: [] });
    expect(joined.reads()).toBe(0);

    const free = answer();
    const ceiling = lowerCeiling(answer({ feasible: false }).r, free.r);
    expect([ceiling.bound, ceiling.withoutBones]).toEqual(['upper', true]);
    expect(free.reads()).toBe(0);
  });
});
