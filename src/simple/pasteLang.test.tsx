// Items and modifier lines in another language than the page's, and Chinese (2026-12-25, the maintainer's ask).
import { describe, it, expect } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { modShape } from '../../tools/refresh/modShape.mjs';
// @ts-expect-error a plain script, no types
import { wordingOf, wordings, wrongWay } from '../../tools/refresh/game_i18n_more.mjs';
import { makeTextTranslator } from '../lib/gameText.ts';
import { englishItemText, hasReader, languagesOf, type PasteLang } from '../lib/itemTextLang.ts';
import { GAME_LOADERS } from './GameTextLayer.tsx';
import { readableNow, usePasteLanguages } from './pasteLang.ts';
import { readAgainst } from './readAgainst.ts';
import { whereMods } from './whereMods.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const LANGS = Object.keys(GAME_LOADERS) as PasteLang[];
const game = async (l: PasteLang) => (await GAME_LOADERS[l]!()).default;
/** A line as a copy in the language prints it: without the page's no-break marks. */
const printed = (s: string | undefined): string => s!.replace(/\u2060/g, '').replace(/\u2011/g, '-');
const LINES = ['+100 to maximum Life', '+42% to Fire Resistance'];
const mods = (r: ReturnType<typeof readAgainst>) => r!.rows.map((x) => x.assumed?.modId);
const WANT = ['Rings/IncreasedLife', 'Rings/FireResistance'];

describe('an item in a language the page is not in', () => {
  it('loads its words when it appears, then reads the item and its bare lines', async () => {
    for (const lang of LANGS) {
      const g = await game(lang);
      const t = makeTextTranslator(g, undefined);
      const lines = LINES.map((l) => printed(t.mod(l)));
      const first = (w: string | undefined): string => w!.split('|')[0]!;
      const copy = [`${first(g.item!.rarity)}: ${first(g.item!.rare)}`, 'X Y', g.names['Sapphire Ring'], '--------', `${first(g.item!.itemLevel)}: 80`, '--------', ...lines].join('\n');
      expect(languagesOf(lines.join('\n')), lang).toContain(lang);
      const h = renderHook(({ text }) => usePasteLanguages(text), { initialProps: { text: copy } });
      await waitFor(() => expect(hasReader(lang)).toBe(true));
      h.unmount();
      const whole = readAgainst(data, copy, 'Amulets', 82)!;
      expect([whole.baseId, whole.level, ...mods(whole)], lang).toEqual(['Rings', 80, ...WANT]);
      expect(mods(readAgainst(data, lines.join('\n'), 'Rings', 82)), lang).toEqual(WANT);
    }
  }, 60_000);

  it('leaves English alone and asks for no words', () => {
    const text = 'Rarity: Rare\nDoom Loop\nSapphire Ring\n--------\n+100 to maximum Life';
    expect(languagesOf(text)).toEqual([]);
    expect(languagesOf('+100 to maximum Life\n+42% to Fire Resistance\n15% increased Light Radius')).toEqual([]);
    expect(englishItemText(text)).toBe(text);
    // Not one English line may load a language or be turned by one.
    const english = [...data.mods.values()].flatMap((m) => (m.text ?? '').split('\n'));
    expect(english.filter((l) => languagesOf(l).length > 0)).toEqual([]);
  });

  // One line alone has to name its language too: "9% verlängerte Giftdauer" loaded no German words and stayed unread.
  it.each(['de', 'fr', 'es', 'pt-BR'] as const)('%s is recognised by any single modifier line', async (lang) => {
    const g = await game(lang);
    const said = [...Object.entries(g.mods), ...Object.entries(g.also ?? {}).flatMap(([shape, l]) => l.map((t) => [shape, t] as const))];
    // A few lines the game itself leaves in English: nothing to recognise, nothing to turn.
    const own = said.filter(([shape, t]) => modShape(t) !== shape).map(([, t]) => printed(t).replace(/#|\{\d\}/g, '9'));
    expect(own.length).toBeGreaterThan(900);
    expect(own.filter((t) => !languagesOf(t).includes(lang))).toEqual([]);
  });

  it.each([
    ['de', 'Jewels_emerald', '8% increased Flask Effect Duration'],
    ['de', 'Body_Armours_str', '30% increased Presence Area of Effect'],
    ['fr', 'Jewels_emerald', '8% increased Flask Effect Duration'],
    ['es', 'Crossbows', 'Loads an additional bolt'],
    ['pt-BR', 'Crossbows', 'Loads an additional bolt'],
  ] as const)('%s: a single line pasted for %s is read as "%s"', async (lang, base, en) => {
    const line = printed(makeTextTranslator(await game(lang), undefined).mod(en));
    expect(line).not.toBe(en);
    const h = renderHook(() => usePasteLanguages(line));
    await waitFor(() => expect(hasReader(lang)).toBe(true));
    h.unmount();
    const read = readAgainst(data, line, base, 82)!;
    expect([read.unresolved, read.rows.length]).toEqual([[], 1]);
    expect(modShape(englishItemText(line))).toBe(modShape(en));
  });

  it('tries the other English line where one wording stands for two', async () => {
    const line = printed(makeTextTranslator(await game('ko'), undefined).mod('Leeches 7% of Physical Damage as Life'));
    expect(readAgainst(data, line, 'Bows', 82)!.unresolved).toEqual([]);
  });
});

describe('the game’s wording per language', () => {
  const lines = new Set([...data.mods.values()].flatMap((m) => (m.text ?? '').split('\n')).filter(Boolean).map(modShape));

  it.each(LANGS)('%s has nearly every shipped modifier line, with every value once', async (lang) => {
    const g = await game(lang);
    const missing = [...lines].filter((s) => !(s in g.mods));
    expect(missing.length, missing.slice(0, 5).join(' | ')).toBeLessThan(30);
    for (const [shape, said] of Object.entries(g.mods)) {
      const order = [...said.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1])).sort();
      if (order.length) expect(order, shape).toEqual((shape.match(/#/g) ?? []).map((_, i) => i + 1));
    }
  });

  it.each(LANGS)('%s never says the opposite of a line', async (lang) => {
    const g = await game(lang);
    expect(Object.entries(g.mods).filter(([shape, said]) => wrongWay(lang, shape, said))).toEqual([]);
  });

  // EE2 lists a line's two directions in its own order per language: the opposite one was shown (2026-12-25).
  it.each([
    ['fr', '20% reduced Slowing Potency of Debuffs on You', "Le Ralentissement découlant des Effets néfastes vous affectant a 20% de Réduction d'Efficacité"],
    ['es', '20% reduced Slowing Potency of Debuffs on You', 'La potencia ralentizadora de los efectos nocivos está reducida un 20% sobre ti'],
    ['ja', '20% reduced Slowing Potency of Debuffs on You', 'プレイヤーに対する減速のデバフのポテンシャルが20%減少する'],
    ['pt-BR', '10% faster Curse Activation', 'Maldições ativam 10% mais rápido'],
    ['ru', '10% faster Curse Activation', 'На 10% быстрее активация проклятия'],
  ] as const)('%s says "%s" the right way round', async (lang, en, said) => {
    expect(printed(makeTextTranslator(await game(lang), undefined).mod(en))).toBe(said);
  });

  it('pairs an English line with its translation by their values', () => {
    expect(wordingOf('(5-10)% increased Life', 'Leben +(5-10)%')).toEqual({ text: 'Leben #%', sure: true });
    expect(wordingOf('Recover 5% of Life at 10 Combo', '10連擊時恢復5%生命')!.text).toBe('{2}連擊時恢復{1}%生命');
    expect(wordingOf('5% increased Life', 'Leben 6%')).toBeUndefined();
    const found: Map<string, string[]> = wordings([['3 to 3 Damage', '3 bis 3 X'], ['1 to 4 Damage', '1 bis 4 Y']], new Set([modShape('1 to 4 Damage')]));
    expect([...found.values()]).toEqual([['# bis # Y', '# bis # X']]);
    expect(wrongWay('de', '#% increased pack size in map', '#% verringerte Gruppengröße')).toBe(true);
    expect(wrongWay('es', '#% reduced slowing potency of debuffs on you', 'está aumentada un #% sobre ti')).toBe(true);
    expect(wrongWay('ru', '#% faster curse activation', 'На #% медленнее активация проклятия')).toBe(true);
    // Slowing is what this line increases, not the wrong way.
    expect(wrongWay('ko', '#% increased slow magnitude', '감속 강도 #% 증가')).toBe(false);
  });

  it('puts the values where the language wants them, and one sign on a value', async () => {
    const zh = makeTextTranslator(await game('zh-TW'), undefined);
    expect(printed(zh.mod('Recover 5% of maximum Life when you expend at least 10 Combo'))).toBe('當你消耗至少10連擊時，恢復5%最大生命');
    expect(printed(makeTextTranslator(await game('ko'), undefined).mod('Grenade Skills have +1 Cooldown Uses'))).not.toMatch(/\+\+/);
  });
});

describe('a modifier search in a language the page is not in (2026-12-30)', () => {
  it.each([
    ['全部法術技能等級', /to Level of all Spell Skills/], ['+1 全部法術技能等級', /to Level of all Spell Skills/], ['degats de froid', /Cold Damage/], ['degat de froid', /Cold Damage/], ['magnitud de la que', /Magnitude/], ['サンド', /Sand/],
  ])('"%s" finds %s once its words are in', async (typed, found) => {
    const { result } = renderHook(() => usePasteLanguages(typed));
    await waitFor(() => { expect(readableNow(typed)).toBe(true); expect(result.current).toBeGreaterThanOrEqual(0); });
    expect(whereMods(data, typed)?.text).toMatch(found);
  });
});
