// A pasted item whose crafted mod is fractured (a player's dagger, 2026-12-30): what each part of its plan is asked.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { openSimple, answered, settled, shippedEngine } from '../test/simplePage.tsx';
import type { SolveRequest } from '../lib/solve.ts';

const engine = shippedEngine();
const asked: { req: SolveRequest; feasible: boolean }[] = [];
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
vi.mock('../lib/solve.ts', async (orig) => {
  const real = await orig<typeof import('../lib/solve.ts')>();
  return { ...real, runSolve: (...args: Parameters<typeof real.runSolve>) => {
    const out = real.runSolve(...args);
    asked.push({ req: args[1], feasible: out.markov.feasible });
    return out;
  } };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); asked.length = 0; });

const DAGGER = ['Item Class: Daggers', 'Rarity: Rare', 'Beast Stinger', 'Honed Dagger', '--------', 'Item Level: 82', '--------',
  '{ Prefix Modifier "Reliable" (Tier: 8) — Attack }', '+42(33-60) to Accuracy Rating',
  '{ Fractured Crafted Suffix Modifier "of Infamy" (Tier: 2) — Attack, Speed }', '25(23-25)% increased Attack Speed', '--------', 'Fractured Item'].join('\n');
const PHYS: [string, number] = ['Daggers/LocalPhysicalDamagePercent', 4];
const CRIT: [string, number] = ['Daggers/LocalCriticalStrikeChance', 3];
const SPEED: [string, number] = ['Daggers/LocalIncreasedAttackSpeed', 2];

async function plan(t: [string, number][]): Promise<void> {
  await openSimple({ oneStep: true, url: `/simple.html?c=${Buffer.from(JSON.stringify({ v: 1, m: 'p', b: 'Daggers', lv: 82, st: DAGGER, t, sp: 1, o: 'a', fr: 0, wh: 0, bd: '100' })).toString('base64url')}` });
  await answered();
  await settled();
}

describe('a pasted item with a fractured crafted mod', () => {
  it('counts it as the wanted mod once, in part 2 as in part 1', async () => {
    await plan([SPEED, PHYS, CRIT]);
    const items = asked.flatMap(({ req }) => (req.kind === 'item' ? [req] : []));
    expect(items.length).toBeGreaterThan(0);
    for (const { item, targets } of items) {
      const speeds = item.suffixes.filter((m) => m.modId.endsWith('IncreasedAttackSpeed'));
      expect(speeds.map((m) => [m.modId, m.fractured])).toEqual([['Daggers/Essence_IncreasedAttackSpeed', true]]);
      expect(targets.map((x) => x.modId)).toContain('Daggers/Essence_IncreasedAttackSpeed');
    }
  }, 300_000);

  // Asked for "rolled, or its Essence's copy", the solver refused the suffixes' part and the whole craft: no second crafted mod fits.
  it('asks for no other crafted mod, so every order has a plan', async () => {
    await plan([PHYS, CRIT]);
    const held = asked.filter(({ req }) => req.kind === 'item' || 'item' in req.from);
    expect(held.length).toBeGreaterThan(2);
    expect(held.filter((x) => !x.feasible)).toEqual([]);
    for (const { req } of held) expect(req.targets.map((x) => x.modId)).not.toContain('Daggers/Essence_CriticalStrikeChanceIncrease');
  }, 300_000);
});
