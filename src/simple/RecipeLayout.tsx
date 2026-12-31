// The plan as a recipe: every card of every part listed at once, the way a craft guide reads. Around the plan:
// a Start-to-Finish bar of tick boxes on top, the steps on the left (the likeliest way through, with the cards
// for a roll that goes wrong folded under each level), and the item at the step you are reading on the right,
// which follows your scroll. On a phone the steps fold into a list at the top and the item into a bar.
// The ladders report their cards through recipeContext.ts; one-step view (and the in-game overlay) draws without it.
import { asDrawn } from './lowRoll.ts';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RecipeContext, tickKey, type RecipeCtx, type RecipeLevel, type RecipeRow } from './recipeContext.ts';
import { ItemCard, type CardItem } from './ItemCard.tsx';
import { GLOW, jumpTo } from './jump.ts';
import { useI18n } from './I18n.tsx';
import { STEP, visitSteps } from './visitSteps.ts';

export type PlanView = 'recipe' | 'cards';
export const VIEW_KEY = 'simple-plan-view2';
const TICKS_KEY = 'simple-plan-ticks:';
/** The tick of the bar's "Finish": the item is done, whichever cards it took. */
const FINISH = 'finish';

/** The plan's view, kept in this browser: one step at a time unless the player chose the recipe (the maintainer's
 *  call, 2026-12-07: one step at a time is the default and comes first, the recipe second). The key moved from
 *  `simple-plan-view` so a browser that kept the old default, the recipe, opens on one step at a time too. */
export function usePlanView(): [PlanView, (v: PlanView) => void] {
  const [view, setView] = useState<PlanView>(() => {
    try { return localStorage.getItem(VIEW_KEY) === 'recipe' ? 'recipe' : 'cards'; } catch { return 'cards'; }
  });
  const set = useCallback((v: PlanView) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode: kept for this visit only */ }
  }, []);
  return [view, set];
}

/** Ticks, kept per plan in this browser. */
function useTicks(plan: string): [ReadonlySet<string>, (key: string, on: boolean) => void, () => void] {
  const read = (): Set<string> => {
    try { const raw = localStorage.getItem(TICKS_KEY + plan); return new Set(raw ? (JSON.parse(raw) as string[]) : []); } catch { return new Set(); }
  };
  const [ticked, setTicked] = useState<Set<string>>(read);
  const [was, setWas] = useState(plan);
  if (was !== plan) { setWas(plan); setTicked(read()); }
  const save = useCallback((next: Set<string>) => {
    setTicked(next);
    try { if (next.size) localStorage.setItem(TICKS_KEY + plan, JSON.stringify([...next])); else localStorage.removeItem(TICKS_KEY + plan); } catch { /* kept for this visit only */ }
  }, [plan]);
  // The same function until a tick changes: it goes to every ladder, and a new one on each draw drew every card of the plan
  // again whenever the card being read changed. A scroll through 296 cards stood still for seconds (2026-12-30).
  const tick = useCallback((key: string, on: boolean) => { visitSteps.reach(STEP.followed); const next = new Set(ticked); if (on) next.add(key); else next.delete(key); save(next); }, [ticked, save]);
  return [ticked, tick, () => save(new Set())];
}

/** A card's item as the big tooltip-style box draws it. */
const asCard = (r: RecipeRow, base: string, art: string | undefined): CardItem => ({
  rarity: r.item.rarity, base, ...(art ? { art } : {}),
  lines: r.item.lines.map(asDrawn).map((l) => ({
    lines: [l.t], ...(l.side ? { side: l.side } : {}), ...(l.k === 'want' ? {} : { kind: l.k }),
    ...(l.fractured ? { fractured: true } : {}), ...(l.desecrated ? { desecrated: true } : {}),
  })),
});

/** Scroll to a card, opening its fold if it is one for a roll that goes wrong. */
const goTo = (id: string): void => {
  const el = document.getElementById(id);
  if (!el) return;
  const fold = el.closest('details');
  if (fold && !fold.open) fold.open = true;
  jumpTo(el, 'center');
};

export function RecipeLayout({ on, plan, parts, base, art, head, children }: {
  /** Drawn as a recipe; otherwise only `head` and the plan as it was. */
  on: boolean;
  /** Which plan this is, to keep its ticks apart from another's. */
  plan: string;
  /** Each part's title ("Step 1 · Get the prefixes"). */
  parts: readonly string[];
  base: string;
  art?: string | undefined;
  head?: ReactNode;
  children: ReactNode;
}) {
  const { t, tp, game } = useI18n();
  const [levels, setLevels] = useState<ReadonlyMap<string, RecipeLevel>>(new Map());
  const [ticked, tick, clear] = useTicks(plan);
  const report = useCallback((key: string, level: RecipeLevel | null) => {
    setLevels((m) => {
      if (level === null ? !m.has(key) : m.get(key) === level) return m;
      const next = new Map(m);
      if (level === null) next.delete(key); else next.set(key, level);
      return next;
    });
  }, []);
  const [here, moved] = useState<number | undefined>(undefined);
  const ctx: RecipeCtx = useMemo(() => ({ on, report, ticked, tick, here, moved }), [on, report, ticked, tick, here]);
  const ordered = useMemo(() => [...levels.values()].sort((a, b) => a.part - b.part || a.level - b.level), [levels]);
  // The bar: the likeliest way through, and any other card once it is ticked, so a craft that went another way moves it too.
  const bar = useMemo(() => ordered.flatMap((L) => L.rows.filter((r) => r.main || ticked.has(tickKey(L.part, r))).map((r) => ({ part: L.part, r }))), [ordered, ticked]);
  const byId = useMemo(() => new Map(ordered.flatMap((L) => L.rows.map((r) => [r.id, { part: L.part, r }] as const))), [ordered]);

  // The card you are reading: the last one whose top has passed the upper third of the window.
  const [at, setAt] = useState<string | undefined>(undefined);
  const mainRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const rows = mainRef.current?.querySelectorAll<HTMLElement>('[data-recipe-row]') ?? [];
      const line = window.innerHeight * 0.35;
      let best: string | undefined;
      for (const el of rows) {
        // Folded away. Chrome still lays out a closed <details>'s cards (offsetParent set, tops anywhere), and one of them
        // below the line stopped the walk there: the item panel stuck on step 0's folded cards while you read step 2.
        if (el.offsetParent === null || el.closest('details:not([open])')) continue;
        if (el.getBoundingClientRect().top <= line) best = el.id; else if (best) break;
      }
      // A card jumped to sits in the middle of the window, so a short one starts below the line: it is the one being
      // read for as long as the middle of the window is on it.
      const lit = mainRef.current?.querySelector<HTMLElement>(`[data-recipe-row].${GLOW}`)?.getBoundingClientRect();
      const middle = window.innerHeight / 2;
      if (lit && lit.top <= middle && lit.bottom >= middle) best = mainRef.current!.querySelector(`[data-recipe-row].${GLOW}`)!.id;
      setAt(best ?? rows[0]?.id);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(look); };
    look();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); if (frame) cancelAnimationFrame(frame); };
  }, [on, ordered]);
  const [phoneItem, setPhoneItem] = useState(false);
  // The step list starts open beside the plan, and folded on a phone, where it sits above it.
  const sideFold = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const el = sideFold.current;
    if (el) el.open = !window.matchMedia?.('(max-width: 860px)').matches;
  }, [on]);

  // A long plan's list scrolls on its own beside the plan: it keeps the step being read in view.
  const side = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = side.current, row = box?.querySelector<HTMLElement>('.rc-now');
    if (!on || !box || !row || box.scrollHeight <= box.clientHeight) return;
    const a = row.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (a.height > 0 && (a.top < b.top || a.bottom > b.bottom)) box.scrollTop += a.top + a.height / 2 - (b.top + b.height / 2);
  }, [on, at, ordered]);

  const now = at ? byId.get(at) : undefined;
  const done = bar.filter(({ part, r }) => ticked.has(tickKey(part, r))).length;
  const finished = ticked.has(FINISH);
  const isTicked = (part: number, r: RecipeRow) => ticked.has(tickKey(part, r));

  const stepButton = (part: number, r: RecipeRow) => (
    <li key={r.id} className={`rc-step${r.id === at ? ' rc-now' : ''}${isTicked(part, r) ? ' rc-done' : ''}${r.main ? '' : ' rc-fix'}`}>
      <button type="button" onClick={() => goTo(r.id)} aria-current={r.id === at ? 'step' : undefined}
        aria-label={`${t('recipe.goTo', { num: r.num })}: ${game(r.move)}${isTicked(part, r) ? `, ${t('recipe.done')}` : ''}`}>
        <span className="rc-num">{r.num}</span><span className="rc-move">{r.move}</span>
      </button>
    </li>
  );

  // The plan sits in the same place of the tree in both views (plain wrappers in one-step view), so its ladders are not
  // made anew by a switch: each keeps the card you are on, its Back path and your item's own rolls (2026-12-29).
  return (
    <RecipeContext.Provider value={ctx}>
      {head}
      <div {...(on ? { className: 'rc' } : {})}>
        {on && <div className="rc-bar" role="group" aria-label={t('recipe.progress')}>
          <span className="rc-end">{t('recipe.start')}</span>
          <ol className="rc-segs">
            {bar.map(({ part, r }) => (
              <li key={r.id}>
                <button type="button" className={`rc-seg${finished || isTicked(part, r) ? ' rc-seg-on' : ''}${r.id === at ? ' rc-seg-now' : ''}`}
                  title={`${r.num} · ${game(r.move)}`} aria-label={`${t('recipe.goTo', { num: r.num })}: ${game(r.move)}`} onClick={() => goTo(r.id)} />
              </li>
            ))}
          </ol>
          <button type="button" className="rc-end rc-finish" aria-pressed={finished} onClick={() => tick(FINISH, !finished)}>
            <span className="rc-finish-box" aria-hidden="true">{finished ? '✓' : ''}</span>{t('recipe.finish')}
          </button>
          <span className="rc-count">{finished ? t('recipe.finished') : t('recipe.ticked', { done, all: bar.length })}</span>
          {(done > 0 || finished) && <button type="button" className="sc-link rc-clear" onClick={clear}>{t('recipe.clear')}</button>}
        </div>}
        <div {...(on ? { className: 'rc-grid' } : {})}>
          {on && <nav className="rc-side" ref={side} aria-label={t('recipe.steps')}>
            <details className="rc-side-fold" ref={sideFold}>
              <summary>{t('recipe.steps')}</summary>
              {parts.map((title, pi) => {
                const mine = ordered.filter((L) => L.part === pi);
                if (!mine.length) return null;
                return (
                  <div key={pi} className="rc-part">
                    {parts.length > 1 && <h4>{title}</h4>}
                    {mine.map((L) => {
                      const fixes = L.rows.filter((r) => !r.main);
                      return (
                        <div key={`${L.part}-${L.level}`} className="rc-level">
                          <div className="rc-level-title">{L.title}</div>
                          <ol>{L.rows.filter((r) => r.main).map((r) => stepButton(L.part, r))}</ol>
                          {fixes.length > 0 && (
                            <details className="rc-fixes" open={fixes.some((r) => r.id === at)}>
                              <summary>{fixes.length <= 20 ? tp('recipe.fixes', fixes.length) : t('recipe.otherWays')}</summary>
                              <ol>{fixes.map((r) => stepButton(L.part, r))}</ol>
                            </details>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </details>
          </nav>}
          <div {...(on ? { className: 'rc-main' } : {})} ref={mainRef}>{children}</div>
          {on && <aside className={`rc-item${phoneItem ? ' rc-item-open' : ''}`} aria-label={t('recipe.itemNow')}>
            {now && (
              <>
                <button type="button" className="rc-item-toggle" aria-expanded={phoneItem} onClick={() => setPhoneItem(!phoneItem)}>
                  {t('recipe.itemAt', { num: now.r.num })} <span aria-hidden="true">{phoneItem ? '▴' : '▾'}</span>
                </button>
                <div className="rc-item-body">
                  <div className="rc-item-cap">{t('recipe.itemAt', { num: now.r.num })}<b>{t('recipe.before', { move: now.r.move })}</b></div>
                  <ItemCard item={asCard(now.r, base, art)} />
                </div>
              </>
            )}
          </aside>}
        </div>
      </div>
    </RecipeContext.Provider>
  );
}

/** The plan's title bar: what it crafts, a few facts about it, and how to show it (a recipe, or one step at a time). */
export function RecipeHead({ view, setView, base, facts }: {
  view: PlanView; setView: (v: PlanView) => void; base: string; facts: readonly string[];
}) {
  const { t } = useI18n();
  return (
    <header className="rc-head">
      <div className="rc-head-text">
        <h3 className="rc-title">{t('recipe.title', { base })}</h3>
        <ul className="rc-facts">{facts.map((f) => <li key={f}>{f}</li>)}</ul>
        {view === 'recipe' && <p className="rc-hint">{t('recipe.hint')}</p>}
      </div>
      <div className="rc-view" role="group" aria-label={t('recipe.view')}>
        <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>{t('recipe.viewCards')}</button>
        <button type="button" aria-pressed={view === 'recipe'} onClick={() => setView('recipe')}>{t('recipe.viewRecipe')}</button>
      </div>
    </header>
  );
}
