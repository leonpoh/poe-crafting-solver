// A/B of the two linear solves (packages/optimizer/src/linearKernel.ts) on whole crafts: the same request solved with
// the TypeScript and with the Rust port must give the same answer, every number to the last bit (`toEqual` tells
// −0 from 0) and every step of the plan the same. The speed benchmark (scripts/speed-bench.mts, KERNEL=ts|rust)
// does the same on its 41 crafts; the kernels' own test (rustKernel.test.ts) covers the loops these may not reach.

import { afterAll, describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { DEFAULT_KERNEL, kernel, chooseKernel, type KernelName } from '../../packages/optimizer/src/linearKernel.ts';
import { runSolve, type SolveRequest } from './solve.ts';
import { restartable, redoCost } from '../simple/restartStep.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadPrices('data/patches/0.5.0');
const eng = { data, prices };
const div = prices.currency.divine!;
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };

const solveWith = (k: KernelName, req: SolveRequest): unknown => {
  expect(chooseKernel(k)).toBe(k);
  expect(kernel().name).toBe(k);
  return runSolve(eng, req);
};

afterAll(() => { chooseKernel(DEFAULT_KERNEL); });

describe('the TypeScript and Rust linear solves plan every craft the same', () => {
  const amulet = (id: string) => ({ modId: `Amulets/${id}`, tierDisplay: 2 });

  it('a held Amulet\'s step 2, with the Fracturing Orb weighed (policy iteration through the loop solves)', () => {
    const req: SolveRequest = {
      kind: 'item', effort, spare: { prefixes: 2, suffixes: 2 },
      item: { baseId: 'Amulets', level: 82, rarity: 'rare', prefixes: [], suffixes: [amulet('FireResistance')] },
      targets: [amulet('IncreasedLife'), amulet('FireResistance')],
    };
    expect(solveWith('rust', req)).toEqual(solveWith('ts', req));
  }, 300_000);

  it('a white Amulet\'s step 1 and its step 2 able to start over (the closed form, restarts, dense solves)', () => {
    const pre = [amulet('IncreasedLife')];
    const step1: SolveRequest = {
      kind: 'lab', from: { baseId: 'Amulets', level: 82 }, targets: pre, effort,
      spare: { prefixes: 2, suffixes: 3 }, excluded: ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'], baseCost: div,
    };
    const s1 = solveWith('ts', step1);
    expect(solveWith('rust', step1)).toEqual(s1);
    const held: SolveRequest = {
      kind: 'item', effort, spare: { prefixes: 2, suffixes: 2 },
      item: { baseId: 'Amulets', level: 82, rarity: 'rare', prefixes: pre, suffixes: [] },
      targets: [...pre, amulet('FireResistance')],
    };
    const again = restartable(held, redoCost([s1 as never], div));
    expect(again).toBeDefined();
    expect(solveWith('rust', again!)).toEqual(solveWith('ts', again!));
  }, 300_000);
});
