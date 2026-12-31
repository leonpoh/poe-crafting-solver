import { expect, it } from 'vitest';
import { shippedEngine } from '../test/simplePage.tsx';
import { runSolve } from '../lib/solve.ts';
import { isCarved } from '../lib/itemMoves.ts';

// A ring's "increased Rarity of Items found" is a prefix and a suffix with the same words. A bone that placed the prefix had the
// suffix drawn green, taken off and added again, two changes for one bone (a scan of every card, 2026-12-29).
it('the bone\'s mod is the one on its side, where the other side has a mod with the same words', () => {
  const r = runSolve(shippedEngine(), { kind: 'lab', from: { item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [], suffixes: [{ modId: 'Rings/ItemFoundRarityIncrease', tierDisplay: 3 }] } } as never,
    runes: [], targets: [{ modId: 'Rings/ItemFoundRarityIncrease', tierDisplay: 3 }, { modId: 'Rings/ItemFoundRarityIncreasePrefix', tierDisplay: 3 }, { modId: 'Rings/IncreasedLife', tierDisplay: 5 }], spare: { prefixes: 1, suffixes: 2 } });
  const both = r.markov.nodes.filter((n) => !n.isGoal && n.desecratedTarget?.includes('Rarity') && n.present.filter((x) => x.text === n.desecratedTarget).length === 2);
  const carved = new Set(both.map((n) => { const c = n.present.filter((x) => isCarved(n, x)); return `${c.length} ${c[0]?.type}`; }));
  expect(both.length).toBeGreaterThan(0);
  expect([...carved]).toContain('1 prefix');
  for (const n of both) expect(n.present.filter((x) => isCarved(n, x))).toHaveLength(1);
}, 120_000);
