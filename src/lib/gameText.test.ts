import { sayStart } from '../simple/GameTextLayer.tsx';
import { afterEach, describe, expect, it } from 'vitest';
import { makeTextTranslator, setCurrentText, SAME, type GameData, type Phrases } from './gameText.ts';
import { modShape } from '../../tools/refresh/modShape.mjs';
// @ts-expect-error a plain .mjs build script, no types
import { cutShort, fillNumbers } from '../../tools/refresh/game_i18n_more.mjs';
import baseArt from '../../data/simple/base_art.json';
import de from '../../data/i18n/game/de.json';
import dePhrases from '../../data/i18n/phrases/de.json';
import enPhrases from '../../data/i18n/phrases/en.json';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listBases } from './engine.ts';
import { searchBases } from '../simple/baseSearch.ts';
import { matchesSearch } from '../simple/words.ts';
import { TIPS, findTips } from '../simple/tips.ts';
import { RECIPES, recipeView } from '../simple/recipes.ts';
import { pickEntry, textMatches } from '../simple/libraryBrowse.ts';

// THE PAGE'S ENGLISH SAID IN THE PLAYER'S LANGUAGE (gameText.ts): the game's names and modifier lines from the game
// client's own text, the planner's sentences from the phrases files, and the searches that read both.

const tr = makeTextTranslator(de, dePhrases);
const WJ = '⁠';
const plain = (s: string): string => s.replace(/⁠/g, '').replace(/‑/g, '-');

describe('a name with no space after it', () => {
  // Korean, Japanese and Chinese write the next word against it: the overlay's strip said "Ruby Ring에" (2026-12-29).
  it('is still said in the language', () => {
    const say = makeTextTranslator({ ...(de as GameData), names: { 'Ruby Ring': '루비 반지' } }, undefined);
    expect(plain(say.say('오브를 사용한 뒤 Ruby Ring에 마우스를 올리세요.'))).toBe('오브를 사용한 뒤 루비 반지에 마우스를 올리세요.');
    expect(plain(say.say('Ruby Rings of another kind'))).toBe('Ruby Rings of another kind');
  });
});

describe('saying the page in German', () => {
  // The recipe view's results: the sentence was cut at the part's number ("前缀，用于第 出现 2 部分"), and one opening with a
  // junk mod said "landed" before it, in the wrong form ("выпало Ненужный префикс", 2026-12-30).
  it('a mod for the next part, or a junk one, landing', async () => {
    const lines = ['Prefix, for part 2 lands', 'Prefix, for part 2 removed', 'Suffix, for part 2 lands', 'Suffix, for part 2 removed'];
    for (const [l, part] of Object.entries({ de: 'Teil 2', fr: 'partie 2', es: 'parte 2', 'pt-BR': 'parte 2', ru: 'части 2', ja: 'パート2', ko: '2부', 'zh-CN': '第 2 部分' })) {
      const t = makeTextTranslator(undefined, (await import(`../../data/i18n/phrases/${l}.json`) as { default: Phrases }).default);
      const said = lines.map((x) => plain(t.say(x)));
      expect(new Set(said).size, l).toBe(4);
      for (const x of said) expect(x, l).toContain(part);
    }
    const ru = makeTextTranslator(undefined, (await import('../../data/i18n/phrases/ru.json') as { default: Phrases }).default);
    expect(plain(ru.say('Prefix, for part 2 lands, unwanted suffix removed'))).toBe('выпал префикс для части 2, ненужный суффикс удалён');
    expect(plain(ru.say('Unwanted prefix lands, unwanted suffix removed'))).toBe('Выпал ненужный префикс, ненужный суффикс удалён');
  });

  // "Show every outcome": its "If", "go to step 2 (…)" and "you are done" stayed in English in all eight languages, a row of
  // results was garbled ("удалён лишний выпал лишний префикс · суффикс"), and a mod of two lines was not said (2026-12-30).
  it('every sentence of the list of every outcome', async () => {
    const have = 'Rare · X% increased Armour\n+X to Stun Threshold, and one prefix + two suffixes you did not ask for; +X to maximum Life is below the tier you asked';
    const lines = ['If', 'you are done', 'do this step again', 'start over from step 1 with a new base', 'start over on a new white base', `go to step 12 (${have})`,
      `Greater Exalted Orb, then go to step 4 (${have}) (6% of the time: a new base)`, 'Exalted Orb, and you are done', 'Exalted Orb, then more moves until you are done',
      `Exalted Orb, then more moves, then start over from step 1 (75%; otherwise go to step 3 (${have}))`, 'Exalted Orb, then start over on a new white base (81%; otherwise more moves until you are done)',
      'Desecrate with a Preserved Jawbone on the Mark of the Abyssal Lord, with Omen of Sinistral Necromancy (prefixes only) and Omen of Abyssal Echoes (reroll the offer once), then start over from step 1 (50%; otherwise go to step 6 (Magic · one prefix, none of them wanted))',
      'Exalted Orb, then keep going the same way', '1 rarer result (3.1%)', '5 rarer results (10% together)', 'the item is finished', 'nothing that helps — the item counts the same as before',
      '+X to maximum Life and +X% to Cold Resistance land', '+X to maximum Life and +X% to Cold Resistance land below the tier you asked · two prefixes you did not ask for land',
      'The low roll of +X to maximum Life is removed · a suffix you did not ask for lands', 'a prefix you did not ask for lands · the desecrated suffix is removed'];
    for (const l of ['de', 'fr', 'es', 'pt-BR', 'ru', 'ja', 'ko', 'zh-CN']) {
      const t = makeTextTranslator((await import(`../../data/i18n/game/${l}.json`) as { default: GameData }).default, (await import(`../../data/i18n/phrases/${l}.json`) as { default: Phrases }).default);
      for (const x of lines) {
        const said = plain(sayStart(t, x));
        expect(said, l).not.toMatch(/\b(if|you|go to|step|start over|with|then|moves?|otherwise|rarer|results?|the item|lands?|removed|below|time|and|low roll|prefixes|increased|finished)\b|[{}]/i);
        for (const n of x.match(/\d+(\.\d+)?/g) ?? []) expect(said, l).toContain(n);
      }
    }
    const ru = makeTextTranslator(undefined, (await import('../../data/i18n/phrases/ru.json') as { default: Phrases }).default);
    expect(plain(ru.say('a prefix you did not ask for lands · a suffix you did not want is removed'))).toBe('выпал лишний префикс · удалён лишний суффикс');
  });

  // Lock it in's annul card: Korean and Japanese write the count last, and "Next: 3" was taken for the count (2026-12-31).
  it('says the next move with its count', async () => {
    const said = async (l: 'ko' | 'ja' | 'de') => plain(makeTextTranslator((await import(`../../data/i18n/game/${l}.json`) as { default: GameData }).default, (await import(`../../data/i18n/phrases/${l}.json`) as { default: Phrases }).default).say('Next: 3 Orbs of Annulment'));
    expect(await said('ko')).toBe('다음: 소멸의 오브 3개');
    expect(await said('ja')).toBe('次: 消去のオーブ3個');
    expect(await said('de')).toBe('Als Nächstes: 3 Sphären der Annullierung');
  });
  // A rare result in the same three languages: "1 in 685.7" and a loose "million", a chance a million times too good (2026-12-31).
  it('keeps the million of a chance with its number', async () => {
    const said = async (l: 'ko' | 'ja' | 'zh-CN', s: string) => plain(makeTextTranslator(undefined, (await import(`../../data/i18n/phrases/${l}.json`) as { default: Phrases }).default).say(s));
    expect(await said('ko', '1 in 685.7 million')).toBe('685.7 백만번 중 1번');
    expect(await said('ja', '≈1 in 685.7 million')).toBe('約685.7 百万回に1回');
    expect(await said('zh-CN', 'What ≈1 in 15.4 billion means')).toBe('约 15.4 十亿 次中 1 次 的意思');
  });
  it('says the rarity of an item that holds only a low roll apart from the mod', async () => {
    const ja = makeTextTranslator((await import('../../data/i18n/game/ja.json') as { default: GameData }).default, (await import('../../data/i18n/phrases/ja.json') as { default: Phrases }).default);
    expect(plain(ja.say('go to step 6 (Magic · +(120–139) to maximum Life is below the tier you asked)'))).toBe('ステップ6へ(マジック · 「最大ライフ +(120–139)」は希望ティア未満)');
  });

  // The quality step before the first card names the item's quality line: without a type it stayed English in every
  // language ("Quality: +20%" on a German page, 2026-12-30).
  it('an item’s quality line, with its type and without', () => {
    expect(plain(tr.say('Quality: +20%'))).toBe('Qualität: +20%');
    expect(plain(tr.say('Quality (Life Modifiers): +20%'))).toMatch(/^Qualität \(.*\): \+20%$/);
  });

  it('a game name, an orb, a base', () => {
    expect(tr.name('Orb of Annulment')).toBe('Sphäre der Annullierung');
    expect(tr.say('Ruby Ring')).toBe('Rubinring');
    expect(tr.name('Not a game name')).toBeUndefined();
  });

  it('a modifier line keeps its values whole (a word joiner after the sign) and in place', () => {
    expect(tr.mod('+85 to maximum Life')).toBe(`+${WJ}85 zu maximalem Leben`);
    expect(plain(tr.say('+85 to maximum Life'))).toBe('+85 zu maximalem Leben');
  });

  // A line was looked up by its numbers only, so one with none stayed in English on the cards, in every language (2026-12-30).
  it('a modifier line with no number in it, alone and inside a sentence', async () => {
    expect(tr.say('Loads an additional bolt')).toBe('Lädt einen zusätzlichen Bolzen');
    expect(tr.say('Aims for Loads an additional bolt')).toBe('Ziel: Lädt einen zusätzlichen Bolzen');
    const lines = [...new Set([...loadShippedPatch('data/patches/0.5.0').mods.values()].map((m) => m.text ?? '').filter((t) => t && !/[#\d\n]/.test(t)))];
    expect(lines.length).toBeGreaterThan(20);
    for (const l of ['de', 'fr', 'es', 'pt-BR', 'ru', 'ko', 'ja', 'zh-CN']) {
      const game = (await import(`../../data/i18n/game/${l}.json`) as { default: GameData }).default;
      const t = makeTextTranslator(game, undefined);
      // (The French and Portuguese files hold a few lines in English themselves.)
      expect(lines.filter((x) => { const said = game.mods[modShape(x)]; return said !== undefined && t.say(x) !== said; }), l).toEqual([]);
    }
  });
  // The generator asked the game's files for modifiers only: a base's own line ("Rain Skills fire an additional Projectile")
  // stood in English on every item box, 82 of them in every language (2026-12-30).
  it('a base’s own line, in every language', async () => {
    const lines = [...new Set(Object.values(baseArt.implicits).flat())];
    expect(tr.say('Rain Skills fire an additional Projectile')).toBe('Regen-Fertigkeiten feuern ein zusätzliches Projektil');
    for (const l of ['de', 'fr', 'es', 'pt-BR', 'ru', 'ko', 'ja', 'zh-CN']) {
      const game = (await import(`../../data/i18n/game/${l}.json`) as { default: GameData }).default;
      // What is left has no wording in the game's own files, or one with other line breaks.
      expect(lines.filter((x) => game.mods[modShape(x)] === undefined).length, l).toBeLessThan(8);
    }
  });
  // The Chinese file has "Grenade Skills have # Cooldown Uses" and not "… Use", the line a crossbow rolls: Chinese writes both the same.
  it('a line for one thing, where the language’s file has it for many', async () => {
    const zh = makeTextTranslator((await import('../../data/i18n/game/zh-CN.json') as { default: GameData }).default, {});
    expect(zh.say('Grenade Skills have +1 Cooldown Use').replace(/\u2060/g, '')).toBe('榴弹技能拥有 +1 次冷却使用次数');
    const mods: Record<string, string> = { 'map contains # additional shrines': '# 神', 'has # charms': '{1} 护符' };
    fillNumbers('zh-CN', mods, new Set(['map contains an additional shrine', 'has # charm', 'unknown line']));
    expect(mods).toEqual({ 'map contains # additional shrines': '# 神', 'map contains an additional shrine': '1 神', 'has # charms': '{1} 护符', 'has # charm': '{1} 护符' });
    const de: Record<string, string> = { 'has # charms': '# Zauber' };
    fillNumbers('de', de, new Set(['has # charm']));
    expect(Object.keys(de)).toEqual(['has # charms']);
  });
  it('a sentence says its parts in turn: the modifier inside "Aims for"', () => {
    expect(plain(tr.say('Aims for +85 to maximum Life'))).toBe('Ziel: +85 zu maximalem Leben');
  });

  it('a list is joined with the language\'s own words, spaces kept', () => {
    expect(tr.say('Ruby Ring or Sapphire Ring')).toBe('Rubinring oder Saphirring');
  });

  it('keeps surrounding spaces, and leaves what it cannot say in English, whole', () => {
    expect(tr.say('  Ruby Ring ')).toBe('  Rubinring ');
    expect(tr.say('Zorblax the unknowable')).toBe('Zorblax the unknowable');
  });

  it("a Lock card's sentences are said in every language: the Lock, the orb and the move made instead", async () => {
    // words.ts `lockEffect`, lockGroups.tsx and fullBone.tsx: each sentence as the page draws it.
    for (const l of ['de', 'fr', 'es', 'pt-BR', 'ru', 'ko', 'ja', 'zh-CN']) {
      const phrases = (await import(`../../data/i18n/phrases/${l}.json`) as { default: Phrases }).default;
      const game = (await import(`../../data/i18n/game/${l}.json`) as { default: typeof de }).default;
      const tr2 = makeTextTranslator(game, phrases);
      for (const s of [
        "Swaps a random mod for a random one. Put Hinekora's Lock on the item before you use the Chaos Orb: it shows what the Chaos Orb would do. Any change to the item ends the Lock",
        'The Lock shows one of these: use the Greater Exalted Orb', 'It shows anything else: use the Exalted Orb instead',
        'It shows anything else. Do this instead: Desecrate with a Preserved Rib + Omen of Sinistral Necromancy + Omen of Abyssal Echoes',
        'Chance: ≈13% each time you use the Lock here. The results below add up to it.', 'This can also give a result of the first list. The chance there counts both.',
        'Turn off Omen of Greater Exaltation and Omen of Catalysing Exaltation first.', 'Do this step again with a new Lock',
        "Next: Greater Exalted Orb + Hinekora's Lock first", "Chaos Orb + Hinekora's Lock first", "Put Hinekora's Lock on the item", 'Look at what the Greater Exalted Orb would do',
      ]) {
        const said = plain(tr2.say(s));
        expect(said, l).not.toMatch(/\b(Lock|first|shows|instead|Turn|Look|Chance: .*time|Orb of|Chaos Orb|offer|these)\b/);
        for (const n of ['Chaos Orb', "Hinekora's Lock", 'Omen of Abyssal Echoes']) if (s.includes(n)) expect(said, l).toContain(plain(tr2.name(n)!));
      }
    }
  });

  it("the overlay's step card is said in every language: what to use, what to click, and each result's label (2026-12-29)", async () => {
    for (const l of ['de', 'fr', 'es', 'pt-BR', 'ru', 'ko', 'ja', 'zh-CN']) {
      const phrases = (await import(`../../data/i18n/phrases/${l}.json`) as { default: Phrases }).default;
      const game = (await import(`../../data/i18n/game/${l}.json`) as { default: typeof de }).default;
      const tr2 = makeTextTranslator(game, phrases);
      for (const w of ['Use: ', 'Click the result you got', 'Junk', 'Wanted', 'Done', 'Start over', 'Your item', 'Got this: ≈52%, Junk suffix, +(80–99) to maximum Life']) {
        // Portuguese says "Use:" too.
        if (!(l === 'pt-BR' && w === 'Use: ')) expect(tr2.say(w), `${l}: ${w}`).not.toBe(w);
        expect(plain(tr2.say(w)), `${l}: ${w}`).not.toMatch(/Click|Junk|Wanted|Got this|maximum Life/);
      }
    }
  });

  // "salen Dos sufijos que no pediste": the English capital stayed in the middle of the sentence (2026-12-31).
  it('starts a sentence with the capital, wherever its first English word stands', async () => {
    const said = async (l: string, en: string) => plain(sayStart(makeTextTranslator(undefined, (await import(`../../data/i18n/phrases/${l}.json`) as { default: Phrases }).default), en));
    expect(await said('es', 'Two suffixes you did not ask for land')).toBe('Salen dos sufijos que no pediste');
    expect(await said('pt-BR', 'Two suffixes for part 2 land')).toBe('Vêm dois sufixos para a parte 2');
    expect(await said('de', 'Two suffixes for part 2 land')).toBe('Zwei Suffixe für Teil 2 kommen');
  });

  it("a Fracturing Orb's results are said in every language (2026-12-29)", async () => {
    for (const l of ['de', 'fr', 'es', 'pt-BR', 'ru', 'ko', 'ja', 'zh-CN']) {
      const phrases = (await import(`../../data/i18n/phrases/${l}.json`) as { default: Phrases }).default;
      const game = (await import(`../../data/i18n/game/${l}.json`) as { default: typeof de }).default;
      const tr2 = makeTextTranslator(game, phrases);
      for (const w of ['+85 to maximum Life', 'an unwanted prefix', 'an unwanted suffix (+20% to Cold Resistance)', 'the low roll of +85 to maximum Life']) {
        for (const the of ['the', 'The']) expect(sayStart(tr2, `${the} Fracturing Orb locks ${w}`), `${l}: ${w}`).not.toMatch(/locks|unwanted|low roll|maximum Life/);
      }
    }
  });

  it('a number or a cost reads the same in every language', () => {
    expect(tr.say('→ level 82')).toBe((dePhrases as Phrases)['→ level {n}']!.replace('{n}', '82'));
  });

  it('a sentence met first deep inside a list is still said on its own later (what is said never depends on order)', () => {
    // The translator lives for the whole visit. A part met at the depth cut-off ("R, S" four lists down) cannot be
    // said there; that answer must not stick to the sentence when the page later shows it alone.
    const fresh = makeTextTranslator(de, dePhrases);
    const sentence = 'Aims for +85 to maximum Life';
    fresh.say(`Ruby Ring + Ruby Ring or Ruby Ring and Ruby Ring, ${sentence}`);
    expect(plain(fresh.say(sentence))).toBe('Ziel: +85 zu maximalem Leben');
  });

  it('English says everything as it is', () => {
    expect(SAME.say('Aims for +85 to maximum Life')).toBe('Aims for +85 to maximum Life');
    expect(SAME.mod('+85 to maximum Life')).toBeUndefined();
  });
});

describe('the phrases files', () => {
  const LANGS = ['de', 'ko', 'ru', 'pt-BR', 'zh-CN', 'fr', 'es', 'ja'] as const;
  const holes = (s: string): string => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join(' ');
  it.each(LANGS)('%s says every English sentence, with the same {parts}, and its list words carry their spaces', async (lang) => {
    const file = (await import(`../../data/i18n/phrases/${lang}.json`)) as { default: Phrases };
    const p = file.default;
    expect(Object.keys(p).sort()).toEqual(Object.keys(enPhrases).sort());
    for (const [en, to] of Object.entries(p)) {
      if (en.startsWith('@')) continue;
      expect(holes(to), `${lang}: ${en}`).toBe(holes(en));
      expect(to.trim(), `${lang}: ${en}`).not.toBe('');
    }
    expect(p['@or']).toMatch(/^\s.*\s$/);
    expect(p['@and']).toMatch(/^\s.*\s$/);
    expect(p['@comma']).toMatch(/(\s|、)$/); // a CJK comma takes no space
  });
});

// The finished item's "desecrated" stayed English, and "Perfect Essence of Hysteria" was said half in English: the game
// has the name without "Perfect" only (2026-12-30).
describe('the finished item and the essences of one strength', () => {
  const LANGS = ['de', 'ko', 'ru', 'pt-BR', 'zh-CN', 'fr', 'es', 'ja'] as const;
  it.each(LANGS)('%s', async (lang) => {
    const g = ((await import(`../../data/i18n/game/${lang}.json`)) as { default: GameData }).default;
    const p = ((await import(`../../data/i18n/phrases/${lang}.json`)) as { default: Record<string, string> }).default;
    const t = makeTextTranslator(g, p);
    expect(t.say('desecrated')).not.toBe('desecrated');
    expect(t.say('fractured')).not.toBe('fractured');
    expect(t.say('Perfect Essence of Hysteria')).toBe(g.names['Essence of Hysteria']);
    expect(t.say('Next: Perfect Essence of Hysteria')).toContain(g.names['Essence of Hysteria']!);
    expect(t.say('Next: Perfect Essence of Hysteria')).not.toContain('Perfect Ess');
    expect(t.say('Perfect Essence of Haste')).toBe(g.names['Perfect Essence of Haste']);
  });
});

describe('a modifier line whose number the shown wording writes out ("per 100 maximum Life")', () => {
  // Such a wording has fewer places than the English line has values, so it was thrown away and the line stayed in
  // English, though the file's other wording of it (`also`) has a place for every value.
  const LANGS = ['de', 'ko', 'ru', 'pt-BR', 'zh-CN', 'zh-TW', 'fr', 'es', 'ja'] as const;
  const load = async (lang: string): Promise<GameData> => ((await import(`../../data/i18n/game/${lang}.json`)) as { default: GameData }).default;
  const numbers = (s: string): string[] => (plain(s).match(/\d+(?:\.\d+)?|#/g) ?? []);

  it('is said in German, with the line\'s own numbers', () => {
    expect(plain(tr.mod('(6-9)% increased Spell Damage per 100 maximum Mana')!)).toBe('(6-9)% erhöhter Zauberschaden pro 100 maximalem Mana');
    // Another patch's number is the line's, never the one the wording was written with.
    expect(plain(tr.mod('5% increased Spell Damage per 50 maximum Mana')!)).toBe('5% erhöhter Zauberschaden pro 50 maximalem Mana');
  });

  it('says nothing where no wording has a place for every number', () => {
    const one = makeTextTranslator({ names: {}, mods: { 'a # b #': 'x #' }, also: { 'a # b #': ['y #'] } }, undefined);
    expect(one.mod('a 1 b 2')).toBeUndefined();
  });

  it.each(LANGS)('%s: every shipped line the file has a wording for is said, no number lost', async (lang) => {
    const game = await load(lang);
    const t = makeTextTranslator(game, undefined);
    const lines = new Set([...loadShippedPatch('data/patches/0.5.0').mods.values()].flatMap((m) => (m.text ?? '').split('\n')));
    let held = 0;
    for (const line of lines) {
      if (!/[#\d]/.test(line) || !(modShape(line) in game.mods)) continue;
      held++;
      const said = t.mod(line);
      expect(said, line).toBeDefined();
      const left = numbers(said!);
      for (const n of numbers(line)) {
        expect(left, `${line} => ${said}`).toContain(n);
        left.splice(left.indexOf(n), 1);
      }
    }
    expect(held).toBeGreaterThan(700);
  });

  it('knows a wording cut short from one that is only longer', () => {
    expect(cutShort('#% sont Convertis en Dégâts de', '#% sont Convertis en Dégâts de Froid')).toBe(true);
    expect(cutShort('# al nivel de todas las habilidades', '# al nivel de todas las habilidades de')).toBe(false);
  });

  it.each(LANGS)('%s: no wording is another one cut short', async (lang) => {
    const game = await load(lang);
    for (const [shape, said] of Object.entries(game.mods)) {
      expect((game.also?.[shape] ?? []).filter((t) => cutShort(said, t)), shape).toEqual([]);
    }
  });
});

describe('searching in the page\'s language', () => {
  afterEach(() => setCurrentText(SAME));
  const data = loadShippedPatch('data/patches/0.5.0');
  const families = listBases(data);
  const kindOf = (id: string): string => families.find((b) => b.id === id)?.name ?? id;

  it('a base by its German name, and still by its English one', () => {
    expect(searchBases(data, families, kindOf, 'rubinring')).toEqual([]);
    setCurrentText(tr);
    expect(searchBases(data, families, kindOf, 'rubinring')[0]?.name).toBe('Ruby Ring');
    expect(searchBases(data, families, kindOf, 'ruby ring')[0]?.name).toBe('Ruby Ring');
  });

  it('a modifier by its German line', () => {
    const local = tr.mod('+85 to maximum Life')!;
    expect(matchesSearch(local, 'maximalem leben')).toBe(true);
    expect(matchesSearch(local, '+85 zu')).toBe(true);
  });

  it('a library craft by its German modifier words, and still by its English ones', () => {
    const boots = pickEntry(data, recipeView(data, RECIPES.find((r) => r.id === 'speed-boots')!));
    expect(textMatches(boots, 'bewegungsgeschwindigkeit')).toBe(false);
    setCurrentText(tr);
    expect(textMatches(boots, 'bewegungsgeschwindigkeit')).toBe(true);
    expect(textMatches(boots, 'movement')).toBe(true);
  });

  it('a tip by its German words', () => {
    const word = 'annullierung';
    expect(findTips(TIPS, word)).toEqual([]);
    setCurrentText(tr);
    expect(findTips(TIPS, word).map((t) => t.title)).toContain('Orb of Annulment');
  });
});

// Sentences built from parts, read as a player of the language meets them (2026-12-30).
describe('a sentence with a move or a mod in it still reads as one', () => {
  const load = async (l: 'ja' | 'zh-CN') => makeTextTranslator((await import(`../../data/i18n/game/${l}.json`)).default as GameData, (await import(`../../data/i18n/phrases/${l}.json`)).default as Phrases);

  it('Chinese: a bone\'s why box does not say "use" twice, nor does a result that names it next', async () => {
    const zh = await load('zh-CN');
    // "为什么用 用 遗存肋骨 亵渎？"
    for (const s of ['Why Desecrate with a Preserved Rib?', 'Next, use Desecrate with a Preserved Rib, then ']) {
      expect(zh.say(s)).toContain('用 遗存肋骨 亵渎');
      expect(zh.say(s)).not.toMatch(/用\s*用/);
    }
  });

  it('Japanese: a mod whose line ends in a verb is set in 「」 before a particle, or after a colon', async () => {
    const ja = await load('ja');
    const mod = '(8–10)% increased Attack Speed';
    const line = ja.say(mod);
    expect(line).toMatch(/増加する$/);
    // "アタックスピードが(8–10)%増加するを残す"
    for (const s of [`${mod} lands`, `${mod} removed`, `${mod} landed below your tier. `, `No ${mod} on offer.`, `You lost ${mod}.`]) expect(ja.say(s), s).toContain(`「${line}」`);
    expect(ja.say(`Keep ${mod}`)).toBe(`残す: ${line}`);
  });

  const LANGS = ['de', 'fr', 'es', 'pt-BR', 'ru', 'ko', 'ja', 'zh-CN'] as const;
  const of = async (l: typeof LANGS[number]) => makeTextTranslator((await import(`../../data/i18n/game/${l}.json`)).default as GameData, (await import(`../../data/i18n/phrases/${l}.json`)).default as Phrases);

  it('two of an orb after another one, and catalysts after a move, name each orb once and in its place', async () => {
    for (const l of LANGS) {
      const tr = await of(l);
      const [regal, exalt] = [tr.say('Regal Orb'), tr.say('Exalted Orb')];
      // Japanese said "高貴なオーブ王者のオーブ、その後2個"; German "zuerst Erhabene Sphäre, mit Fleisch-Katalysator …".
      const fill = tr.say('Regal Orb, then 2 Exalted Orbs');
      expect(fill.startsWith(regal), `${l}: ${fill}`).toBe(true);
      const three = tr.say('Orb of Augmentation, then Regal Orb, then 2 Exalted Orbs');
      expect(three.indexOf(tr.say('Orb of Augmentation')), `${l}: ${three}`).toBe(0);
      expect(three.indexOf(regal), `${l}: ${three}`).toBeLessThan(three.indexOf('2'));
      const cat = tr.say('Flesh Catalyst');
      const quality = tr.say('Exalted Orb, with Flesh Catalysts first, to raise the quality to 20% (about 20)');
      expect(quality.startsWith(exalt), `${l}: ${quality}`).toBe(true);
      expect(quality.split(cat).length, `${l}: ${quality}`).toBe(2);
    }
  });

  it('Chinese says the Mark in Chinese', async () => {
    const zh = await of('zh-CN');
    expect(zh.say('Free slots: 1 prefixes, 2 suffixes, less the one the Mark sits in')).not.toMatch(/[A-Za-z]/);
  });

  it('Russian puts no name in the wrong case', async () => {
    const ru = await of('ru');
    expect(ru.say('Exalted Orb, with Omen of Sinistral Exaltation')).toBe(`${ru.say('Exalted Orb')} + ${ru.say('Omen of Sinistral Exaltation')}`);
    expect(ru.say('2 Exalted Orbs')).toBe('Сфера возвышения ×2');
  });

  it('a mod whose line is a verb is not run into the sentence', async () => {
    // "Zielt auf Fügt (1–12) bis (202–234) Blitzschaden hinzu", "Ballast: niedriger Fügt X bis X Blitzschaden hinzu".
    for (const l of ['de', 'fr', 'es', 'pt-BR', 'ru'] as const) {
      const tr = await of(l);
      const mod = 'Adds (1–12) to (202–234) Lightning Damage';
      expect(tr.say(`Aims for ${mod}`), l).toMatch(/^[^ ]+\s?: /u);
      expect(tr.say(`Aims for ${mod}`).endsWith(tr.say(mod)), l).toBe(true);
      expect(tr.say(`Junk: low ${mod} (blocks yours)`), l).toContain(`: ${tr.say(mod)} (`);
    }
  });

  // "Kein Präfix-Platz mehr frei für Fügt Angriffen … hinzu.", "Fügt … hinzu kam unter deinem Tier." (a quiver, 2026-12-30).
  it('nor into what a result says of it: no slot left, below the tier, lost, not on offer, taken off by a bone', async () => {
    const mod = 'Adds (11–13) to (18–21) Cold damage to Attacks', other = '+(120–139) to maximum Life';
    for (const l of ['de', 'fr', 'es', 'pt-BR', 'ru'] as const) {
      const tr = await of(l);
      for (const s of [`No prefix slot left for ${mod}.`, `No suffix slot left for ${mod}.`, `${mod} landed below your tier.`, `You lost ${mod}.`, `No ${mod} on offer.`]) {
        expect(tr.say(s).endsWith(`: ${tr.say(mod)}.`), `${l}: ${tr.say(s)}`).toBe(true);
      }
      expect(tr.say(`You lost ${other}. ${mod} landed below your tier.`), l).toMatch(new RegExp(`: ${tr.say(other).replace(/[+()]/g, '\\$&')}\\. .+: ${tr.say(mod).replace(/[+()]/g, '\\$&')}\\.$`));
      for (const s of [`If it took off ${mod}, pick the first one you’re offered:`, `If it took off ${mod}, keep any of them: it costs the same.`]) {
        expect(tr.say(s), l).toMatch(new RegExp(`[„«“]\\s?${tr.say(mod).replace(/[+()]/g, '\\$&')}\\s?[“»”]`));
      }
    }
  });

  it('a mod lost and one below the tier, in one line, are two sentences, each with its own mod', async () => {
    const [life, speed] = ['+(120–139) to maximum Life', '35% increased Movement Speed'];
    const ja = await of('ja');
    // "「「最大ライフ …」を失いました。移動スピードが35%増加する」が希望ティア未満で付きました。"
    expect(ja.say(`You lost ${life}. ${speed} landed below your tier. `)).toContain(`「${ja.say(life)}」を失いました。「${ja.say(speed)}」が`);
    // "Basura: Sale +X a la vida máxima (bajo)"
    expect((await of('es')).say(`Junk: low ${life} lands`)).toMatch(/^Sale basura: /);
  });
});
