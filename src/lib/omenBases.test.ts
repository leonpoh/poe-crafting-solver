// How many of a plan's bases come as far as an Exalt with the Omen of Catalysing Exaltation (`replay.raised`), counted from the
// crafts played out, against the plan's own odds: the bases that never do took their catalysts for nothing (qualityPlan.ts).
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve } from './solve.ts';
import { omenRaise } from './qualityPlan.ts';

const sheet = loadFrozenPrices();
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: { ...sheet,
  currency: { ...sheet.currency, 'catalyst:flesh': 0.5 }, omens: { ...sheet.omens, OmenofCatalysingExaltation: 3 } } };

describe('the bases a plan uses its quality on', () => {
  it('are counted as the plan has them', { timeout: 300_000 }, () => {
    const m = runSolve(eng, { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 1 }], playOut: true, baseCost: 60,
      spare: { prefixes: 2, suffixes: 3 }, effort: { maxMillis: Infinity, maxNodes: 100_000, maxSweeps: 10_000_000, solver: 'policy' } }).markov;
    const raised = m.replay!.raised!;
    const share = raised.reduce((a, r) => a + r.share, 0);
    // One base's walk from the white item: it stops at the first such Exalt, at a start over and at the finish.
    const node = new Map(m.nodes.map((n) => [n.key, n]));
    const start = m.nodes.find((n) => n.isStart)!;
    let at = new Map([[start.key, 1]]);
    let exact = 0;
    for (let i = 0; i < 5_000 && at.size > 0; i++) {
      const next = new Map<string, number>();
      for (const [k, p] of at) {
        const n = node.get(k)!;
        if (n.action?.includes('Omen of Catalysing Exaltation')) { exact += p; continue; }
        for (const e of m.edges) {
          if (e.from !== k || e.to === start.key || node.get(e.to)!.isGoal || node.get(e.to)!.isRestart) continue;
          if (p * e.prob > 1e-9) next.set(e.to, (next.get(e.to) ?? 0) + p * e.prob);
        }
      }
      at = next;
    }
    expect(exact).toBeGreaterThan(0.05);
    expect(exact).toBeLessThan(0.95);
    expect(Math.abs(share - exact)).toBeLessThan(0.04);
    const o = omenRaise([m]);
    expect(o).toMatchObject({ catalyst: { id: 'flesh' } });
    if (typeof o === 'object') expect(o.used).toBeCloseTo(raised[0]!.share * (1 + m.replay!.movesPerCraft.restart!), 9);
  });
});
