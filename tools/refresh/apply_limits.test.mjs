// The step that gives the rings and amulets whose implicit moves their slots (Dusk Amulet: 4 prefixes,
// 2 suffixes) a row of their own. A synthetic dump, so the rule is pinned apart from what RePoE ships.

import { describe, it, expect } from 'vitest';
import { applyLimits, slotShift } from './apply_limits.mjs';

const P = 'local_maximum_prefixes_allowed_+';
const S = 'local_maximum_suffixes_allowed_+';
const mods = {
  Dusk: { stats: [{ id: P, min: 1, max: 1 }, { id: S, min: -1, max: -1 }] },
  Twisted: { stats: [{ id: P, min: -1, max: -1 }, { id: S, min: 0, max: 0 }] },
  Life: { stats: [{ id: 'base_maximum_life', min: 10, max: 20 }] },
};
const entry = (name, implicits, drop = 1, cls = 'Amulet') => ({ name, item_class: cls, release_state: 'released', implicits, drop_level: drop });
const repoe = {
  a: entry('Crimson Amulet', ['Life']),
  b: entry('Dusk Amulet', ['Dusk']),
  c: entry('Twisted Amulet', ['Twisted'], 1),
  d: entry('Lament Amulet', ['Twisted'], 42),
};
const pools = { normal: { prefixes: ['Amulets/IncreasedLife'], suffixes: ['Amulets/Fire'] } };
const items = [
  { id: 'Amulets', name: 'Amulets', category: 'Amulets', class: 'Amulets', pools,
    bases: ['Crimson Amulet', 'Dusk Amulet', 'Lament Amulet', 'Twisted Amulet'] },
  { id: 'Rings', name: 'Rings', category: 'Rings', class: 'Rings', pools, bases: ['Ruby Ring'] },
];

describe('applyLimits', () => {
  const out = applyLimits(items, repoe, mods);
  const row = (id) => out.find((b) => b.id === id);

  it('gives a slot-moving base its own row with its caps, and takes it off the parent', () => {
    expect(row('Amulets_4p2s')).toMatchObject({ bases: ['Dusk Amulet'], name: 'Dusk Amulet',
      // While Magic too: one more prefix than a plain amulet's one, one suffix fewer than its one.
      limits: { prefixes: 4, suffixes: 2, crafted: 1, magic: { prefixes: 2, suffixes: 0 } }, category: 'Amulets', pools });
    expect(row('Amulets').bases).toEqual(['Crimson Amulet']);
    expect(row('Amulets').limits).toBeUndefined();
  });

  it('puts bases with the same caps in one row, lowest drop level first', () => {
    expect(row('Amulets_2p3s').bases).toEqual(['Twisted Amulet', 'Lament Amulet']);
  });

  it('is idempotent', () => {
    expect(applyLimits(out, repoe, mods)).toEqual(out);
  });

  it('leaves a base whose entries disagree in its parent', () => {
    const warned = [];
    const split = applyLimits(items, { ...repoe, e: entry('Dusk Amulet', ['Twisted']) }, mods, (m) => warned.push(m));
    expect(split.find((b) => b.id === 'Amulets').bases).toContain('Dusk Amulet');
    expect(warned[0]).toMatch(/Dusk Amulet/);
  });
});

describe('slotShift', () => {
  it('sums the two implicit stats', () => {
    expect(slotShift([repoe.b], mods)).toEqual({ p: 1, s: -1 });
    expect(slotShift([repoe.a], mods)).toEqual({ p: 0, s: 0 });
  });
});
