// The simple page's languages. English (data/i18n/en.json) is the source; each other language is a catalog of the
// same keys (data/i18n/<code>.json), loaded only when it is asked for. Only the page's own words are translated:
// mod text, item, base and currency names are the game's own wording in each language (src/lib/gameText.ts).
//
// A visit's language: `?lang=` in the address, else the one this device chose before, else the first of the
// browser's languages the page has, else English. A plural is a group of keys `<key>.<form>`, one per form the
// language's own plural rules use (Intl.PluralRules); i18nCatalogs.test.ts holds every catalog to that.
import en from '../../data/i18n/en.json';
import { PREFS_PREFIX } from './currencyPrefs.ts';

export const LANGS = [
  { code: 'en', name: 'English' },
  { code: 'ko', name: '한국어' },
  { code: 'ru', name: 'Русский' },
  { code: 'pt-BR', name: 'Português (Brasil)' },
  { code: 'de', name: 'Deutsch' },
  { code: 'zh-CN', name: '简体中文' },
  { code: 'fr', name: 'Français' },
  { code: 'es', name: 'Español' },
  { code: 'ja', name: '日本語' },
] as const;
export type Lang = (typeof LANGS)[number]['code'];
export type Catalog = Readonly<Record<string, string>>;
export type Params = Readonly<Record<string, string | number>>;
/** Words to show, kept as a key so they are said in whatever language the page is in when drawn. */
export interface Msg { readonly k: string; readonly p?: Params; /** A plural's count: `k` is then said with `tp`. */ readonly n?: number }

export const EN: Catalog = en;
export const LANG_PARAM = 'lang';
export const LANG_KEY = `${PREFS_PREFIX}simple.lang`;
export const PLURAL_FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;

const CODES: readonly string[] = LANGS.map((l) => l.code);
export const isLang = (x: unknown): x is Lang => typeof x === 'string' && CODES.includes(x);

/**
 * A language tag (`ko-KR`, `pt-PT`, `zh-Hans`) to the page's language for it, or undefined. Portuguese of any region
 * reads as Brazilian Portuguese; Chinese only when it is simplified (a traditional script or a region that writes
 * it, Taiwan, Hong Kong or Macau, is no match: the catalog is in simplified characters).
 */
export function normalizeLang(tag: string | null | undefined): Lang | undefined {
  if (typeof tag !== 'string' || tag.length > 35) return undefined;
  const parts = tag.trim().replace(/_/g, '-').toLowerCase().split('-');
  if (!parts.every((p) => /^[a-z0-9]{1,8}$/.test(p))) return undefined;
  const [primary, ...rest] = parts;
  switch (primary) {
    case 'en': case 'ko': case 'ru': case 'de': case 'fr': case 'es': case 'ja': return primary;
    case 'pt': return 'pt-BR';
    case 'zh': return rest.some((p) => ['hant', 'tw', 'hk', 'mo'].includes(p)) ? undefined : 'zh-CN';
    default: return undefined;
  }
}

/** The first of the browser's languages the page has, else English. */
export function browserLang(list: readonly string[] | undefined): Lang {
  for (const tag of list ?? []) {
    const l = normalizeLang(tag);
    if (l) return l;
  }
  return 'en';
}

/** `?lang=` (a supported one), else the saved choice, else the browser's, else English. Never throws. */
export function chooseLang({ search, saved, browser }: { search: string; saved: string | null; browser: readonly string[] | undefined }): Lang {
  const asked = ((): string | null => { try { return new URLSearchParams(search).get(LANG_PARAM); } catch { return null; } })();
  return normalizeLang(asked) ?? (isLang(saved) ? saved : undefined) ?? browserLang(browser);
}

const storage = (): Storage | undefined => { try { return window.localStorage; } catch { return undefined; } };

/** The language this device chose before; null when none, or when storage is blocked. */
export function readSavedLang(s: Storage | undefined = storage()): string | null {
  try { return s?.getItem(LANG_KEY) ?? null; } catch { return null; }
}

/** Remember the choice on this device; a blocked storage keeps it for this visit only. */
export function saveLang(lang: Lang, s: Storage | undefined = storage()): void {
  try { s?.setItem(LANG_KEY, lang); } catch { /* storage blocked: the choice lasts this visit */ }
}

/** The visit's language, read from this page's address, this device and this browser. */
export function initialLang(): Lang {
  const browser = ((): readonly string[] => { try { return navigator.languages?.length ? navigator.languages : [navigator.language]; } catch { return []; } })();
  const search = ((): string => { try { return window.location.search; } catch { return ''; } })();
  return chooseLang({ search, saved: readSavedLang(), browser });
}

/** "Hello {name}" with `name` filled in; a placeholder with no value is left as it is. */
export function fill(s: string, p?: Params): string {
  return p ? s.replace(/\{(\w+)\}/g, (all, k: string) => (k in p ? String(p[k]) : all)) : s;
}

/** Parts of a sentence that are the player's own words, or a person's name: never said again in the page's language. */
const NOT_GAME: ReadonlySet<string> = new Set(['search', 'who']);
/**
 * A sentence's parts as the language says them: a modifier, a base or an orb reaches the page's own words in English. The
 * layer that says the page (GameTextLayer.tsx) can't do it afterwards: it met "Preis mit +(60–79) to maximum Life", which
 * no phrase starts in English, and left the modifier as it was, in what a screen reader reads out most of all (2026-12-29).
 */
const saidParts = (p: Params | undefined, game: ((s: string) => string) | undefined): Params | undefined => (
  p && game ? Object.fromEntries(Object.entries(p).map(([k, v]) => [k, typeof v === 'string' && !NOT_GAME.has(k) && /\p{L}{2}/u.test(v) ? game(v) : v])) : p);

export interface Translator {
  readonly lang: Lang;
  /** The words for `key`: this language's, else English's, else the key itself. */
  readonly t: (key: string, p?: Params) => string;
  /** The plural of `key` for `count` (available as {count}). */
  readonly tp: (key: string, count: number, p?: Params) => string;
  /** A whole number with the language's digit grouping. */
  readonly num: (n: number) => string;
  /** A share as a percentage, two significant figures ("7.1%", "0.25%"), written the language's way. */
  readonly pct: (p: number) => string;
  /** A `Msg` (or plain words, kept as they are) in this language. */
  readonly say: (m: Msg | string) => string;
  /** The game's own words (a modifier's line, an orb, a base), written in English, in this language. */
  readonly game: (s: string) => string;
}

/** `game`: the game's words in the language (gameText.ts `say`), once they are loaded. */
export function makeT(lang: Lang, catalog: Catalog, source: Catalog = EN, game?: (s: string) => string): Translator {
  const rules = new Intl.PluralRules(lang);
  const nf = new Intl.NumberFormat(lang, { maximumFractionDigits: 0 });
  const pf = new Intl.NumberFormat(lang, { style: 'percent', maximumSignificantDigits: 2 });
  const t = (key: string, p?: Params): string => fill(catalog[key] ?? source[key] ?? key, saidParts(p, game));
  const tp = (key: string, count: number, p?: Params): string => {
    const form = rules.select(count);
    const all = { count, ...saidParts(p, game) };
    const mine = catalog[`${key}.${form}`] ?? catalog[`${key}.other`];
    if (mine !== undefined) return fill(mine, all);
    const enForm = new Intl.PluralRules('en').select(count);
    return fill(source[`${key}.${enForm}`] ?? source[`${key}.other`] ?? key, all);
  };
  return { lang, t, tp, game: game ?? ((s) => s), num: (n) => nf.format(n), pct: (p) => pf.format(p), say: (m) => (typeof m === 'string' ? m : m.n !== undefined ? tp(m.k, m.n, m.p) : t(m.k, m.p)) };
}

/** English, for code that runs before (or without) a page: tests, and the defaults of the words helpers. */
export const EN_T: Translator = makeT('en', EN);

type Loader = () => Promise<{ default: Catalog }>;
/** One chunk per language, fetched only when that language is asked for. */
export const LOADERS: Partial<Record<Lang, Loader>> = {
  ko: () => import('../../data/i18n/ko.json'),
  ru: () => import('../../data/i18n/ru.json'),
  'pt-BR': () => import('../../data/i18n/pt-BR.json'),
  de: () => import('../../data/i18n/de.json'),
  'zh-CN': () => import('../../data/i18n/zh-CN.json'),
  fr: () => import('../../data/i18n/fr.json'),
  es: () => import('../../data/i18n/es.json'),
  ja: () => import('../../data/i18n/ja.json'),
};

export type Loaded = { readonly lang: Lang; readonly catalog?: Catalog; readonly failed?: 'updated' | 'error' };

/**
 * A language's catalog. A failed load falls back to English, and asks the live site whether it serves a newer build
 * than this tab (the site redeploys daily, renaming every chunk: `servesNewerBuild`, engineClient.ts), so the page
 * can say to reload rather than leave the player wondering why their language did not come.
 */
export async function loadCatalog(lang: Lang, { loaders = LOADERS, newerBuild }: {
  loaders?: Partial<Record<string, Loader>>; newerBuild: () => Promise<boolean>;
}): Promise<Loaded> {
  const load = lang === 'en' ? undefined : loaders[lang];
  if (!load) return { lang: 'en' };
  try {
    return { lang, catalog: (await load()).default };
  } catch {
    const updated = await newerBuild().catch(() => false);
    return { lang: 'en', failed: updated ? 'updated' : 'error' };
  }
}
