import { describe, expect, it } from 'vitest';
import type { EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import type { MiniLine } from './MiniCard.tsx';
import { isLocked } from './StateStrip.tsx';
import { copyKept } from './twinNames.ts';

// A Fracturing Orb that locked an Essence's Lightning Resistance: the item can still hold a rolled one, or a low roll of it, with the
// same words. All of them were drawn locked, so one an orb took off was not drawn as taken off (2026-12-30).
const LIGHT = '+#% to Lightning Resistance';
const made: PolicyMod = { text: LIGHT, type: 'suffix', essence: true }, rolled: PolicyMod = { text: LIGHT, type: 'suffix' };
const node = (over: Partial<EnginePolicyNode>): EnginePolicyNode => ({
  key: 'k', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false, depth: 1, visitRate: 0, expectedCost: 10, ...over,
});

describe('the locked one of two mods with the same words', () => {
  it.each([['a rolled one', { present: [rolled, made] }], ['a low roll', { present: [made], blocked: [rolled] }]] as const)('is the Essence’s beside %s', (_, on) => {
    const n = node({ ...on, fracturedTarget: LIGHT, fracturedMade: true });
    expect([isLocked(n, made), isLocked(n, rolled)]).toEqual([true, false]);
  });
  it('is the rolled one where the orb locked that', () => {
    const n = node({ present: [rolled, made], fracturedTarget: LIGHT });
    expect([isLocked(n, made), isLocked(n, rolled)]).toEqual([false, true]);
  });

  const good = { t: '+(16–20)% to Lightning Resistance', k: 'want', side: 'suffix' } as const satisfies MiniLine;
  const essence = { t: '+(16–20)% to Lightning Resistance (essence)', k: 'want', side: 'suffix', tier: 'essence', fractured: true } as const satisfies MiniLine;
  const second = { t: 'Junk: second +(16–20)% to Lightning Resistance', k: 'junk', side: 'suffix', spare: '+(16–20)% to Lightning Resistance', fractured: true } as const satisfies MiniLine;
  const marks = (ls: readonly MiniLine[]): string[] => ls.map((l) => `${l.t}${l.added ? ' NEW' : l.removed ? ' REMOVED' : ''}`);
  it('is never drawn as new: only the rolled one beside it lands or comes off', () => {
    expect(marks(copyKept([{ ...good, added: true }, { ...second, added: true }], [essence], [good, second]))).toEqual([`${good.t} NEW`, second.t]);
    expect(marks(copyKept([{ ...essence, added: true }, { ...good, removed: true }], [good, second], [essence]))).toEqual([essence.t, `${good.t} REMOVED`]);
  });
});
