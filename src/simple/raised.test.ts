import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { raiseRange, raisedBy, reachesTier } from './raised.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const by = { tag: 'life', type: 'Life', quality: 20 };

describe('a mod with quality on it', () => {
  it('reads as the game prints it: raised, the fraction dropped', () => {
    expect(raiseRange('120–139', 40)).toBe('168–194');
    expect(raiseRange('98', 20)).toBe('117');
    expect(raiseRange('13.1–18', 20)).toBe('15.7–21.6');
    expect(raiseRange('120–139', 0)).toBe('120–139');
  });
  it('is raised by its own type only; unknown where the data names no type', () => {
    expect(raisedBy(data.mods.get('Rings/IncreasedLife')!, by)).toBe(true);
    expect(raisedBy(data.mods.get('Rings/FireResistance')!, by)).toBe(false);
    expect(raisedBy(data.mods.get('Rings/Essence_IncreasedLife')!, by)).toBeUndefined();
  });
  it('names the better tier a lower one reaches, never one it falls short of', () => {
    const tiers = [{ display: 1, range: '140–159' }, { display: 2, range: '120–139' }, { display: 3, range: '100–119' }];
    expect(reachesTier(tiers, 2, 20)).toBe(1);
    expect(reachesTier(tiers, 2, 10)).toBeUndefined();
    expect(reachesTier(tiers, 3, 20)).toBe(2);
    expect(reachesTier(tiers, 1, 20)).toBeUndefined();
  });
});
