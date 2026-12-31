import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyCoeWeights } from './apply_coe_weights.mjs';

// A hand-made Craft of Exile file: one base (Amulet), one suffix with three tiers.
const coe = {
  bases: { seq: [{ id_base: '7', name_base: 'Amulet' }] },
  modifiers: { seq: [{ id_modifier: '42', affix: 'suffix', name_modifier: '+# to Level of all Trap Skills' }] },
  tiers: { 42: { 7: [{ ilvl: '5', weighting: '500' }, { ilvl: '41', weighting: '250' }, { ilvl: '75', weighting: '1' }] } },
};
const tier = (ilvl, weight, weightSource) => ({ name: `t${ilvl}`, ilvl, weight, ranges: [], ...(weightSource ? { weightSource } : {}) });
const trap = (id, tiers) => ({ id, source: 'normal', type: 'suffix', text: '+# to Level of all Trap Skills', tiers });
const amulets = (ids, extra = {}) => ({ id: 'Amulets', category: 'Amulets', pools: { normal: { prefixes: [], suffixes: ids } }, ...extra });

describe("Craft of Exile's weight for an assumed tier", () => {
  it('replaces an assumed weight with the published one and marks it real', () => {
    const mods = { mods: [trap('Amulets/Trap', [tier(5, 1000, 'default'), tier(41, 1000, 'previous-patch'), tier(75, 1000, 'default')])] };
    const changed = applyCoeWeights(mods, { items: [amulets(['Amulets/Trap'])] }, coe);
    expect(mods.mods[0].tiers.map((t) => [t.weight, t.weightSource])).toEqual([[500, 'craftofexile'], [250, 'craftofexile'], [1000, 'default']]);
    expect(changed).toHaveLength(2); // the ilvl 75 tier is a placeholder (1) there: it keeps its assumption
  });

  it('never touches a published poe2db weight, a sibling\'s poe2db number, or a Genesis Tree row', () => {
    const real = trap('Amulets/Real', [tier(5, 700), tier(41, 900, 'sibling')]);
    const genesis = trap('Amulets_g/Trap', [tier(5, 1000, 'default')]);
    const mods = { mods: [real, genesis] };
    const bases = { items: [amulets(['Amulets/Real']), { ...amulets(['Amulets_g/Trap']), id: 'Amulets_g', genesis: 'caster' }] };
    expect(applyCoeWeights(mods, bases, coe)).toEqual([]);
    expect(real.tiers.map((t) => t.weight)).toEqual([700, 900]);
    expect(genesis.tiers[0].weight).toBe(1000);
  });

  it('is idempotent', () => {
    const mods = { mods: [trap('Amulets/Trap', [tier(5, 1000, 'default')])] };
    const bases = { items: [amulets(['Amulets/Trap'])] };
    applyCoeWeights(mods, bases, coe);
    expect(applyCoeWeights(mods, bases, coe)).toEqual([]);
  });
});

describe('the shipped data', () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const mods = JSON.parse(readFileSync(join(ROOT, 'data/patches/0.5.0/mods.json'), 'utf8'));
  const byId = new Map(mods.mods.map((m) => [m.id, m]));

  it("weights the amulet's Trap Skills levels as Craft of Exile does (850 in all), not 1,000 a tier", () => {
    const m = byId.get('Amulets/GlobalIncreaseTrapSkillGemLevel');
    expect(m.tiers.map((t) => [t.ilvl, t.weight, t.weightSource])).toEqual([[5, 500, 'craftofexile'], [41, 250, 'craftofexile'], [75, 100, 'craftofexile']]);
  });
});
