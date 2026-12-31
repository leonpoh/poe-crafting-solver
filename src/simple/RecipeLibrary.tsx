// The craft library view (libraryBrowse.ts): the hand-picked recipes (recipes.ts) and the crafts players worked out
// from a white base that the solve server lists (libraryData.ts), searched, filtered by source, item type,
// modifiers, grade and budget, sorted, and each opened straight into the planner with its steps ready where the
// server holds them. A player can save a craft in this browser (`readSaved`), and find it under "My saved crafts",
// from an older game patch too. It stays mounted while the planner shows, so its filters are kept when the player
// comes back; they are also kept for the tab's session (sessionStorage), so a link that reloads the page comes back
// to them too.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { GRADES, RECIPES, recipeCraft, namedIn, recipeProblems, recipeView, shareLink, type Recipe, type RecipeCraft } from './recipes.ts';
import { fetchLiveCosts, withLive, type LiveCosts } from './recipePrices.ts';
import { fetchLibrary, type LibraryData } from './libraryData.ts';
import {
  NO_FILTERS, SORTS, SOURCE_FILTERS, budgetIn, cardId, entriesOf, filterEntries, modChoices, readSaved, savedOf, tagChoices, typeChoices, typeWords, writeSaved,
  type Entry, type Filters, type SavedCraft, type Sort, type SourceFilter,
} from './libraryBrowse.ts';
import { LibraryCard } from './LibraryCard.tsx';
import { forgetPlace, keepPlace, placeHere } from './historyEntry.ts';
import { ProfitList, ProfitSummary } from './ProfitList.tsx';
import { STAT_QUALITY } from './itemStatLines.ts';
import { anySell, fetchSells, sellKey, sortWithSells, specsOf, type Sells } from './libraryProfit.ts';
import { ASKED } from './libraryBrowse.ts';
import libraryTags from '../../data/simple/library_tags.json';
import gameInfo from '../../data/simple/game.json';
import type { ListingRates, SellSpec, SellSummary } from '../lib/sellPrice.ts';
import { fetchListed, listedEntries, listedKey, type ListedCraft } from './profitShared.ts';
import { SHARE_PARAM } from './share.ts';
import { OPEN_FROM_PARAM, PLAN_PARAM, TODAY_PARAM } from './sharePlan.ts';
import { PREFS_PREFIX } from '../lib/currencyPrefs.ts';
import { useI18n } from './I18n.tsx';

const FILTERS_KEY = `${PREFS_PREFIX}simple.library.v2`;
/** The kinds of mod the library offers as chips, from the game's own tags. */
const OFFERED_TAGS: readonly string[] = libraryTags.tags;
/** How long after the library started over for a new patch the page says so. */
const RESET_NOTICE_DAYS = 14;

function readFilters(): Filters {
  try {
    const raw = sessionStorage.getItem(FILTERS_KEY);
    if (!raw) return { ...NO_FILTERS, sort: LIBRARY_FIRST_SORT };
    const o = JSON.parse(raw) as Partial<Record<keyof Filters, unknown>>;
    const text = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 200) : '');
    const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string').slice(0, 40).map((s) => s.slice(0, 300)) : []);
    return {
      text: text(o.text), budget: text(o.budget), types: list(o.types), mods: list(o.mods), tags: list(o.tags).filter((x) => OFFERED_TAGS.includes(x)),
      sort: SORTS.includes(o.sort as Sort) ? o.sort as Sort : LIBRARY_FIRST_SORT,
      source: SOURCE_FILTERS.includes(o.source as SourceFilter) ? o.source as SourceFilter : 'all',
      mode: o.mode === 'any' ? 'any' : 'all',
      grade: GRADES.some((g) => g.id === o.grade) ? text(o.grade) : '',
    };
  } catch { return { ...NO_FILTERS, sort: LIBRARY_FIRST_SORT }; }
}
/** The library opens on the crafts players open most: it took the home page's "popular crafts" (2026-12-04). */
const LIBRARY_FIRST_SORT: Sort = 'popular';
/** How the Profit crafts page opens: best profit first. */
const PROFIT_FIRST: Filters = { ...NO_FILTERS, sort: 'profit' };
/** The sorts the Profit crafts page offers: money and how many top players wear it. */
const PROFIT_SORTS: readonly Sort[] = ['profit', 'return', 'cheap', 'sells', 'dear'];
/** Where the library's Compact / Detailed choice is kept. */
export const CARDS_KEY = 'simple-library-cards';

export interface RecipeLibraryProps {
  readonly data: PatchData;
  /** Shown, or kept mounted but hidden while the planner shows. */
  readonly open: boolean;
  /** A craft is being worked out: opening a recipe stops it, so the library asks first. */
  readonly busy: boolean;
  /** "My crafts" (`#my-crafts`): the crafts this browser saved, in place of every craft. */
  readonly savedView?: boolean;
  /** "Profit crafts" (`#profit-crafts`): the crafts players priced on trade that pay (profitShared.ts), best profit
   *  first, with filters of their own. */
  readonly profitView?: boolean;
  readonly onOpenCraft: (c: RecipeCraft) => void;
  readonly onOpenShare: (url: string) => void;
  /** The feedback flow, with the current craft filled in. */
  readonly suggestUrl: string;
  readonly recipes?: readonly Recipe[];
  /** The date of the page's own price sheet: a cost at it reads "Today's prices". */
  readonly today?: string;
  /** Where today's costs come from (GET /api/recipes); tests pass their own. */
  readonly loadCosts?: () => Promise<LiveCosts | null>;
  /** Where the players' crafts, the opens and the week's costs come from (GET /api/library); tests pass their own. */
  readonly loadLibrary?: () => Promise<LibraryData | null>;
  /** Today, for the saved list and the patch notice; tests pass their own. */
  readonly now?: () => number;
  /** The league of the page's price sheet: the shared price list's prices are that league's. None: no sell prices. */
  readonly league?: string;
  /** What finished crafts sell for (POST /api/sellprice/many, libraryProfit.ts); tests pass their own. */
  readonly loadSells?: (specs: readonly { key: string; spec: SellSpec }[]) => Promise<Sells | null>;
  /** The crafts players priced that pay (GET /api/profit, profitShared.ts); tests pass their own. */
  readonly loadListed?: () => Promise<readonly ListedCraft[] | null>;
  /** The page's currency rates: a price shows in divine orbs. */
  readonly rates?: ListingRates;
}

export function RecipeLibrary({
  data, open, busy, savedView = false, profitView = false, onOpenCraft, onOpenShare, suggestUrl, recipes = RECIPES, today, loadCosts = fetchLiveCosts,
  loadLibrary = fetchLibrary, now = Date.now, league, loadSells = fetchSells, rates, loadListed = fetchListed,
}: RecipeLibraryProps) {
  const T = useI18n();
  const { t, tp } = T;
  // Today's costs and the players' crafts from the server, asked once the library first shows; until then, and if it
  // can't be reached, each grade shows what recipes.json records (`withLive`) and no player's craft shows.
  const [live, setLive] = useState<LiveCosts | null>(null);
  const [lib, setLib] = useState<LibraryData | null>(null);
  /** The server has said which players' crafts it lists, or could not be reached; and has said today's costs, or not. */
  const [libAnswered, setLibAnswered] = useState(false);
  const [costsAnswered, setCostsAnswered] = useState(false);
  const asked = useRef(false);
  useEffect(() => {
    if (!open || asked.current) return;
    asked.current = true;
    void loadCosts().then((c) => { if (c) setLive(c); setCostsAnswered(true); }, () => setCostsAnswered(true));
    void loadLibrary().then((l) => { if (l) setLib(l); setLibAnswered(true); }, () => setLibAnswered(true));
  }, [open, loadCosts, loadLibrary]);
  // The crafts players priced that pay (profitShared.ts): asked each time the Profit crafts page opens.
  const [listed, setListed] = useState<readonly ListedCraft[]>([]);
  useEffect(() => {
    if (!open || !profitView) return;
    let alive = true;
    void loadListed().then((x) => { if (alive && x) setListed(x); }, () => undefined);
    return () => { alive = false; };
  }, [open, profitView, loadListed]);
  const priced = useMemo(() => withLive(recipes, live), [recipes, live]);
  // A recipe today's game data no longer allows is left out rather than opened half-read (recipes.test.ts keeps the
  // shipped list clean; this guards a data refresh between the two).
  const libEntries = useMemo(() => entriesOf(data, priced.filter((r) => recipeProblems(data, r).length === 0).map((r) => recipeView(data, r)), lib), [data, priced, lib]);
  const profitEntries = useMemo(() => listedEntries(data, listed, league), [data, listed, league]);
  // The library lists a hand-picked craft only once it has a cost (the maintainer's call, 2026-12-29). My crafts keeps
  // one a player saved, cost or not.
  const withCost = useMemo(() => libEntries.filter((e) => e.source !== 'pick' || e.grades.some((g) => g.cost)), [libEntries]);
  // The Profit crafts page lists the priced crafts alone; the library and My crafts, the library's.
  const entries = profitView ? profitEntries : savedView ? libEntries : withCost;

  // What each grade sells for, from the prices players typed (libraryProfit.ts): asked once the page shows, and again
  // when the list of crafts grows (the players' crafts arrive after the recipes). A listed craft is looked up by the
  // spec it was priced under, so the price typed on its plan is the one its row shows.
  const [sells, setSells] = useState<Sells>(() => new Map());
  const specs = useMemo(() => {
    if (!league) return [];
    if (!profitView) return specsOf(data, entries, league);
    const byKey = new Map(listed.map((c) => [listedKey(c.id), c.spec]));
    return entries.flatMap((e) => { const spec = byKey.get(e.key); return spec ? [{ key: sellKey(e, ASKED), spec }] : []; });
  }, [data, entries, league, profitView, listed]);
  const specsKey = specs.map((x) => x.key).join(',');
  /** The list of crafts the sell prices on screen were asked for. */
  const [sellsFor, setSellsFor] = useState('');
  useEffect(() => {
    if (!open || specs.length === 0) return;
    let live = true;
    void loadSells(specs).then((m) => { if (live) { if (m) setSells(m); setSellsFor(specsKey); } }, () => { if (live) setSellsFor(specsKey); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- specsKey stands for specs
  }, [open, specsKey, loadSells]);
  /** A price a player typed on a Profit crafts row: shown at once, before the list is asked again. */
  const onPriced = (key: string, summary: SellSummary): void => setSells((m) => new Map(m).set(key, summary));

  const view: 'all' | 'saved' | 'profit' = savedView ? 'saved' : profitView ? 'profit' : 'all';
  // The Profit crafts page keeps its own choices: it opens on Best profit.
  const [libFilters, setLibFilters] = useState<Filters>(readFilters);
  const [profitFilters, setProfitFilters] = useState<Filters>(PROFIT_FIRST);
  const filters = view === 'profit' ? profitFilters : libFilters;
  const setFilters = view === 'profit' ? setProfitFilters : setLibFilters;
  const [showFilters, setShowFilters] = useState(false);
  /** How the crafts show: compact (about twice as many on a screen) or detailed. Kept in this browser. */
  const [cards, setCards] = useState<'compact' | 'detailed'>(() => { try { return localStorage.getItem(CARDS_KEY) === 'detailed' ? 'detailed' : 'compact'; } catch { return 'compact'; } });
  const setCardsKept = (v: 'compact' | 'detailed'): void => { setCards(v); try { localStorage.setItem(CARDS_KEY, v); } catch { /* storage blocked: kept for this visit only */ } };
  /** On a phone, sort, "How good the mods must be" and the filters wait behind one "Sort & filter" button. */
  const [sheet, setSheet] = useState(false);
  const sheetButton = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!sheet) return undefined;
    const close = (e: KeyboardEvent): void => { if (e.key === 'Escape') { setSheet(false); sheetButton.current?.focus(); } };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [sheet]);
  const [findMod, setFindMod] = useState('');
  const [saved, setSaved] = useState<SavedCraft[]>(readSaved);
  // A craft saved from the planner while this page sat hidden: read the list again each time it opens.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the list lives in storage, which the planner writes too
  useEffect(() => { if (open) setSaved(readSaved()); }, [open, savedView]);
  const [saveFailed, setSaveFailed] = useState(false);
  const [asking, setAsking] = useState<{ title: string; go: () => void } | null>(null);
  useEffect(() => {
    try { sessionStorage.setItem(FILTERS_KEY, JSON.stringify(libFilters)); } catch { /* storage blocked: kept for this visit only */ }
  }, [libFilters]);
  const set = (patch: Partial<Filters>): void => setFilters((f) => ({ ...f, ...patch }));
  const toggle = (list: readonly string[], k: string): string[] => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);

  const shown = useMemo(() => {
    const kept = filterEntries(entries, filters);
    return sortWithSells(kept, filters, sells);
  }, [entries, filters, sells]);
  const types = useMemo(() => typeChoices(entries, filters), [entries, filters]);
  const mods = useMemo(() => modChoices(entries, filters, findMod), [entries, filters, findMod]);
  const tagChips = useMemo(() => tagChoices(entries, filters, OFFERED_TAGS), [entries, filters]);
  const budget = budgetIn(filters);
  const badBudget = filters.budget.trim() !== '' && budget === undefined;
  const base = view === 'profit' ? PROFIT_FIRST : { ...NO_FILTERS, sort: LIBRARY_FIRST_SORT };
  const anyFilter = filters.text !== '' || filters.source !== base.source || filters.types.length > 0 || filters.mods.length > 0 || filters.tags.length > 0 || filters.grade !== '' || filters.budget !== '';
  /** How many choices differ from how the library opens: the count on the phone's "Sort & filter" button. */
  const chosen = (filters.sort !== base.sort ? 1 : 0) + (filters.grade !== '' ? 1 : 0) + (filters.source !== base.source ? 1 : 0)
    + filters.types.length + filters.mods.length + filters.tags.length + (filters.budget !== '' ? 1 : 0);
  const clearAll = (): void => { setFilters({ ...NO_FILTERS, source: base.source, sort: filters.sort }); setFindMod(''); };

  const dayToday = new Date(now()).toISOString().slice(0, 10);
  const savedKeys = new Set(saved.map((s) => s.key));
  const keep = (next: SavedCraft[]): void => { setSaved(next); setSaveFailed(!writeSaved(next)); };
  const toggleSave = (e: Entry): void => keep(savedKeys.has(e.key) ? saved.filter((s) => s.key !== e.key) : [savedOf(e, data.patch, dayToday), ...saved]);
  const savedEntries = useMemo(() => {
    const kept = entries.filter((e) => savedKeys.has(e.key));
    return sortWithSells(kept, filters, sells);
  },
  // eslint-disable-next-line react-hooks/exhaustive-deps -- savedKeys is read from `saved`
  [entries, saved, filters, sells]);
  // Crafts saved from the planner (`mine:`) have their own list; the rest are library crafts it may no longer list.
  const mine = saved.filter((s) => s.key.startsWith('mine:'));
  const unlisted = saved.filter((s) => !s.key.startsWith('mine:') && !entries.some((e) => e.key === s.key));
  // Only the server's own list says a craft is off it: until that is here, nothing is said of the ones not found. One
  // saved on an older patch is off it for sure: the library starts over with each.
  const waits = (s: SavedCraft): boolean => !lib && (s.patch === '' || s.patch === data.patch);
  const gone = unlisted.filter((s) => !waits(s));
  const waiting = unlisted.filter(waits);

  // Back from a craft opened here: its card goes back to where it sat on screen (historyEntry.ts), once everything that
  // changes the list or a card's height is in. A player who scrolls meanwhile has moved on, and is left alone.
  const settled = libAnswered && costsAnswered && (specs.length === 0 || sellsFor === specsKey);
  useEffect(() => {
    if (!open || !placeHere()) return;
    // The browser's own guess would land on another craft: the list is still growing when it makes it.
    window.history.scrollRestoration = 'manual';
    const moved = (): void => forgetPlace();
    const by = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
    for (const k of by) window.addEventListener(k, moved, { passive: true });
    return () => { window.history.scrollRestoration = 'auto'; for (const k of by) window.removeEventListener(k, moved); };
  }, [open]);
  useEffect(() => {
    const place = open && settled ? placeHere() : null;
    if (!place) return;
    const el = document.getElementById(cardId(place.key));
    if (el) window.scrollBy({ top: el.getBoundingClientRect().top - place.top, behavior: 'instant' });
    forgetPlace();
    window.history.scrollRestoration = 'auto';
  }, [open, settled]);
  /** Opens a craft, this page remembering where its card sat for Back. */
  const leaveFor = (key: string, go: () => void) => (): void => {
    const el = document.getElementById(cardId(key));
    if (el) keepPlace({ key, top: Math.round(el.getBoundingClientRect().top) });
    go();
  };

  const ask = (title: string, go: () => void): void => { if (busy) setAsking({ title, go }); else go(); };
  const openGrade = (e: Entry, gradeId: string, label: string): void => {
    const title = e.recipe ? `${namedIn(T, `recipe.${e.recipe.recipe.id}`, e.title)}, ${label}` : e.title;
    if (e.craft) {
      // A player's craft: its link, whose steps the page asks of the server before working any out (SimpleApp `run`).
      const link = `${window.location.origin}${window.location.pathname}?${SHARE_PARAM}=${e.craft}&${OPEN_FROM_PARAM}=library`;
      ask(title, leaveFor(e.key, () => onOpenShare(link)));
      return;
    }
    const r = e.recipe!.recipe;
    // A saved plan opens with each step asked of the server first: at today's prices when it serves them all.
    const savedPlan = shareLink(r.grades[gradeId], window.location);
    const link = savedPlan ? `${savedPlan}&${TODAY_PARAM}=1&${OPEN_FROM_PARAM}=library` : null;
    ask(title, leaveFor(e.key, () => { if (link) onOpenShare(link); else onOpenCraft(recipeCraft(data, r, gradeId)); }));
  };
  const workAgain = (s: SavedCraft): void => {
    if (!s.craft) return;
    // Saved off a saved plan (a library card's, a shared link's): that plan opens again, as it did there.
    const plan = s.plan ? `&${PLAN_PARAM}=${s.plan}&${TODAY_PARAM}=1` : '';
    ask(s.title, () => onOpenShare(`${window.location.origin}${window.location.pathname}?${SHARE_PARAM}=${s.craft}${plan}&${OPEN_FROM_PARAM}=${s.key.startsWith('mine:') ? 'mine' : 'library'}`));
  };

  const resetDays = lib?.resetAt ? (now() - Date.parse(`${lib.resetAt}T00:00:00Z`)) / 86_400_000 : Infinity;
  const typeName = (k: string): string => namedIn(T, `type.${k}`, typeWords(k));
  const sideClass = (m: { side: string; desecrated: boolean }): string => (m.desecrated ? 'mc-desecrated' : m.side === 'suffix' ? 'mc-suffix' : 'mc-prefix');
  const sourceLabel: Record<SourceFilter, string> = { all: t('lib.srcAll'), pick: t('lib.srcPick'), player: t('lib.srcPlayer'), worn: t('lib.srcWorn') };
  const sortLabel: Record<Sort, string> = { cheap: t('lib.cheap'), dear: t('lib.dear'), profit: t('lib.profit'), return: t('lib.return'), sells: t('lib.sells'), worn: t('lib.worn'), popular: t('lib.popular'), new: t('lib.new'), dps: t('lib.dps'), defence: t('lib.defence'), az: t('lib.az') };
  const card = (e: Entry) => (
    <LibraryCard key={e.key} e={e} all={entries} data={data} filters={filters} budget={budget} today={today}
      saved={savedKeys.has(e.key)} onSave={toggleSave} onOpen={openGrade} sells={league ? sells : undefined} now={now()} compact={cards === 'compact'} onSort={(sort) => set({ sort })} />
  );

  // The one main heading (h1) is the shown page's: a page kept mounted but hidden drops to h2, so search sees one h1.
  const Heading = open ? 'h1' : 'h2';
  return (
    <section className="lib" hidden={!open} aria-labelledby="lib-title">
      <div className="lib-head">
        <Heading id="lib-title">{t(view === 'saved' ? 'nav.saved' : view === 'profit' ? 'nav.profit' : 'lib.title')}</Heading>
      </div>
      <p className="lib-intro">{t(view === 'saved' ? 'lib.savedNote' : view === 'profit' ? 'profit.lede' : 'lib.lede')}</p>
      {view === 'profit' && (
        <p className="lib-fine lib-worn-note">
          {t('profit.how')}
        </p>
      )}
      <details className="lib-how" hidden={view === 'profit'}>
        <summary>{t('lib.how')}</summary>
        <p className="lib-intro">{t('lib.intro')}</p>
        <p className="lib-fine">{t('lib.ready')}</p>
        <p className="lib-fine">{t('lib.tagNote')}</p>
        <p className="lib-fine">{t('lib.difficultyNote')}</p>
        <p className="lib-fine">{t('lib.patch', { patch: gameInfo.patch })}</p>
      </details>
      {lib?.resetAt && resetDays >= 0 && resetDays <= RESET_NOTICE_DAYS && (
        <div className="lib-reset" role="status">
          <b>{t('lib.resetTitle')}</b> {t('lib.resetText', { patch: lib.patch ?? data.patch, date: lib.resetAt })}
        </div>
      )}

      {saveFailed && <p className="lib-note" role="status">{t('lib.saveFailed')}</p>}

      {view === 'saved' ? (
        <div className="lib-saved">
          {saved.length === 0 && (
            <div className="lib-empty lib-empty-box">
              <p><b>{t('lib.emptyTitle')}</b></p>
              <p>{t('lib.emptyBody')}</p>
              <p className="lib-empty-acts">
                <button className="s-primary" onClick={() => { window.location.hash = 'library'; }}>{t('lib.emptyLibrary')}</button>
                <button className="s-secondary" onClick={() => { window.location.hash = ''; }}>{t('lib.emptyPlan')}</button>
              </p>
            </div>
          )}
          {mine.length > 0 && (
            <div className="lib-gone lib-mine">
              <h2>{t('lib.mineTitle')}</h2>
              <ul>
                {mine.map((s) => (
                  <li key={s.key}>
                    <span><b>{s.title}</b>{s.patch && s.patch !== data.patch ? ` · ${t('lib.oldPatch', { patch: s.patch })}` : ''}</span>
                    <span className="lib-gone-act">
                      {s.craft && <button className="s-secondary" onClick={() => workAgain(s)}>{t('lib.mineOpen')}</button>}
                      <button aria-label={t('lib.forget', { title: s.title })} onClick={() => keep(saved.filter((x) => x.key !== s.key))}>{t('common.remove')}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {savedEntries.length > 0 && <div className="lib-grid">{savedEntries.map(card)}</div>}
          {waiting.length > 0 && (
            <div className="lib-gone">
              {libAnswered && <p className="lib-fine" role="status">{t('lib.unreachable')}</p>}
              <ul>
                {waiting.map((s) => (
                  <li key={s.key}>
                    <span><b>{s.title}</b>{s.base && s.base !== s.title ? ` · ${s.base}` : ''}</span>
                    <span className="lib-gone-act">
                      {s.craft && <button className="s-secondary" onClick={() => workAgain(s)}>{t('lib.mineOpen')}</button>}
                      <button aria-label={t('lib.forget', { title: s.title })} onClick={() => keep(saved.filter((x) => x.key !== s.key))}>{t('common.remove')}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {gone.length > 0 && (
            <div className="lib-gone">
              <h2>{t('lib.goneTitle')}</h2>
              <p className="lib-fine">{t('lib.goneNote')}</p>
              <ul>
                {gone.map((s) => (
                  <li key={s.key}>
                    <span><b>{s.title}</b>{s.base && s.base !== s.title ? ` · ${s.base}` : ''} · {s.patch && s.patch !== data.patch ? t('lib.oldPatch', { patch: s.patch }) : t('lib.notListed')}</span>
                    <span className="lib-gone-act">
                      {s.craft && <button onClick={() => workAgain(s)}>{t('lib.again')}</button>}
                      <button aria-label={t('lib.forget', { title: s.title })} onClick={() => keep(saved.filter((x) => x.key !== s.key))}>{t('common.remove')}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="lib-body">
          <div className="lib-side">
            <label className="lib-search">{t('lib.search')}
              <input type="text" value={filters.text} placeholder={t('lib.searchPlaceholder')} onChange={(e) => set({ text: e.target.value })} />
            </label>
            <button ref={sheetButton} className="lib-sheet-open" aria-expanded={sheet} aria-controls="lib-sheet" onClick={() => setSheet(true)}>
              {t('lib.sheetOpen')}{chosen > 0 ? ` (${chosen})` : ''}
            </button>
            {/* The page behind the open sheet: a tap on it closes the sheet, and does nothing else. */}
            {sheet && <div className="lib-sheet-veil" data-testid="lib-sheet-veil" onClick={() => setSheet(false)} />}
            <div id="lib-sheet" className={`lib-sheet${sheet ? ' lib-open' : ''}`}>
            <p className="lib-sheet-head"><b>{t('lib.sheetOpen')}</b></p>
            <label className="lib-sort">{t('lib.sort')}
              <select value={filters.sort} onChange={(e) => set({ sort: e.target.value as Sort })}>
                {SORTS.filter((s) => (view === 'profit' ? PROFIT_SORTS.includes(s) : s !== 'worn' && s !== 'return')).map((s) => <option key={s} value={s}>{sortLabel[s]}</option>)}
              </select>
            </label>
            <div className="lib-grade-switch" hidden={view === 'profit'}>
              <span className="lib-switch-label" id="lib-grade-ask">{t('lib.gradeAsk')}</span>
              <div className="lib-seg" role="group" aria-labelledby="lib-grade-ask">
                <button aria-pressed={filters.grade === ''} onClick={() => set({ grade: '' })}>{t('lib.anyGrade')}</button>
                {GRADES.map((g) => (
                  <button key={g.id} aria-pressed={filters.grade === g.id} onClick={() => set({ grade: g.id })}>{namedIn(T, `grade.${g.id}`, g.label)}</button>
                ))}
              </div>
            </div>
            {view === 'profit' && (
              <label className="lib-sort pf-budget">{t('profit.budget')}
                <input type="text" inputMode="decimal" value={filters.budget} placeholder={t('profit.budgetAny')} onChange={(e) => set({ budget: e.target.value })} aria-invalid={badBudget} />
              </label>
            )}
            <button className="lib-filters-toggle" hidden={view === 'profit'} aria-expanded={showFilters} aria-controls="lib-filters" onClick={() => setShowFilters((s) => !s)}>{t('lib.filters')}</button>
            <div id="lib-filters" className={`lib-filters${showFilters ? ' lib-open' : ''}`}>
              {anyFilter && <button className="lib-clear-all" onClick={clearAll}>{t('lib.clearAll')}</button>}
              <fieldset hidden={view === 'profit'}>
                <legend>{t('lib.source')}</legend>
                <div className="lib-chips">
                  {SOURCE_FILTERS.filter((s) => s !== 'worn').map((s) => (
                    <button key={s} className="lib-chip" aria-pressed={filters.source === s} onClick={() => set({ source: s })}>{sourceLabel[s]}</button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>{t('lib.types')}</legend>
                {types.map((g) => (
                  <div key={g.slot} className="lib-type-group">
                    <span className="lib-slot">{namedIn(T, `slot.${g.slot}`, g.slot)}</span>
                    <div className="lib-chips">
                      {g.types.map((c) => (
                        <button key={c.key} className="lib-chip" aria-pressed={filters.types.includes(c.key)} onClick={() => set({ types: toggle(filters.types, c.key) })}>
                          {typeName(c.key)} <span className="lib-n">{c.count}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </fieldset>
              <fieldset>
                <legend>{t('lib.modsTitle')}</legend>
                <div className="lib-seg" role="group" aria-label={`${t('lib.modAll')} / ${t('lib.modAny')}`}>
                  <button aria-pressed={filters.mode === 'all'} onClick={() => set({ mode: 'all' })}>{t('lib.modAll')}</button>
                  <button aria-pressed={filters.mode === 'any'} onClick={() => set({ mode: 'any' })}>{t('lib.modAny')}</button>
                </div>
                <label className="lib-find">{t('lib.modFind')}
                  <input type="text" value={findMod} onChange={(e) => setFindMod(e.target.value)} />
                </label>
                <div className="lib-chips lib-mod-chips">
                  {mods.map((m) => {
                    const on = filters.mods.includes(m.key);
                    return (
                      <button key={m.key} className={`lib-chip ${sideClass(m)}`} aria-pressed={on} onClick={() => set({ mods: toggle(filters.mods, m.key) })}>
                        {m.text} <span className="lib-n">{on ? '✕' : m.count}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="lib-legend"><span className="mc-prefix">{t('lib.legendPrefix')}</span>, <span className="mc-suffix">{t('lib.legendSuffix')}</span>, <span className="mc-desecrated">{t('lib.legendDesecrated')}</span>.</p>
              </fieldset>
              <label>{t('lib.budget')}
                <input type="text" inputMode="decimal" value={filters.budget} onChange={(e) => set({ budget: e.target.value })} aria-invalid={badBudget} />
              </label>
              {badBudget && <p className="lib-note" role="status">{t('lib.badBudget')}</p>}
            </div>
            <button className="s-primary lib-sheet-done" onClick={() => setSheet(false)}>{tp('lib.sheetShow', shown.length)}</button>
            </div>
          </div>

          <div className="lib-main">
            <div className="lib-cards-switch" hidden={view === 'profit'}>
              <span className="lib-switch-label" id="lib-cards-ask">{t('lib.cardsAsk')}</span>
              <div className="lib-seg" role="group" aria-labelledby="lib-cards-ask">
                <button aria-pressed={cards === 'compact'} onClick={() => setCardsKept('compact')}>{t('lib.cardsCompact')}</button>
                <button aria-pressed={cards === 'detailed'} onClick={() => setCardsKept('detailed')}>{t('lib.cardsDetailed')}</button>
              </div>
            </div>
            <p className="lib-count" aria-live="polite">{shown.length === entries.length ? tp('lib.count', entries.length) : tp('lib.countOf', entries.length, { shown: shown.length })}</p>
            {view !== 'profit' && tagChips.length > 0 && (
              <div className="lib-tags" role="group" aria-label={t('lib.tagsAsk')}>
                <span className="lib-switch-label">{t('lib.tagsAsk')}</span>
                <div className="lib-chips">
                  {tagChips.map((c) => {
                    const on = filters.tags.includes(c.key);
                    return (
                      <button key={c.key} className="lib-chip" aria-pressed={on} onClick={() => set({ tags: toggle(filters.tags, c.key) })}>
                        {namedIn(T, `tag.${c.key}`, c.key)} <span className="lib-n">{on ? '✕' : c.count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {view === 'profit' && entries.length > 0 && <ProfitSummary entries={shown} filters={filters} sells={sells} />}
            {view === 'profit' ? <p className="lib-fine">{t('profit.caveat')}</p> : filters.sort === 'profit' && <p className="lib-fine">{t('lib.profitNote')}</p>}
            {(filters.sort === 'dps' || filters.sort === 'defence') && <p className="lib-fine">{t('lib.statSortNote', { quality: STAT_QUALITY })}</p>}
            {view !== 'profit' && league && shown.some((e) => !anySell(e, filters, sells)) && (
              <p className="lib-fine lib-sell-hint">{t('lib.sellHint')}</p>
            )}
            {view === 'profit' && entries.length === 0 ? (
              <div className="lib-empty"><p>{t('profit.empty')}</p></div>
            ) : view === 'profit' && shown.length > 0 ? (
              <ProfitList entries={shown} data={data} filters={filters} sells={league ? sells : undefined} now={now()} divine={rates?.divine} rates={rates} onOpen={openGrade}
                specs={new Map(specs.map((x) => [x.key, x.spec]))} onPriced={onPriced} />
            ) : shown.length === 0 ? (
              <div className="lib-empty">
                <p>{t('lib.none')}</p>
                <button onClick={clearAll}>{t('lib.clear')}</button>
                <p className="lib-fine">{t('lib.planIt')}</p>
              </div>
            ) : (
              <div className="lib-grid">{shown.map(card)}</div>
            )}
            <p className="lib-suggest">{t('lib.suggestAsk')} <a href={suggestUrl} target="_blank" rel="noreferrer">{t('lib.suggest')}</a>.</p>
          </div>
        </div>
      )}

      {asking && (
        <div className="lib-ask-wrap">
          <div className="lib-ask" role="alertdialog" aria-modal="true" aria-labelledby="lib-ask-text">
            <p id="lib-ask-text">{t('lib.askText', { title: asking.title })}</p>
            <div className="lib-ask-row">
              <button className="s-primary" onClick={() => { const go = asking.go; setAsking(null); go(); }}>{t('lib.askStop')}</button>
              <button autoFocus onClick={() => setAsking(null)}>{t('lib.askKeep')}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
