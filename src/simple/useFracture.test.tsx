// The "Fracture here?" check as a step runs it: what the item costs without the orb is the smaller of the check's own solve
// and the card's own cost, so the orb is offered only where it saves on the plan beside it.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { EngineBaseMods, EngineMarkovResult, EngineMod, EnginePolicyNode } from '../lib/engineTypes.ts';
import type { SolveRequest } from '../lib/solve.ts';

const costs = vi.hoisted(() => ({ asIs: 110, locked: 80, asked: 0, cancelled: 0, big: false }));
const fractured = (r: SolveRequest): boolean => r.kind === 'item' && [...r.item.prefixes, ...r.item.suffixes].some((m) => m.fractured);
vi.mock('../lib/engineClient.ts', () => ({
  solve: (r: SolveRequest, _progress?: unknown, _preview?: unknown, onBig?: () => void) => {
    costs.asked++;
    if (costs.big) {
      let stop: (e: Error) => void = () => undefined;
      const promise = new Promise((_ok, fail) => { stop = fail; });
      setTimeout(() => onBig?.(), 1);
      return { cancel: () => { costs.cancelled++; stop(new Error('solve cancelled')); }, promise };
    }
    return { cancel: () => undefined, promise: Promise.resolve({ markov: { applicable: true, feasible: true, bound: 'exact', expectedCost: fractured(r) ? costs.locked : costs.asIs } }) };
  },
}));
vi.mock('./serverCache.ts', () => ({ recall: () => Promise.resolve(undefined), remember: () => Promise.resolve() }));
import { useFractureChecks } from './useFracture.ts';

const mod = (id: string, family: string): EngineMod => ({ id, text: id, family, source: 'normal', tiers: [{}] }) as unknown as EngineMod;
const mods = { prefixes: [mod('Life', 'life'), mod('Mana', 'mana')], suffixes: [mod('Str', 'str'), mod('Dex', 'dex')] } as unknown as EngineBaseMods;
const plan = (from: number, action = 'Chaos Orb'): EngineMarkovResult => {
  const base = { blocked: [], rarity: 'rare', depth: 0, visitRate: 1 };
  const start = { ...base, key: 'S', present: [{ text: 'Life', type: 'prefix' }], junkPrefixes: 1, junkSuffixes: 2, isStart: true, isGoal: false, expectedCost: from, action, actionCost: 1 } as unknown as EnginePolicyNode;
  const goal = { ...base, key: 'G', present: [{ text: 'Life', type: 'prefix' }], junkPrefixes: 0, junkSuffixes: 0, isStart: false, isGoal: true, expectedCost: 0 } as unknown as EnginePolicyNode;
  return { applicable: true, feasible: true, bound: 'exact', expectedCost: from, nodes: [start, goal], edges: [{ from: 'S', to: 'G', prob: 1, action: 'Chaos Orb', regress: false }] } as unknown as EngineMarkovResult;
};
const req: SolveRequest = { kind: 'item', targets: [{ modId: 'Life', tierDisplay: 1 }], item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [], suffixes: [] } };
const run = (m: EngineMarkovResult, orb: number) => renderHook(() => useFractureChecks(m, req, { mods, textOf: (id) => id, orb }, (n) => n.key)).result;
const settled = async (r: ReturnType<typeof run>) => {
  await waitFor(() => { const v = r.current.get('S'); expect(v).toBeDefined(); expect(v).not.toBe('checking'); });
  const v = r.current.get('S');
  if (v === undefined || v === 'checking') throw new Error('no verdict');
  return v;
};
beforeEach(() => { costs.asked = 0; costs.cancelled = 0; costs.big = false; });

describe('the "Fracture here?" check', () => {
  it('saves nothing where the plan finishes for less than the check\'s own solve says', async () => {
    const v = await settled(run(plan(65), 2));
    expect(v.asIs).toBe(65);
    expect(v.saves).toBeCloseTo(65 - 82, 9);
  });
  it('saves on the plan\'s own cost where it truly does', async () => {
    const v = await settled(run(plan(100), 2));
    expect(v.asIs).toBe(100);
    expect(v.saves).toBeCloseTo(18, 9);
  });
  it('solves nothing where the orb alone costs more than finishing', async () => {
    const r = run(plan(65), 70);
    await new Promise((ok) => setTimeout(ok, 50));
    expect(r.current.size).toBe(0);
    expect(costs.asked).toBe(0);
  });
  it('gives a check up when it grows big, and the checks after it still run', async () => {
    costs.big = true;
    const r = run(plan(100), 2);
    await waitFor(() => { expect(costs.cancelled).toBe(1); });
    await waitFor(() => { expect(r.current.has('S')).toBe(false); });
    expect(costs.asked).toBe(1);
    costs.big = false;
    expect((await settled(run(plan(100), 2))).saves).toBeCloseTo(18, 9);
  });
  it('asks nothing where the plan plays the orb there itself', async () => {
    const r = run(plan(100, 'Fracturing Orb'), 2);
    await new Promise((ok) => setTimeout(ok, 50));
    expect(r.current.size).toBe(0);
  });
});
