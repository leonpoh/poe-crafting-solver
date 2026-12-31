// Rings and amulets whose implicit moves their slots — a Dusk Amulet holds four prefixes and two
// suffixes — ship as rows of their own (tools/refresh/apply_limits.mjs). Before they did, a Dusk
// Amulet was read and planned as a 3 + 3 amulet.
import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { limitsOf } from '../../packages/engine/src/item.ts';
import { baseNameIndex } from '../../packages/engine/src/baseLookup.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { optimize } from './engine.ts';
import { readPastedItem, itemModsFrom } from './pasteItem.ts';
import { runSolve } from './solve.ts';

const data = loadPatch('data/patches/0.5.0');
const eng = { data, prices: loadPrices('data/patches/0.5.0') };

describe('slot-moving ring and amulet bases', () => {
  it.each([
    ['Dusk Amulet', 'Amulets_4p2s', 4, 2], ['Gloam Amulet', 'Amulets_2p4s', 2, 4],
    ['Penumbra Amulet', 'Amulets_5p1s', 5, 1], ['Tenebrous Amulet', 'Amulets_1p5s', 1, 5],
    ['Twisted Amulet', 'Amulets_2p3s', 2, 3], ['Lament Amulet', 'Amulets_2p3s', 2, 3],
    ['Distorted Amulet', 'Amulets_3p2s', 3, 2], ['Portent Amulet', 'Amulets_3p2s', 3, 2],
    ['Absent Amulet', 'Amulets_2p2s', 2, 2],
    ['Dusk Ring', 'Rings_4p2s', 4, 2], ['Gloam Ring', 'Rings_2p4s', 2, 4],
    ['Penumbra Ring', 'Rings_5p1s', 5, 1], ['Tenebrous Ring', 'Rings_1p5s', 1, 5],
  ])('%s is its own row, %s, holding %i + %i', (name, id, p, s) => {
    expect(baseNameIndex(data).get(name.toLowerCase())).toEqual([id]);
    // The same slots are moved while the item is Magic, from 1 + 1 (`magicLimits`).
    const magic = { prefixes: Math.max(0, p - 2), suffixes: Math.max(0, s - 2) };
    expect(limitsOf(data.bases.get(id))).toEqual({ prefixes: p, suffixes: s, crafted: 1, magic });
  });

  it('keeps the plain bases on the 3 + 3 rows, rolling the same pool', () => {
    expect(baseNameIndex(data).get('stellar amulet')).toEqual(['Amulets']);
    expect(limitsOf(data.bases.get('Amulets'))).toEqual({ prefixes: 3, suffixes: 3, crafted: 1 });
    expect(data.bases.get('Amulets_4p2s')!.pools).toEqual(data.bases.get('Amulets')!.pools);
  });

  it('reads a pasted Dusk Amulet with all four prefixes', () => {
    const text = [
      'Item Class: Amulets', 'Rarity: Rare', 'Grim Charm', 'Dusk Amulet', '--------', 'Item Level: 82', '--------',
      '+1 Prefix Modifier allowed (implicit)', '-1 Suffix Modifier allowed (implicit)', '--------',
      '+15 to maximum Life', '+12 to maximum Mana', '+10 to maximum Energy Shield', '+20 to Accuracy Rating',
    ].join('\n');
    const r = readPastedItem(data, text)!;
    expect(r.baseId).toBe('Amulets_4p2s');
    const l = limitsOf(data.bases.get(r.baseId!));
    const mods = itemModsFrom(r, l);
    expect(mods.prefixes).toHaveLength(4);
    expect(mods.dropped).toBe(0);
  });

  // An over-full side is cut to THAT side's cap. Both pages used to pass the larger of the two caps, so on
  // a Penumbra Amulet (5 + 1) a paste reading two suffixes kept both: the item went to the solver one over
  // its suffix cap, and the craft came back as impossible (no finite cost) instead of planned on one.
  it('cuts each side of a pasted Penumbra Amulet to its own cap', () => {
    const text = [
      'Item Class: Amulets', 'Rarity: Rare', 'Grim Charm', 'Penumbra Amulet', '--------', 'Item Level: 82', '--------',
      '+15 to maximum Life', '+20 to Strength', '+20 to Dexterity',
    ].join('\n');
    const r = readPastedItem(data, text)!;
    expect(r.baseId).toBe('Amulets_5p1s');
    const mods = itemModsFrom(r, limitsOf(data.bases.get(r.baseId!)), { assume: true });
    expect(mods.prefixes.map((m) => m.modId)).toEqual(['Amulets/IncreasedLife']);
    expect(mods.suffixes.map((m) => m.modId)).toEqual(['Amulets/Strength']);
    expect(mods.dropped).toBe(1);
  });

  const fourPrefixes = ['Amulets/IncreasedLife', 'Amulets/IncreasedMana', 'Amulets/EnergyShield', 'Amulets/IncreasedAccuracy']
    .map((modId) => ({ modId, tierDisplay: 99 }));

  it('plans four prefixes on a Dusk Amulet, and refuses them on a plain one', () => {
    expect(optimize(eng, 'Amulets_4p2s', 82, fourPrefixes).frontier.length).toBeGreaterThan(0);
    expect(() => optimize(eng, 'Amulets', 82, fourPrefixes)).toThrow();
  }, 300_000);

  // A five-prefix Penumbra craft solves too (52 s here, a measurement, not a check).
  it('prices the true cost of a four-prefix Dusk Amulet craft', () => {
    const got = runSolve(eng, { kind: 'lab', from: { baseId: 'Amulets_4p2s', level: 82 }, targets: fourPrefixes });
    if (got.kind !== 'lab') throw new Error('wrong kind');
    expect(got.result.frontier.length).toBeGreaterThan(0);
    expect(got.markov?.expectedCost).toBeGreaterThan(0);
    expect(Number.isFinite(got.markov?.expectedCost)).toBe(true);
  }, 300_000);
});
