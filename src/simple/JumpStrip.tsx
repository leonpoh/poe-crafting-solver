// The planner's "where am I" strip, under the menu: the page's four parts in order (1 Where you start · 2 The item
// you want · 3 Prices · 4 Your plan), the one on screen lit, each a link that scrolls to it. "Your plan" waits, greyed,
// until there is one. The words are the sections' own titles, so the strip names nothing new.
//
// A click must show that something happened (a player's report, 2026-12-05): on a wide screen parts 1 to 3 sit side
// by side, so there is nothing to scroll to and only the pill changed. Now the part lights up and the cursor goes to
// its first box, each pill says where that part stands (the base, how many mods, none yet), and a click on the
// waiting "Your plan" says what to do to get one.
import { useEffect, useState } from 'react';
import { useI18n } from './I18n.tsx';
import { calm } from './Calm.tsx';

export const PLAN_PARTS = ['plan-start', 'plan-want', 'plan-prices', 'plan-result'] as const;
type Part = typeof PLAN_PARTS[number];

/** Where each part stands, for the pills' second line. */
export interface JumpState {
  /** The base's name, when the player starts from one. */
  readonly base?: string | undefined;
  /** The mods the player named so far. */
  readonly mods: number;
  /** Other slots take any okay mod ("Anything except mods I don't want", with something crossed out). */
  readonly okay?: boolean;
  /** The plan is being worked out now. */
  readonly running?: boolean;
}

/** Light a part up for a moment and put the cursor in its first box (on a mouse screen: a phone would open its keyboard). */
function arrive(el: HTMLElement): void {
  el.classList.remove('jump-lit');
  void el.offsetWidth; // restart the glow when the same part is clicked again
  el.classList.add('jump-lit');
  window.setTimeout(() => el.classList.remove('jump-lit'), 1600);
  if (!window.matchMedia?.('(pointer: fine)').matches) return;
  const box = el.querySelector<HTMLElement>('[data-jump-first]') ?? el.querySelector<HTMLElement>('input:not([type="checkbox"]), textarea, select');
  box?.focus({ preventScroll: true });
}

export function JumpStrip({ hasPlan, shown, state }: { hasPlan: boolean; shown: boolean; state: JumpState }) {
  const { t } = useI18n();
  const [now, setNow] = useState<Part>('plan-start');
  useEffect(() => {
    if (!shown || typeof IntersectionObserver === 'undefined') return;
    // The part whose top is nearest under the menu is the one being read.
    const seen = new Map<string, number>();
    const io = new IntersectionObserver((list) => {
      for (const e of list) seen.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : Infinity);
      const best = [...seen].filter(([, top]) => top !== Infinity).sort((a, b) => Math.abs(a[1] - 120) - Math.abs(b[1] - 120))[0];
      if (best) setNow(best[0] as Part);
    }, { rootMargin: '-110px 0px -45% 0px' });
    for (const id of PLAN_PARTS) { const el = document.getElementById(id); if (el) io.observe(el); }
    return () => io.disconnect();
  }, [shown, hasPlan]);
  const names: Record<Part, string> = {
    'plan-start': t('jump.start'), 'plan-want': t('jump.want'), 'plan-prices': t('jump.prices'), 'plan-result': t('jump.plan'),
  };
  const [hint, setHint] = useState<string | null>(null);
  useEffect(() => {
    if (!hint) return;
    const k = window.setTimeout(() => setHint(null), 5000);
    return () => window.clearTimeout(k);
  }, [hint]);
  const go = (id: Part): void => {
    setNow(id);
    setHint(null);
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
    arrive(el);
  };
  const shortNames: Record<Part, string> = {
    'plan-start': t('jump.startShort'), 'plan-want': t('jump.wantShort'), 'plan-prices': t('jump.pricesShort'), 'plan-result': t('jump.planShort'),
  };
  const asked = state.mods > 0 || !!state.okay;
  // Each pill's second line: where that part stands. A part still waiting for the player is marked.
  const sub: Partial<Record<Part, { text: string; need?: boolean }>> = {
    ...(state.base ? { 'plan-start': { text: state.base } } : {}),
    'plan-want': asked ? { text: t(!state.okay ? 'jump.modsSet' : state.mods > 0 ? 'jump.modsPlus' : 'jump.modsOkay', { count: state.mods }) } : { text: t('jump.none'), need: true },
    ...(hasPlan ? {} : { 'plan-result': { text: t(state.running ? 'held.calc' : 'jump.notYet') } }),
  };
  return (
    <nav className="jump" aria-label={t('jump.label')}>
      <ol>
        {PLAN_PARTS.map((id, i) => {
          const off = id === 'plan-result' && !hasPlan;
          return (
            <li key={id}>
              <a href={`#${id}`} className={now === id ? 'on' : undefined} aria-current={now === id ? 'step' : undefined}
                aria-disabled={off || undefined} title={off ? t('jump.planWait') : undefined}
                onClick={(e) => { e.preventDefault(); if (off) setHint(t(state.running ? 'jump.planWait' : asked ? 'jump.tapPlanRun' : 'jump.tapPlan')); else go(id); }}>
                <span className={`jump-n${sub[id]?.need ? ' need' : ''}`} aria-hidden="true">{i + 1}</span>
                <span className="jump-words">
                  <span className="jump-name">{names[id]}</span><span className="jump-short">{shortNames[id]}</span>
                  {sub[id] && <span className={`jump-sub${sub[id]?.need ? ' need' : ''}`}>{sub[id]?.text}</span>}
                </span>
              </a>
            </li>
          );
        })}
      </ol>
      <p className="jump-hint" role="status">{hint}</p>
    </nav>
  );
}
