import { describe, expect, it } from 'vitest';
import type { EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import { isCarved, isLocked } from '../lib/itemMoves.ts';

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

  it('is told by which mod it is, where the plan says so', () => {
    const [a, b]: PolicyMod[] = [{ ...rolled, id: 'light' }, { ...rolled, id: 'bone light' }];
    const n = node({ present: [a!, b!], fracturedTarget: LIGHT, lockedIds: ['bone light'], desecratedTarget: LIGHT, boneId: 'light' });
    expect([isLocked(n, a!), isLocked(n, b!), isCarved(n, a!), isCarved(n, b!)]).toEqual([false, true, true, false]);
  });
});
