// The page's language in React: a provider holding the chosen language and its catalog, the `useI18n` hook every
// component reads its words from, the header's language picker, and the one-line notice a translated page carries.
// The rules (which language, how a catalog loads, plurals) are in src/lib/i18n.ts.
import { Fragment, createContext, useCallback, useContext, useEffect, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  EN, EN_T, LANGS, LANG_PARAM, isLang, loadCatalog, makeT, saveLang, type Catalog, type Lang, type Loaded, type Translator,
} from '../lib/i18n.ts';
import { currentText, SAME, watchCurrentText } from '../lib/gameText.ts';
import { servesNewerBuild } from '../lib/engineClient.ts';

interface I18nValue extends Translator {
  readonly setLang: (l: Lang) => void;
  /** The language last asked for, which may still be loading (the page keeps its old words until it lands). */
  readonly asked: Lang;
  /** Why the asked language could not be shown (the page is in English instead). */
  readonly failed: Loaded['failed'] | undefined;
}

/** Tests: words given to a card without loading a language. */
export const I18nContext = createContext<I18nValue>({ ...EN_T, setLang: () => undefined, asked: 'en', failed: undefined });

export const useI18n = (): I18nValue => useContext(I18nContext);

/** Put `lang` in the address when the visit came with one, so a refresh keeps the new choice. */
function keepParam(lang: Lang): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(LANG_PARAM)) return;
    url.searchParams.set(LANG_PARAM, lang);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  } catch { /* an old browser keeps the old address; the saved choice still applies */ }
}

export function I18nProvider({ initial, catalog: firstCatalog, failed: firstFailed, loaders, children }: {
  initial: Lang;
  /** The first load's failure, when the visit's language could not be loaded (main.tsx). */
  failed?: Loaded['failed'];
  /** The initial language's catalog when already loaded (main.tsx loads it before the first draw). */
  catalog?: Catalog | undefined;
  /** Tests only: where the catalogs come from. */
  loaders?: Parameters<typeof loadCatalog>[1]['loaders'];
  children: ReactNode;
}) {
  const [asked, setAsked] = useState<Lang>(initial);
  const [shown, setShown] = useState<{ lang: Lang; catalog: Catalog }>(() => (
    initial === 'en' || !firstCatalog ? { lang: 'en', catalog: EN } : { lang: initial, catalog: firstCatalog }));
  const [failed, setFailed] = useState<Loaded['failed']>(firstFailed);

  useEffect(() => {
    if (asked === shown.lang) return;
    let live = true;
    void loadCatalog(asked, { ...(loaders ? { loaders } : {}), newerBuild: () => servesNewerBuild() }).then((got) => {
      if (!live) return;
      setShown({ lang: got.lang, catalog: got.catalog ?? EN });
      setFailed(got.failed);
    });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load when the asked language changes, not on every draw
  }, [asked]);

  useEffect(() => {
    try { document.documentElement.lang = shown.lang; } catch { /* no document */ }
  }, [shown.lang]);

  const setLang = useCallback((l: Lang): void => {
    if (!isLang(l)) return;
    saveLang(l);
    keepParam(l);
    setFailed(undefined);
    setAsked(l);
  }, []);

  // The game's words land after the catalog (GameTextLayer.tsx): the sentences with one inside are then said again.
  const game = useSyncExternalStore(watchCurrentText, currentText, currentText);
  const value = useMemo<I18nValue>(() => ({ ...makeT(shown.lang, shown.catalog, EN, shown.lang === 'en' || game === SAME ? undefined : game.say), setLang, asked, failed }),
    [shown, game, setLang, asked, failed]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** The header's language picker: a real select, each language named in itself, with a visible label. */
/** `compact`: the menu's small picker, the word "Language" kept for screen readers and as the hover title. */
export function LanguagePicker({ compact = false }: { compact?: boolean }) {
  const { t, asked, setLang } = useI18n();
  const id = useId();
  return (
    <span className={`s-lang${compact ? ' s-lang-compact' : ''}`} title={compact ? t('lang.label') : undefined} translate="no">
      <label htmlFor={id} className={compact ? 's-sr' : undefined}>{t('lang.label')}</label>
      {compact && <svg className="s-lang-globe" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18" /></svg>}
      <select id={id} value={asked} onChange={(e) => { if (isLang(e.target.value)) setLang(e.target.value); }}>
        {LANGS.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>)}
      </select>
    </span>
  );
}

/**
 * What a translated page says once, under its header: who translated it, where to report a mistake, and what stays in
 * English. Nothing on an English page, except when the asked language failed to load.
 */
export function TranslationNotice({ reportUrl }: { reportUrl: string }) {
  const { t, lang, failed } = useI18n();
  if (failed) {
    return (
      <p className="s-lang-note" role="status">
        {failed === 'updated' ? EN_T.t('lang.failedUpdated') : EN_T.t('lang.failed')}
      </p>
    );
  }
  if (lang === 'en') return null;
  return (
    <p className="s-lang-note" role="note">
      {t('lang.notice.ai')} <a href={reportUrl} target="_blank" rel="noreferrer">{t('lang.notice.report')}</a>
      {' · '}{t('lang.notice.names')} {t('lang.notice.paste')}
    </p>
  );
}

/**
 * Words with parts drawn as elements ("About {cost} for the whole step", with the cost in bold): `template` is the
 * already-translated string, its other placeholders filled; each `{name}` in `nodes` is replaced by that element.
 */
export function rich(template: string, nodes: Readonly<Record<string, ReactNode>>): ReactNode {
  const parts = template.split(/(\{\w+\})/g);
  return parts.map((p, i) => {
    const name = /^\{(\w+)\}$/.exec(p)?.[1];
    return <Fragment key={i}>{name !== undefined && name in nodes ? nodes[name] : p}</Fragment>;
  });
}
