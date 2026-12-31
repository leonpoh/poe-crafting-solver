import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { transmuteProbability, desecrationProbability, desecrationOffered, desecrationOfferChance } from '../../packages/engine/src/probability.ts';
import { whiteItem } from '../../packages/engine/src/item.ts';
import { withRunes } from '../../packages/engine/src/runes.ts';
import type { Mod, PatchData } from '../../packages/engine/src/types.ts';
import { listAltered, listBloodforged, listDesecrated, listMods, listPerfectEssences } from '../lib/engine.ts';
import type { EngineMod } from '../lib/engineTypes.ts';
import { chanceText, modChance, rarestFirst, rarityWords, type ModChance } from './rarity.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const all = (baseId: string, runes: readonly string[] = []): EngineMod[] => {
  const own = listMods(data, baseId, runes);
  return [...own.prefixes, ...own.suffixes, ...listDesecrated(data, baseId), ...listPerfectEssences(data, baseId), ...listAltered(data, baseId)];
};
const byText = (baseId: string, re: RegExp, source: EngineMod['source'] = 'normal', runes: readonly string[] = []): EngineMod => {
  const m = all(baseId, runes).find((x) => x.source === source && re.test(x.text));
  if (!m) throw new Error(`no ${source} mod ${re} on ${baseId}`);
  return m;
};
const chanceOf = (c: ModChance): number => { if (c.kind !== 'chance') throw new Error(`no chance: ${c.kind}`); return c.p; };

/** The weight-pool sum written out by hand from the raw data: one draw from both sides of an empty item. */
function byHand(d: PatchData, baseId: string, level: number, modId: string, minTierIndex = 0): number {
  const base = d.bases.get(baseId)!;
  const w = (m: Mod, from = 0): number => m.tiers.slice(from).filter((t) => t.ilvl <= level).reduce((s, t) => s + t.weight, 0);
  const total = [...base.pools.normal.prefixes, ...base.pools.normal.suffixes].reduce((s, id) => s + w(d.mods.get(id)!), 0);
  return w(d.mods.get(modId)!, minTierIndex) / total;
}

describe('modChance: one new random mod on a clean item (RAR-3)', () => {
  const cases: [string, RegExp, number][] = [
    ['Boots_dex_int', /Movement Speed/, 82],
    ['Rings', /Fire Resistance/, 75],
    ['Wands', /Spell Damage/, 60],
  ];
  for (const [baseId, re, level] of cases) {
    it(`${baseId} @${level}: ${re} equals the engine's transmute draw and the pool worked out by hand`, () => {
      const mod = byText(baseId, re);
      const p = chanceOf(modChance(data, baseId, level, [], mod));
      expect(p).toBe(transmuteProbability(data, data.bases.get(baseId)!, mod.id, { level }));
      expect(p).toBeCloseTo(byHand(data, baseId, level, mod.id), 12);
      expect(p).toBeGreaterThan(0);
      expect(p).toBeLessThan(1);
    });
  }

  it('a tier asked for counts that tier or better only: tier 1 is rarer than any tier, and matches the best tier by hand', () => {
    const mod = byText('Boots_dex_int', /Movement Speed/);
    const n = data.mods.get(mod.id)!.tiers.length;
    const any = chanceOf(modChance(data, 'Boots_dex_int', 100, [], mod));
    const t1 = chanceOf(modChance(data, 'Boots_dex_int', 100, [], mod, 1));
    const t2 = chanceOf(modChance(data, 'Boots_dex_int', 100, [], mod, 2));
    expect(t1).toBeLessThan(t2);
    expect(t2).toBeLessThan(any);
    expect(t1).toBeCloseTo(byHand(data, 'Boots_dex_int', 100, mod.id, n - 1), 12);
    expect(chanceOf(modChance(data, 'Boots_dex_int', 100, [], mod, n))).toBe(any);
  });

  it('a lower item level drops the higher tiers from both the mod and the pool', () => {
    const mod = byText('Boots_dex_int', /Movement Speed/);
    const at40 = chanceOf(modChance(data, 'Boots_dex_int', 40, [], mod));
    expect(at40).toBeCloseTo(byHand(data, 'Boots_dex_int', 40, mod.id), 12);
    expect(at40).not.toBeCloseTo(chanceOf(modChance(data, 'Boots_dex_int', 82, [], mod)), 6);
  });

  it('every normal mod of a base sums to one: it is a single draw over the whole pool', () => {
    const list = all('Helmets_str').filter((m) => m.source === 'normal');
    const sum = list.reduce((s, m) => { const c = modChance(data, 'Helmets_str', 100, [], m); return s + (c.kind === 'chance' ? c.p : 0); }, 0);
    expect(sum).toBeCloseTo(1, 9);
  });
});

describe('item-level gate (RAR-5)', () => {
  it('an asked tier above the item level says it cannot roll, and the level it needs', () => {
    const mod = byText('Boots_dex_int', /Movement Speed/);
    const best = data.mods.get(mod.id)!.tiers.at(-1)!;
    const c = modChance(data, 'Boots_dex_int', best.ilvl - 1, [], mod, 1);
    expect(c).toEqual({ kind: 'gated', level: best.ilvl - 1, needs: best.ilvl });
    expect(rarityWords(c)).toBe(`Can't roll at item level ${best.ilvl - 1} (needs ${best.ilvl})`);
    expect(modChance(data, 'Boots_dex_int', best.ilvl, [], mod, 1).kind).toBe('chance');
  });
});

describe('desecrated mods (RAR-6)', () => {
  it('answer for one Desecration on an empty Rare, through the engine, and are always an estimate', () => {
    const mod = all('Body_Armours_str').find((m) => m.source === 'desecrated' && !m.bone)!;
    const c = modChance(data, 'Body_Armours_str', 82, [], mod);
    const item = whiteItem(data.bases.get('Body_Armours_str')!, 82);
    expect(c).toEqual({ kind: 'chance', p: desecrationOfferChance(data, item, mod.id), estimate: true, per: 'desecration' });
    expect(rarityWords(c)).toMatch(/^(≈ 1 in [\d,]+ \([\d.]+%\)|under 0\.1%) per Desecration \(estimate\)$/);
  });

  it('reads the three offers as three different mods, as the game shows them and the plan prices them', () => {
    // Read as three independent draws, a repeat wasted an offer and the row said the mod came less often than
    // it does (and than the plan's own odds, markovOffer.ts `exactKeep`, take it to).
    const mod = all('Body_Armours_str').find((m) => m.source === 'desecrated' && !m.bone)!;
    const c = modChance(data, 'Body_Armours_str', 82, [], mod);
    const one = desecrationProbability(data, whiteItem(data.bases.get('Body_Armours_str')!, 82), mod.id);
    expect(c.kind === 'chance' && c.p).toBeGreaterThan(desecrationOffered(one));
    // A tier asked for: the same mod shown, rolling that tier or better.
    const n = data.mods.get(mod.id)!.tiers.length;
    if (n > 1) {
      const best = modChance(data, 'Body_Armours_str', 82, [], mod, 1);
      const item = whiteItem(data.bases.get('Body_Armours_str')!, 82);
      expect(best).toEqual({ kind: 'chance', p: desecrationOfferChance(data, item, mod.id, { minTierIndex: n - 1 }), estimate: true, per: 'desecration' });
    }
  });
});

describe('assumed weights are marked (RAR-7)', () => {
  it('every mod on a jewel is an estimate', () => {
    const mod = all('Jewels_ruby').find((m) => m.source === 'normal')!;
    const c = modChance(data, 'Jewels_ruby', 82, [], mod);
    expect(c.kind === 'chance' && c.estimate).toBe(true);
    expect(rarityWords(c)).toMatch(/\(estimate\)$/);
  });

  it('an assumed rune pool makes every chance on the item an estimate, and widens the pool (RAR-10)', () => {
    const mod = byText('Boots_dex_int', /Movement Speed/);
    const plain = modChance(data, 'Boots_dex_int', 82, [], mod);
    const runed = modChance(data, 'Boots_dex_int', 82, ['uhtreds-sidereus'], mod);
    expect(plain.kind === 'chance' && plain.estimate).toBe(false);
    expect(runed.kind === 'chance' && runed.estimate).toBe(true);
    expect(chanceOf(runed)).toBeLessThan(chanceOf(plain));
    expect(chanceOf(runed)).toBe(transmuteProbability(data, withRunes(data.bases.get('Boots_dex_int')!, ['uhtreds-sidereus']), mod.id, { level: 82 }));
  });

  it('a mod whose counted tier carries an assumed weight is an estimate', () => {
    let found: { baseId: string; mod: EngineMod } | undefined;
    for (const [baseId, b] of data.bases) {
      if (b.assumedWeights || b.category.startsWith('Tablet')) continue;
      const mod = all(baseId).find((m) => m.source === 'normal' && data.mods.get(m.id)!.tiers.some((t) => t.weightSource && t.weightSource !== 'craftofexile'));
      if (mod) { found = { baseId, mod }; break; }
    }
    expect(found).toBeDefined();
    const c = modChance(data, found!.baseId, 100, [], found!.mod);
    expect(c.kind === 'chance' && c.estimate).toBe(true);
  });
});

describe('mods no random roll gives (RAR-8)', () => {
  it('an essence-only mod says it comes from an essence, with no percentage', () => {
    const mod = all('Boots_dex_int').find((m) => m.source === 'essence')!;
    const c = modChance(data, 'Boots_dex_int', 82, [], mod);
    expect(c).toEqual({ kind: 'from', how: { k: 'rarity.fromEssence' } });
    expect(rarityWords(c)).not.toMatch(/%/);
  });
  it('a Perfect Essence, an alloy, an emotion and an Altered Collarbone mod each name their currency', () => {
    const perfect = all('Boots_dex_int').find((m) => m.source === 'perfect');
    if (perfect) expect(rarityWords(modChance(data, 'Boots_dex_int', 82, [], perfect))).toBe('From a Perfect Essence only, never rolled');
    const alloyBase = [...data.bases.keys()].find((id) => all(id).some((m) => m.source === 'alloy'))!;
    const alloy = all(alloyBase).find((m) => m.source === 'alloy')!;
    expect(rarityWords(modChance(data, alloyBase, 82, [], alloy))).toBe('From an alloy only, never rolled');
    const emo = all('Jewels_ruby').find((m) => m.source === 'perfect')!;
    expect(rarityWords(modChance(data, 'Jewels_ruby', 82, [], emo))).toMatch(/^From (Potent )?Liquid .+ only, never rolled$/);
    const altered = all('Amulets').find((m) => m.bone === 'altered')!;
    expect(rarityWords(modChance(data, 'Amulets', 82, [], altered))).toBe('From an Altered Collarbone only');
  });
  // A Bloodforged suffix is listed beside the base's own suffixes (the mod browser's Suffixes tab, the search), so
  // without a line of its own it read as a suffix that rolls like any other, with no chance shown.
  it('a Bloodforged mod names the Bloodvial that makes it, past its item level, and no orb or bone rolls one', () => {
    const weapon = listBloodforged(data, 'Wands')[0]!;
    expect(rarityWords(modChance(data, 'Wands', 82, [], weapon))).toBe('From Bloodvial of Komaki only, never rolled');
    // Both amulet vials make the two shared amulet mods: both are named.
    const shared = listBloodforged(data, 'Amulets').find((m) => m.blood?.includes(' or '))!;
    expect(rarityWords(modChance(data, 'Amulets', 82, [], shared))).toBe(`From ${shared.blood!} only, never rolled`);
    // Below the Bloodforged level the item-level gate is what is said.
    expect(modChance(data, 'Wands', 60, [], weapon)).toEqual({ kind: 'gated', level: 60, needs: 65 });
    // "never rolled": no base's random or Desecration pool holds a Bloodforged mod.
    const bloodIds = new Set([...data.bases.values()].flatMap((b) => Object.values(b.pools.bloodforged ?? {}).flatMap((p) => p.suffixes)));
    expect(bloodIds.size).toBeGreaterThan(0);
    for (const b of data.bases.values()) {
      for (const id of [...b.pools.normal.prefixes, ...b.pools.normal.suffixes, ...b.pools.desecrated.prefixes, ...b.pools.desecrated.suffixes]) {
        expect(bloodIds.has(id), `${id} on ${b.id}`).toBe(false);
      }
    }
  });
});

describe('chanceText (RAR-4)', () => {
  it.each([
    [1 / 25, '1 in 25 (4%)'],
    [1 / 400, '1 in 400 (0.25%)'],
    [1 / 14, '1 in 14 (7.1%)'],
    [0.26, '1 in 4 (26%)'],
    [1, '1 in 1 (100%)'],
    [0.001, '1 in 1,000 (0.1%)'],
    [0.000999, 'under 0.1%'],
    [1e-9, 'under 0.1%'],
    [0, 'under 0.1%'],
  ])('%f reads %s', (p, text) => {
    expect(chanceText(p)).toBe(text);
  });
  it('never reads 0% or 1 in 0', () => {
    for (let e = -1; e > -12; e -= 0.25) {
      const t = chanceText(10 ** e);
      expect(t).not.toMatch(/(^|\D)0%|1 in 0\b/);
    }
  });
});

describe('rarestFirst (RAR-13)', () => {
  it('orders by chance ascending, mods with no chance last, ties keep their order', () => {
    const c: Record<string, ModChance> = {
      a: { kind: 'chance', p: 0.2, estimate: false, per: 'mod' },
      b: { kind: 'from', how: { k: 'rarity.fromEssence' } },
      c: { kind: 'chance', p: 0.01, estimate: false, per: 'mod' },
      d: { kind: 'gated', level: 10, needs: 20 },
      e: { kind: 'chance', p: 0.2, estimate: true, per: 'mod' },
    };
    expect(rarestFirst(['a', 'b', 'c', 'd', 'e'], (x) => c[x])).toEqual(['c', 'a', 'e', 'b', 'd']);
  });
});

describe('speed (RAR-14)', () => {
  it('the largest base\'s whole list is worked out well under 50 ms (median of interleaved runs)', () => {
    const big = 'Jewels_diamond';
    const list = all(big);
    const other = all('Boots_dex_int');
    const times: number[] = [];
    for (let i = 0; i < 9; i++) {
      for (const m of other) modChance(data, 'Boots_dex_int', 82, [], m);
      const t0 = performance.now();
      for (const m of list) modChance(data, big, 82, [], m);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[4]!).toBeLessThan(50);
  });
});
