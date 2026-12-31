import { describe, it, expect } from 'vitest';
import { whiteItem } from '../../engine/src/index.ts';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { limitsOf } from '../../engine/src/item.ts';
import { loadFrozenPrices, withoutPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import { pricesForBase, stepCost, stepIsPriced } from './cost.ts';
import { encodeState, flagTarget } from './markovState.ts';
import { bossOmenAllowed, desecrationBoneFor } from '../../engine/src/probability.ts';

// JEWELS: the four basic ones (Ruby, Emerald, Sapphire, Diamond) and the four Time-Lost ones, crafted like
// gear but holding two prefixes and two suffixes.
//
// The data comes from tools/refresh/apply_jewels.mjs. Their weights are assumed (nothing publishes them),
// which the base carries as `assumedWeights` so every plan is shown as an estimate.

const data = loadShippedPatch('data/patches/0.5.0');
// The frozen sheet without any emotion or Cranium, as it stood before either was priced: each test prices the
// one it is about, so "unpriced, nothing places it" still means what it says.
const frozen = loadFrozenPrices();
const prices = withoutPrices(frozen, 'cranium', ...Object.keys(frozen.currency).filter((k) => k.startsWith('emotion:')));
const ruby = data.bases.get('Jewels_ruby')!;

describe('jewels', () => {
  it('ship as three bases with their own pools, a 2 + 2 limit, and assumed weights', () => {
    for (const id of ['Jewels_ruby', 'Jewels_emerald', 'Jewels_sapphire']) {
      const b = data.bases.get(id)!;
      expect(b.category).toBe('Jewels');
      expect(limitsOf(b)).toMatchObject({ prefixes: 2, suffixes: 2 });
      expect(b.assumedWeights).toBe(true);
      expect(b.pools.normal.prefixes.length).toBeGreaterThan(10);
      expect(b.pools.normal.suffixes.length).toBeGreaterThan(10);
      for (const m of [...b.pools.normal.prefixes, ...b.pools.normal.suffixes]) expect(data.mods.get(m)?.tiers.length).toBe(1);
    }
  });

  it('craft from a white Ruby: a prefix and a suffix', () => {
    const r = markovFromItem(data, prices, whiteItem(ruby, 82),
      [{ modId: 'Jewels/JewelAttackDamage' }, { modId: 'Jewels/JewelIncreasedDuration' }],
      { restartCost: 0, spare: { prefixes: 1, suffixes: 1 }, maxMillis: 120_000 });
    expect(r.feasible).toBe(true);
    expect(r.bound).toBe('exact');
    expect(r.expectedCost).toBeGreaterThan(0);
  }, 300_000);

  it('use a liquid emotion to force its modifier, priced as the emotion', () => {
    // A Rare Ruby with one junk prefix and two junk suffixes: Liquid Paranoia adds Attack Damage for
    // certain (removing a random mod), which beats rolling for it among some twenty prefixes.
    const junk = (id: string) => ({ modId: id, tierName: data.mods.get(id)!.tiers[0]!.name });
    const item = { base: ruby, level: 82, rarity: 'rare' as const,
      prefixes: [junk('Jewels/JewelBlock')], suffixes: [junk('Jewels/JewelKnockback'), junk('Jewels/JewelIncreasedDuration')] };
    const withEmotion = { ...prices, currency: { ...prices.currency, 'emotion:Liquid Paranoia': 5 } };
    const r = markovFromItem(data, withEmotion, item, [{ modId: 'Jewels/JewelAttackDamage' }],
      { spare: { prefixes: 1, suffixes: 2 }, maxMillis: 120_000 });
    expect(r.feasible && r.bound === 'exact').toBe(true);
    const start = r.nodes.find((n) => n.isStart)!;
    expect(r.policy.get(start.key)).toEqual({ currency: 'perfect-essence', target: 'Jewels/JewelAttackDamage', via: 'Liquid Paranoia' });
    expect(r.expectedCost).toBeCloseTo(5, 6);
    // Unpriced, the emotion is unavailable rather than free.
    const unpriced = markovFromItem(data, prices, item, [{ modId: 'Jewels/JewelAttackDamage' }],
      { spare: { prefixes: 1, suffixes: 2 }, maxMillis: 120_000 });
    expect(unpriced.policy.get(unpriced.nodes.find((n) => n.isStart)!.key)?.currency).not.toBe('perfect-essence');
  }, 300_000);

  it('leave an unpriced emotion unavailable where the sheet has a flat Perfect Essence price (2026-12-30)', () => {
    const flat = { ...prices, currency: { ...prices.currency, perfect_essence: 4, 'emotion:Liquid Paranoia': 5 } };
    const step = (mod: string) => ({ currency: 'perfect-essence' as const, add: mod });
    const sheet = pricesForBase(flat, ruby, 82);
    expect(stepIsPriced(sheet, step('Jewels/JewelAttackDamage'))).toBe(true);
    expect(stepCost(sheet, step('Jewels/JewelAttackDamage'))).toBe(5);
    for (const mod of [...Object.keys(ruby.emotions!).filter((m) => m !== 'Jewels/JewelAttackDamage' && ruby.emotions![m] !== 'Liquid Paranoia'), 'Jewels/PotentLiquidContempt']) {
      expect(stepIsPriced(sheet, step(mod)), mod).toBe(false);
    }
  });

  it('hold one crafted modifier at a time: two emotions never stack', () => {
    // Liquid Paranoia (Attack Damage) and Liquid Disgust (Life Regeneration) both craft their mod. An item
    // holds one crafted modifier at a time (0.5.0), so the second needs the first gone, or rolled for.
    // A third wanted modifier no emotion here makes, so an emotion isn't always the finishing move.
    const two = [{ modId: 'Jewels/JewelAttackDamage' }, { modId: 'Jewels/JewelLifeRegeneration' }, { modId: 'Jewels/JewelIncreasedDuration' }];
    const cheap = { ...prices, currency: { ...prices.currency, 'emotion:Liquid Paranoia': 5, 'emotion:Liquid Disgust': 5 } };
    const r = markovFromItem(data, cheap, whiteItem(ruby, 82), two,
      { restartCost: 0, spare: { prefixes: 1, suffixes: 0 }, maxMillis: 240_000 });
    expect(r.feasible && r.bound === 'exact').toBe(true);
    // Somewhere an emotion is played and leaves its mod as the crafted one…
    expect(r.nodes.some((n) => n.craftedTarget !== undefined)).toBe(true);
    // …and from such an item no emotion is ever offered again.
    for (const n of r.nodes) {
      if (n.craftedTarget !== undefined) expect(n.action?.currency === 'perfect-essence' && n.action.via !== undefined).toBe(false);
    }
  }, 300_000);

  it('reach three suffixes with Potent Liquid Contempt, and only with it', () => {
    // Contempt removes a random mod and adds, 50/50, the prefix "+1 Suffix Modifier allowed" or the suffix
    // "+1 Prefix Modifier allowed". Three wanted suffixes need the prefix one on the finished jewel.
    const three = [{ modId: 'Jewels/JewelIncreasedDuration' }, { modId: 'Jewels/JewelKnockback' }, { modId: 'Jewels/JewelLifeRegeneration' }];
    const withContempt = { ...prices, currency: { ...prices.currency, 'emotion:Potent Liquid Contempt': 1_800 } };
    const r = markovFromItem(data, withContempt, whiteItem(ruby, 82), three,
      { restartCost: 0, spare: { prefixes: 1, suffixes: 0 }, maxMillis: 240_000 });
    expect(r.feasible).toBe(true);
    expect(r.bound).toBe('exact');
    // Goal states are drawn as one node, so look at the ones on the way: the jewel carries the prefix mod.
    expect(r.nodes.some((n) => !n.isGoal && n.allowedMod === 'prefix' && n.present.length >= 2)).toBe(true);
    expect(r.nodes.some((n) => n.action?.currency === 'perfect-essence' && n.action.target === 'Jewels/PotentLiquidContempt')).toBe(true);
    // Every move's results add up to 1, Contempt's included — even on a jewel already one over its cap.
    const out = new Map<string, number>();
    for (const e of r.edges) out.set(e.from, (out.get(e.from) ?? 0) + e.prob);
    for (const [, total] of out) expect(total).toBeCloseTo(1, 9);
    // The frozen sheet has no Cranium price, so no Desecration — and never the armour bone in its place.
    expect(r.nodes.some((n) => n.action?.currency === 'desecrate')).toBe(false);
    // Unpriced, there is no way to a third suffix.
    const without = markovFromItem(data, prices, whiteItem(ruby, 82), three, { restartCost: 0, spare: { prefixes: 1, suffixes: 0 } });
    expect(without.feasible).toBe(false);
  }, 300_000);

  it('refuse a third prefix, which a jewel cannot hold', () => {
    const [a, b, c] = ruby.pools.normal.prefixes;
    const r = markovFromItem(data, prices, whiteItem(ruby, 82), [{ modId: a! }, { modId: b! }, { modId: c! }], { restartCost: 0 });
    expect(r.feasible).toBe(false);
  });

  it('ship all eight: the four basic jewels and the four Time-Lost ones, each with its own Contempt', () => {
    const ids = ['Jewels_ruby', 'Jewels_emerald', 'Jewels_sapphire', 'Jewels_diamond',
      'Jewels_timelost_ruby', 'Jewels_timelost_emerald', 'Jewels_timelost_sapphire', 'Jewels_timelost_diamond'];
    for (const id of ids) {
      const b = data.bases.get(id)!;
      expect(limitsOf(b)).toMatchObject({ prefixes: 2, suffixes: 2 });
      expect(b.assumedWeights).toBe(true);
      expect(b.contempt).toBe(id.includes('timelost') ? 'Ancient Potent Liquid Contempt' : 'Potent Liquid Contempt');
      expect(b.pools.normal.prefixes.length).toBeGreaterThan(10);
    }
    // A Diamond rolls what every colour rolls.
    const diamond = data.bases.get('Jewels_diamond')!;
    for (const m of ruby.pools.normal.prefixes) expect(diamond.pools.normal.prefixes).toContain(m);
    // A Time-Lost jewel's mods read as the game prints them, granted to the passives in its radius.
    expect(data.mods.get('Jewels/JewelRadiusAttackDamage')!.text).toMatch(/^Small Passive Skills in Radius also grant/);
  });

  it('place a crafted-only mod with its emotion and nothing else', () => {
    // Potent Liquid Melancholy's Ruby mod rolls on no jewel: only the emotion puts it there.
    const id = 'Jewels/CraftedJewelDebilitateOnHitWhileEmeraldSapphireSocketed';
    expect(data.mods.get(id)!.source).toBe('perfect_essence');
    expect(ruby.pools.essence.suffixes).toContain(id);
    expect(ruby.emotions![id]).toBe('Potent Liquid Melancholy');
    const priced = { ...prices, currency: { ...prices.currency, 'emotion:Potent Liquid Melancholy': 40 } };
    const r = markovFromItem(data, priced, whiteItem(ruby, 82), [{ modId: id }], { restartCost: 0, maxMillis: 120_000 });
    expect(r.feasible && r.bound === 'exact').toBe(true);
    const moves = r.nodes.flatMap((n) => (n.action?.currency === 'perfect-essence' && n.action.target === id ? [n.action] : []));
    expect(moves.length).toBeGreaterThan(0);
    // Always as the emotion, never a "Perfect Essence" of it, which does not exist.
    for (const a of moves) expect(a).toMatchObject({ via: 'Potent Liquid Melancholy' });
    // Unpriced, nothing places it.
    expect(markovFromItem(data, prices, whiteItem(ruby, 82), [{ modId: id }], { restartCost: 0 }).feasible).toBe(false);
  }, 300_000);

  it('play Potent Liquid Ferocity 50/50 between the sides with room', () => {
    // Its two mods: "increased Effect of Suffixes" (a prefix) and "increased Effect of Prefixes" (a suffix).
    expect(ruby.pairedEmotions).toEqual(['Potent Liquid Ferocity']);
    const want = 'Jewels/CraftedJewelPrefixEffect';
    expect(data.mods.get(want)!.type).toBe('suffix');
    // Two junk prefixes and one junk suffix: the removal takes a prefix 2/3 of the time (then both sides
    // have room: half the time the wanted suffix) and the suffix 1/3 (then only the suffix side: certain).
    const junk = (id: string) => ({ modId: id, tierName: data.mods.get(id)!.tiers[0]!.name });
    const [p1, p2] = ruby.pools.normal.prefixes;
    const [s1] = ruby.pools.normal.suffixes;
    const item = { base: ruby, level: 82, rarity: 'rare' as const, prefixes: [junk(p1!), junk(p2!)], suffixes: [junk(s1!)] };
    const sheet = { ...prices, currency: { ...prices.currency, 'emotion:Potent Liquid Ferocity': 0.001 } };
    const r = markovFromItem(data, sheet, item, [{ modId: want }],
      { spare: { prefixes: 2, suffixes: 1 }, maxMillis: 120_000, replay: { runs: 4_000, seed: 4 } });
    expect(r.feasible && r.bound === 'exact').toBe(true);
    const start = r.nodes.find((n) => n.isStart)!;
    expect(start.action).toMatchObject({ currency: 'perfect-essence', via: 'Potent Liquid Ferocity' });
    const goal = r.nodes.find((n) => n.isGoal)!;
    const toGoal = r.edges.filter((e) => e.from === start.key && e.to === goal.key).reduce((a, e) => a + e.prob, 0);
    expect(toGoal).toBeCloseTo(2 / 3, 9);
    // The miss leaves the prefix one on the jewel, crafted and unwanted — and no emotion is played again
    // until it is gone (one crafted mod at a time).
    const miss = r.nodes.filter((n) => n.craftedJunk === 'prefix');
    expect(miss.length).toBeGreaterThan(0);
    for (const n of miss) expect(n.action?.currency === 'perfect-essence' && n.action.via !== undefined).toBe(false);
    for (const n of r.nodes) {
      const out = r.edges.filter((e) => e.from === n.key).reduce((a, e) => a + e.prob, 0);
      if (out > 0) expect(out).toBeCloseTo(1, 9);
    }
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(4 * r.replay.stdErr + 1e-9);
  }, 300_000);

  it('use an Ancient emotion on a Time-Lost jewel', () => {
    const lost = data.bases.get('Jewels_timelost_ruby')!;
    const junk = (id: string) => ({ modId: id, tierName: data.mods.get(id)!.tiers[0]!.name });
    const [p1] = lost.pools.normal.prefixes.filter((m) => m !== 'Jewels/JewelRadiusAttackDamage' && !lost.emotions![m]);
    const [s1, s2] = lost.pools.normal.suffixes.filter((m) => !lost.emotions![m]);
    const item = { base: lost, level: 82, rarity: 'rare' as const, prefixes: [junk(p1!)], suffixes: [junk(s1!), junk(s2!)] };
    const want = [{ modId: 'Jewels/JewelRadiusAttackDamage' }];
    const opts = { spare: { prefixes: 1, suffixes: 2 }, maxMillis: 120_000 };
    const r = markovFromItem(data, { ...prices, currency: { ...prices.currency, 'emotion:Ancient Liquid Paranoia': 5 } }, item, want, opts);
    expect(r.feasible && r.bound === 'exact').toBe(true);
    expect(r.policy.get(r.nodes.find((n) => n.isStart)!.key)).toMatchObject({ currency: 'perfect-essence', via: 'Ancient Liquid Paranoia' });
    // The basic emotion does nothing for a Time-Lost jewel.
    const basic = markovFromItem(data, { ...prices, currency: { ...prices.currency, 'emotion:Liquid Paranoia': 5 } }, item, want, opts);
    expect(basic.policy.get(basic.nodes.find((n) => n.isStart)!.key)?.currency).not.toBe('perfect-essence');
  }, 300_000);

  it('reach three suffixes on a Time-Lost jewel only with the Ancient Contempt', () => {
    const lost = data.bases.get('Jewels_timelost_ruby')!;
    const three = lost.pools.normal.suffixes.filter((m) => !lost.emotions![m]).slice(0, 3).map((modId) => ({ modId }));
    const opts = { restartCost: 0, spare: { prefixes: 1, suffixes: 0 }, maxMillis: 240_000 };
    const basic = markovFromItem(data, { ...prices, currency: { ...prices.currency, 'emotion:Potent Liquid Contempt': 1_800 } }, whiteItem(lost, 82), three, opts);
    expect(basic.feasible).toBe(false);
    const sheet = { ...prices, currency: { ...prices.currency, 'emotion:Ancient Potent Liquid Contempt': 1_800 } };
    const r = markovFromItem(data, sheet, whiteItem(lost, 82), three, opts);
    expect(r.feasible && r.bound === 'exact').toBe(true);
    expect(r.nodes.some((n) => n.action?.currency === 'perfect-essence' && n.action.via === 'Ancient Potent Liquid Contempt')).toBe(true);
  }, 300_000);

  it('desecrate a jewel with a Preserved Cranium, never with another bone or a boss omen', () => {
    expect(desecrationBoneFor('Jewels')).toBe('cranium');
    expect(bossOmenAllowed('Jewels')).toBe(false);
    const sheet = { ...prices, bones: { ...(prices.bones ?? {}), cranium: 50 } };
    const at = pricesForBase(sheet, ruby).currency;
    expect(at.desecrate).toBe(50);
    // No Ancient Cranium exists: that grade is unavailable, not priced as another bone's.
    expect(at.desecrate_ancient).toBeUndefined();
    // A sheet from before the Cranium was fetched: no Desecration at all.
    expect(pricesForBase(prices, ruby).currency.desecrate).toBeUndefined();
    const carved = ruby.pools.desecrated.prefixes[0]!;
    expect(data.mods.get(carved)!.source).toBe('desecrated');
    const r = markovFromItem(data, sheet, whiteItem(ruby, 82), [{ modId: carved }], { restartCost: 0, maxMillis: 120_000 });
    expect(r.feasible && r.bound === 'exact').toBe(true);
    const bones = r.nodes.flatMap((n) => (n.action?.currency === 'desecrate' ? [n.action] : []));
    expect(bones.length).toBeGreaterThan(0);
    for (const a of bones) expect(a.boss).toBeUndefined();
  }, 300_000);

  it('drop the crafted mark once its mod is gone, or when a bone placed it', () => {
    expect(encodeState(0, 0, 0, 0, 0, 'rare', 3)).toBe(encodeState(0, 0, 0, 0));
    expect(encodeState(1, 0, 0, 0, flagTarget(0), 'rare', 3)).toBe(encodeState(1, 0, 0, 0, flagTarget(0)));
    expect(encodeState(1, 0, 0, 0, 0, 'rare', 3)).toBe('1:0:0:0:0:2:3');
  });

  it('play out a Contempt craft on real jewels, landing on the solved cost', () => {
    const three = [{ modId: 'Jewels/JewelIncreasedDuration' }, { modId: 'Jewels/JewelKnockback' }, { modId: 'Jewels/JewelLifeRegeneration' }];
    const sheet = { ...prices, currency: { ...prices.currency, 'emotion:Potent Liquid Contempt': 1_800 } };
    const r = markovFromItem(data, sheet, whiteItem(ruby, 82), three,
      { restartCost: 0, spare: { prefixes: 1, suffixes: 0 }, maxMillis: 240_000, replay: { runs: 4_000, seed: 3 } });
    expect(r.bound).toBe('exact');
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(4 * r.replay.stdErr + 1e-9);
  }, 300_000);

  it('play out two emotions, each crafted mod taking the one crafted slot', () => {
    const two = [{ modId: 'Jewels/JewelAttackDamage' }, { modId: 'Jewels/JewelLifeRegeneration' }];
    const cheap = { ...prices, currency: { ...prices.currency, 'emotion:Liquid Paranoia': 5, 'emotion:Liquid Disgust': 5 } };
    const r = markovFromItem(data, cheap, whiteItem(ruby, 82), two,
      { restartCost: 0, spare: { prefixes: 1, suffixes: 1 }, maxMillis: 240_000, replay: { runs: 4_000, seed: 9 } });
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(4 * r.replay.stdErr + 1e-9);
  }, 300_000);

  // A jewel holds one crafted mod at a time, and one it ALREADY held was read as an ordinary mod until 2026-12-26: a
  // plan then forced a second one beside it (3.7 ex instead of 317 on the first jewel below, on that day's sheet).
  describe('a held jewel already holding a liquid emotion\'s mod', () => {
    const at = (id: string, more: object = {}) => ({ modId: `Jewels/${id}`, tierName: data.mods.get(`Jewels/${id}`)!.tiers[0]!.name, ...more });
    const priced = (...names: string[]) => ({ ...prices, currency: { ...prices.currency, ...Object.fromEntries(names.map((n) => [`emotion:${n}`, 5])) } });
    const rare = (prefixes: object[], suffixes: object[]) => ({ base: ruby, level: 82, rarity: 'rare', prefixes, suffixes }) as unknown as ReturnType<typeof whiteItem>;
    const uses = (a: { currency: string; via?: string } | undefined) => a?.currency === 'perfect-essence' && a.via !== undefined;
    const START = (r: ReturnType<typeof markovFromItem>) => r.nodes.find((n) => n.isStart)!;

    it('takes an unwanted one off before it uses an emotion', () => {
      const sheet = priced('Liquid Paranoia');
      const item = (crafted: object) => rare([at('JewelBlock')], [at('JewelLifeRegeneration', crafted), at('JewelKnockback')]);
      const solve = (crafted: object) => markovFromItem(data, sheet, item(crafted), [{ modId: 'Jewels/JewelAttackDamage' }], { spare: { prefixes: 1, suffixes: 2 }, maxMillis: 120_000 });
      const plain = solve({});
      expect(uses(START(plain).action)).toBe(true);
      expect(plain.expectedCost).toBeCloseTo(5, 6);
      const held = solve({ crafted: true });
      expect(held.bound).toBe('exact');
      expect(uses(START(held).action)).toBe(false);
      expect(held.expectedCost).toBeGreaterThan(plain.expectedCost * 2);
      // It is tracked by name, so once it is off an emotion may be used, and none is while it is on.
      const on = (n: (typeof held.nodes)[number]) => (n.obstacles ?? []).some((ids) => ids.includes('Jewels/JewelLifeRegeneration'));
      expect(held.nodes.some((n) => uses(n.action) && !on(n))).toBe(true);
      expect(held.nodes.filter((n) => n.craftedTarget && uses(n.action))).toEqual([]);
    }, 300_000);

    it('keeps a wanted one, and plays no emotion while it is on', () => {
      const sheet = priced('Liquid Paranoia', 'Concentrated Liquid Fear');
      const targets = [{ modId: 'Jewels/JewelAttackDamage' }, { modId: 'Jewels/JewelWarcrySpeed' }];
      const solve = (crafted: object) => markovFromItem(data, sheet, rare([at('JewelAttackDamage', crafted)], []), targets, { spare: { prefixes: 1, suffixes: 1 }, maxMillis: 120_000 });
      const plain = solve({});
      const held = solve({ crafted: true });
      expect(held.bound).toBe('exact');
      expect(START(held).craftedTarget).toEqual(['Jewels/JewelAttackDamage']);
      expect(held.expectedCost).toBeGreaterThan(plain.expectedCost * 1.2);
      expect(held.nodes.filter((n) => n.craftedTarget && uses(n.action))).toEqual([]);
    }, 300_000);

    it('plays none at all once an orb locked it', () => {
      const item = rare([at('JewelBlock')], [at('JewelLifeRegeneration', { crafted: true, fractured: true }), at('JewelKnockback')]);
      const r = markovFromItem(data, priced('Liquid Paranoia'), item, [{ modId: 'Jewels/JewelAttackDamage' }], { spare: { prefixes: 1, suffixes: 2 }, maxMillis: 120_000 });
      expect(r.feasible).toBe(true);
      expect(r.nodes.filter((n) => uses(n.action))).toEqual([]);
    }, 300_000);

    it('plays out on real jewels at the solved cost', () => {
      const r = markovFromItem(data, priced('Liquid Paranoia'), rare([at('JewelBlock')], [at('JewelLifeRegeneration', { crafted: true }), at('JewelKnockback')]),
        [{ modId: 'Jewels/JewelAttackDamage' }], { spare: { prefixes: 1, suffixes: 2 }, maxMillis: 120_000, replay: { runs: 4_000, seed: 7 } });
      if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
      expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(4 * r.replay.stdErr + 1e-9);
    }, 300_000);
  });
});
