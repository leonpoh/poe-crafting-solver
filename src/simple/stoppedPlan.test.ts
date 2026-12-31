import { expect, it } from 'vitest';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { limitsOf } from '../../packages/engine/src/item.ts';
import { shippedEngine } from '../test/simplePage.tsx';
import { readCards } from '../test/readCards.ts';
import { runSolve } from '../lib/solve.ts';

it('a plan the search budget stopped knows the item each finish really leaves', () => {
  const eng = { ...shippedEngine(), prices: loadFrozenPrices() };
  const m = runSolve(eng, { kind: 'lab', from: { baseId: 'Rings', level: 82 }, excluded: ['desecrate'],
    targets: ['IncreasedLife', 'IncreasedMana', 'ColdResistance', 'ChaosResistance'].map((x) => ({ modId: `Rings/${x}`, tierDisplay: 99 })),
    runes: [], effort: { maxMillis: 120_000, maxNodes: 200, maxSweeps: 5_000, solver: 'value' } }).markov;
  expect(m.bound).toBe('upper');
  // Nothing may be costed from it, or started from another item.
  expect(m.routes).toBeUndefined();
  const caps = limitsOf(eng.data.bases.get('Rings'));
  let done = 0;
  for (const { spot, card } of readCards(eng, m, caps).values()) for (const r of card.results) {
    if (r.kind !== 'done') continue;
    done++;
    expect(r.fin, spot).toBeDefined();
    const { lines } = card.outcome(r);
    expect(lines.map((l) => l.t), spot).not.toContain('Any mod');
  }
  expect(done).toBeGreaterThan(0);
}, 300_000);
