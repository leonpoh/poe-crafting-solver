import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyNotedEssences, applyNotedWeights } from './apply_patch_notes.mjs';
import { mergeRefresh } from './merge_refresh.mjs';

const load = (p) => JSON.parse(readFileSync(p, 'utf8'));
const notes = load('data/weights/patch-1.0.1.json');
const mods = load('data/patches/0.5.0/mods.json').mods;
const bases = load('data/patches/0.5.0/base_items.json').items;

describe('a patch’s notes', () => {
  it('change a weight once, and never one a source has since moved', () => {
    const m = [{ id: 'A', tiers: [{ weight: 500 }, { weight: 640 }] }];
    expect(applyNotedWeights(m, [{ mod: 'A', from: 500, to: 750, roughly: true }])).toHaveLength(1);
    expect(m[0].tiers).toEqual([{ weight: 750, weightSource: 'patch-notes' }, { weight: 640 }]);
    expect(applyNotedWeights(m, [{ mod: 'A', from: 500, to: 750, roughly: true }])).toEqual([]);
  });

  it('are in the shipped data, which running them again leaves as it is', () => {
    for (const w of notes.weights) expect([w.mod, mods.find((m) => m.id === w.mod).tiers.some((t) => t.weight === w.to)]).toEqual([w.mod, true]);
    expect(applyNotedWeights(structuredClone(mods), notes.weights)).toEqual([]);
  });

  it('put the new essences on each weapon they name, once', () => {
    const b = { items: [{ id: 'Bows', category: 'Bows', pools: { essence: { prefixes: [], suffixes: [] } } }, { id: 'Rings', category: 'Rings', pools: { essence: { prefixes: [], suffixes: [] } } }] };
    const m = { mods: [] }; const e = { essences: [] };
    const repoe = { X: { generation_type: 'suffix', type: 'Crit', groups: ['F'], text: '[A|B] (21-27)%', required_level: 63, stats: [{ min: 21, max: 27 }] } };
    const run = () => applyNotedEssences(m, b, e, [{ name: 'Bloodbound Essence', code: 'X', categories: ['Bows'] }], repoe);
    run(); run();
    expect(m.mods).toHaveLength(1);
    expect(m.mods[0]).toMatchObject({ id: 'Bows/PerfectEssence_Crit', source: 'perfect_essence', tiers: [{ name: 'Bloodbound Essence', ilvl: 63, ranges: [[21, 27]] }] });
    expect(b.items.map((x) => x.pools.essence.suffixes)).toEqual([['Bows/PerfectEssence_Crit'], []]);
    expect(e.essences).toHaveLength(1);
    const holds = bases.filter((x) => x.pools.essence.suffixes.some((id) => /CorruptedBloodOn/.test(id))).map((x) => x.category);
    expect(new Set(holds)).toEqual(new Set(notes.essences.flatMap((x) => x.categories)));
  });
});

describe('merging a small patch', () => {
  it('adds a new base name, a new modifier and a new range, and touches nothing else', () => {
    const own = { id: 'S', category: 'S', bases: ['A'], pools: { normal: { prefixes: [], suffixes: ['S/x'] } } };
    const m = [{ id: 'S/x', source: 'normal', tiers: [{ name: 't', ilvl: 1, weight: 300, ranges: [[1, 2]] }] }];
    const fresh = { id: 'S', category: 'S', bases: ['A', 'B'], pools: { normal: { prefixes: [], suffixes: ['S/x', 'S/y'] } } };
    const fm = [{ id: 'S/x', source: 'normal', tiers: [{ name: 't', ilvl: 1, weight: 1, ranges: [[2, 3]] }] }, { id: 'S/y', source: 'normal', tiers: [{ name: 'u', ilvl: 5, weight: 1, ranges: [[4, 4]] }] }];
    expect(mergeRefresh(m, [own], fm, [fresh])).toHaveLength(3);
    expect(own.bases).toEqual(['A', 'B']);
    expect(own.pools.normal.suffixes).toEqual(['S/x', 'S/y']);
    expect(m[0].tiers[0]).toMatchObject({ weight: 300, ranges: [[2, 3]] });
    expect(m[1].tiers[0]).toMatchObject({ weight: 1000, weightSource: 'default' });
    expect(mergeRefresh(m, [own], fm, [fresh])).toEqual([]);
  });
});
