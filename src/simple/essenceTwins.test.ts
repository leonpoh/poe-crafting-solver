import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { listMods } from '../lib/engine.ts';
import { runSolve } from '../lib/solve.ts';
import { toTierTargets } from '../lib/engineMap.ts';
import { whiteItem } from '../../packages/engine/src/item.ts';
import { markovFromItem } from '../../packages/optimizer/src/markovFromItem.ts';
import { floorOf, hiddenTwin, landedAs, perfectTwinsOf, twinOf, twinTier, withTwins } from './essenceTwins.ts';
import { listPerfectEssences } from '../lib/engine.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const boots = listMods(data, 'Boots_dex_int');
const all = [...boots.prefixes, ...boots.suffixes];
const life = all.find((m) => m.id === 'Boots_dex_int/IncreasedLife')!;
const essLife = all.find((m) => m.id === 'Boots_dex_int/Essence_IncreasedLife')!;
const speed = all.find((m) => m.id === 'Boots_dex_int/MovementVelocity')!;

describe('essence twins', () => {
  it('pairs a rolled mod with the essence mod that prints the same', () => {
    expect(twinOf(life, all)?.id).toBe(essLife.id);
    expect(twinOf(essLife, all)?.id).toBe(life.id);
    expect(twinOf(speed, all)).toBeUndefined();
    expect(hiddenTwin(essLife, all)).toBe(true);
    expect(hiddenTwin(life, all)).toBe(false);
  });

  it('maps a tier to the twin tiers that reach the same number', () => {
    // Rolled tiers 120–149, 100–119, 85–99, 70–84, …; essence tiers 85–99, 70–84, 30–39.
    expect(twinTier(life, 1, essLife)).toBeUndefined(); // no essence gives 120+
    expect(twinTier(life, 3, essLife)).toBe(1); // 85+ → the 85–99 essence and nothing worse
    expect(twinTier(life, 4, essLife)).toBe(2); // 70+ → 85–99 or 70–84
    expect(twinTier(essLife, 1, life)).toBe(3); // essence 85–99 → rolled T3 or better
  });

  it('counts every number of the words: 13–19 is no 1–12 to 202–234 Lightning Damage (2026-12-30)', () => {
    for (const base of ['Bows', 'Daggers', 'OneHand_Maces', 'OneHand_Swords', 'Spears']) {
      const mods = listMods(data, base).prefixes;
      const rolled = mods.find((m) => m.id === `${base}/LocalLightningDamage`)!, lesser = mods.find((m) => m.id === `${base}/Essence_LightningDamage`)!;
      expect(rolled.tiers.map((t) => twinTier(rolled, t.display, lesser))).toEqual([...Array(8).fill(undefined), 1, 1]);
      expect(landedAs(lesser, 1, rolled)).toBe(9);
      expect(withTwins([{ modId: rolled.id, tierDisplay: 2 }], mods)).toEqual([{ modId: rolled.id, tierDisplay: 2 }]);
    }
  });

  it('pairs "Adds 1 to #" with the Essences that print "Adds # to #": both of them where the levels print two ways (2026-12-30)', () => {
    const ids = (base: string, tierDisplay: number) => withTwins([{ modId: `${base}/LocalLightningDamage`, tierDisplay }], listMods(data, base).prefixes).slice(1).map((t) => [t.modId, t.tierDisplay]);
    // A bow's Greater Essence adds 1–6 to 85–107, its tier 4; a quarterstaff's 1–8 to 117–149, its tier 4 too.
    expect([3, 4, 6, 9].map((t) => ids('Bows', t))).toEqual([[], [['Bows/Essence_LightningDamage_2', 1]], [['Bows/Essence_LightningDamage_2', 2]],
      expect.arrayContaining([['Bows/Essence_LightningDamage', 1], ['Bows/Essence_LightningDamage_2', 2]])]);
    expect([3, 4].map((t) => ids('Quarterstaves', t))).toEqual([[], [['Quarterstaves/Essence_LightningDamage', 1]]]);
    const mods = listMods(data, 'Bows').prefixes;
    expect(mods.filter((m) => /Essence_LightningDamage/.test(m.id)).every((m) => hiddenTwin(m, mods))).toBe(true);
  });

  it('asks a lone target as either, in a slot of its own; leaves the rest alone', () => {
    const got = withTwins([{ modId: life.id, tierDisplay: 4 }, { modId: speed.id, tierDisplay: 1 }], all);
    expect(got).toEqual([
      { modId: life.id, tierDisplay: 4, slot: 1 },
      { modId: essLife.id, tierDisplay: 2, slot: 1 },
      { modId: speed.id, tierDisplay: 1 },
    ]);
    // Out of reach of every essence: unchanged.
    expect(withTwins([{ modId: life.id, tierDisplay: 1 }], all)).toEqual([{ modId: life.id, tierDisplay: 1 }]);
  });

  it('adds the twin to a slot the target already sits in', () => {
    const got = withTwins([{ modId: life.id, tierDisplay: 3, slot: 2, need: 1 }, { modId: speed.id, tierDisplay: 1, slot: 2, need: 1 }], all);
    expect(got).toContainEqual({ modId: essLife.id, tierDisplay: 1, slot: 2, need: 1 });
    expect(got).toHaveLength(3);
  });

  it('never costs more than the rolled mod alone: the planner may now use the essence', () => {
    const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
    const from = { baseId: 'Boots_dex_int', level: 82 };
    const plain = [{ modId: life.id, tierDisplay: 3 }, { modId: speed.id, tierDisplay: 2 }];
    const a = runSolve(eng, { kind: 'lab', from, targets: plain }).markov;
    const b = runSolve(eng, { kind: 'lab', from, targets: withTwins(plain, all) }).markov;
    expect(a.bound).toBe('exact');
    expect(b.bound).toBe('exact');
    expect(b.expectedCost).toBeLessThanOrEqual(a.expectedCost * (1 + 1e-9));
  }, 300_000);

  // A player's report (2026-11-25): three resistance suffixes, no crafted mod chosen, refused with "an item
  // can hold at most one crafted modifier". Each resistance is asked "or its essence twin", so the target
  // named three crafted CANDIDATES — the item still needs at most one of them.
  it('three rolled resistances with their essence twins are a craft, not a crafted-cap refusal', () => {
    const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
    const rings = listMods(data, 'Rings');
    const ringMods = [...rings.prefixes, ...rings.suffixes];
    const plain = ['FireResistance', 'ColdResistance', 'LightningResistance'].map((f) => {
      const mod = ringMods.find((m) => m.id === `Rings/${f}`)!;
      return { modId: mod.id, tierDisplay: mod.tiers.find((t) => floorOf(t.range) === 26)!.display };
    });
    const twinned = withTwins(plain, ringMods);
    expect(twinned.filter((t) => t.modId.includes('Essence_'))).toHaveLength(3);
    const from = { baseId: 'Rings', level: 82 };
    const a = runSolve(eng, { kind: 'lab', from, targets: plain });
    const b = runSolve(eng, { kind: 'lab', from, targets: twinned });
    if (b.kind !== 'lab') throw new Error('a lab request answers as a lab');
    expect(b.markov.reason).toBeUndefined();
    expect(b.markov.bound).toBe('exact');
    expect(b.markov.expectedCost).toBeLessThanOrEqual(a.markov.expectedCost * (1 + 1e-9));
    expect(b.result.reason).toBeUndefined();
    expect(b.result.frontier.length).toBeGreaterThan(0);
    // No state the plan can reach holds two crafted mods: the second essence is never offered.
    const r = markovFromItem(eng.data, eng.prices, whiteItem(eng.data.bases.get('Rings')!, 82), toTierTargets(eng.data, twinned));
    expect(r.feasible).toBe(true);
    const crafted = (ids: readonly string[]) => ids.some((id) => id.includes('Essence_'));
    let landed = 0;
    for (const node of r.nodes) {
      const n = node.present.filter(crafted).length;
      expect(n).toBeLessThanOrEqual(1);
      landed += n;
    }
    expect(landed).toBeGreaterThan(0); // the essences are played, not just never reached
    // No step route lands two essences either.
    for (const plan of b.result.frontier) {
      expect(plan.steps.filter((st) => st.currency === 'essence').length).toBeLessThanOrEqual(1);
    }
  }, 300_000);

  // 2026-12-20, comparing guides with our plans: guides put "+2 to Level of all Spell Skills" on a wand with a
  // Perfect Essence of Sorcery for a few exalts, while the rolled "+# to Level of all Spell Skills" asked at +2
  // was planned by rolling for it, ~13x dearer at 1.0 prices. The essence's mod now stands in for the rolled one.
  describe('Perfect Essence twins', () => {
    const wandList = listMods(data, 'Wands');
    const wand = [...wandList.prefixes, ...wandList.suffixes, ...listPerfectEssences(data, 'Wands')];
    const spell = wand.find((m) => m.id === 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon')!;
    const sorcery = wand.find((m) => m.id === 'Wands/PerfectEssence_IncreaseSocketedGemLevel')!;
    const cast = wand.find((m) => m.id === 'Wands/IncreasedCastSpeed')!;
    const plus = (n: number) => spell.tiers.find((t) => floorOf(t.range) === n)!.display;

    it('pairs the rolled mod with the Perfect Essence mod that prints it with its number', () => {
      expect(sorcery.source).toBe('perfect');
      expect(perfectTwinsOf(spell, wand).map((m) => m.id)).toEqual([sorcery.id]);
      expect(perfectTwinsOf(sorcery, wand).map((m) => m.id)).toEqual([spell.id]);
      expect(perfectTwinsOf(cast, wand)).toEqual([]);
      // Still listed on its own: only an ordinary essence's line is folded into the rolled one.
      expect(hiddenTwin(sorcery, wand)).toBe(false);
    });

    it('reads the essence\'s number from its words: +2 meets +2, not +3', () => {
      expect(twinTier(spell, plus(2), sorcery)).toBe(1);
      expect(twinTier(spell, plus(3), sorcery)).toBeUndefined();
      expect(twinTier(sorcery, 1, spell)).toBe(plus(2));
    });

    it('is asked for on a Rare too, where an ordinary essence twin is not', () => {
      const t = [{ modId: spell.id, tierDisplay: plus(2) }];
      expect(withTwins(t, wand, { perfectOnly: true })).toEqual([
        { modId: spell.id, tierDisplay: plus(2), slot: 1 },
        { modId: sorcery.id, tierDisplay: 1, slot: 1 },
      ]);
      // The boots' life keeps its ordinary essence twin only where an essence can be used.
      expect(withTwins([{ modId: life.id, tierDisplay: 4 }], all, { perfectOnly: true })).toEqual([{ modId: life.id, tierDisplay: 4 }]);
    });

    it('lets the plan use the Perfect Essence: +2 spell skills costs far less', () => {
      const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
      const plain = [{ modId: spell.id, tierDisplay: plus(2) }];
      const solve = (targets: typeof plain) => runSolve(eng, { kind: 'lab', from: { baseId: 'Wands', level: 81 }, targets, baseCost: 1 }).markov;
      const a = solve(plain);
      const b = solve(withTwins(plain, wand));
      expect(a.bound).toBe('exact');
      expect(b.bound).toBe('exact');
      expect(b.expectedCost).toBeLessThan(a.expectedCost / 2);
    }, 300_000);
  });

  // "Any 2 of": an Essence's copy of a mod is that mod, not a second one (part 1 finished on a rolled and an Essence's
  // Fire Resistance, 2026-12-29). Only there: every other request is spelt as before, so its kept answers still serve.
  it('marks the copies in a group that needs several, and only there', () => {
    const g = (need?: number) => ['Fire', 'Cold'].map((e) => ({ modId: `Boots_dex_int/${e}Resistance`, tierDisplay: 4, slot: 3, ...(need ? { need } : {}) }));
    expect(withTwins(g(2), all).map((t) => t.copyOf)).toEqual([undefined, 'Boots_dex_int/FireResistance', undefined, 'Boots_dex_int/ColdResistance']);
    for (const asked of [g(1), g(), g(2).map((t) => ({ ...t, okay: true as const })), [{ modId: life.id, tierDisplay: 4 }]]) {
      const made = withTwins(asked, all);
      expect(made.length).toBeGreaterThan(asked.length);
      expect(made.some((t) => 'copyOf' in t)).toBe(false);
    }
    expect(toTierTargets(data, withTwins(g(2), all)).map((t) => t.copyOf)).toEqual([undefined, 'Boots_dex_int/FireResistance', undefined, 'Boots_dex_int/ColdResistance']);
  });
});
