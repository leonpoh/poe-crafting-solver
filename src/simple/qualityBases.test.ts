// The white bases a two-step plan's quality is counted on (qualityPlan.ts `newBases`), on real solves. Step 2 starts over
// by making step 1's item again, on new white bases, however the page draws it: from the clean Rare it is solved from, or
// from the item step 1 most often leaves (SimpleApp `carryOver`), whose route ends its start overs on a drawn node.
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { routeFor } from '../lib/engine.ts';
import { withGraph } from '../lib/leanPlan.ts';
import { newBases } from '../lib/qualityPlan.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { endingsOf, indexEndings } from './carry.ts';
import { redoCost, restartable } from './restartStep.ts';

const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
const life = { modId: 'Rings/IncreasedLife', tierDisplay: 5 };
const fire = { modId: 'Rings/FireResistance', tierDisplay: 3 };
const BASE = 5;

describe('a step 2 that starts over by making step 1 again', () => {
  it('counts the same new bases drawn from where step 1 really ends as from the clean Rare', () => {
    const one = runSolve(eng, { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [life], runes: [], playOut: true,
      spare: { prefixes: 2, suffixes: 3 }, baseCost: BASE });
    const held: SolveRequest = { kind: 'item', item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [life], suffixes: [] },
      targets: [life, fire], runes: [], playOut: true, spare: { prefixes: 2, suffixes: 2 } };
    const two = runSolve(eng, restartable(held, redoCost([one], BASE))!);
    const [n1, n2] = [one, two].map((r) => r.markov.replay!.movesPerCraft['restart']!) as [number, number];
    expect(n1).toBeGreaterThan(1);
    expect(n2).toBeGreaterThan(1);

    const table = two.markov.routes!;
    const at = indexEndings(table, endingsOf(one.markov.routes!))![0]!;
    expect(at).not.toBe(table.restartIdx);
    const drawn = withGraph(two.markov, routeFor(eng, two.markov, table.keys[at]!)!, {});
    expect(drawn.nodes.find((n) => n.isRestart)?.rarity).toBe('rare');

    // Each of step 2's start overs makes a whole step 1 again, with the bases step 1 throws away.
    const bases = (1 + n1) * (1 + n2) - 1;
    expect(newBases([one.markov, two.markov])).toBeCloseTo(bases, 9);
    expect(newBases([one.markov, drawn])).toBeCloseTo(bases, 9);
  }, 60_000);
});
