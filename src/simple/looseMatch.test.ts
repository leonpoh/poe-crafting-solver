import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listAltered, listBloodforged, listDesecrated, listMods, listPerfectEssences } from '../lib/engine.ts';
import { searchTexts, textMeant } from './looseMatch.ts';
import { matchesSearch } from './words.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const texts = (base: string): string[] => { const m = listMods(data, base); return [...new Set([...m.prefixes, ...m.suffixes].map((x) => x.text))]; };
/** Everything the page's search looks through (SimpleApp `mods`): bones', Essences' and Bloodvials' modifiers too. */
const pageTexts = (base: string): string[] => [...new Set([...texts(base), ...[listDesecrated, listPerfectEssences, listAltered, listBloodforged].flatMap((list) => list(data, base)).map((x) => x.text)])];

describe('a modifier search in the player’s own words', () => {
  it.each([
    ['Rings', 'fire res', '+#% to Fire Resistance'], ['Rings', 'max hp', '+# to maximum Life'], ['Amulets', 'es', '+# to maximum Energy Shield'],
    ['Boots_dex', 'ms', '#% increased Movement Speed'], ['Bows', 'phys dmg', '#% increased Physical Damage'], ['Rings', 'lightening resistence', '+#% to Lightning Resistance'],
    ['Bows', 'crit chance', '#% increased Critical Hit Chance'], ['Rings', '40% fire resistance', '+#% to Fire Resistance'],
    // Searches the owner's page listed as finding nothing (2026-12-25).
    ['Rings', 'acurac', '+# to Accuracy Rating'], ['Bows', 'increasd att', '#% increased Attack Speed'], ['Body_Armours_str', 'incrase ar', '#% increased Armour'],
    ['Rings', 'fire rez', '+#% to Fire Resistance'], ['Rings', 'reziste', '+#% to Cold Resistance'],
    // 2026-12-26: a letter too many in a word still being typed.
    ['Quivers', '+ projke', '#% increased Projectile Speed'],
    // 2026-12-28: "(local)", two words as one, a last word still being typed, a slip in a plural.
    ['Bows', '#% increased attack speed (local)', '#% increased Attack Speed'], ['Rings', 'ice res', '+#% to Cold Resistance'], ['Wands', 'casting speed', '#% increased Cast Speed'],
    ['Wands', 'spellda', '#% more Spell Damage'], ['Rings', 'lighting re', '+#% to Lightning Resistance'], ['Amulets', 'maximim e', '+# to maximum Energy Shield'],
    // 2026-12-30: "as" beside "extra" is the game's word, "#%" is no word, and a word doubled, stuttered or jumbled.
    ['Wands', 'gain #% of damage as extra cold damage', 'Gain #% of Damage as Extra Cold Damage'], ['Wands', 'gain (15–20)% of damage as extra cold damage', 'Gain #% of Damage as Extra Cold Damage'],
    ['Bows', 'adds phsyci', 'Adds # to # Physical Damage'], ['Bows', 'phhy', '#% increased Physical Damage'], ['Bows', 'physphys', '#% increased Physical Damage'],
    ['Amulets', 'plus levles', '+# to Level of all Spell Skills'], ['Amulets', 'resistencia elemental', '+#% to all Elemental Resistances'],
  ])('%s: "%s" finds %s', (base, query, text) => {
    expect(texts(base)).toContain(text);
    expect([...searchTexts(texts(base), query)]).toContain(text);
  });
  it('keeps what the plain search finds, and finds nothing for a word no modifier has', () => {
    const all = texts('Rings');
    expect([...searchTexts(all, 'cold')]).toEqual(all.filter((t) => matchesSearch(t, 'cold')));
    expect(searchTexts(all, 'qwertyuiop').size).toBe(0);
    expect(searchTexts(all, '').size).toBe(0);
  });
  it('takes a word apart only where both halves are the game’s, and finds the sword’s blood pool (2026-12-28)', () => {
    const sword = 'Your Sand Disks are Vampiric\nTrigger Blood Pool when your Sand Disks expire';
    expect([...searchTexts([...texts('TwoHand_Swords'), sword], 'bloodpool')]).toEqual([sword]);
    expect(searchTexts(texts('Wands'), 'spellqq').size).toBe(0);
    expect(searchTexts(texts('Rings'), 'lighting qq').size).toBe(0);
  });
  // The number of a modifier that only ever has one is part of its text ("+1 to Level of all Skills", Ulaman's),
  // and a typed number stood for a rolled one only: the line as it reads on the item found every other "Level of all …" but it.
  it.each([
    ['Amulets', '+1 to Level of all Skills'], ['Boots_dex', '30% increased Movement Speed'], ['Wands', '+2 to Level of all Spell Skills'],
    ['Helmets_int', '+1 to Level of all Minion Skills'],
  ])('%s: "%s", typed as the item prints it, finds that modifier (2026-12-28)', (base, text) => {
    expect(pageTexts(base)).toContain(text);
    expect([...searchTexts(pageTexts(base), text)]).toContain(text);
    expect([...searchTexts(pageTexts(base), text.toLowerCase().replace('+', ''))]).toContain(text);
  });
  it('finds every modifier of every base by its own line', () => {
    const missed = [...data.bases.keys()].flatMap((base) => {
      const all = pageTexts(base);
      return all.filter((t) => !searchTexts(all, t.replace(/#/g, '7').replace(/\n/g, ' ')).has(t)).map((t) => `${base}: ${t}`);
    });
    expect(missed).toEqual([]);
  });
  it('a number no modifier prints still stands for a rolled one, and another number is not the printed one', () => {
    const boots = pageTexts('Boots_dex');
    const found = searchTexts(boots, '35% increased movement speed');
    expect(found).toContain('#% increased Movement Speed');
    expect(found).not.toContain('30% increased Movement Speed');
    // "130%" and "3%" hold no "30%".
    expect(searchTexts(boots, '3% increased movement speed')).not.toContain('30% increased Movement Speed');
    expect(searchTexts(['30% increased Movement Speed', '130% increased Movement Speed', '#% increased Movement Speed'], '30% movement'))
      .toEqual(new Set(['#% increased Movement Speed', '30% increased Movement Speed']));
  });
  it('knows "faster cast" and a slipped "phy" (2026-12-29)', () => {
    expect(searchTexts(texts('Wands'), 'faster cast')).toContain('#% increased Cast Speed');
    expect(searchTexts(texts('Rings'), 'pyh')).toContain('Adds # to 3 Physical Damage to Attacks');
    // 2027-01-01.
    for (const q of ['pys', 'pjy']) expect(searchTexts(texts('Rings'), q), q).toContain('Adds # to 3 Physical Damage to Attacks');
    expect([...searchTexts(texts('Helmets_int'), 'energy she')]).toContain('#% increased Energy Shield');
    for (const q of ['allird', 'allird in yo', 'allird in your presence deal']) {
      const found = [...searchTexts(texts('Sceptres'), q)];
      expect(found.length, q).toBeGreaterThan(0);
      expect(found.every((t) => /Allies/.test(t)), q).toBe(true);
    }
  });
  it('finds the searches that found nothing on 2027-01-02', () => {
    expect(searchTexts(texts('Rings'), 'chrit')).toEqual(searchTexts(texts('Rings'), 'crit'));
    for (const q of ['pgy', 'psy', 'py']) expect(searchTexts(texts('Rings'), q), q).toContain('Adds # to 3 Physical Damage to Attacks');
    expect([...searchTexts(texts('Amulets'), 'to sir')]).toEqual(['+# to Spirit']);
    expect([...searchTexts(texts('Gloves_str'), 'add to melee')]).toContain('+# to Level of all Melee Skills');
    expect([...searchTexts(texts('Rings'), 'maximum lifedesecrated')]).toContain('+# to maximum Life');
    // Japanese as its keyboard shows it before the word is turned into katakana.
    const ja = (t: string) => (t === '+# to Spirit' ? 'スピリット +#' : undefined);
    expect([...searchTexts(['+# to Spirit', '+# to maximum Life'], 'すぴ', ja)]).toEqual(['+# to Spirit']);
  });
  it('reads a pasted line only when it can mean one modifier', () => {
    const all = texts('Rings');
    expect(textMeant(all, 'fire resistance')).toBe('+#% to Fire Resistance');
    expect(textMeant(all, 'resistance')).toBeUndefined();
    expect(textMeant(all, 'movement speed')).toBeUndefined();
  });
});
