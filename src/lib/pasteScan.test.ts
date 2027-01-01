// What the scan of 2026-12-30 found misread: 1,090 real Rares (poe.ninja's gear) and some 60,000 made-up items, each
// printed as the game prints it and read back. One item per fault, cut down to the lines that showed it.
import { afterEach, describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { readAgainst } from '../simple/readAgainst.ts';
import { readPastedItem } from './pasteItem.ts';
import { makeItemReader, setItemReader, type ItemGameData } from './itemTextLang.ts';
import { makeTextTranslator } from './gameText.ts';
import ko from '../../data/i18n/game/ko.json';
import ptBR from '../../data/i18n/game/pt-BR.json';
import ru from '../../data/i18n/game/ru.json';
import ja from '../../data/i18n/game/ja.json';

const data = loadShippedPatch('data/patches/0.5.0');
const copy = (cls: string, base: string, level: number, body: string, top = ''): string =>
  `Item Class: ${cls}\nRarity: Rare\nDoom Loop\n${base}\n--------\n${top}Item Level: ${level}\n--------\n${body}`;
/** Each modifier read, with the tier assumed and what the game marked it; then what nothing read. */
const read = (text: string): { mods: string[]; unread: readonly string[]; base: string | undefined } => {
  const r = readPastedItem(data, text)!;
  const one = (x: (typeof r.rows)[number]): string => `${x.assumed?.modId.split('/')[1]}@${x.assumed?.tierDisplay}${x.fractured ? 'F' : ''}${x.desecrated ? 'D' : ''}${x.crafted ? 'C' : ''}`;
  return { mods: r.rows.map(one).sort(), unread: r.unresolved, base: r.baseId };
};
const mods = (cls: string, base: string, level: number, body: string, top = ''): string[] => {
  const r = read(copy(cls, base, level, body, top));
  expect(r.unread).toEqual([]);
  return r.mods;
};
/** A game client in this language: its reader switched on, and what it prints for an English line. */
function client(json: unknown): { game: ItemGameData; say: (line: string) => string } {
  const game = json as ItemGameData;
  setItemReader(makeItemReader(game));
  const t = makeTextTranslator(game, undefined);
  return { game, say: (line) => t.mod(line)!.replace(/\u2060/g, '').replace(/\u2011/g, '-') };
}
const names = (xs: readonly string[]): string[] => xs.map((x) => x.replace(/@.*/, ''));

describe('pasted items the scan of 2026-12-30 found misread', () => {
  afterEach(() => { setItemReader(undefined); });

  it('takes one line for a prefix and a suffix that print their sum', () => {
    expect(mods('Amulets', 'Gold Amulet', 80, '32% increased Rarity of Items found\n+100 to maximum Life'))
      .toEqual(['IncreasedLife@3', 'ItemFoundRarityIncrease@1', 'ItemFoundRarityIncreasePrefix@2']);
  });

  it('finds a two-line modifier whose lines stand apart, or share theirs with another', () => {
    expect(mods('Crossbows', 'Gemini Crossbow', 80, '22% increased Physical Damage\nAdds 20 to 35 Physical Damage\n+22 to Accuracy Rating'))
      .toEqual(['LocalIncreasedPhysicalDamagePercentAndAccuracyRating@7', 'LocalPhysicalDamage@4']);
    expect(names(mods('Crossbows', 'Gemini Crossbow', 80, '192% increased Physical Damage\nAdds 20 to 35 Physical Damage\n+122 to Accuracy Rating')))
      .toEqual(['LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 'LocalPhysicalDamage', 'LocalPhysicalDamagePercent']);
  });

  it('reads an Essence of Enhancement by its own base’s words', () => {
    expect(mods('Helmets', 'Ancestral Tiara', 80, '70% increased Energy Shield (crafted)\n+100 to maximum Life')).toEqual(['Essence_DefencesPercent@1C', 'IncreasedLife@4']);
  });

  it('reads a modifier above the item’s level as itself, not as a Sanctified roll or a crafted one', () => {
    expect(mods('Bows', 'Crude Bow', 15, '28% increased Attack Speed')).toEqual(['LocalIncreasedAttackSpeed@4']);
    expect(mods('Helmets', 'Rusted Greathelm', 19, '+2 to Level of all Minion Skills (fractured)')).toEqual(['GlobalIncreaseMinionSpellSkillGemLevel@1F']);
  });

  it('takes two rolled modifiers for one crafted one only where the game says crafted', () => {
    expect(names(mods('Wands', 'Attuned Wand', 80, '+149 to maximum Mana\n+1 to Level of all Spell Skills'))).toEqual(['GlobalIncreaseSpellSkillGemLevelWeapon', 'IncreasedMana']);
    // Nor for one desecrated one: a jewel's two rolled lines.
    const jewel = '8% increased Chaos Damage\n6% increased Withered Magnitude';
    expect(names(mods('Jewels', 'Sapphire', 80, jewel))).toEqual(['JewelChaosDamage', 'JewelWitheredEffect']);
    // The same two typed or copied from a list, with no item around them.
    const bare = readAgainst(data, '+149 to maximum Mana\n+1 to Level of all Spell Skills', 'Wands', 82)!;
    expect(bare.rows.map((x) => x.assumed?.modId.split('/')[1]).sort()).toEqual(['GlobalIncreaseSpellSkillGemLevelWeapon', 'IncreasedMana']);
  });

  it('raises every resistance by an Alloy’s magnitudes', () => {
    // 41-45 is the best tier: 42 raised by 28% prints 53, past any tier's own numbers.
    expect(mods('Rings', 'Sapphire Ring', 82, '28% increased Explicit Resistance Modifier magnitudes (crafted)\n+44% to Fire Resistance\n+100 to maximum Life')[0]).toBe('FireResistance@3');
  });

  it('gives a line of either side the side that is free', () => {
    expect(mods('Rings', 'Sapphire Ring', 80, '17% increased Rarity of Items found\n19% increased Rarity of Items found (desecrated)'))
      .toEqual(['ItemFoundRarityIncrease@1', 'ItemFoundRarityIncreasePrefix@1D']);
  });

  it('keeps a two-line modifier to lines marked alike', () => {
    expect(mods('Rings', 'Sapphire Ring', 80, '15% increased Light Radius\n40% increased Mana Regeneration Rate (fractured)\n+100 to maximum Life\n20% increased Mana Regeneration Rate'))
      .toEqual(['IncreasedLife@2', 'LightRadiusAndManaRegeneration@1', 'ManaRegeneration@3F']);
    expect(mods('Body Armours', 'Raider Plate', 25, '+5 to Armour (fractured)\n11% increased Armour (fractured)\n+29 to maximum Life'))
      .toEqual(['IncreasedLife@12', 'LocalIncreasedArmourAndBase@6F']);
  });

  it('reads the skill a Bloodvial granted as a modifier, and the base’s own as none', () => {
    const [marked, headed, own] = ['Grants Skill: Unleash (fractured)', '{ Fractured Suffix Modifier "of Blood" }\nGrants Skill: Unleash', 'Grants Skill: Unleash'].map((l) => read(copy('Amulets', 'Gold Amulet', 80, `${l}\n+100 to maximum Life`)));
    expect(names(marked!.mods)).toEqual(['Blood_AmuletUnleash1', 'IncreasedLife']);
    expect(names(headed!.mods)).toContain('Blood_AmuletUnleash1');
    expect(names(own!.mods)).toEqual(['IncreasedLife']);
  });

  it('reads a roll whose range is printed below zero, and a header with any word before its side', () => {
    expect(mods('Belts', 'Heavy Belt', 80, '{ Suffix Modifier "of Sipping" (Tier: 6) }\n9(-10--8)% reduced Flask Charges used')).toEqual(['BeltReducedFlaskChargesUsed@6']);
    const bloodforged = readPastedItem(data, copy('Amulets', 'Gold Amulet', 80, '{ Bloodforged Fractured Suffix Modifier "of Blood" }\nGrants Skill: Unleash'))!;
    expect(bloodforged.rows.map((x) => [x.assumed?.modId, x.fractured])).toEqual([['Amulets/Blood_AmuletUnleash1', true]]);
  });

  it('tells two bases of one name apart by the item class', () => {
    expect(['One Hand Swords', 'Two Hand Swords'].map((c) => read(copy(c, 'Energy Blade', 80, '20% increased Attack Speed')).base)).toEqual(['OneHand_Swords', 'TwoHand_Swords']);
  });

  it('tells a belt’s flask charges to the hundredth', () => {
    expect([0.58, 0.55, 0.42].map((v) => mods('Belts', 'Heavy Belt', 80, `Flasks gain ${v} charges per Second`)))
      .toEqual([['AllFlaskChargeGeneration@1'], ['AllFlaskChargeGeneration@2'], ['AllFlaskChargeGeneration@4']]);
  });

  it('reads another language’s words after a line that can’t scale, and its base names of two letters', () => {
    const { game, say } = client(ko);
    const w = game.item!;
    const text = (rarity: string | undefined, name: string, line: string): string =>
      `${w.itemClass}: X\n${w.rarity}: ${rarity}\n${name}\n--------\n${w.itemLevel}: 80\n--------\n${line}`;
    const ring = readPastedItem(data, text(w.rare, `Doom\n${game.names['Sapphire Ring']}`, `${say('+100 to maximum Life')} — 조정할 수 없는 값`))!;
    expect([ring.unresolved, ring.rows.map((x) => x.assumed?.modId)]).toEqual([[], ['Rings/IncreasedLife']]);
    expect(readPastedItem(data, text(w.magic, `좋은 ${game.names.Ruby!}`, say('10% increased Fire Damage')))!.baseId).toBe('Jewels_ruby');
    expect(readPastedItem(data, text(w.magic, `좋은 ${game.names.Garment!}`, say('+100 to maximum Life')))!.baseId).toBe('Body_Armours_str_dex_int');
  });

  it('reads both halves of a modifier whose number is worded below zero, printed apart', () => {
    // Katla's Gloom's gloves suffix: "faster" on one tier, "slower" on the other.
    const r = readAgainst(data, copy('Gloves', 'Stocky Mitts', 82, 'Leech Life 16% slower\n+38 to maximum Life\nLeech 8% of Physical Attack Damage as Life', 'Can roll Decay modifiers (rune)\n--------\n'), 'Gloves_str', 82)!;
    expect([r.unresolved, r.rows.map((x) => x.assumed?.modId.split('/')[1]).sort()]).toEqual([[], ['IncreasedLife', 'Rune_decay_LifeLeech']]);
  });

  it('reads a base whose translated name ends in a space', () => {
    const { game, say } = client(ru);
    const w = game.item!;
    const text = `${w.itemClass}: X\n${w.rarity}: ${w.rare}\nDoom\n${game.names['Vicious Talisman']}\n--------\n${w.itemLevel}: 80\n--------\n${say('+20 to Intelligence')}`;
    expect(readPastedItem(data, text)!.baseId).toBe('Talismans');
  });

  it('settles a base name two bases share in another language by what the item holds', () => {
    // Japanese calls the Array Buckler and the Arrayed Focus alike: only a focus rolls Energy Shield.
    const { game, say } = client(ja);
    const w = game.item!;
    const at = (line: string): string | undefined =>
      readPastedItem(data, `${w.itemClass}: X\n${w.rarity}: ${w.rare}\nDoom\n${game.names['Arrayed Focus']}\n--------\n${w.itemLevel}: 80\n--------\n${say(line)}`)!.baseId;
    expect(at('+50 to maximum Energy Shield')).toMatch(/^Foci/);
    expect(at('20% increased Block chance')).toMatch(/^Bucklers/);
    // The page translates a paste before it reads it, and settles the base there too: Portuguese has one name for a Druidic Crown and a Circlet.
    const pt = client(ptBR);
    const v = pt.game.item!;
    const crown = `${v.itemClass}: X\n${v.rarity}: ${v.rare}\nDoom\n${pt.game.names['Druidic Crown']}\n--------\n${v.itemLevel}: 80\n--------\n${pt.say('+37% of Armour also applies to Elemental Damage')}`;
    expect(readAgainst(data, crown, 'Rings', 82)!.baseId).toBe('Helmets_str_int');
  });

  // A listed Emerald, 2027-01-01: the line that raises the other side's numbers left its desecrated pair read as two rolled prefixes.
  const crafted = '54% increased Effect of Prefixes (crafted)';
  const jewel = ['CraftedJewelPrefixEffect@1C', 'JewelCompanionDamage@1F', 'JewelCriticalDamage@1'];
  const pair = 'AbyssModJewelPrefixCompanionLifeAndDamage@1D';

  it('takes a jewel’s “increased Effect of Prefixes” off its prefixes before reading them', () => {
    expect(mods('Jewels', 'Emerald', 80, `Companions deal 27% increased Damage (fractured)\n18% increased Critical Damage Bonus\nCompanions deal 13% increased Damage (desecrated)\nCompanions have 13% increased maximum Life (desecrated)\n${crafted}`))
      .toEqual([pair, ...jewel].sort());
    // The other side is not raised: two rolled suffixes' numbers are their own.
    expect(mods('Jewels', 'Emerald', 80, `Companions deal 27% increased Damage\n18% increased Critical Damage Bonus\n${crafted}`))
      .toEqual(['CraftedJewelPrefixEffect@1C', 'JewelCompanionDamage@1', 'JewelCriticalDamage@1']);
  });

  it('keeps the two lines under one header one modifier, whichever the game prints first', () => {
    const body = (first: string, second: string): string => `{ Fractured Prefix Modifier "Kinship" (Tier: 1) — Damage, Minion }\nCompanions deal 18(12-18)% increased Damage (fractured)\n`
      + `{ Desecrated Prefix Modifier "Lightless" (Tier: 1) — Life, Damage, Minion }\n${first} (desecrated)\n${second} (desecrated)\n`
      + `{ Suffix Modifier "of Potency" (Tier: 1) — Damage, Critical }\n18(12-18)% increased Critical Damage Bonus\n{ Crafted Suffix Modifier }\n54(40-60)% increased Effect of Prefixes (crafted)`;
    const [deal, have] = ['Companions deal 9(5-10)% increased Damage', 'Companions have 9(5-10)% increased maximum Life'];
    expect(mods('Jewels', 'Emerald', 80, body(deal, have))).toEqual([pair, ...jewel].sort());
    expect(mods('Jewels', 'Emerald', 80, body(have, deal))).toEqual([pair, ...jewel].sort());
  });

  it('reads lines selected on the trade site, which mark nothing and print a modifier’s two lines in the game’s order', () => {
    const site = (base: string, lines: string): string[] => {
      const r = readAgainst(data, `Doom Loop\n${base}\nItem Level: 80\n${lines}\n~b/o 299 divine`, 'Rings', 82)!;
      expect(r.unresolved).toEqual([]);
      return names(r.rows.map((x) => x.assumed!.modId.split('/')[1]!)).sort();
    };
    expect(site('Emerald', 'P1\nCompanions deal 27% increased Damage\nS1\n18% increased Critical Damage Bonus\nP1\nCompanions deal 13% increased Damage\nP1\nCompanions have 13% increased maximum Life\nS1\n54% increased Effect of Prefixes'))
      .toEqual(['AbyssModJewelPrefixCompanionLifeAndDamage', 'CraftedJewelPrefixEffect', 'JewelCompanionDamage', 'JewelCriticalDamage']);
    // A fractured Life beside a hybrid's: two lines of the same words, and the hybrid's own is the second.
    expect(site('Adorned Coat', 'P1\n+153 to maximum Life\nP1\n+45 to maximum Life\nP1\n39% increased Evasion Rating\nS1\n+17% to Cold Resistance'))
      .toEqual(['ColdResistance', 'IncreasedLife', 'LocalIncreasedEvasionAndLife']);
  });

  // A listing's own text marks nothing. Runes and the base's own lines stand above the modifiers, in the same words as modifiers.
  const listed = (name: string, lines: string, picked = 'Rings', before = ''): { read: NonNullable<ReturnType<typeof readAgainst>>; mods: string[] } => {
    const read = readAgainst(data, `${name}\n${before}Item Level: 80\n${lines}\n~b/o 1 divine`, picked, 82)!;
    return { read, mods: names(read.rows.map((x) => x.assumed!.modId.split('/')[1]!)).sort() };
  };

  it('never reads a base’s own line on a trade listing as a modifier of the item', () => {
    // Whichever base is picked on the page, and with or without the site's labels.
    for (const picked of ['Rings', 'Bows']) for (const label of ['S3\n', '']) {
      const { read, mods } = listed('Doom Loop\nRuby Ring', `+25% to Fire Resistance\n${label}+34% to Cold Resistance`, picked);
      expect(mods).toEqual(['ColdResistance']);
      expect(read.unresolved).toEqual([]);
      expect(read.skipped).toEqual([{ kind: 'implicit', lines: ['+25% to Fire Resistance'] }]);
    }
    // A ring's own mana in an essence's words.
    expect(listed('Doom Loop\nMnemonic Ring', '4% increased maximum Mana\nS3\n+34% to Cold Resistance').mods).toEqual(['ColdResistance']);
    // Past what the base rolls, it is the modifier.
    expect(listed('Doom Loop\nRuby Ring', '+25% to Fire Resistance\nS1\n+41% to Fire Resistance').mods).toEqual(['FireResistance']);
    // A list a person wrote names a base and no item level: every line is wanted.
    expect(readAgainst(data, 'Ruby Ring\n+25% to Fire Resistance', 'Rings', 82)!.rows).toHaveLength(1);
  });

  it('never reads a rune’s line on a trade listing as a modifier', () => {
    const boots = listed('Doom Loop\nSandsworn Sandals', '+14% to Fire Resistance\nP7\n+34 to maximum Mana\nS8\n+5 to Intelligence', 'Boots_int');
    expect(boots.mods).toEqual(['IncreasedMana', 'Intelligence']);
    expect(boots.read.skipped).toEqual([{ kind: 'rune', lines: ['+14% to Fire Resistance'] }]);
    // Above the base's own line there are only runes, labels or none.
    expect(listed('Doom Loop\nRuby Ring', '+14% to Cold Resistance\n+25% to Fire Resistance\n+34 to maximum Mana').mods).toEqual(['IncreasedMana']);
  });

  it('takes the side and the tier the trade site’s label says', () => {
    const rarity = (label: string): string[] => listed('Doom Loop\nIron Ring', `${label}\n15% increased Rarity of Items found`).mods;
    expect([rarity('P2'), rarity('S2')]).toEqual([['ItemFoundRarityIncreasePrefix'], ['ItemFoundRarityIncrease']]);
    // A Bloodvial's skill has a label; a base's own has none.
    expect(listed('Doom Loop\nAdherent Leggings', 'S1\nGrants Skill: Decompose\nS5\n+18 to Strength', 'Boots_str_int').mods).toEqual(['Blood_BootsDecompose1', 'Strength']);
  });

  it('keeps what a trade listing says of the whole item: its level, its catalyst quality, its base inside a Magic name, and that it is Corrupted', () => {
    const { read, mods } = listed('Doom Loop\nRuby Ring', '+25% to Fire Resistance\nP1\n+117 to maximum Life\nCorrupted', 'Rings', 'Quality (Life Modifiers): +20%\n');
    expect(read.level).toBe(80);
    expect(read.problems.join()).toMatch(/Corrupted/);
    expect(mods).toEqual(['IncreasedLife']);
    const life = (quality: string): number | undefined => listed('Doom Loop\nRuby Ring', '+117 to maximum Life', 'Rings', quality).read.rows[0]!.assumed!.tierDisplay;
    expect(life('Quality (Life Modifiers): +20%\n')).toBeGreaterThan(life('')!);
    expect(listed('Glinting Engraved Knife of the Lynx', 'S3\n+14 to Dexterity', 'Rings').read.baseName).toBe('Engraved Knife');
  });

  it('reads a Magic item and a white one on a trade listing as what they are, not as a Rare', () => {
    const rarity = (name: string, lines: string): string | undefined => listed(name, lines).read.rarity;
    // A Magic item prints one name, its base inside; a Rare prints its own name above its base's.
    expect(rarity('Glinting Engraved Knife of the Lynx', 'S3\n+14 to Dexterity')).toBe('magic');
    expect(rarity('Ruby Ring of the Lynx', '+25% to Fire Resistance\nS3\n+14 to Dexterity')).toBe('magic');
    expect(rarity('Doom Loop\nRuby Ring', '+25% to Fire Resistance\nS3\n+14 to Dexterity')).toBe('rare');
    // A Rare whose two names were copied onto one line holds more than a Magic item can.
    expect(rarity('Doom Loop Ruby Ring', 'S3\n+14 to Dexterity\nS3\n+34% to Cold Resistance')).toBe('rare');
    // A base's name alone with nothing but its own line is a white item; a Rare every modifier was taken off keeps its name.
    for (const name of ['Ruby Ring', 'Superior Ruby Ring']) {
      const white = listed(name, '+25% to Fire Resistance').read;
      expect([white.rarity, white.rows.length]).toEqual([undefined, 0]);
      expect(white.problems.join()).toMatch(/white item/);
    }
    expect(rarity('Doom Loop\nRuby Ring', '+25% to Fire Resistance')).toBe('rare');
    // The rare name left out of the selection, or a line nothing reads: no white item.
    expect(rarity('Ruby Ring', '+25% to Fire Resistance\nS3\n+14 to Dexterity')).toBe('rare');
    expect(rarity('Ruby Ring', '+25% to Fire Resistance\nS3\nSomething no modifier says 14')).toBe('rare');
    // What a person wrote prints no item level, and says nothing of the rarity.
    expect(readAgainst(data, 'Ruby Ring\n+41% to Cold Resistance', 'Rings', 82)!.rarity).toBe('rare');
  });
});
