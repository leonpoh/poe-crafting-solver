import { describe, it, expect } from 'vitest';
import { moveStore, type MoveIn } from './markovMoves.ts';
import type { McAction } from './markovActions.ts';

describe('MoveStore.placeOf: which of a state\'s moves plays an action', () => {
  const move = (action: McAction, at: number): MoveIn => ({ action, cost: 1, selfProb: 0, selfAt: -1, offer: 1, rerollCost: Infinity, pool: 0, from: at, end: at + 1, extra: 0 });
  const act = (currency: string): McAction => ({ currency }) as unknown as McAction;
  it('is its place among that state\'s moves, the first where two play it, and -1 for one the state has not', () => {
    const s = moveStore();
    const to = Int32Array.of(0, 1, 2);
    const prob = Float64Array.of(1, 1, 1);
    s.addState([move(act('annul'), 0), move(act('chaos'), 1)], to, prob, true);
    const a = s.firstAdded();
    s.addState([move(act('exalt'), 0), move(act('annul'), 1), move(act('annul'), 2)], to, prob, true);
    const b = s.firstAdded();
    const key = (c: string): string => JSON.stringify(act(c));
    expect([key('annul'), key('chaos'), key('exalt'), key('regal')].map((k) => [s.placeOf(a, 2, k), s.placeOf(b, 3, k)]))
      .toEqual([[0, 1], [1, -1], [-1, 0], [-1, -1]]);
    s.release();
  });
});
