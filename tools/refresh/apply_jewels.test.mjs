import { describe, it, expect } from 'vitest';
import { buildJewels, radiusText, shape, weightOn } from './apply_jewels.mjs';

// The jewel builder's rules, on a hand-made RePoE: which mods a jewel rolls, how an emotion's line is
// matched to a mod, and what a Time-Lost jewel's mod reads like.

describe('a jewel spawn list', () => {
  it('is read the game\'s way: the first entry whose tag the jewel carries decides', () => {
    const m = { spawn_weights: [{ tag: 'intjewel', weight: 0 }, { tag: 'strjewel', weight: 1 }, { tag: 'default', weight: 0 }] };
    // A Diamond carries every colour tag: the int entry, first, says no.
    expect(weightOn(m, new Set(['jewel', 'strjewel', 'dexjewel', 'intjewel', 'default']))).toBe(0);
    expect(weightOn(m, new Set(['jewel', 'strjewel', 'default']))).toBe(1);
  });
});

describe('matching an emotion\'s line to a mod', () => {
  it('ignores the numbers, the signs and a Time-Lost jewel\'s "in Radius also grant" lead-in', () => {
    expect(shape('Notable Passive Skills in Radius also grant +(5 — 7)% to Fire Resistance')).toBe(shape('+(5-7)% to [Resistances|Fire Resistance]'));
    expect(shape('+(1 — 2) to Maximum Rage')).toBe(shape('+1 to Maximum [Rage]'));
  });

  it('gives a Time-Lost mod the one wording the trade site lists for it, and none when it lists both', () => {
    const trade = new Set(['small passive skills in radius also grant #% increased attack damage']);
    expect(radiusText('(1-2)% increased Attack Damage', trade)).toBe('Small Passive Skills in Radius also grant (1-2)% increased Attack Damage');
    trade.add('notable passive skills in radius also grant #% increased attack damage');
    expect(radiusText('(1-2)% increased Attack Damage', trade)).toBe('(1-2)% increased Attack Damage');
  });
});

describe('building the jewels', () => {
  const rm = (type, text, weights, extra = {}) => ({
    domain: 'misc', generation_type: type, text, spawn_weights: weights, stats: [], groups: [text], required_level: 1, ...extra,
  });
  const str = [{ tag: 'strjewel', weight: 1 }, { tag: 'default', weight: 0 }];
  const int = [{ tag: 'intjewel', weight: 1 }, { tag: 'default', weight: 0 }];
  const none = [{ tag: 'default', weight: 0 }];
  const repoeMods = {
    JewelAttackDamage: rm('prefix', '(5-15)% increased Attack Damage', str),
    JewelLifeonKill: rm('suffix', 'Recover (1-2)% of maximum Life on Kill', int),
    CraftedJewelDebilitate: rm('suffix', 'Debilitate Enemies on Hit', none),
    CraftedJewelSuffixEffect: rm('prefix', '(40-60)% increased Effect of Suffixes', none),
    CraftedJewelPrefixEffect: rm('suffix', '(40-60)% increased Effect of Prefixes', none),
    CraftedJewelAdditionalPrefixAllowed: rm('suffix', '+1 Prefix Modifier allowed', none),
    CraftedJewelAdditionalSuffixAllowed: rm('prefix', '+1 Suffix Modifier allowed', none),
    AbyssModJewelOne: { ...rm('prefix', '1% increased maximum Life', str), domain: 'desecrated', groups: ['AbyssJewelMod'] },
    AbyssModJewelTwo: { ...rm('suffix', '+5 to Strength', str), domain: 'desecrated', groups: ['AbyssJewelMod'] },
    // RePoE's text prints only the second stat (2026-12-11): the hidden one must not take its place.
    AbyssModJewelAreaAndLife: {
      ...rm('prefix', '[Minion|Minions] have (4-8)% increased maximum Life', str), domain: 'desecrated', groups: ['AbyssJewelMod'],
      stats: [{ id: 'minion_area_of_effect_+%', min: 3, max: 6 }, { id: 'minion_maximum_life_+%', min: 4, max: 8 }],
    },
  };
  const repoeBases = Object.fromEntries([
    ['Metadata/Items/Jewels/JewelStr', 'Ruby', ['jewel', 'strjewel', 'default']],
    ['Metadata/Items/Jewels/JewelDex', 'Emerald', ['jewel', 'dexjewel', 'default']],
    ['Metadata/Items/Jewels/JewelInt', 'Sapphire', ['jewel', 'intjewel', 'default']],
    ['Metadata/Items/Jewels/JewelDiamond', 'Diamond', ['jewel', 'strjewel', 'dexjewel', 'intjewel', 'default']],
    ['Metadata/Items/Jewels/JewelRadiusStr', 'Time-Lost Ruby', ['jewel', 'str_radius_jewel', 'radius_jewel', 'default']],
    ['Metadata/Items/Jewels/JewelRadiusDex', 'Time-Lost Emerald', ['jewel', 'dex_radius_jewel', 'radius_jewel', 'default']],
    ['Metadata/Items/Jewels/JewelRadiusInt', 'Time-Lost Sapphire', ['jewel', 'int_radius_jewel', 'radius_jewel', 'default']],
    ['Metadata/Items/Jewels/JewelRadiusDiamond', 'Time-Lost Diamond', ['jewel', 'radius_jewel', 'default']],
  ].map(([meta, name, tags]) => [meta, { name, tags }]));
  const emotions = {
    'Liquid Paranoia': [['Ruby', 'prefix', '(5 — 15) % increased Attack Damage']],
    'Liquid Disgust': [['Emerald', 'suffix', 'Recover (1 — 2) % of maximum Life on Kill']],
    'Potent Liquid Melancholy': [['Ruby', 'suffix', 'Debilitate Enemies on Hit']],
    'Potent Liquid Ferocity': [['Ruby', 'prefix', '(40 — 60) % increased Effect of Suffixes'], ['Ruby', 'suffix', '(40 — 60) % increased Effect of Prefixes']],
  };
  const { mods, bases, unmatched } = buildJewels(repoeMods, repoeBases, emotions);
  const base = (id) => bases.find((b) => b.id === id);

  it('builds all eight jewels, each with its own Contempt', () => {
    expect(bases.map((b) => b.id)).toEqual(['Jewels_ruby', 'Jewels_emerald', 'Jewels_sapphire', 'Jewels_diamond',
      'Jewels_timelost_ruby', 'Jewels_timelost_emerald', 'Jewels_timelost_sapphire', 'Jewels_timelost_diamond']);
    expect(base('Jewels_ruby').contempt).toBe('Potent Liquid Contempt');
    expect(base('Jewels_timelost_ruby').contempt).toBe('Ancient Potent Liquid Contempt');
    for (const b of bases) expect(b).toMatchObject({ category: 'Jewels', assumedWeights: true, limits: { prefixes: 2, suffixes: 2, crafted: 1 } });
  });

  it('gives a jewel the carved pool its tags allow, each carved mod its own family', () => {
    expect(base('Jewels_ruby').pools.desecrated).toEqual({ prefixes: ['Jewels/AbyssModJewelOne', 'Jewels/AbyssModJewelAreaAndLife'], suffixes: ['Jewels/AbyssModJewelTwo'] });
    expect(base('Jewels_sapphire').pools.desecrated).toEqual({ prefixes: [], suffixes: [] });
    expect(mods.get('Jewels/AbyssModJewelOne').family).not.toBe(mods.get('Jewels/AbyssModJewelTwo').family);
    expect(mods.get('Jewels/AbyssModJewelOne').source).toBe('desecrated');
  });

  it('keeps only the stats a mod\'s text prints, so its one number is the life roll', () => {
    const m = mods.get('Jewels/AbyssModJewelAreaAndLife');
    expect(m.text).toBe('Minions have #% increased maximum Life');
    expect(m.tiers[0]).toMatchObject({ ranges: [[4, 8]], stats: ['minion_maximum_life_+%'] });
    expect(m.categories).toEqual(['minion_maximum_life_+%']);
  });

  it('matches an emotion to the jewel\'s own pool first', () => {
    expect(base('Jewels_ruby').emotions['Jewels/JewelAttackDamage']).toBe('Liquid Paranoia');
    expect(base('Jewels_ruby').pools.essence.prefixes).not.toContain('Jewels/JewelAttackDamage');
  });

  it('places a crafted-only mod as one no orb rolls, and another jewel\'s mod under an id of its own', () => {
    expect(base('Jewels_ruby').pools.essence.suffixes).toContain('Jewels/CraftedJewelDebilitate');
    expect(mods.get('Jewels/CraftedJewelDebilitate')).toMatchObject({ source: 'perfect_essence', tiers: [{ weight: 0, name: 'Potent Liquid Melancholy' }] });
    // The Sapphire rolls Life on Kill; Liquid Disgust crafts it on an Emerald, which never rolls it.
    expect(base('Jewels_emerald').emotions['Jewels/Emotion_JewelLifeonKill']).toBe('Liquid Disgust');
    expect(mods.get('Jewels/Emotion_JewelLifeonKill').source).toBe('perfect_essence');
    expect(mods.get('Jewels/JewelLifeonKill').source).toBe('normal');
    expect(base('Jewels_sapphire').pools.normal.suffixes).toContain('Jewels/JewelLifeonKill');
  });

  it('maps both mods of an emotion that adds a prefix or a suffix, and marks it as one of two', () => {
    const ruby = base('Jewels_ruby');
    expect(ruby.pairedEmotions).toEqual(['Potent Liquid Ferocity']);
    expect(ruby.emotions['Jewels/CraftedJewelSuffixEffect']).toBe('Potent Liquid Ferocity');
    expect(ruby.emotions['Jewels/CraftedJewelPrefixEffect']).toBe('Potent Liquid Ferocity');
    expect(ruby.pools.essence).toEqual({ prefixes: ['Jewels/CraftedJewelSuffixEffect'], suffixes: ['Jewels/CraftedJewelDebilitate', 'Jewels/CraftedJewelPrefixEffect'] });
    expect(base('Jewels_emerald').pairedEmotions).toBeUndefined();
    expect(unmatched).toEqual([]);
  });

  it('ships Contempt\'s two mods in no pool, for reading a played-out jewel', () => {
    expect(mods.get('Jewels/CraftedJewelAdditionalSuffixAllowed')).toMatchObject({ type: 'prefix', source: 'perfect_essence' });
    for (const b of bases) {
      for (const list of [b.pools.normal, b.pools.essence, b.pools.desecrated]) {
        expect([...list.prefixes, ...list.suffixes]).not.toContain('Jewels/CraftedJewelAdditionalSuffixAllowed');
      }
    }
  });
});
