// The site's one menu: the brand, then the pages (Plan a craft, the craft library, My crafts = the crafts this
// browser saved, Atlas crafting (waystones and tablets), the Tools page), "How it works", the Discord link and the language. On a phone six of them
// move to a bar fixed to the bottom of the screen, where a thumb reaches them, with short names. Each page lives in the address's hash (libraryView.ts,
// waystoneView.ts, extensionView.ts), so the browser's Back and Forward move between them as before. Profit crafts opens the
// Discord's #profit-crafts channel in a new tab (the maintainer's call, 2026-12-29).
// The mod weights pages (/mods/, src/modChances/) are plain pages of their own that draw this same menu (`away`).
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { LIBRARY_HASH, PROFIT_HASH, SAVED_HASH, leaveLibrary, openLibrary } from './libraryView.ts';
import { WAYSTONES_HASH, leaveWaystones, openWaystones } from './waystoneView.ts';
import { TOOLS_HASH, leaveExtension, openExtension } from './extensionView.ts';
import { TIPS_HASH, leaveTips, openTips } from './tipsView.ts';
import { LanguagePicker, useI18n } from './I18n.tsx';
import { SITE_NAME } from './Pitch.tsx';
import { DISCORD_ICON } from './DiscordBanner.tsx';
import { PROFIT_CRAFTS_URL } from './community.ts';

const WEIGHTS_ICON = <path d="M5 20v-9M12 20V4M19 20v-6" />;

export type SitePage = 'planner' | 'library' | 'profit' | 'saved' | 'waystones' | 'tools' | 'tips';

/** Line icons, drawn in the text's colour. */
const ICONS: Record<SitePage, ReactNode> = {
  planner: <path d="M14 4l6 6-10 10H4v-6z" />,
  library: <path d="M4 4h6v16H4zM14 4h6v16h-6z" />,
  profit: <path d="M4 18l5-5 4 4 7-8M15 9h5v5" />,
  saved: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />,
  waystones: <path d="M12 3l8 9-8 9-8-9z" />,
  tools: <path d="M14.5 5.5a4 4 0 0 0 5 5L11 19l-3 1 1-3z" />,
  tips: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z" />,
};

/** Each page's mark in the history entry its open*() pushes, and its hash. */
const ENTRY: Record<Exclude<SitePage, 'planner'>, { key: string; hash: string }> = {
  library: { key: 'library', hash: LIBRARY_HASH },
  profit: { key: 'library', hash: PROFIT_HASH },
  saved: { key: 'library', hash: SAVED_HASH },
  waystones: { key: 'waystones', hash: WAYSTONES_HASH },
  tools: { key: 'extension', hash: TOOLS_HASH },
  tips: { key: 'tips', hash: TIPS_HASH },
};

/** From one page to another, neither the planner: the current history entry becomes the new page, so the planner stays
 *  one Back away. Leaving and opening instead races: leaving steps back in history, which lands after the open. */
function swap(from: Exclude<SitePage, 'planner'>, to: Exclude<SitePage, 'planner'>): void {
  const state = window.history.state as Record<string, unknown> | null;
  const pushed = state?.[ENTRY[from].key] === true;
  const url = `${window.location.pathname}${window.location.search}#${ENTRY[to].hash}`;
  try { window.history.replaceState(pushed ? { [ENTRY[to].key]: true } : null, '', url); } catch { window.location.hash = ENTRY[to].hash; }
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** How far the wide menu's names are shortened to stay on one row, from "as they are" (0): the icons go, then the short
 *  names (`data-short`), then smaller type. Measured, since each language's names are their own length: Russian's need
 *  ~1,190px and English's ~825, and a width set by hand let six languages wrap to a third row (2026-12-29). */
const FITS = [0, 1, 2, 3] as const;
export function fitMenu(links: HTMLElement): void {
  const names = links.querySelectorAll<HTMLElement>('.nav-link');
  const first = names[0], last = names[names.length - 1];
  if (!first || !last) return;
  for (const n of FITS) {
    links.dataset['fit'] = String(n);
    if (last.offsetTop === first.offsetTop) return;
  }
}

export function SiteNav({ page, onTour, away = false }: {
  page: SitePage | 'weights';
  onTour?: (() => void) | undefined;
  /** Drawn on a page of its own (the mod weights pages): every link leads back to the home page, and there is no language. */
  away?: boolean;
}) {
  const T = useI18n();
  const { t } = T;
  const bar = useRef<HTMLElement>(null);
  const wide = useRef<HTMLElement>(null);
  // Before the page is drawn, so a longer language never shows its extra row first.
  useLayoutEffect(() => { if (wide.current && !away) fitMenu(wide.current); }, [T, away]);
  // What sticks under the menu (the number strip, the recipe's item) starts at its real height: in a language with long
  // names, or a narrow window, the pages wrap to one more line.
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const seen = new ResizeObserver(() => {
      if (wide.current && !away) fitMenu(wide.current);
      // On a phone the bar scrolls away with the page: nothing sticks under it.
      const high = getComputedStyle(el).position === 'sticky' ? Math.round(el.getBoundingClientRect().height) : 0;
      document.documentElement.style.setProperty('--nav-h', `${high}px`);
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [away]);
  const home = (hash: string): string => (away ? (hash === '#' ? '/' : `/${hash}`) : hash);
  /** Away from whatever page shows, then to `to`. Leaving the open page first keeps Back from stacking pages. */
  const go = (to: SitePage): void => {
    if (to === page || page === 'weights') return;
    if (page !== 'planner' && to !== 'planner') { swap(page, to); window.scrollTo({ top: 0 }); return; }
    if (page === 'library' || page === 'saved' || page === 'profit') leaveLibrary(to === 'planner' ? 'back' : 'push');
    else if (page === 'waystones') leaveWaystones();
    else if (page === 'tools') leaveExtension();
    else if (page === 'tips') leaveTips();
    if (to === 'library' || to === 'saved' || to === 'profit') openLibrary(to === 'profit' ? 'profit' : to === 'saved');
    else if (to === 'waystones') openWaystones();
    else if (to === 'tools') openExtension();
    else if (to === 'tips') openTips();
    window.scrollTo({ top: 0 });
  };
  // `short`: the phone bar's name, where six must fit across: the Profit crafts and tips pages are in the wide menu
  // only (`wide`), and reached on a phone from the page's footer.
  const items: { k: SitePage; label: string; short: string; href: string; wide?: boolean }[] = [
    { k: 'planner', label: t('nav.plan'), short: t('nav.planShort'), href: '#' },
    { k: 'library', label: t('head.library'), short: t('nav.libraryShort'), href: `#${LIBRARY_HASH}` },
    { k: 'profit', label: t('nav.profit'), short: t('nav.profit'), href: `#${PROFIT_HASH}`, wide: true },
    { k: 'saved', label: t('nav.saved'), short: t('nav.saved'), href: `#${SAVED_HASH}` },
    { k: 'waystones', label: t('way.tab'), short: t('atlas.short'), href: `#${WAYSTONES_HASH}` },
    { k: 'tools', label: t('nav.tools'), short: t('nav.tools'), href: `#${TOOLS_HASH}` },
    { k: 'tips', label: t('head.tips'), short: t('head.tips'), href: `#${TIPS_HASH}`, wide: true },
  ];
  // The mod weights are pages of their own (/mods/), as the simulator is: a plain link, on a phone too.
  const weights = (cls: string, phone: boolean) => (
    <a key="weights" className={cls} href="/mods/" aria-current={page === 'weights' ? 'page' : undefined}
      {...(phone ? { 'aria-label': `${t('nav.weightsShort')}: ${t('nav.weights')}` } : {})}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">{WEIGHTS_ICON}</svg>
      <span {...(phone || away ? {} : { 'data-short': t('nav.weightsShort') })}>{t(phone ? 'nav.weightsShort' : 'nav.weights')}</span>
    </a>
  );
  const links = (cls: string, phone: boolean) => items.filter((x) => !(phone && x.wide)).flatMap((x) => x.k === 'profit' ? [
    <a key={x.k} className={cls} href={PROFIT_CRAFTS_URL} target="_blank" rel="noopener noreferrer">
      <svg className="nav-discord" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{DISCORD_ICON}</svg>
      <span>{x.label} ↗</span>
    </a>,
  ] : [
    <a key={x.k} className={cls} href={home(x.href)} aria-current={x.k === page ? 'page' : undefined}
      {...(phone && x.short !== x.label ? { 'aria-label': `${x.short}: ${x.label}` } : {})}
      onClick={(e) => { e.preventDefault(); go(x.k); }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">{ICONS[x.k]}</svg>
      <span {...(phone || away || x.short === x.label ? {} : { 'data-short': x.short })}>{phone ? x.short : x.label}</span>
    </a>,
    ...(x.k === 'library' ? [weights(cls, phone)] : []),
  ]);
  return (
    <>
      <header className="nav-bar" role="banner" ref={bar}>
        <div className="nav-inner">
          <a className="nav-brand" href={home('#')} onClick={(e) => { e.preventDefault(); go('planner'); }}>
            <img src="/icon.svg" alt="" width={34} height={34} />
            <span>{SITE_NAME}</span>
          </a>
          <nav className="nav-links" ref={wide} aria-label={t('nav.label')}>
            {links('nav-link', false)}
            {/* The crafting simulator is a page of its own (/simulator/, src/simulator/), not a view of this one: a plain
                link, in the wide menu only (the phone bar holds six; the footer links it there). */}
            <a className="nav-link" href="/simulator/">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8" /><path d="M12 8v8M8 12h8" /></svg>
              <span>{t('nav.simulator')}</span>
            </a>
          </nav>
          {!away && <div className="nav-end">
            {onTour && (
              <button className="nav-help s-tour-open" onClick={onTour} title={t('tour.open')}>
                <span className="nav-help-q" aria-hidden="true">?</span><span className="nav-help-word">{t('nav.help')}</span>
              </button>
            )}
            <LanguagePicker compact />
          </div>}
        </div>
      </header>
      <nav className="nav-tabbar" aria-label={t('nav.label')}>{links('nav-tab', true)}</nav>
    </>
  );
}
