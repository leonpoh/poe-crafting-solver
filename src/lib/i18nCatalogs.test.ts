// Every catalog in data/i18n/ against English, the source (I18N-1, I18N-2): the same keys, no extras, the same
// {placeholders}, nothing empty. A plural is a group of keys `<key>.<form>`: each language has exactly the forms
// its own plural rules use (Intl.PluralRules), so Russian has one/few/many/other where Korean has only other.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { LANGS, PLURAL_FORMS, type Catalog } from './i18n.ts';

const dir = 'data/i18n';
const read = (code: string): Catalog => JSON.parse(readFileSync(`${dir}/${code}.json`, 'utf8')) as Catalog;
const en = read('en');
const holes = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
const formOf = (k: string): string | undefined => {
  const last = k.slice(k.lastIndexOf('.') + 1);
  return (PLURAL_FORMS as readonly string[]).includes(last) ? last : undefined;
};
const stem = (k: string): string => (formOf(k) ? k.slice(0, k.lastIndexOf('.')) : k);
/** The catalog's plain keys, and its plurals as stem → the forms it gives. */
function shape(c: Catalog): { plain: Set<string>; plurals: Map<string, Set<string>> } {
  const plain = new Set<string>();
  const plurals = new Map<string, Set<string>>();
  for (const k of Object.keys(c)) {
    const f = formOf(k);
    if (f) plurals.set(stem(k), (plurals.get(stem(k)) ?? new Set()).add(f));
    else plain.add(k);
  }
  return { plain, plurals };
}
const ref = shape(en);

describe('the catalogs', () => {
  it('one file per language, and no file for a language the page does not offer', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
    expect(files).toEqual(LANGS.map((l) => l.code).sort());
  });

  it('English has a good number of strings, and every English plural has its one and other forms', () => {
    expect(Object.keys(en).length).toBeGreaterThan(150);
    for (const [k, forms] of ref.plurals) expect([...forms].sort(), k).toEqual(['one', 'other']);
  });

  for (const { code } of LANGS) {
    describe(code, () => {
      const c = read(code);
      const mine = shape(c);

      it('has every plain key English has, and none it lacks', () => {
        expect([...ref.plain].filter((k) => !mine.plain.has(k)), 'missing').toEqual([]);
        expect([...mine.plain].filter((k) => !ref.plain.has(k)), 'extra').toEqual([]);
      });

      it('has every plural English has, in exactly the forms its own plural rules use', () => {
        const need = [...new Intl.PluralRules(code).resolvedOptions().pluralCategories].sort();
        expect([...mine.plurals.keys()].sort()).toEqual([...ref.plurals.keys()].sort());
        for (const [k, forms] of mine.plurals) expect([...forms].sort(), k).toEqual(need);
      });

      it('keeps the {placeholders} of every string as English has them', () => {
        for (const [k, v] of Object.entries(c)) {
          // Every plural form has the placeholders of English's "other" form, English's own "one" included.
          // A plural form may leave out {count} ("this mod" for one), never any other placeholder.
          const source = formOf(k) ? en[`${stem(k)}.other`]! : en[k]!;
          const drop = (h: string[]): string[] => (formOf(k) ? h.filter((x) => x !== 'count') : h);
          expect(drop(holes(v)), `${code} ${k}`).toEqual(drop(holes(source)));
        }
      });

      it('has no empty string', () => {
        for (const [k, v] of Object.entries(c)) expect(typeof v === 'string' && v.trim() !== '', `${code} ${k}`).toBe(true);
      });
    });
  }

  // A base's name is masculine or feminine, and the sentence can't know which: the cards said "Dein fertiger Unheilvolle Robe"
  // and "nimm einen neuen weißen Unheilvolle Robe" (2026-12-30). The gendered words go to "item" or "base", its name in brackets.
  it('no language puts a word with a gender on the base’s name', () => {
    const before = /(?:^|[^\p{L}])(?:ein\w*|dein\w*|neue\w*|weiße\w*|fertige\w*|jede\w*|un|une|nouveau|nouvelle|nuevo|nueva|um|uma|novo|nova|seu|sua|ваш|белый|новый|готовый) \{base\}/iu;
    const after = /\{base\} (?:blanc|blanche|terminé|blanco|blanca|terminado|nueva|mágico|raro|rare|magique|branco|branca|finalizado|nova)(?![\p{L}])/iu;
    const wrong = ['de', 'fr', 'es', 'pt-BR', 'ru'].flatMap((l) => [read(l), JSON.parse(readFileSync(`${dir}/phrases/${l}.json`, 'utf8')) as Catalog]
      .flatMap((c) => Object.values(c).filter((v) => before.test(v) || after.test(v)).map((v) => `${l}: ${v}`)));
    expect(wrong).toEqual([]);
  });
});

// One word for one game term, the one the game's own item text uses (`item` in data/i18n/game/<lang>.json). The catalog said
// Korean 모독 for desecrated where the cards beside it said 훼손, and Russian "осквернённый", which is the game's word for
// Corrupted (2026-12-30).
describe('a game term is said with the game\'s own word, in the catalog and on the cards', () => {
  /** English word → the part of the game's word that never changes with its ending. */
  const TERMS: Record<string, Partial<Record<'fractured' | 'desecrated' | 'rare' | 'crafted' | 'quality' | 'magic', RegExp>>> = {
    de: { fractured: /brüchig/i, desecrated: /entweih/i, crafted: /angefertigt/i },
    ru: { fractured: /раскол/i, desecrated: /очерн/i, crafted: /ремесленн/i, magic: /волшебн/i },
    ko: { fractured: /분열/, desecrated: /훼손/, rare: /희귀/, quality: /퀄리티/ },
    ja: { fractured: /フラクチャー/, desecrated: /冒涜/, rare: /レア/ },
    'zh-CN': { fractured: /破裂/, desecrated: /亵渎/ },
    fr: { fractured: /fissur/i, desecrated: /profan/i },
    es: { fractured: /fractura/i, desecrated: /profan/i, crafted: /de fabricación/i },
    'pt-BR': { fractured: /romp/i, desecrated: /profan/i },
  };
  const WORDS = { fractured: /\bfractured\b/i, desecrated: /\bdesecrated\b/i, rare: /\bRare\b/, crafted: /\(crafted\b/, quality: /\braise the quality\b|^Quality\b/, magic: /\bMagic item\b/ };
  // Said another way on purpose: a base's name alone, words to search the tips by, a pool, "not fractured first" (the act).
  const APART = new Set(['Rare {base}', 'tips.hint', '{a} isn\'t in this base\'s desecrated pool', 'fb.way.whole']);
  it.each(Object.keys(TERMS))('%s', (code) => {
    const game = (JSON.parse(readFileSync(`${dir}/game/${code}.json`, 'utf8')) as { item: Record<string, string> }).item;
    const phrases = JSON.parse(readFileSync(`${dir}/phrases/${code}.json`, 'utf8')) as Record<string, string>;
    const said = [...Object.entries(phrases).map(([k, v]) => [k, k, v] as const), ...Object.entries(read(code)).map(([k, v]) => [k, en[k] ?? '', v] as const)];
    for (const [term, re] of Object.entries(TERMS[code]!) as [keyof typeof WORDS, RegExp][]) {
      expect(game[term], term).toMatch(re);
      const off = said.filter(([k, from, to]) => !APART.has(k) && to !== from && WORDS[term].test(from) && !re.test(to)).map(([k, , to]) => `${k}: ${to}`);
      expect(off, term).toEqual([]);
    }
  });
  it('desecrated is never said with the word for Corrupted', () => {
    const ru = read('ru');
    expect(Object.keys(ru).filter((k) => /скверн/i.test(ru[k]!) && !/corrupt/i.test(en[k] ?? ''))).toEqual([]);
  });
});

// A mod's tier had two words on one page: the form said "Tier 1" and the step card beside it "Stufe 1", the word for the item
// level (pt-BR "nível", es "nivel", ru "уровень", 2026-12-30). One word per language, the one the tier picker uses.
describe('a mod\'s tier is said with one word, never the word for a level', () => {
  const TIER: Record<string, RegExp> = { de: /\btiers?\b/i, fr: /palier/i, es: /grado/i, 'pt-BR': /\btiers?\b/i, ru: /тир/i, ko: /티어/, ja: /ティア/, 'zh-CN': /阶|T\d|T\{/ };
  it.each(Object.keys(TIER))('%s', (code) => {
    const phrases = JSON.parse(readFileSync(`${dir}/phrases/${code}.json`, 'utf8')) as Record<string, string>;
    const said = [...Object.entries(phrases).map(([k, v]) => [k, k, v] as const), ...Object.entries(read(code)).map(([k, v]) => [k, en[k] ?? '', v] as const)];
    // A waystone's tier is another thing (`way.`), and one tip quotes the game's own line.
    const off = said.filter(([k, from, to]) => /\btiers?\b/i.test(from) && !k.startsWith('way.') && !from.includes('"of a higher tier"') && !TIER[code]!.test(to)).map(([k, , to]) => `${k}: ${to}`);
    expect(off).toEqual([]);
  });
});

// "Die Suche verlangt Fügt Angriffen (11–13) bis (18–21) Kälteschaden hinzu und Gegenstandsstufe 82": a mod's own line can start with
// a verb in these languages, so what a search asks for comes after a colon (2026-12-30).
it.each(['de', 'fr', 'es', 'pt-BR', 'ru'])('%s: the mods a search asks for are not run into its sentence', (code) => {
  expect(read(code)['buy.asks']).toMatch(/: \{mods\}\. /);
});
