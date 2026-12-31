import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPoe2dbWeights } from './apply_poe2db_weights.mjs';

const tier = (name, ilvl, weight, weightSource) => ({ name, ilvl, weight, ...(weightSource ? { weightSource } : {}) });
const craft = (tiers) => ({
  mods: { mods: [{ id: 'Daggers/Crit', source: 'normal', type: 'suffix', family: 'Crit', tiers }] },
  bases: { items: [{ id: 'Daggers', assumedWeights: true, pools: { normal: { prefixes: [], suffixes: ['Daggers/Crit'] } } }] },
});
const row = (name, ilvl, weight) => ({ type: 'suffix', family: 'Crit', name, ilvl, weight });

describe("poe2db's weight for an assumed tier", () => {
  it('replaces it, takes the mark off, and the base is no longer an estimate', () => {
    const { mods, bases } = craft([tier('of Ruin', 59, 250, 'other-weapon'), tier('of Unmaking', 73, 125, 'default')]);
    const { changed, left } = applyPoe2dbWeights(mods, bases, 'Daggers', [row('of Ruin', 59, 500), row('of Unmaking', 73, 250)]);
    expect(mods.mods[0].tiers).toEqual([tier('of Ruin', 59, 500), tier('of Unmaking', 73, 250)]);
    expect([changed.length, left]).toEqual([2, 0]);
    expect(bases.items[0].assumedWeights).toBeUndefined();
    expect(applyPoe2dbWeights(mods, bases, 'Daggers', [row('of Ruin', 59, 500)]).changed).toEqual([]);
  });

  it('keeps an assumption the page still has a placeholder for, and says the base is an estimate', () => {
    const { mods, bases } = craft([tier('of Ruin', 59, 250, 'other-weapon'), tier('of Unmaking', 73, 125, 'other-weapon'), tier('of Woe', 5, 700)]);
    expect(applyPoe2dbWeights(mods, bases, 'Daggers', [row('of Ruin', 59, 500), row('of Unmaking', 73, 1), row('of Woe', 5, 900)]).left).toBe(1);
    expect(mods.mods[0].tiers.map((t) => t.weight)).toEqual([500, 125, 700]); // a published weight is never touched here
    expect(bases.items[0].assumedWeights).toBe(true);
  });
});

describe('the shipped data', () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const byId = new Map(JSON.parse(readFileSync(join(ROOT, 'data/patches/0.5.0/mods.json'), 'utf8')).mods.map((m) => [m.id, m]));

  it("weights a dagger's skill levels and best crit as poe2db does (2026-12-30), not as the older weapons' middle", () => {
    const at = (id) => byId.get(id).tiers.map((t) => t.weight);
    expect(at('Daggers/GlobalIncreaseMeleeSkillGemLevel').slice(-4)).toEqual([375, 250, 125, 50]);
    expect(at('Daggers/LocalCriticalStrikeChance').slice(-2)).toEqual([500, 250]);
  });
});
