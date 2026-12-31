import { describe, it, expect } from 'vitest';
import { summarize, craftOf, craftLink, POOL_ID, MAX_WANTED, EXTRAS_PER_SIDE } from './summarize.mjs';
import { toMarkdown } from './report.mjs';

// Items arrive in poe.ninja's format; the fake resolver reads `mods: [[id, tier]]` off them.
const raw = (slot, rarity, baseName, mods = []) => ({ inventoryId: slot, rarity, baseType: baseName, mods });
const resolve = (items) => items.map((it) => ({
  slot: it.inventoryId, baseId: `id:${it.baseType}`, baseName: it.baseType, level: 80,
  mods: it.mods.map(([modId, tierDisplay]) => ({ modId, tierDisplay })),
}));
const INFO = {
  life: { text: '+# to maximum Life', side: 'prefix' }, armour: { text: '#% increased Armour', side: 'prefix' },
  ms: { text: '#% increased Movement Speed', side: 'prefix' }, fire: { text: '+#% to Fire Resistance', side: 'suffix', pooled: true },
  cold: { text: '+#% to Cold Resistance', side: 'suffix', pooled: true }, chaos: { text: '+#% to Chaos Resistance', side: 'suffix' },
};
const opts = { resolve, modInfo: (id) => INFO[id], caps: () => ({ prefixes: 3, suffixes: 3 }) };
const ch = (className, skill, items) => ({ className, skill, items });

describe('summarize', () => {
  it('splits mods into compulsory (>= 70% of rare wearers) and pool, per build and slot', () => {
    const chars = [
      ...Array.from({ length: 8 }, (_, i) => ch('Titan', 'Earthquake', [raw('Boots', 'Rare', 'Plated Greaves', [['ms', 1], ['life', 2 + (i % 2)], ...(i < 3 ? [['chaos', 3]] : [])])])),
      ...Array.from({ length: 2 }, () => ch('Titan', 'Earthquake', [raw('Boots', 'Unique', 'Legion Sabatons')])),
      ch('Deadeye', 'Lightning Arrow', [raw('Boots', 'Rare', 'Plated Greaves', [['ms', 1]])]),
    ];
    const [b] = summarize(chars, { ...opts, minWearers: 3 });
    expect(b).toMatchObject({ build: 'Titan · Earthquake', characters: 10 });
    const boots = b.slots.find((s) => s.slot === 'Boots');
    expect(boots).toMatchObject({ rare: 8, unique: 2 });
    expect(boots.compulsory.map((m) => [m.modId, m.share, m.tier])).toEqual([['life', 1, 2], ['ms', 1, 1]]);
    expect(boots.pool.map((m) => [m.modId, m.share])).toEqual([['chaos', 3 / 8]]);
    expect(boots.alsoWorn).toEqual([]);
  });

  it('keeps every other worn mod, under the pool share, as also worn', () => {
    const chars = Array.from({ length: 11 }, (_, i) => ch('Titan', 'Earthquake', [raw('Boots', 'Rare', 'Plated Greaves', [['ms', 1], ...(i === 0 ? [['chaos', 3]] : [])])]));
    const boots = summarize(chars, opts)[0].slots.find((s) => s.slot === 'Boots');
    expect(boots.pool).toEqual([]);
    expect(boots.alsoWorn.map((m) => [m.modId, m.wearers, m.tier])).toEqual([['chaos', 1, 3]]);
  });

  it('counts two rings once per character and pools fire/cold/lightning as "N of them"', () => {
    const chars = Array.from({ length: 4 }, () => ch('Infernalist', 'Fireball', [
      raw('Ring', 'Rare', 'Ruby Ring', [['life', 1], ['fire', 1], ['cold', 2]]),
      raw('Ring2', 'Rare', 'Ruby Ring', [['life', 3], ['fire', 2]]),
    ]));
    const ring = summarize(chars, opts)[0].slots.find((s) => s.slot === 'Ring');
    expect(ring.rare).toBe(4);
    expect(ring.compulsory).toEqual(expect.arrayContaining([
      expect.objectContaining({ modId: 'life', wearers: 4, tier: 1 }), expect.objectContaining({ modId: POOL_ID, wearers: 4, count: 2 })]));
    expect(ring.bases).toEqual([{ name: 'Ruby Ring', baseId: 'id:Ruby Ring', n: 8 }]);
  });

  it('builds a craft within the base caps and a solver link with a 1 div base price', () => {
    const s = {
      compulsory: [{ modId: 'life', side: 'prefix', tier: 1 }, { modId: POOL_ID, side: 'suffix', count: 2 }],
      pool: [{ modId: 'armour', side: 'prefix', tier: 2 }, { modId: 'ms', side: 'prefix', tier: 1 }, { modId: 'chaos', side: 'suffix', tier: 3 }],
    };
    const mods = craftOf(s, 'b', { prefixes: 2, suffixes: 2 }, null, () => null, ['F', 'C', 'L']);
    expect(mods.map((m) => m.modId)).toEqual(['life', POOL_ID, 'armour', 'ms']);
    const link = craftLink('https://x', { baseId: 'Rings', baseName: 'Ruby Ring', level: 82, mods, pooledIds: ['F', 'C', 'L'] });
    const wire = JSON.parse(Buffer.from(link.split('?c=')[1], 'base64url').toString());
    // The last prefix is any 1 of the two other worn prefixes; the suffixes are full with the resistances.
    expect(wire).toMatchObject({ b: 'Rings', n: 'Ruby Ring', bd: '1', t: [['life', 1], ['F', 4, 1, 2], ['C', 4, 1, 2], ['L', 4, 1, 2], ['armour', 2, 2, 1], ['ms', 1, 2, 1]] });
    expect(toMarkdown({ league: 'L', patch: 'p', characters: 1, rules: { compulsory: 0.7, minShare: 0.1 }, builds: [] })).toContain('Popular rare items');
  });
});

describe('craftOf', () => {
  it('wants any one of the three most worn extras per side, resistances counting as one choice', () => {
    const s = {
      compulsory: [{ modId: 'es', side: 'prefix', tier: 1 }, { modId: 'esp', side: 'prefix', tier: 1 }],
      pool: [],
      alsoWorn: [{ modId: 'rarity', side: 'suffix', tier: 1 }, { modId: POOL_ID, side: 'suffix', count: 1 }, { modId: 'int', side: 'suffix', tier: 3 },
        { modId: 'esLife', side: 'prefix', tier: 2 }, { modId: 'crit', side: 'suffix', tier: 1 }],
    };
    const mods = craftOf(s, 'b', { prefixes: 3, suffixes: 3 }, null, () => null, ['F', 'C', 'L']);
    expect(mods.filter((m) => !m.slot).map((m) => m.modId)).toEqual(['es', 'esp', 'esLife']);
    expect(mods.filter((m) => m.slot === 3).map((m) => [m.modId, m.need])).toEqual(
      [['rarity', 1], ['F', 1], ['C', 1], ['L', 1], ['int', 1]]);
  });

  it('leaves the rest of the room open: only the most worn extras are named', () => {
    const worn = Array.from({ length: 20 }, (_, i) => ({ modId: `s${i}`, side: 'suffix', tier: 1 }));
    const mods = craftOf({ compulsory: [{ modId: 'es', side: 'prefix', tier: 1 }], pool: [], alsoWorn: worn }, 'b', { prefixes: 3, suffixes: 3 }, null);
    expect(mods.map((m) => [m.modId, m.need])).toEqual([['es', undefined], ['s0', 1], ['s1', 1], ['s2', 1]]);
    expect(EXTRAS_PER_SIDE).toBeLessThan(MAX_WANTED);
  });

  it('never puts two mods of one exclusion family on the craft', () => {
    const s = { compulsory: [{ modId: 'es', side: 'prefix', tier: 1 }], pool: [{ modId: 'esHybrid', side: 'prefix', tier: 1 }, { modId: 'life', side: 'prefix', tier: 1 }] };
    const fam = { es: ['ES'], esHybrid: ['ES', 'Life'], life: ['Life'] };
    expect(craftOf(s, 'b', { prefixes: 3, suffixes: 3 }, null, (id) => fam[id]).map((m) => m.modId)).toEqual(['es', 'life']);
  });
});
