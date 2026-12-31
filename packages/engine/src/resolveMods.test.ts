import { describe, it, expect } from 'vitest';
import { FROZEN_PATCH_DIR, loadPatch } from './loadPatch.ts';
import { resolveMods, linesOf } from './resolveMods.ts';
import type { ItemBase, Tier } from './types.ts';

const data = loadPatch('data/patches/0.5.0');
const base = (id: string): ItemBase => {
  const b = data.bases.get(id);
  if (!b) throw new Error(`no such base in the shipped data: ${id}`);
  return b;
};
const one = (id: string, lines: string[], level?: number) =>
  resolveMods(data, base(id), lines, level === undefined ? {} : { level });
// Lines off items copied on 0.5, read on 0.5's data: 1.0 turned the flat weapon crit into an increase, and gave
// the plain crossbow a normal Cooldown Use suffix that reads like the desecrated one.
const frozen = loadPatch(FROZEN_PATCH_DIR);
const oneOld = (id: string, lines: string[], level?: number) =>
  resolveMods(frozen, frozen.bases.get(id)!, lines, level === undefined ? {} : { level });

describe('reading a printed modifier line', () => {
  // The line that started this: fubgun's helmet, straight off poe.ninja with the markup stripped.
  it('resolves a line to its mod and pins the tier from the roll', () => {
    const r = one('Helmets_str', ['+42% of Armour also applies to Elemental Damage']);
    expect(r.unresolved).toEqual([]);
    expect(r.resolved).toHaveLength(1);
    expect(r.resolved[0]!.modId).toBe('Helmets_str/ArmourAppliesToElementalDamage');
    expect(r.resolved[0]!.values).toEqual([42]);
    expect(r.resolved[0]!.tierName).toBeDefined();
  });

  it('reads several lines as several mods, in printed order', () => {
    const r = one('Helmets_str', [
      '+219 to Armour',
      '16% increased Rarity of Items found',
    ]);
    expect(r.resolved.map((x) => x.values)).toEqual([[219], [16]]);
  });

  it('ignores blank lines rather than counting them as unresolved', () => {
    expect(one('Helmets_str', ['', '  ', '+219 to Armour']).unresolved).toEqual([]);
  });
});

/**
 * The hybrid case, which is the whole reason this reads a WINDOW of lines rather than one at a time.
 *
 * `Boots_str_dex` has no flat `+# to Armour` mod and no flat `+# to Evasion Rating` mod — it has one
 * modifier that prints as both lines. A line-at-a-time reader finds neither and reports two failures
 * on an item that is perfectly ordinary.
 */
describe('a modifier the game prints across two lines', () => {
  it('reads the two lines as the one hybrid mod they are', () => {
    const r = one('Boots_str_dex', ['+80 to Armour', '+70 to Evasion Rating']);
    expect(r.unresolved).toEqual([]);
    expect(r.resolved).toHaveLength(1);
    expect(r.resolved[0]!.modId).toBe('Boots_str_dex/LocalBaseArmourAndEvasionRating');
    expect(r.resolved[0]!.values).toEqual([80, 70]);
    expect(r.resolved[0]!.lines).toEqual(['+80 to Armour', '+70 to Evasion Rating']);
  });

  it('does not resolve either half on its own, because neither half is a mod', () => {
    expect(one('Boots_str_dex', ['+80 to Armour']).resolved).toEqual([]);
  });

  /**
   * The grouping itself can be undecidable, and that is not a corner case — it turned up on the first
   * real player item tested. `Bows` carries the hybrid AND a standalone mod for each half, so two
   * adjacent lines are either one mod or two, and nothing in the text says which.
   */
  it('reports the split reading when the same lines also read as two separate mods', () => {
    const r = one('Bows', ['188% increased Physical Damage', '+113 to Accuracy Rating']);
    expect(r.resolved).toHaveLength(1);
    expect(r.resolved[0]!.modId).toBe('Bows/LocalIncreasedPhysicalDamagePercentAndAccuracyRating');
    expect(r.resolved[0]!.alternative?.map((a) => a.modId))
      .toEqual(['Bows/LocalPhysicalDamagePercent', 'Bows/LocalAccuracyRating']);
  });

  /** Where the halves are not mods of their own the hybrid is the only reading, and saying "this
   *  might be two mods" there would be noise a caller has to learn to ignore. */
  it('offers no alternative where neither half is a mod on its own', () => {
    const r = one('Boots_str_dex', ['+80 to Armour', '+70 to Evasion Rating']);
    expect(r.resolved[0]!.alternative).toBeUndefined();
  });

  it('never offers an alternative for a single line', () => {
    const r = one('Helmets_str', ['+219 to Armour']);
    expect(r.resolved[0]!.alternative).toBeUndefined();
  });

  it('counts the printed lines of a mod', () => {
    expect(linesOf(data.mods.get('Boots_str_dex/LocalBaseArmourAndEvasionRating')!)).toBe(2);
    expect(linesOf(data.mods.get('Helmets_str/ArmourAppliesToElementalDamage')!)).toBe(1);
  });
});

describe('picking between candidates', () => {
  /**
   * A normal roll and its essence twin print identically at a value both allow. Nothing on the item
   * records which currency placed it, so this is a stated preference and not a deduction — but the
   * essence twin stays in `modIds`, so a caller can see what the choice was between.
   */
  it('prefers the normal mod over an essence twin, and still lists the twin', () => {
    const r = one('Amulets', ['+30% to Chaos Resistance']);
    expect(r.resolved[0]!.modId).toBe('Amulets/ChaosResistance');
    expect(r.resolved[0]!.modIds).toContain('Amulets/Essence_ChaosResistance');
  });

  /**
   * Three shipped mods carry this text with the SAME range. The line cannot tell them apart, and
   * neither can this — so it says so rather than picking the first, which would silently plan against
   * a mod the item does not have.
   */
  it('resolves to none, and names all three, when the data itself is ambiguous', () => {
    const r = one('Amulets', ['9% increased Strength, Dexterity or Intelligence']);
    expect(r.resolved[0]!.modId).toBeUndefined();
    expect(r.resolved[0]!.modIds).toEqual([
      'Amulets/PerfectEssence_PercentageStrength',
      'Amulets/PerfectEssence_PercentageDexterity',
      'Amulets/PerfectEssence_PercentageIntelligence',
    ]);
  });

  /**
   * An Essence of the Infinite's three mods share the essence's own wording, "Strength, Dexterity or Intelligence",
   * but an item holds one of them and prints that attribute alone. It read as no modifier at all, so the
   * planner took the amulet's suffix as free.
   */
  it.each(['Strength', 'Dexterity', 'Intelligence'])('reads an amulet\'s increased %s line as the Perfect Essence of that attribute', (attribute) => {
    const r = one('Amulets', [`8% increased ${attribute}`]);
    expect(r.unresolved).toEqual([]);
    expect(r.resolved[0]!.modIds).toEqual([`Amulets/PerfectEssence_Percentage${attribute}`]);
    expect(r.resolved[0]!.tierName).toBe('Perfect Essence of the Infinite');
  });

  it('reads an attribute line as the essence\'s where an advanced header names it, and as the rolled mod otherwise', () => {
    const lines = ['+26 to Strength'];
    const plain = one('Boots_str_int', lines).resolved[0]!;
    expect(plain.modId).toBe('Boots_str_int/Strength');
    expect(plain.modIds).toEqual(['Boots_str_int/Strength', 'Boots_str_int/Essence_Strength']);
    const stated = resolveMods(data, base('Boots_str_int'), lines, { stated: { side: 'suffix', tierName: 'Greater Essence of the Infinite' } });
    expect(stated.resolved[0]!.modId).toBe('Boots_str_int/Essence_Strength');
    // A roll the essence can't give is the rolled mod's alone.
    expect(one('Boots_str_int', ['+30 to Strength']).resolved[0]!.modIds).toEqual(['Boots_str_int/Strength']);
  });

  /** Two NORMAL mods, one prefix and one suffix, same text. No preference can settle this one. */
  it('leaves a prefix/suffix pair of the same text undecided', () => {
    const r = one('Amulets', ['9% increased Rarity of Items found']);
    expect(r.resolved[0]!.modId).toBeUndefined();
    expect(r.resolved[0]!.modIds).toEqual(expect.arrayContaining([
      'Amulets/ItemFoundRarityIncreasePrefix', 'Amulets/ItemFoundRarityIncrease',
    ]));
  });

  /** The roll is evidence. The prefix tops out at [16,19] and the suffix at [15,18], so a 19 can
   *  only have come from the prefix — and that settles a line no preference could. */
  it('uses the roll to rule out a candidate whose ranges cannot produce it', () => {
    const r = one('Amulets', ['19% increased Rarity of Items found']);
    expect(r.resolved[0]!.modIds).not.toContain('Amulets/ItemFoundRarityIncrease');
    expect(r.resolved[0]!.modId).toBe('Amulets/ItemFoundRarityIncreasePrefix');
  });
});

/**
 * SANCTIFICATION raises a modifier above what any tier of it can roll (user ruling, 2026-09-09).
 * Nothing in the shipped data says so — it only records what is rollable — so this is modelled from
 * that ruling, not derived. Before it, seven of fubgun's fifty-two modifier lines read as "no tier
 * fits", which is how a player's best item looks unreadable.
 */
describe('a Sanctified roll, above everything the mod can produce', () => {
  it('reads as the best tier and says it was Sanctified', () => {
    // Rings/AllResistances tops out at [15,16].
    const r = one('Rings', ['+18% to all Elemental Resistances']);
    expect(r.resolved[0]!.modId).toBe('Rings/AllResistances');
    expect(r.resolved[0]!.sanctified).toBe(true);
    expect(r.resolved[0]!.tierName).toBe('of the Rainbow');
  });

  it('leaves an ordinary in-range roll alone', () => {
    const r = one('Rings', ['+15% to all Elemental Resistances']);
    expect(r.resolved[0]!.sanctified).toBe(false);
    expect(r.resolved[0]!.tierName).toBe('of the Rainbow');
  });

  /**
   * BELOW every tier is not Sanctification, and keeping the two apart is what stops the flag from
   * papering over a misread. Both of the over-range lines this failed to explain on a real character
   * were a hybrid grouping taken wrongly, not a mechanic.
   */
  it('does not claim Sanctification for a roll that is too SMALL', () => {
    const r = one('Crossbows', ['22% increased Physical Damage']);
    expect(r.resolved[0]!.sanctified).toBe(false);
    expect(r.resolved[0]!.tierName).toBeUndefined();
  });

  /**
   * The guard that ONE value being too small refuses the whole claim. It needs a MULTI-value mod:
   * with a single number, being below the top already fails the "higher" test, so a one-number
   * example passes whether the guard is there or not. `Bows/LocalPhysicalDamage` tops out at
   * [[26,39],[44,66]], so 10-to-100 is below on the first and above on the second — a misread, not a
   * mechanic, and calling it Sanctified would bury the misread under a plausible label.
   *
   * The first version of this test used a real crossbow line and proved nothing, because that mod
   * has ONE tier and `tiersFitting` returns a single tier without checking ranges at all — so it
   * never reached this code. Mutation testing is the only reason that was noticed.
   */
  it('refuses the claim when one value is above but another is below', () => {
    const r = one('Bows', ['Adds 10 to 100 Physical Damage']);
    expect(r.resolved[0]!.modId).toBe('Bows/LocalPhysicalDamage');
    expect(r.resolved[0]!.sanctified).toBe(false);
  });

  /**
   * Magnitudes, so a "reduced" mod is judged like any other. Comparing raw would call a roll of 5
   * Sanctified: the stored range is about [-24,-22], and 5 is greater than -22 while being far
   * SMALLER than anything the mod produces.
   */
  it('does not claim Sanctification for a "reduced" roll that is too small', () => {
    const r = one('Belts', ['5% reduced Flask Charges used']);
    expect(r.resolved[0]!.modId).toBe('Belts/BeltReducedFlaskChargesUsed');
    expect(r.resolved[0]!.sanctified).toBe(false);
  });

  it('does claim it for a "reduced" roll beyond the mod\'s largest magnitude', () => {
    const r = one('Belts', ['90% reduced Flask Charges used']);
    expect(r.resolved[0]!.modId).toBe('Belts/BeltReducedFlaskChargesUsed');
    expect(r.resolved[0]!.sanctified).toBe(true);
    expect(r.resolved[0]!.tierName).toBe('of Nourishing');
  });
});

describe('pinning the tier', () => {
  it('names every tier the roll allows when the ranges overlap', () => {
    // Bows/LocalPhysicalDamage: Polished [[6,9],[11,16]] and Honed [[8,12],[14,21]] both hold 8/14.
    const r = one('Bows', ['Adds 8 to 14 Physical Damage']);
    expect(r.resolved[0]!.modId).toBe('Bows/LocalPhysicalDamage');
    expect(r.resolved[0]!.tierNames).toEqual(['Polished', 'Honed']);
    expect(r.resolved[0]!.tierName).toBeUndefined();
  });

  it('reads a fractional roll, which is what separates two crit tiers', () => {
    // of Havoc [1.51,2.1] vs of Disaster [2.11,2.7] (the Essence of Seeking twins roll the same). The
    // game prints decimals, and dropping them collapses the two. Before 2026-11-18 the normal mod's
    // ranges were stored in hundredths, so only the essence could match and this test asserted it.
    const r = oneOld('Bows', ['+2.5% to Critical Hit Chance']).resolved[0]!;
    expect(r.modId).toBe('Bows/LocalBaseCriticalStrikeChance');
    expect(r.modIds).toContain('Bows/Essence_CriticalStrikeChanceIncrease');
    expect(r.tierName).toBe('of Disaster');
    expect(oneOld('Bows', ['+2.0% to Critical Hit Chance']).resolved[0]!.tierName).toBe('of Havoc');
  });

  it('drops tiers the item level could not have rolled', () => {
    const low = one('Bows', ['Adds 8 to 14 Physical Damage'], 20);
    expect(low.resolved[0]!.tierNames).toEqual(['Polished']);   // Honed is ilvl 33
    expect(low.resolved[0]!.tierName).toBe('Polished');
  });

  /**
   * `#% reduced Flask Charges used` stores its range as `[-13,-11]` while the game prints `12` — the
   * wording carries the sign. Comparing the raw value would reject every roll of it.
   */
  it('matches a "reduced" mod whose stored range is negative', () => {
    const r = one('Belts', ['12% reduced Flask Charges used']);
    expect(r.unresolved).toEqual([]);
    expect(r.resolved[0]!.modId).toBe('Belts/BeltReducedFlaskChargesUsed');
    expect(r.resolved[0]!.tierName).toBeDefined();
  });

  /**
   * `Loads an additional bolt` prints no number, but it is the game's value-1 wording: the best tier
   * prints `Loads 2 additional bolts` (RePoE stat_descriptions, read 2026-11-18). So the wording IS
   * the roll — see 'a stat the game words differently by value' below. Before that, the singular
   * line kept both tiers and the plural line could not be read at all.
   */
  it('reads the tier of a mod whose printed line carries no number from its wording', () => {
    const r = one('Crossbows', ['Loads an additional bolt']);
    expect(r.resolved[0]!.modId).toBe('Crossbows/AdditionalAmmo');
    expect(r.resolved[0]!.tierNames).toEqual(['of Shelling']);
  });
});

/**
 * Ten shipped texts bake a roll in as a literal — `Adds 1 to # Lightning Damage` carries ranges
 * `[[1,3],[55,60]]`, so that `1` is a real roll the template renders as fixed. A matcher that
 * insisted on a literal `1` would refuse every bow that rolled anything else.
 */
describe('a template with a roll baked in as a literal', () => {
  it('matches a line whose first number is not the literal in the template', () => {
    // Named explicitly: `Bows/LocalLightningDamage` is the mod whose text bakes the `1` in. An
    // essence mod on the same base prints the same shape with two `#`, so asserting only that the
    // line resolved would pass even with the literal left literal.
    const r = one('Bows', ['Adds 3 to 58 Lightning Damage']);
    expect(r.unresolved).toEqual([]);
    expect(data.mods.get('Bows/LocalLightningDamage')?.text).toBe('Adds 1 to # Lightning Damage');
    expect(r.resolved[0]!.modIds).toContain('Bows/LocalLightningDamage');
    expect(r.resolved[0]!.values).toEqual([3, 58]);
  });

  /**
   * The opposite risk, and the reason the two cannot be told apart by inspection: `further than 6m`
   * is prose, not a roll, and the same rule has to leave it alone. It does, because the line prints
   * the number straight back — so treating it as a placeholder matches it against itself.
   */
  it('still matches a number that is part of the wording', () => {
    const r = one('Bows', ['Projectiles have 30% increased Critical Hit Chance against Enemies further than 6m']);
    expect(r.unresolved).toEqual([]);
    expect(r.resolved[0]!.modId).toBe('Bows/Desecrated_CriticalStrikeChanceIncrease');
    expect(r.resolved[0]!.values).toEqual([30, 6]);
  });
});

describe('lines that are not craftable mods', () => {
  /**
   * Runes, enchants and corruption implicits are in no pool. Landing in `unresolved` is the CORRECT
   * answer for them: a caller must not hand them to the planner as targets, because no orb can
   * produce them and it would be asked for a craft that cannot exist.
   */
  it('leaves a rune modifier unresolved rather than inventing a mod for it', () => {
    const r = one('Helmets_str', ['+13% to Chaos Resistance', 'Nonsense Modifier Of Nothing']);
    expect(r.unresolved).toEqual([{ line: 'Nonsense Modifier Of Nothing' }]);
    expect(r.resolved).toHaveLength(1);
  });

  it('does not let one unreadable line swallow the ones after it', () => {
    const r = one('Helmets_str', ['Nonsense', '+219 to Armour', 'More Nonsense']);
    expect(r.resolved).toHaveLength(1);
    expect(r.unresolved.map((u) => u.line)).toEqual(['Nonsense', 'More Nonsense']);
  });

  it('resolves nothing against a base whose pools do not hold the mod', () => {
    expect(one('Rings', ['+42% of Armour also applies to Elemental Damage']).resolved).toEqual([]);
  });
});

/**
 * The whole shipped data, round-tripped: render every mod at every tier the way the game prints it,
 * on every base that carries it, and read it back.
 *
 * This is the test that makes the module trustworthy rather than plausible. It is 9,700-odd lines and
 * it asserts the ONE thing that admits no fudge — that the mod which produced a line is always among
 * the candidates for it. It cannot assert a unique answer, because the data is genuinely ambiguous in
 * places (see the cases above), and an assertion that pretended otherwise would have to be weakened
 * the first time it met real data.
 */
describe('every shipped mod, rendered and read back', () => {
  /** Render a tier the way the game would: mid of each range, magnitude only — the wording carries
   *  the sign. Every token draws a range when the counts line up (`Adds 1 to #` stores two); else
   *  only the `#`s do, and a baked-in number is prose. */
  const render = (text: string, ranges: Tier['ranges']): string => {
    const toks = [...text.matchAll(/[+-]?(?:#|\d+(?:\.\d+)?)/g)];
    const positional = toks.length === ranges.length;
    let out = '';
    let last = 0;
    let next = 0;
    toks.forEach((t, i) => {
      const range = ranges[positional ? i : (t[0].includes('#') ? next++ : -1)];
      const mid = range === undefined ? undefined : Math.abs((Math.min(...range) + Math.max(...range)) / 2);
      out += text.slice(last, t.index) + (mid === undefined ? t[0] : `${t[0].startsWith('+') ? '+' : ''}${mid}`);
      last = t.index + t[0].length;
    });
    return out + text.slice(last);
  };

  it('always lists the mod that produced the line among the candidates', () => {
    let checked = 0;
    const failures: string[] = [];
    for (const b of data.bases.values()) {
      const ids = new Set([
        ...b.pools.normal.prefixes, ...b.pools.normal.suffixes,
        ...b.pools.desecrated.prefixes, ...b.pools.desecrated.suffixes,
        ...b.pools.essence.prefixes, ...b.pools.essence.suffixes,
      ]);
      for (const id of ids) {
        const mod = data.mods.get(id)!;
        if (mod.text === null) continue;
        for (const tier of mod.tiers.length > 0 ? mod.tiers : [{ ranges: [] } as unknown as Tier]) {
          const line = render(mod.text, tier.ranges);
          const r = resolveMods(data, b, line.split('\n'));
          checked++;
          const row = r.resolved[0];
          if (r.unresolved.length > 0 || !row?.modIds.includes(id)) {
            if (failures.length < 5) failures.push(`${b.id} ${id} :: ${JSON.stringify(line)} -> ${row?.modIds.join('|') ?? 'UNRESOLVED'}`);
          } else if (tier.name !== undefined && mod.tiers.length > 1 && /\d|#/.test(mod.text) && !(row.tiersOf.get(id) ?? []).includes(tier.name)) {
            // (A template with no number renders every tier alike; its wording is tested on its own below.)
            // And the tier that rolled is among the tiers offered: a weapon's Critical Hit Chance,
            // stored in hundredths, read "+4.7%" as no tier of 441–500 (2026-11-18).
            if (failures.length < 5) failures.push(`${b.id} ${id} ${tier.name} :: ${JSON.stringify(line)} -> tiers ${(row.tiersOf.get(id) ?? []).join('|')}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
    expect(checked).toBeGreaterThan(9000);
  });
});

/**
 * Two mods granting the same stat print as ONE summed line. A player's bow (2026-11-18) printed
 * `254% increased Physical Damage` / `+177 to Accuracy Rating`: the hybrid prefix's 75–79% plus the
 * plain prefix's 175–179%. Read as the hybrid alone, 254 is far above anything it rolls, so it was
 * taken as Sanctified and the plain prefix was lost.
 */
describe('a hybrid sharing its lines with another mod', () => {
  it('splits the summed value into the hybrid and the plain mod, each at the tier that fits', () => {
    const r = one('Bows', ['254% increased Physical Damage', '+177 to Accuracy Rating'], 83);
    const row = r.resolved[0]!;
    expect(row.modId).toBe('Bows/LocalIncreasedPhysicalDamagePercentAndAccuracyRating');
    expect(row.tierName).toBe("Dictator's");
    expect(row.sanctified).toBe(false);
    expect(row.alongside).toHaveLength(1);
    expect(row.alongside![0]!.modId).toBe('Bows/LocalPhysicalDamagePercent');
    expect(row.alongside![0]!.tierName).toBe('Merciless');
    expect(row.alongside![0]!.lines).toEqual(['254% increased Physical Damage']);
  });

  it('finds the partner on the second line too (accuracy added on top of the hybrid)', () => {
    // Dictator's: 75–79% and +175–200; a plain accuracy prefix adds the rest of +500.
    const row = one('Bows', ['77% increased Physical Damage', '+500 to Accuracy Rating'], 83).resolved[0]!;
    expect(row.modId).toBe('Bows/LocalIncreasedPhysicalDamagePercentAndAccuracyRating');
    expect(row.alongside?.map((a) => a.modId)).toEqual(['Bows/LocalAccuracyRating']);
    expect(row.alongside![0]!.lines).toEqual(['+500 to Accuracy Rating']);
  });

  it('leaves a hybrid its own tiers explain alone', () => {
    const row = one('Bows', ['77% increased Physical Damage', '+180 to Accuracy Rating'], 83).resolved[0]!;
    expect(row.tierName).toBe("Dictator's");
    expect(row.alongside).toBeUndefined();
  });

  it('reads two plain mods, each at its own roll, as two mods and not a hybrid with a partner on both lines', () => {
    for (const [base, lines, ids] of [
      ['Sceptres', ['39% increased Spirit', '+65 to maximum Mana'], ['Sceptres/LocalIncreasedSpiritPercent', 'Sceptres/IncreasedMana']],
      ['Wands', ['37% more Spell Damage', '+80 to maximum Mana'], ['Wands/WandMoreSpellDamage', 'Wands/IncreasedMana']],
    ] as const) {
      const r = one(base, [...lines], 81);
      expect(r.resolved.map((x) => x.modId)).toEqual(ids);
      expect(r.resolved.map((x) => x.lines)).toEqual(lines.map((l) => [l]));
      expect(r.resolved.every((x) => x.tierName !== undefined && x.alongside === undefined)).toBe(true);
    }
  });

  /** Every shipped hybrid with a single-line mod of the same text, summed at both ends of every pair
   *  of tiers, reads back as the two mods — unless the hybrid alone already explains the numbers, where
   *  the simpler reading is kept (and that sum is genuinely undecidable from the text). */
  it('reads every summed hybrid + plain pair in the shipped data back', () => {
    const tmpl = (l: string) => l.replace(/[+-]?(?:#|\d+(?:\.\d+)?)/g, '#');
    const fmt = (v: number) => String(Math.round(v * 100) / 100);
    let checked = 0;
    const failures: string[] = [];
    for (const b of data.bases.values()) {
      const mods = [...new Set([...b.pools.normal.prefixes, ...b.pools.normal.suffixes])]
        .map((id) => data.mods.get(id)!).filter((m) => m.text !== null);
      for (const h of mods) {
        const hl = h.text!.split('\n');
        if (hl.length < 2 || (h.text!.match(/[+-]?(?:#|\d+(?:\.\d+)?)/g) ?? []).length !== h.tiers[0]!.ranges.length) continue;
        for (const p of mods) {
          if (p.text!.includes('\n') || p.family === h.family) continue;
          const k = hl.findIndex((l) => tmpl(l) === tmpl(p.text!));
          if (k < 0 || (tmpl(hl[k]!).match(/#/g) ?? []).length !== 1) continue;
          for (const t of h.tiers) for (const u of p.tiers) for (const f of [Math.min, Math.max]) {
            const hv = t.ranges.map((r) => f(...r));
            const pv = f(...u.ranges[0]!);
            let i = 0;
            const lines = hl.map((l, li) => l.replace(/([+-]?)(?:#|\d+(?:\.\d+)?)/g, (_a, sg: string) => sg + fmt(hv[i++]! + (li === k ? pv : 0))));
            const r = resolveMods(data, b, lines, { level: 100 });
            checked++;
            const row = r.resolved[0]!;
            const al = row.alongside?.[0];
            const plain = r.resolved.length === 1 && !row.alongside && !row.sanctified && row.tierNames.length > 0;
            const both = r.resolved.length === 1 && (row.tiersOf.get(h.id) ?? []).includes(t.name)
              && al !== undefined && (al.tiersOf.get(p.id) ?? []).includes(u.name);
            if (!plain && !both && failures.length < 5) failures.push(`${b.id} ${h.id}+${p.id} ${JSON.stringify(lines)}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
    expect(checked).toBeGreaterThan(10000);
  });
});

describe('a stat the game words differently by value', () => {
  it('reads the plural wording of the best tier', () => {
    const r = one('Crossbows', ['Loads 2 additional bolts'], 83);
    expect(r.unresolved).toEqual([]);
    expect(r.resolved[0]!.modId).toBe('Crossbows/AdditionalAmmo');
    expect(r.resolved[0]!.tierName).toBe('of Bursting');
    const g = one('Crossbows_cannon', ['Grenade Skills Fire 2 additional Projectiles'], 83);
    expect(g.resolved[0]!.tierName).toBe('of Bombarding');
  });

  it('reads the singular wording as a roll of 1', () => {
    expect(one('Crossbows', ['Loads an additional bolt'], 83).resolved[0]!.tierName).toBe('of Shelling');
  });

  /**
   * The grenade crossbow's `Grenade Skills have +# Cooldown Use` is stored with its value-1 noun, and its best tier
   * rolls 2, which the game prints with the plural noun. The desecrated twin is stored the other way round
   * (`+1 Cooldown Uses`) while the game prints it `+1 Cooldown Use`: that line, off a real crossbow on poe.ninja
   * (data/streamers/0.5.0.json, 2026-12-04), was one the gear reader could not place.
   */
  it('reads a counted noun in either number when the stored text has the other', () => {
    const best = oneOld('Crossbows_cannon', ['Grenade Skills have +2 Cooldown Uses'], 83);
    expect(best.unresolved).toEqual([]);
    expect(best.resolved[0]!.modId).toBe('Crossbows_cannon/GrenadeCooldownUse');
    expect(best.resolved[0]!.tierName).toBe('of Ordnance');
    const carved = resolveMods(frozen, frozen.bases.get('Crossbows')!, ['Grenade Skills have +1 Cooldown Use'], { level: 64, desecrated: [true] });
    expect(carved.unresolved).toEqual([]);
    expect(carved.resolved[0]!.modId).toBe('Crossbows/Desecrated_GrenadeCooldownUse');
  });

  it('keeps the strict reading wherever it reads the line, and reads nothing a base cannot hold', () => {
    // The stored wording still reads, as itself.
    expect(one('Crossbows_cannon', ['Grenade Skills have +1 Cooldown Use'], 83).resolved[0]!.tierName).toBe('of Stockpiling');
    // A wand has no such mod in either number.
    expect(one('Wands', ['Grenade Skills have +2 Cooldown Uses'], 83).unresolved).toHaveLength(1);
    // A tablet's prefix (a fixed 1) and suffix (1 to 2) differ only in the noun: a 2 is still only the suffix.
    expect(one('Tablets_overseer', ['Map contains 2 additional Azmeri Spirits']).resolved[0]!.modId).toBe('Tablets/MapBossAdditionalSpirit');
  });
});

describe("a weapon's own Critical Hit Chance", () => {
  it('is read in percent, as the game prints it', () => {
    expect(oneOld('Bows', ['+5% to Critical Hit Chance'], 83).resolved[0]!.tierName).toBe('of Unmaking');
    expect(oneOld('Bows', ['+3.5% to Critical Hit Chance'], 83).resolved[0]!.tierName).toBe('of Calamity');
  });
});
