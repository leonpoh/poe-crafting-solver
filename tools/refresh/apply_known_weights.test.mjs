import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyKnownWeights } from './apply_known_weights.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const tier = (ilvl, weight, weightSource) => ({ name: `t${ilvl}`, ilvl, weight, ...(weightSource ? { weightSource } : {}) });
const known = { groups: [{ weightSource: 'default', weights: { A: { 1: 300, 5: 300, 9: 300 } } }] };

describe('known weights', () => {
  it('replaces a guess and never a published number', () => {
    const mods = { mods: [{ id: 'A', tiers: [tier(1, 500, 'default'), tier(5, 700), tier(9, 800, 'craftofexile')] }] };
    expect(applyKnownWeights(mods, known)).toHaveLength(1);
    expect(mods.mods[0].tiers.map((t) => t.weight)).toEqual([300, 700, 800]);
  });
  it('says so when the data has no such tier', () => {
    expect(() => applyKnownWeights({ mods: [{ id: 'A', tiers: [tier(1, 1, 'default')] }] }, known)).toThrow('item level 5');
  });
  it('is already in the data that ships', () => {
    expect(applyKnownWeights(read('../../data/patches/0.5.0/mods.json'), read('./known_weights.json'))).toEqual([]);
  });
});
