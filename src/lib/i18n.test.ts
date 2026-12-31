// The page's languages (i18n.ts): which one a visit gets, how it is remembered, how a catalog is read.
import { describe, it, expect, vi } from 'vitest';
import {
  LANGS, LANG_KEY, LANG_PARAM, browserLang, chooseLang, fill, loadCatalog, makeT, normalizeLang, readSavedLang, saveLang,
  type Catalog,
} from './i18n.ts';
import { linkedPayload, SHARE_PARAM } from '../simple/share.ts';
import { parsePrice } from './startingItem.ts';

const store = (over: Partial<Storage> = {}): Storage => {
  const m = new Map<string, string>();
  const s: Storage = {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear(), key: () => null, length: 0, ...over,
  };
  return s;
};
const throwing = (): Storage => store({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });

describe('the languages offered (I18N-1, I18N-3)', () => {
  it('lists the nine languages, each named in itself, English first', () => {
    expect(LANGS.map((l) => [l.code, l.name])).toEqual([
      ['en', 'English'], ['ko', '한국어'], ['ru', 'Русский'], ['pt-BR', 'Português (Brasil)'], ['de', 'Deutsch'], ['zh-CN', '简体中文'],
      ['fr', 'Français'], ['es', 'Español'], ['ja', '日本語'],
    ]);
  });
});

describe('normalizeLang: a tag to a supported language', () => {
  it('matches a code whatever its case, and a region or script of a supported language', () => {
    expect(normalizeLang('ko')).toBe('ko');
    expect(normalizeLang('KO-kr')).toBe('ko');
    expect(normalizeLang('ru-RU')).toBe('ru');
    expect(normalizeLang('de-AT')).toBe('de');
    expect(normalizeLang('en-GB')).toBe('en');
    expect(normalizeLang('pt-PT')).toBe('pt-BR');
    expect(normalizeLang('pt')).toBe('pt-BR');
    expect(normalizeLang('zh')).toBe('zh-CN');
    expect(normalizeLang('zh-Hans')).toBe('zh-CN');
    expect(normalizeLang('zh-Hans-SG')).toBe('zh-CN');
    expect(normalizeLang('zh_CN')).toBe('zh-CN');
    expect(normalizeLang('fr-CA')).toBe('fr');
    expect(normalizeLang('es-MX')).toBe('es');
    expect(normalizeLang('ja-JP')).toBe('ja');
  });
  it('reads traditional Chinese as no match: the catalog is simplified Chinese', () => {
    for (const t of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-TW']) expect(normalizeLang(t)).toBeUndefined();
  });
  it('ignores anything unsupported or malformed, and never throws', () => {
    for (const t of ['it', 'th', 'xx', '', ' ', 'ko;drop', '<script>', 'en-', '-ko', 'k', 'a'.repeat(200), null, undefined, 42 as unknown as string]) {
      expect(() => normalizeLang(t)).not.toThrow();
      expect(normalizeLang(t)).toBeUndefined();
    }
  });
});

describe('browserLang (I18N-4)', () => {
  it('takes the first supported entry of navigator.languages', () => {
    expect(browserLang(['it-IT', 'de-DE', 'ko'])).toBe('de');
    expect(browserLang(['fr-FR', 'de-DE'])).toBe('fr');
    expect(browserLang(['pt-PT', 'en'])).toBe('pt-BR');
    expect(browserLang(['zh-TW', 'en-US'])).toBe('en');
  });
  it('falls back to English when nothing matches', () => {
    expect(browserLang(['zh-TW'])).toBe('en');
    expect(browserLang(['it', 'th'])).toBe('en');
    expect(browserLang([])).toBe('en');
    expect(browserLang(undefined)).toBe('en');
  });
});

describe('chooseLang: ?lang= over the saved choice over the browser over English (I18N-4, I18N-5, I18N-6)', () => {
  it('?lang= wins over a saved choice and the browser', () => {
    expect(chooseLang({ search: '?lang=ru', saved: 'de', browser: ['ko'] })).toBe('ru');
    expect(chooseLang({ search: '?c=abc&lang=zh-CN', saved: 'de', browser: ['ko'] })).toBe('zh-CN');
  });
  it('the saved choice wins over the browser', () => {
    expect(chooseLang({ search: '', saved: 'de', browser: ['ko'] })).toBe('de');
  });
  it('the browser decides when nothing is saved', () => {
    expect(chooseLang({ search: '', saved: null, browser: ['ko-KR', 'en'] })).toBe('ko');
  });
  it('an unsupported or malformed ?lang= is ignored and never throws', () => {
    for (const search of ['?lang=xx', '?lang=', '?lang=%E0%A4%A', '?lang=zh-TW', '?lang=ko&lang=ru', '%%%', '?lang=<b>']) {
      expect(() => chooseLang({ search, saved: 'de', browser: ['ko'] })).not.toThrow();
    }
    expect(chooseLang({ search: '?lang=xx', saved: 'de', browser: ['ko'] })).toBe('de');
    expect(chooseLang({ search: '?lang=%E0%A4%A', saved: null, browser: ['ko'] })).toBe('ko');
  });
  it('a saved value that is not a language is ignored', () => {
    expect(chooseLang({ search: '', saved: 'klingon', browser: ['ru'] })).toBe('ru');
  });
  it('is English with nothing to go on', () => {
    expect(chooseLang({ search: '', saved: null, browser: [] })).toBe('en');
  });
});

describe('the saved choice (I18N-6)', () => {
  it('is written and read back under its own key', () => {
    const s = store();
    saveLang('ko', s);
    expect(s.getItem(LANG_KEY)).toBe('ko');
    expect(readSavedLang(s)).toBe('ko');
  });
  it('a blocked storage reads as nothing saved, writes nothing, and never throws', () => {
    const s = throwing();
    expect(() => saveLang('ko', s)).not.toThrow();
    expect(readSavedLang(s)).toBeNull();
    // So the page still opens in the browser's language.
    expect(chooseLang({ search: '', saved: readSavedLang(s), browser: ['de-DE'] })).toBe('de');
  });
  it('a missing storage (a sandboxed frame) reads as nothing saved', () => {
    expect(readSavedLang(undefined)).toBeNull();
    expect(() => saveLang('de', undefined)).not.toThrow();
  });
});

describe('a share link keeps its craft with or without ?lang= (I18N-13)', () => {
  it('reads the same craft payload either way, and the language beside it', () => {
    const plain = `?${SHARE_PARAM}=AbC_123`;
    const withLang = `?${SHARE_PARAM}=AbC_123&${LANG_PARAM}=ko`;
    const langFirst = `?${LANG_PARAM}=ko&${SHARE_PARAM}=AbC_123`;
    expect(linkedPayload(withLang)).toBe(linkedPayload(plain));
    expect(linkedPayload(langFirst)).toBe(linkedPayload(plain));
    expect(chooseLang({ search: withLang, saved: null, browser: [] })).toBe('ko');
    expect(chooseLang({ search: plain, saved: null, browser: [] })).toBe('en');
  });
});

describe('fill and makeT', () => {
  const en: Catalog = { hi: 'Hello {name}', 'mods.one': '{count} mod', 'mods.other': '{count} mods', only: 'Only in English' };
  const ru: Catalog = { hi: 'Привет, {name}', 'mods.one': '{count} мод', 'mods.few': '{count} мода', 'mods.many': '{count} модов', 'mods.other': '{count} мода' };

  it('fills placeholders, and leaves an unknown one as it is', () => {
    expect(fill('A {x} and {y}', { x: 1 })).toBe('A 1 and {y}');
  });
  it('a missing key falls back to English, then to the key itself', () => {
    const t = makeT('ru', ru, en);
    expect(t.t('hi', { name: 'Ann' })).toBe('Привет, Ann');
    expect(t.t('only')).toBe('Only in English');
    expect(t.t('nowhere')).toBe('nowhere');
  });
  it('a plural picks the language\'s form for the count (Intl.PluralRules)', () => {
    const r = makeT('ru', ru, en);
    expect(r.tp('mods', 1)).toBe('1 мод');
    expect(r.tp('mods', 3)).toBe('3 мода');
    expect(r.tp('mods', 5)).toBe('5 модов');
    const e = makeT('en', en, en);
    expect(e.tp('mods', 1)).toBe('1 mod');
    expect(e.tp('mods', 2)).toBe('2 mods');
  });
  it('formats a plain whole number with the language\'s grouping', () => {
    expect(makeT('en', en, en).num(12345)).toBe('12,345');
    expect(makeT('de', {}, en).num(12345)).toBe('12.345');
  });
});

describe('loadCatalog: a non-English catalog loads lazily, and a failure falls back to English', () => {
  it('loads the asked catalog', async () => {
    const got = await loadCatalog('ko', { loaders: { ko: () => Promise.resolve({ default: { a: '가' } }) }, newerBuild: () => Promise.resolve(false) });
    expect(got).toEqual({ lang: 'ko', catalog: { a: '가' } });
  });
  it('English needs no load', async () => {
    const loaders = { ko: vi.fn() };
    expect((await loadCatalog('en', { loaders, newerBuild: () => Promise.resolve(false) })).lang).toBe('en');
    expect(loaders.ko).not.toHaveBeenCalled();
  });
  it('a failed chunk is checked against the live site: a newer build says so, anything else is plain English', async () => {
    const fail = { ko: () => Promise.reject(new Error('Failed to fetch dynamically imported module')) };
    expect(await loadCatalog('ko', { loaders: fail, newerBuild: () => Promise.resolve(true) })).toEqual({ lang: 'en', failed: 'updated' });
    expect(await loadCatalog('ko', { loaders: fail, newerBuild: () => Promise.resolve(false) })).toEqual({ lang: 'en', failed: 'error' });
  });
});

describe('price boxes read a decimal comma and a decimal point in every language (I18N-12)', () => {
  for (const { code } of LANGS) {
    it(`${code}: "0,5", "0.5" and the language's own way of writing them all read as one half`, () => {
      const own = new Intl.NumberFormat(code).format(0.5);
      for (const typed of ['0,5', '0.5', own, '12,25', '12.25']) expect(parsePrice(typed), `${code} ${typed}`).toBe(typed.startsWith('12') ? 12.25 : 0.5);
    });
  }
  it('a plain number on the page is grouped the language\'s way, and percentages written its way', () => {
    expect(makeT('ru', {}, {}).num(1234)).toBe('1\u00a0234');
    expect(makeT('de', {}, {}).pct(0.071)).toBe('7,1\u00a0%');
    expect(makeT('en', {}, {}).pct(0.071)).toBe('7.1%');
    expect(makeT('en', {}, {}).pct(0.0025)).toBe('0.25%');
  });
});
