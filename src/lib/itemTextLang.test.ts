// An item copied from a game client in another language reads as its English copy (itemTextLang.ts), through the
// same reader the paste box and the overlay use (readPastedItem). The copies here are built from the game data's own
// wording (data/i18n/game/<lang>.json), the same words a real copy prints.
import { afterEach, describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { readPastedItem } from './pasteItem.ts';
import { makeItemReader, setItemReader, englishItemText, type ItemGameData } from './itemTextLang.ts';
import { makeTextTranslator } from './gameText.ts';
import ko from '../../data/i18n/game/ko.json';
import ru from '../../data/i18n/game/ru.json';
import ptBR from '../../data/i18n/game/pt-BR.json';
import de from '../../data/i18n/game/de.json';
import fr from '../../data/i18n/game/fr.json';
import es from '../../data/i18n/game/es.json';
import ja from '../../data/i18n/game/ja.json';

const data = loadShippedPatch('data/patches/0.5.0');
const GAMES: Record<string, ItemGameData> = { ko, ru, 'pt-BR': ptBR, de, fr, es, ja };
const LINES = ['+219 to Armour', '+42% of Armour also applies to Elemental Damage', '+35% to Fire Resistance', '+80 to maximum Life'];
const ENGLISH = `Item Class: Helmets\nRarity: Rare\nKraken Crest\nMasked Greathelm\n--------\nItem Level: 81\n--------\n${LINES.join('\n')}`;

/** The helmet above as the game prints it in `game`'s language. */
function copyIn(game: ItemGameData): string {
  const t = makeTextTranslator(game, undefined);
  const mods = LINES.map((l) => {
    const said = t.mod(l);
    if (!said) throw new Error(`no wording for ${l}`);
    return said.replace(/⁠/g, '').replace(/‑/g, '-');
  });
  const w = game.item!;
  return `${w.itemClass}: X\n${w.rarity}: ${w.rare}\nKraken Crest\n${game.names['Masked Greathelm']}\n--------\n${w.itemLevel}: 81\n--------\n${mods.join('\n')}`;
}

afterEach(() => setItemReader(undefined));

describe('an item copied in another language', () => {
  const english = readPastedItem(data, ENGLISH)!;

  it.each(Object.keys(GAMES))('reads a %s copy as the English one', (lang) => {
    const game = GAMES[lang]!;
    setItemReader(makeItemReader(game));
    const r = readPastedItem(data, copyIn(game))!;
    expect(r).not.toBeNull();
    expect(r.baseId).toBe('Helmets_str');
    expect(r.level).toBe(81);
    expect(r.rarity).toBe('rare');
    expect(r.unresolved).toEqual([]);
    expect(r.rows.map((x) => x.modId)).toEqual(english.rows.map((x) => x.modId));
  });

  it('is not read without the language’s words (the reader is what reads it)', () => {
    expect(readPastedItem(data, copyIn(de))).toBeNull();
  });

  it('leaves an English copy as it is, whatever the page language', () => {
    setItemReader(makeItemReader(de));
    expect(englishItemText(ENGLISH)).toBe(ENGLISH);
  });

  it('turns an advanced copy’s headers into the English ones, flags and tier kept', () => {
    const read = makeItemReader(de);
    const text = 'Gegenstandsklasse: Helme\nSeltenheit: Selten\nA B\nMaskierender Großhelm\n--------\n'
      + '{ Brüchig Präfix-Modifikator "Irgendwas" (Level: 2) — Verteidigung }\n+219(200-250) zu Rüstung\n'
      + '{ Suffix-Modifikator "Noch was" (Level: 1) }\n+35(31-35)% zu Feuerwiderstand';
    const out = read(text).split('\n');
    expect(out).toContain('{ Fractured Prefix Modifier (Tier: 2) }');
    expect(out).toContain('{ Suffix Modifier (Tier: 1) }');
    expect(out).toContain('+219 to armour');
    expect(out).toContain('+35% to fire resistance');
  });

  // "15% increased Rarity of Items found" is a ring's prefix and its suffix. The header says which, but only its English
  // tier name was used, so a German copy's suffix was read as the prefix (2026-12-29).
  it.each(Object.keys(GAMES))('takes the side a %s header says for a line two mods print', (lang) => {
    const game = GAMES[lang]!;
    const w = game.item!;
    setItemReader(makeItemReader(game));
    const line = makeTextTranslator(game, undefined).mod('15% increased Rarity of Items found')!.replace(/\u2060/g, '');
    const read = (side: string) => readPastedItem(data, `${w.itemClass}: X\n${w.rarity}: ${w.rare}\nA B\n${game.names['Gold Ring']}\n--------\n${w.itemLevel}: 81\n--------\n{ ${side} "x" }\n${line}`)!.rows.map((r) => [r.side, r.modIds.length > 0 && r.modIds.every((id) => data.mods.get(id)!.type === r.side)]);
    expect(read(w.prefix!)).toEqual([['prefix', true]]);
    expect(read(w.suffix!)).toEqual([['suffix', true]]);
  });

  it('finds the base inside a Magic item’s name, and reads the flags', () => {
    const read = makeItemReader(de);
    const out = read('Seltenheit: Magisch\nRobuster Maskierender Großhelm der Glut\n--------\nVerderbt').split('\n');
    expect(out).toEqual(['Rarity: Magic', 'Masked Greathelm', '--------', 'Corrupted']);
  });
});
