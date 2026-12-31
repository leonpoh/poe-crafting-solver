import { describe, it, expect } from 'vitest';
import { rollLabel, modTextAtTier } from './engineMap.ts';
import { modTemplate } from './modTemplate.ts';
import { shownStats, templateFixedRoll } from '../../tools/refresh/modText.mjs';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import type { EngineMod } from './engineTypes.ts';

// Reported by a player asking for +5: the row read "+1 to Level of all Fire Spell Skills" beside a
// dropdown reading "T1 · of Inferno · ilvl 81 · 5–5", and joining the two up was left to them. Two
// separate faults met there — a data one and a display one — so both halves are pinned here.

const data = loadPatch('data/patches/0.5.0');

// The generator's half of the Abyss jewel fix: a RePoE text that prints fewer numbers than its mod has stats keeps
// only the stats it prints, matched by their rolls, so the tier's ranges line up with the text's placeholders.
describe('shownStats — the stats a RePoE text prints', () => {
  const area = { id: 'minion_area_of_effect_+%', min: 3, max: 6 };
  const life = { id: 'minion_maximum_life_+%', min: 4, max: 8 };

  it('drops a stat the text never prints, keeping the one whose roll it shows', () => {
    expect(shownStats('[Minion|Minions] have (4-8)% increased maximum Life', [area, life])).toEqual([life]);
  });

  it('keeps every stat when the text prints as many numbers as there are stats', () => {
    const lo = { id: 'local_minimum_added_cold_damage', min: 1, max: 2 };
    const hi = { id: 'local_maximum_added_cold_damage', min: 3, max: 5 };
    expect(shownStats('Adds (1-2) to (3-5) Cold Damage', [lo, hi])).toEqual([lo, hi]);
    expect(shownStats('Adds 1 to (3-5) Lightning Damage', [{ ...lo, min: 1, max: 1 }, hi])).toEqual([{ ...lo, min: 1, max: 1 }, hi]);
  });

  it('leaves alone what it cannot prove: a printed roll two stats share, a bare number, no number at all', () => {
    const twin = { id: 'minion_damage_+%', min: 4, max: 8 };
    expect(shownStats('Minions deal (4-8)% increased Damage', [life, twin])).toEqual([life, twin]);
    expect(shownStats('Minions have 5% increased maximum Life', [area, life])).toEqual([area, life]);
    expect(shownStats('Upgrades Radius to Medium', [area, life])).toEqual([area, life]);
    expect(shownStats('15% reduced Attribute Requirements', [{ id: 'x', min: -15, max: -15 }, area])).toEqual([{ id: 'x', min: -15, max: -15 }, area]);
  });
});

describe('templateFixedRoll — the data half', () => {
  const tiers = (...ranges: number[][]) => ranges.map((r) => ({ ranges: [r] }));

  // `cleanText` only collapses a PARENTHESISED range, and RePoE renders a fixed roll without
  // parentheses — so the literal from the WORST tier survived into the label of every tier.
  it('restores the placeholder a fixed worst-tier roll left behind', () => {
    expect(templateFixedRoll('+1 to Level of all Fire Spell Skills', tiers([1, 1], [2, 2], [5, 5])))
      .toBe('+# to Level of all Fire Spell Skills');
  });

  // The sign lives in the WORDS: "15% reduced" is stored as -15, and its best tier as -35.
  it('matches on magnitude, since the text carries the sign as a word', () => {
    expect(templateFixedRoll('15% reduced Attribute Requirements', tiers([-15, -15], [-35, -35])))
      .toBe('#% reduced Attribute Requirements');
  });

  it('leaves alone what it cannot prove', () => {
    // No number to template — `Crossbows/AdditionalAmmo`, the one mod of the 115 this cannot fix.
    expect(templateFixedRoll('Loads an additional bolt', tiers([1, 1], [2, 2]))).toBe('Loads an additional bolt');
    // A roll that genuinely never varies keeps its number.
    expect(templateFixedRoll('Has 1 Rune Socket', tiers([1, 1], [1, 1]))).toBe('Has 1 Rune Socket');
    // Already templated.
    expect(templateFixedRoll('+# to maximum Mana', tiers([10, 20], [30, 40]))).toBe('+# to maximum Mana');
    // The number in the text does not match the worst roll, so the match is not a match.
    expect(templateFixedRoll('Grants 9 Life per Enemy Hit', tiers([2, 2], [4, 4]))).toBe('Grants 9 Life per Enemy Hit');
  });

  // The whole point of fixing the generator as well as the file: a refresh must not put them back.
  it('leaves nothing in the shipped data for it to fix', () => {
    const left = [...data.mods.values()].filter((m) => templateFixedRoll(m.text ?? null, m.tiers) !== (m.text ?? null));
    expect(left.map((m) => m.id)).toEqual([]);
  });
});

describe('rollLabel — one roll, as a player reads it', () => {
  it('collapses a fixed roll instead of printing it as a range', () => {
    expect(rollLabel([5, 5])).toBe('5');       // was "5–5"
    expect(rollLabel([3, 4])).toBe('3–4');
  });

  it('shows magnitude, low to high, because taking it reverses a negative pair', () => {
    expect(rollLabel([-35, -35])).toBe('35');
    expect(rollLabel([-10, -8])).toBe('8–10'); // NOT "10–8"
  });

  it('says nothing for a value-less mod', () => {
    expect(rollLabel(undefined)).toBe('');
    expect(rollLabel([])).toBe('');
  });
});

const mod = (text: string, ...values: string[][]): EngineMod => ({
  id: 'm', text, type: 'prefix', family: 'F', source: 'normal',
  tiers: values.map((v, i) => ({ display: i + 1, name: `t${i}`, ilvl: 1, label: `T${i + 1}`, range: v[0] ?? '', values: v })),
});

describe('modTextAtTier — the display half', () => {
  it('reads the sentence with the numbers that tier actually rolls', () => {
    const m = mod('+# to Level of all Fire Spell Skills', ['5'], ['4'], ['1']);
    expect(modTextAtTier(m, 1)).toBe('+5 to Level of all Fire Spell Skills');
    expect(modTextAtTier(m, 3)).toBe('+1 to Level of all Fire Spell Skills');
  });

  // 153 shipped mods carry two or three placeholders, each with its own range.
  it('fills several placeholders in order', () => {
    expect(modTextAtTier(mod('# to # Physical Thorns damage', ['101–151', '152–220']), 1))
      .toBe('101–151 to 152–220 Physical Thorns damage');
  });

  it('leaves a placeholder it has no value for rather than dropping the clause', () => {
    expect(modTextAtTier(mod('+# to Evasion\n+# to Energy Shield', ['6–10']), 1))
      .toBe('+6–10 to Evasion\n+# to Energy Shield');
  });

  it('passes a value-less mod through untouched', () => {
    expect(modTextAtTier(mod('Loads an additional bolt', []), 1)).toBe('Loads an additional bolt');
  });

  // End to end on the reported mod, through the real shipped data.
  it('resolves the mod that prompted this', () => {
    const wand = [...data.mods.values()].find((m) => m.id === 'Wands/GlobalIncreaseFireSpellSkillGemLevelWeapon')!;
    expect(wand.text).toBe('+# to Level of all Fire Spell Skills'); // no longer "+1 …"
    expect(wand.tiers.at(-1)!.ranges[0]).toEqual([4, 4]);           // best tier really is +4 (a prefix since 1.0)
  });
});

// Some shipped texts keep the WORST tier's fixed number beside a `#` (`templateFixedRoll` rewrites only a text with no
// `#`): "5% increased Light Radius" goes to 15% on a helmet's T1, and its Accuracy then took the Light Radius's number
// ("+15 to Accuracy Rating" for a T1 that rolls +(41–60)). 2026-12-11.
describe('modTemplate — a fixed number left beside a placeholder', () => {
  it('turns the kept numbers into placeholders, in reading order, when the tier has values to spare', () => {
    expect(modTemplate('5% increased Light Radius\n+# to Accuracy Rating', 2)).toBe('#% increased Light Radius\n+# to Accuracy Rating');
    expect(modTemplate('Allies in your Presence deal 1 to # added Attack Lightning Damage', 2))
      .toBe('Allies in your Presence deal # to # added Attack Lightning Damage');
    expect(modTemplate('Adds # to 3 Fire damage to Attacks', 2)).toBe('Adds # to # Fire damage to Attacks');
    expect(modTemplate('15% increased chance to inflict Bleeding\n#% increased Magnitude of Bleeding you inflict', 2))
      .toBe('#% increased chance to inflict Bleeding\n#% increased Magnitude of Bleeding you inflict');
  });

  it('keeps every number when the tier has no value to spare', () => {
    expect(modTemplate('Adds 1 to # Lightning Damage', 1)).toBe('Adds 1 to # Lightning Damage');
    expect(modTemplate('Has 1 Rune Socket', 0)).toBe('Has 1 Rune Socket');
  });

  it('reads each value in its own place on the reported mod', () => {
    const m = mod('5% increased Light Radius\n+# to Accuracy Rating', ['15', '41–60'], ['10', '21–40']);
    expect(modTextAtTier(m, 1)).toBe('15% increased Light Radius\n+41–60 to Accuracy Rating'); // was "5% … +15 to Accuracy"
    expect(modTextAtTier(mod('Adds 1 to # Lightning Damage', ['1–12', '202–234']), 1)).toBe('Adds 1–12 to 202–234 Lightning Damage');
  });

  // Every shipped mod whose tiers roll more numbers than its text has placeholders, through the real data: each gets
  // one placeholder per number.
  it('leaves no shipped mod with a number in the wrong place', () => {
    const short = [...data.mods.values()].filter((m) => {
      const n = Math.max(0, ...m.tiers.map((t) => t.ranges.filter((r) => r.length >= 2).length));
      const text = m.text ?? '';
      return text.includes('#') && (modTemplate(text, n).match(/#/g)?.length ?? 0) < n;
    });
    expect(short.map((m) => m.id)).toEqual([]);
  });

  // RePoE prints this Abyss jewel mod as "Minions have (4-8)% increased maximum Life" alone, while its stats are
  // Minion Area of Effect (3–6) THEN maximum Life (4–8): the text's one `#` took the area's numbers, so the card read
  // "(3–6)% increased maximum Life". The generator now keeps only the stats the text prints (`shownStats`). 2026-12-11.
  it('gives the Abyss jewel minion mod its life numbers, not the hidden area ones', () => {
    const m = data.mods.get('Jewels/AbyssModJewelPrefixMinionAreaAndLife')!;
    expect(m.text).toBe('Minions have #% increased maximum Life');
    expect(m.tiers.map((t) => t.ranges)).toEqual([[[4, 8]]]);
  });
});
