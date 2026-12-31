import { describe, expect, it } from 'vitest';
import { plainFirst, startTier } from './modPick.ts';

describe('startTier', () => {
  it('asks for tier 4 or better on a mod with many tiers', () => expect(startTier(9)).toBe(4));
  it('never asks for "any" (the last tier) when a better one exists', () => {
    expect(startTier(4)).toBe(3);
    expect(startTier(2)).toBe(1);
  });
  it('asks for the one tier a one-tier mod has', () => expect(startTier(1)).toBe(1));
});

describe('plainFirst', () => {
  it('puts a desecrated mod after the ordinary one it matched with', () => {
    const hits = [{ id: 'fire-chaos', source: 'desecrated' }, { id: 'fire', source: 'normal' }, { id: 'ess', source: 'essence' }];
    expect(plainFirst(hits).map((m) => m.id)).toEqual(['fire', 'fire-chaos', 'ess']);
  });
});
