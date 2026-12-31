import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { loadPatch, whiteItem } from '../../engine/src/index.ts';
import { BLOODMARKS, bloodmarksFor } from '../../engine/src/forgemarks.ts';
import type { Prices } from './cost.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { ReplayReport, ReplayResult } from './markovFromItem.ts';
import { GameEmulator } from './audit/gameEmulator.ts';

/**
 * The Bloodvials of the Reforging Bench (1.0) in the true cost. The rules (the game's data and the maintainer's
 * rulings, 2026-12-12): a vial goes on a suffix of a Rare of item level 65 or more; reforging turns it into one of
 * its faction's Bloodforged suffixes, each as likely as the next (assumed), FRACTURED; never on an item already
 * holding a fractured mod, so one reforge per item.
 */

const real = loadPatch('data/patches/0.5.0');

describe('the Bloodforged data', () => {
  it('gives each faction its pool: a ring Rithva only, an amulet Rithva and Sevira, a belt Sevira, from item level 65', () => {
    const factions = (id: string, lvl = 82) => bloodmarksFor(real.bases.get(id)!, lvl).map((m) => m.faction).sort();
    expect(factions('Rings')).toEqual(['rithva']);
    expect(factions('Amulets')).toEqual(['rithva', 'sevira']);
    expect(factions('Belts')).toEqual(['sevira']);
    expect(factions('Wands')).toEqual(['komaki']);
    expect(factions('Gloves_str')).toEqual(['eldra']);
    expect(factions('Rings', 64)).toEqual([]);
    expect(BLOODMARKS.length).toBe(4);
    // Every pooled mod is a Bloodforged suffix of its faction, of one tier at level 65, its odds marked assumed.
    for (const b of real.bases.values()) {
      for (const [faction, pool] of Object.entries(b.pools.bloodforged ?? {})) {
        expect(pool.prefixes).toEqual([]);
        for (const id of pool.suffixes) {
          const m = real.mods.get(id)!;
          expect([m.source, m.type, m.tiers.length, m.tiers[0]!.ilvl, m.tiers[0]!.weightSource])
            .toEqual(['bloodforged', 'suffix', 1, 65, 'default']);
          expect(m.tags).toContain(BLOODMARKS.find((v) => v.faction === faction)!.tag);
        }
      }
    }
  });
});

// A tiny craft on a wand-like base: two normal prefixes and suffixes, three Komaki Bloodforged suffixes.
const mod = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: [['low', 3], ['high', 1]].map(([name, weight]) => ({ name: name as string, ilvl: 1, weight: weight as number, ranges: [] })),
});
const blood = (id: string): Mod => ({
  id, source: 'bloodforged', blood: 'komaki', type: 'suffix', family: id, tags: [], text: id,
  tiers: [{ name: 'of Blood', ilvl: 65, weight: 1, weightSource: 'default', ranges: [] }],
});
const base: ItemBase = {
  id: 'B', name: 'B', category: 'Wands',
  pools: {
    normal: { prefixes: ['A', 'B'], suffixes: ['C', 'D'] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
    bloodforged: { komaki: { prefixes: [], suffixes: ['K1', 'K2', 'K3'] } },
  },
};
const data: PatchData = {
  patch: 't',
  mods: new Map([mod('A', 'prefix'), mod('B', 'prefix'), mod('C', 'suffix'), mod('D', 'suffix'), blood('K1'), blood('K2'), blood('K3')]
    .map((m) => [m.id, m])),
  bases: new Map([[base.id, base]]),
};
const targets = [{ modId: 'A', minTierIndex: 1 }, { modId: 'C', minTierIndex: 1 }, { modId: 'K1' }];
const sheet = (vial?: number): Prices => ({
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, ...(vial === undefined ? {} : { 'bloodmark:komaki': vial }) }, omens: {},
});
function played(r: ReplayReport | undefined): ReplayResult {
  if (!r?.ok) throw new Error(`no replay: ${r ? r.reason : 'absent'}`);
  return r;
}

describe('a Bloodvial in the game emulator', () => {
  it('turns the marked suffix into a fractured Bloodforged one, evenly, and refuses below item level 65 or on a fractured item', () => {
    const emu = new GameEmulator(data);
    const item = { ...whiteItem(base, 70), rarity: 'rare' as const, prefixes: [{ modId: 'A', tierName: 'high' }], suffixes: [{ modId: 'D', tierName: 'low' }] };
    let seed = 3;
    const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const env = { rng, start: item, worth: () => 0, forgemarkSpot: () => ({ side: 'suffix' as const, index: 0 }) };
    const action = { currency: 'bloodmark', faction: 'komaki', name: 'Bloodvial of Komaki', on: 'suffix' } as const;
    const seen = new Map<string, number>();
    for (let k = 0; k < 3_000; k++) {
      const moved = emu.play(action, item, env);
      if ('illegal' in moved) throw new Error(moved.illegal);
      expect(moved.item.suffixes.length).toBe(1);
      const s = moved.item.suffixes[0]!;
      expect(s.fractured).toBe(true);
      seen.set(s.modId, (seen.get(s.modId) ?? 0) + 1);
    }
    expect([...seen.keys()].sort()).toEqual(['K1', 'K2', 'K3']);
    for (const c of seen.values()) expect(Math.abs(c / 3_000 - 1 / 3)).toBeLessThan(0.04);
    expect('illegal' in emu.play(action, { ...item, level: 64 }, env)).toBe(true);
    expect('illegal' in emu.play(action, { ...item, prefixes: [{ modId: 'A', tierName: 'high', fractured: true }] }, env)).toBe(true);
  });
});

describe('a Bloodvial in a solve', () => {
  const opts = { restartCost: 50, tolerance: 1e-12 } as const;

  it('is the only way to a wanted Bloodforged mod: offered at every Search effort, and the replay and emulator agree with V', () => {
    const none = markovFromItem(data, sheet(), whiteItem(base, 70), targets, opts);
    expect(none.feasible).toBe(false);
    const r = markovFromItem(data, sheet(2), whiteItem(base, 70), targets, { ...opts, replay: { runs: 20_000, seed: 5 } });
    expect(r.feasible).toBe(true);
    expect(r.bound).toBe('exact');
    expect([...r.policy.values()].some((a) => a.currency === 'bloodmark')).toBe(true);
    const rep = played(r.replay);
    expect(Math.abs(rep.meanCost - r.expectedCost)).toBeLessThan(3 * rep.stdErr);
    expect(rep.movesPerCraft['bloodmark'] ?? 0).toBeGreaterThan(0);
    const emulated = markovFromItem(data, sheet(2), whiteItem(base, 70), targets,
      { ...opts, replay: { runs: 20_000, seed: 7, emulator: new GameEmulator(data).emulate } });
    const e = played(emulated.replay);
    expect(Math.abs(e.meanCost - emulated.expectedCost)).toBeLessThan(3 * e.stdErr);
  }, 300_000);

  it('a dearer vial makes a dearer craft, and below item level 65 there is no plan', () => {
    const cheap = markovFromItem(data, sheet(2), whiteItem(base, 70), targets, opts);
    const dear = markovFromItem(data, sheet(20), whiteItem(base, 70), targets, opts);
    expect(dear.expectedCost).toBeGreaterThan(cheap.expectedCost);
    expect(markovFromItem(data, sheet(2), whiteItem(base, 64), targets, opts).feasible).toBe(false);
  });
});

describe('a Bloodforged mod with no plan', () => {
  // The page showed the id in the game's files, "Rings/Blood_MarakethRingWindSkillLevel1" (2026-12-29).
  it('is named by its own words, never by its id', () => {
    const at = (level: number) => markovFromItem(real, { patch: 'x', currency: {}, omens: {} } as unknown as Prices,
      whiteItem(real.bases.get('Rings')!, level), [{ modId: 'Rings/Blood_MarakethRingWindSkillLevel1' }]).reason;
    expect(at(82)).toMatch(/^\+1 to Level of all Wind Skill Gems is Bloodforged: only a Bloodvial makes it/);
    expect(at(60)).toBe('+1 to Level of all Wind Skill Gems is Bloodforged: it needs item level 65');
  });

  it('and so is any other mod a craft is refused for, and its base', () => {
    const r = markovFromItem(real, { patch: 'x', currency: {}, omens: {} } as unknown as Prices, whiteItem(real.bases.get('Rings')!, 82), [{ modId: [...real.mods.values()].find((m) => m.source === 'desecrated' && m.id.startsWith('Boots_dex/'))!.id }]).reason;
    expect(r).toMatch(/isn't in this base's desecrated pool$/);
    expect(r).not.toMatch(/Boots_dex|Rings/);
  });
});
