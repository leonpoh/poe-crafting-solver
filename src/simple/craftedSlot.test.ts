import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import type { ItemState, PlacedMod } from '../../packages/engine/src/types.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { markovFromItem } from '../../packages/optimizer/src/markovFromItem.ts';
import { offeredMods } from './keepMods.ts';
import { modWords } from './words.ts';
import { abyssMarkKeys, emotionKeys, emotionSlot, notFromEssence, splitCraftedSlot } from './craftedSlot.ts';

// An item holds one crafted modifier, and a split craft's two steps are solved apart: step 1's essence twins
// landed the crafted mod most of the time, and step 2, solved from a Rare holding the rolled mods, played a
// Perfect Essence or Essence of the Abyss on top (2026-11-25).
const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const sourceOf = (id: string) => data.mods.get(id)?.source;
const rings = data.bases.get('Rings')!;
const markKeys = abyssMarkKeys([...rings.pools.essence.prefixes, ...rings.pools.essence.suffixes], (id) => data.mods.get(id));

describe('what made a crafted mod', () => {
  it("knows an Alloy's and a liquid emotion's mods from an Essence's, by their words (2026-12-29)", () => {
    const of = (base: string) => {
      const mods = offeredMods(data, base, []);
      return notFromEssence([...mods.prefixes, ...mods.suffixes], data.bases.get(base)?.emotions);
    };
    const sceptre = of('Sceptres');
    const words = (id: string) => modWords(data.mods.get(id)!.text!);
    expect(sceptre.has(words('Sceptres/PerfectEssence_MinionGainPuppetMasterOnCommand'))).toBe(true);
    expect(sceptre.has(words('Sceptres/PerfectEssence_AuraEffect'))).toBe(false);
    const sapphire = of('Jewels_sapphire');
    expect(sapphire.has(words('Jewels/CraftedJewelSuffixEffect'))).toBe(true);
  });
});

describe('the crafted slot across a split craft', () => {
  it("finds the base's Essence of the Abyss", () => {
    expect(markKeys).toEqual(['essence:perfect:Rings/PerfectEssence_EssenceAbyss']);
  });

  it('keeps the slot for a crafted mod step 2 names: no twins in step 1', () => {
    const r = splitCraftedSlot({ second: [{ modId: 'Rings/PerfectEssence_IncreasedCastSpeed' }], sourceOf, firstHasTwins: true, markKeys });
    expect(r).toEqual({ twinsInStep1: false, step2Excluded: [] });
  });

  it('otherwise lets step 1 use its twins, and step 2 then plays no Essence of the Abyss', () => {
    expect(splitCraftedSlot({ second: [{ modId: 'Rings/IncreasedLife' }], sourceOf, firstHasTwins: true, markKeys }))
      .toEqual({ twinsInStep1: true, step2Excluded: markKeys });
    // No twin in step 1, nothing to keep step 2 from.
    expect(splitCraftedSlot({ second: [{ modId: 'Rings/IncreasedLife' }], sourceOf, firstHasTwins: false, markKeys }))
      .toEqual({ twinsInStep1: true, step2Excluded: [] });
  });

  it("is what keeps the Mark out of a Ring's step 2", () => {
    // Step 1 (suffixes first, resistances rolled or from their essence) ends holding an essence resistance; step 2
    // is solved from the Rare holding the rolled ones. Unexcluded it plays the Mark; with the keys it can't.
    const pm = (id: string, n: number): PlacedMod => ({ modId: id, tierName: data.mods.get(id)!.tiers.at(-n)!.name });
    const held: ItemState = { base: rings, level: 82, rarity: 'rare', prefixes: [], suffixes: [pm('Rings/FireResistance', 4), pm('Rings/ColdResistance', 4)] };
    const t = (id: string) => ({ modId: id, minTierIndex: data.mods.get(id)!.tiers.length - 4 });
    const targets = [t('Rings/FireResistance'), t('Rings/ColdResistance'), t('Rings/IncreasedLife'), t('Rings/IncreasedMana')];
    const opts = { spare: { prefixes: 1, suffixes: 1 }, restartCost: 300 };
    const marks = (r: ReturnType<typeof markovFromItem>) => r.edges.filter((e) => e.action.currency === 'perfect-essence').length;
    expect(marks(markovFromItem(data, prices, held, targets, opts))).toBeGreaterThan(0);
    const fixed = markovFromItem(data, prices, held, targets, { ...opts, policy: { excluded: new Set(markKeys) } });
    expect(fixed.feasible).toBe(true);
    expect(marks(fixed)).toBe(0);
  }, 120_000);
});

describe("a split jewel craft's one crafted slot (2026-12-26)", () => {
  const base = data.bases.get('Jewels_ruby')!;
  const [damage, speed, regen, knockback] = ['JewelAttackDamage', 'JewelWarcrySpeed', 'JewelLifeRegeneration', 'JewelKnockback'].map((id) => ({ modId: `Jewels/${id}` })) as [{ modId: string }, { modId: string }, { modId: string }, { modId: string }];
  const only = { modId: 'Jewels/CraftedJewelSuffixEffect' };
  const slot = (first: { modId: string; slot?: number }[], second: { modId: string; slot?: number }[], more: Partial<Parameters<typeof emotionSlot>[0]> = {}) =>
    emotionSlot({ base, priced: () => true, sourceOf, first, second, firstPositions: first.length, ...more });

  it('knows a mod only an emotion gives from one it can also give', () => {
    expect(base.emotions![damage.modId]).toBeDefined();
    expect(sourceOf(damage.modId)).toBe('normal');
    expect(base.emotions![only.modId]).toBeDefined();
    expect(sourceOf(only.modId)).toBe('perfect_essence');
    expect(base.emotions![knockback.modId]).toBeUndefined();
  });

  it('is kept for step 2 where step 1 has one mod to land and step 2 can use an emotion', () => {
    expect(slot([damage], [speed])).toEqual({ step1Excluded: emotionKeys(base) });
    expect(emotionKeys(base)).toContain(`essence:perfect:${damage.modId}`);
  });

  it('goes to step 1 otherwise, and step 2 starts with that mod as the crafted one', () => {
    expect(slot([regen, speed], [damage])).toEqual({ step1Excluded: [], crafted: regen.modId });
    expect(slot([damage], [knockback])).toEqual({ step1Excluded: [], crafted: damage.modId });
  });

  it('goes to the step with a mod only an emotion gives', () => {
    expect(slot([regen, speed], [only])).toEqual({ step1Excluded: emotionKeys(base) });
    expect(slot([only], [speed])).toEqual({ step1Excluded: [], crafted: only.modId });
  });

  it('goes to Potent Liquid Contempt where a side asks for three', () => {
    expect(slot([regen, speed, knockback], [damage], { over: { first: true, second: false } })).toEqual({ step1Excluded: [], contempt: true });
    expect(slot([damage], [regen, speed, knockback], { over: { first: false, second: true } })).toEqual({ step1Excluded: emotionKeys(base) });
  });

  it('keeps Potent Liquid Contempt out of step 1 where step 2 needs every slot of its side (2026-12-29)', () => {
    // Its mod never comes off: on step 2's side it left one suffix for two, a craft nobody could finish.
    const contempt = `emotion:${base.contempt}`;
    expect(slot([knockback], [regen, speed], { secondFull: true })).toEqual({ step1Excluded: [contempt] });
    expect(slot([damage, only], [regen, speed], { secondFull: true })).toEqual({ step1Excluded: [contempt], crafted: only.modId });
    // A slot to spare: step 1 may use it. Where step 1 asks for three, it has to.
    expect(slot([damage], [knockback], { secondFull: false }).step1Excluded).toEqual([]);
    expect(slot([regen, speed, knockback], [damage, only], { over: { first: true, second: false }, secondFull: true })).toEqual({ step1Excluded: [], contempt: true });
    expect(slot([damage], [speed], { base: rings, secondFull: true })).toEqual({ step1Excluded: [] });
  });

  it('is nobody\'s where no emotion is priced, or the item takes none', () => {
    expect(slot([damage], [speed], { priced: () => false })).toEqual({ step1Excluded: [] });
    expect(slot([damage], [speed], { base: rings })).toEqual({ step1Excluded: [] });
  });
});
