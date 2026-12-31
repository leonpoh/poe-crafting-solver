import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { readAgainst } from './readAgainst.ts';
import { looseItem } from './looseLines.ts';

const P = 'data/patches/0.5.0';
const eng = loadShippedPatch(P);
const read = (text: string, base = 'Rings') => {
  const r = readAgainst(eng, text, base, 82)!;
  return { base: r.baseId, mods: r.rows.map((x) => x.assumed?.modId), tiers: r.rows.map((x) => x.tierDisplay), left: r.unresolved, problems: r.problems };
};
const TWO = ['Rings/FireResistance', 'Rings/IncreasedLife'];

describe('a wanted item typed or copied from somewhere else than the game', () => {
  it.each([
    ['a list on one line', 'fire res 40, life 100'], ['short words', '+40% fire res\n+100 life'], ['tier tags', '[T1] +40% to Fire Resistance\n+100 to maximum Life (T2)'],
    ['bullets', '• +40% to Fire Resistance\n- +100 to maximum Life'], ['one line', '+40% to Fire Resistance, +100 to maximum Life'],
    ['side labels', 'Suffix: +40% to Fire Resistance\nPrefix: +100 to maximum Life'], ['bare ranges', '41-45% to Fire Resistance\n+100-114 to maximum Life'],
    ['a code block', '```\n+40% to Fire Resistance\n+100 to maximum Life\n```'], ['no number', 'fire resistance\nmaximum life'],
    ['a site’s item box', 'Ruby Ring\nQuality: +20%\nItem Level: 80\nRequires: Level 65\n+40% to Fire Resistance\n+100 to maximum Life\nCorrupted\nListed 2 hours ago'],
  ])('%s', (_what, text) => {
    const r = read(text);
    expect(r.mods).toEqual(TWO);
    expect(r.left).toEqual([]);
  });
  it('leaves a line that means no modifier of the base, or two, unread', () => {
    expect(read('resistance\nmovement speed\n+40% to Fire Resistance').left).toEqual(['resistance', 'movement speed']);
  });
  // On a shield "+40% fire res" could mean the resistance or its maximum, so it went unread, and "all res" became the maximum
  // where the shield has no other (2026-12-24).
  it('reads a resistance or a block chance as its maximum only when the player says so', () => {
    const plain = read('+40% fire res\ncold res 30\nchaos res\n20% block chance', 'Shields_str');
    expect(plain.mods).toEqual(['Shields_str/FireResistance', 'Shields_str/ColdResistance', 'Shields_str/ChaosResistance', 'Shields_str/LocalIncreasedBlockPercentage']);
    expect(plain.left).toEqual([]);
    expect(read('all res 10%', 'Shields_str').left).toEqual(['all res 10%']);
    expect(read('fire resistance', 'Jewels_ruby').left).toEqual(['fire resistance']);
    expect(read('max fire res 2%', 'Shields_str').mods).toEqual(['Shields_str/MaximumFireResist']);
  });
  it('reads a life regeneration without its "per second"', () => {
    const r = read('10 life regen');
    expect([r.mods, r.left]).toEqual([['Rings/LifeRegeneration'], []]);
  });
  // The data holds "Adds 1 to # Lightning Damage" with its low end as a plain number, so "8 to 150" was averaged into the one
  // open number and read as a tier 4 roll of 79 (2026-12-24).
  it.each([
    ['8 to 150 lightning dmg', 'Bows', 'Adds 8 to 150 Lightning Damage'], ['8-150 lightning dmg', 'Bows', 'Adds 8 to 150 Lightning Damage'],
    ['150 lightning dmg', 'Bows', 'Adds 1 to 150 Lightning Damage'], ['1-60 lightning dmg to attacks', 'Gloves_dex', 'Adds 1 to 60 Lightning damage to Attacks'],
    ['12 to 20 phys dmg to attacks', 'Gloves_dex', 'Adds 12 to 20 Physical Damage to Attacks'],
    ['20-30 fire dmg to attacks', 'Gloves_dex', 'Adds 20 to 30 Fire damage to Attacks'],
  ])('reads both ends of "%s"', (line, base, printed) => {
    const r = readAgainst(eng, line, base, 82)!;
    expect(r.unresolved).toEqual([]);
    expect(r.rows.map((x) => x.lines)).toEqual([[printed]]);
  });
  it('keeps a number that is part of the words', () => {
    // Was "52% increased Spell Damage per 100 maximum Mana", the middle of 4 and 100.
    const r = readAgainst(eng, '4% spell dmg per 100 max mana', 'Staves', 82)!;
    expect(r.rows.map((x) => x.lines)).toEqual([['4% increased Spell Damage per 100 maximum Mana']]);
  });
  it('asks for a real roll at both ends when no number is typed', () => {
    // Was "Adds 9 to 3", which no tier rolls.
    const [row] = readAgainst(eng, 'phys dmg to attacks', 'Gloves_dex', 82)!.rows;
    expect(row!.assumed?.modId).toBe('Gloves_dex/PhysicalDamage');
    expect(row!.tiers.length).toBeGreaterThan(0);
  });
  it('never puts one number where a low and a high one are needed', () => {
    expect(read('20 phys dmg to attacks', 'Gloves_dex').left).toEqual(['20 phys dmg to attacks']);
  });
  it('reads short words for a modifier whose number never changes', () => {
    expect(read('+1 spell skills', 'Foci').mods).toEqual(['Foci/GlobalIncreaseSpellSkillGemLevel']);
    expect(read('+1% max fire res', 'Jewels_ruby').left).toEqual([]);
    expect(read('+1 trap limit', 'Traps').left).toEqual([]);
    expect(read('+1 all skills', 'Amulets').left).toEqual([]);
    // The number is the modifier's own: no "+2 to Level of all Skills" exists.
    expect(read('+2 all skills', 'Amulets').left).toEqual(['+2 all skills']);
    // Both print on a shield, and only the first says what was typed.
    expect(read('+1% to all max res', 'Shields_str').mods).toEqual(['Shields_str/Desecrated_MaximumResistances']);
  });
  // "+2 arrows" was read as "+2 to Level of all Projectile Skills", another modifier, with nothing on screen to say so (2026-12-25).
  it('never takes a number of arrows or projectiles for skill levels', () => {
    for (const base of ['Bows', 'Quivers', 'Amulets', 'Crossbows', 'Spears']) {
      for (const line of ['+1 arrow', '+2 arrows', '+2 projectiles']) expect(read(line, base).left, `${line} on ${base}`).toEqual([line]);
    }
    for (const line of ['+3 proj', '+3 projectile levels', '+3 projectile skills', '+3 arrow skills']) {
      expect(read(line, 'Bows').mods, line).toEqual(['Bows/GlobalIncreaseProjectileSkillGemLevelWeapon']);
    }
  });
  it('writes a "reduced" modifier typed without a number as the game does, with no minus', () => {
    for (const [line, base, printed] of [
      ['reduced attribute requirements', 'Bows', /^\d+% reduced Attribute Requirements$/], ['reduced flask charges used', 'Belts', /^\d+% reduced Flask Charges used$/],
    ] as const) {
      const [row] = readAgainst(eng, line, base, 82)!.rows;
      expect(row!.lines[0]).toMatch(printed);
      expect(row!.tiers.length).toBeGreaterThan(0);
    }
  });
  it('takes the base a text names, and none from plain talk', () => {
    expect(looseItem(eng, 'Foe Bite\nRuby Ring\n+40% to Fire Resistance')).toEqual({ baseName: 'Ruby Ring', lines: ['+40% to Fire Resistance'] });
    expect(read('Ruby Ring\n+100 to maximum Life', 'Bows').base).toBe('Rings');
    expect(looseItem(eng, 'what ring should I craft?').baseName).toBeUndefined();
  });
});

describe('the game’s own copy', () => {
  const item = (cls: string, base: string, rest: string): string => `Item Class: ${cls}\nRarity: Rare\nFoe Bite\n${base}\n--------\n${rest}`;
  it('skips a jewel’s and a quiver’s help line', () => {
    expect(read(item('Jewels', 'Emerald', 'Item Level: 80\n--------\n10% increased Evasion Rating\n--------\nPlace into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.')).left).toEqual([]);
    expect(read(item('Quivers', 'Broadhead Quiver', 'Item Level: 80\n--------\n+100 to Accuracy Rating\n--------\nCan only be equipped if you are wielding a Bow.')).left).toEqual([]);
  });
  it('skips a requirements block', () => {
    const r = read(item('Rings', 'Ruby Ring', 'Requirements:\nLevel: 65\nDex: 40\n--------\nItem Level: 80\n--------\n+40% to Fire Resistance\n+100 to maximum Life'));
    expect([r.mods, r.left]).toEqual([TWO, []]);
  });
});
