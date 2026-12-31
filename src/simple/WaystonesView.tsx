// The Waystones tab: a fixed guide (the maintainer's call, 2026-12-02), not a solver. Pick a tier and what you
// farm; each step shows a waystone before and after, the items it uses with their pictures and today's prices,
// and the modifiers it removes or adds marked with a glowing box. The waystones drawn are examples made from the
// tier's real modifiers (src/simple/waystones.ts).
import { useState } from 'react';
import type { Engine } from '../lib/engine.ts';
import type { Rates } from '../lib/currency.ts';
import { formatIn, pickUnit } from '../lib/currency.ts';
import { PREFS_PREFIX } from '../lib/currencyPrefs.ts';
import { currencyArtUrl } from './art.ts';
import {
  GOALS, TIERS, countKind, guideFor, guideTotal, lootTotals, modsForTier, stepPrice, tierArtUrl,
  type ExampleWaystone, type Goal, type GuideStep,
} from './waystones.ts';
import { useI18n } from './I18n.tsx';

const FORM_KEY = `${PREFS_PREFIX}simple.waystones.guide`;

function readForm(): { tier: number; goal: Goal } {
  try {
    const o = JSON.parse(localStorage.getItem(FORM_KEY) ?? 'null') as { tier?: unknown; goal?: unknown } | null;
    return {
      tier: TIERS.includes(o?.tier as number) ? o!.tier as number : 15,
      goal: GOALS.includes(o?.goal as Goal) ? o!.goal as Goal : 'rarity',
    };
  } catch { return { tier: 15, goal: 'rarity' }; }
}

export interface WaystonesViewProps {
  readonly eng: Engine;
  readonly rates: Rates;
  readonly open: boolean;
}

export function WaystonesView({ eng, rates, open }: WaystonesViewProps) {
  const T = useI18n();
  const [form, setForm] = useState(readForm);
  const set = (p: Partial<typeof form>): void => {
    const next = { ...form, ...p };
    setForm(next);
    try { localStorage.setItem(FORM_KEY, JSON.stringify(next)); } catch { /* private mode: not remembered */ }
  };
  const steps = guideFor(form.tier, form.goal, eng.prices);
  const noReroll = !steps.some((s) => s.kind === 'chaos-omens');
  const prices = steps.map((s) => stepPrice(s, eng.prices));
  const total = guideTotal(steps, eng.prices);
  const unit = (x: number) => formatIn(pickUnit(x, rates), x);
  const pool = modsForTier(form.tier).length;
  const meta = eng.prices.meta;

  return (
    <div className="s-way" hidden={!open}>
      <h2 className="s-way-title">{T.t('way.title')}</h2>
      <p className="s-muted">{T.t('way.lede')}</p>

      <section className="s-way-uses" aria-label={T.t('way.uses')}>
        {GOALS.map((g) => (
          <button key={g} className={`s-way-use${form.goal === g ? ' on' : ''}`} aria-pressed={form.goal === g} onClick={() => set({ goal: g })}>
            <strong>{T.t(`way.goal.${g}`)}</strong>
            <span>{T.t(`way.goal.${g}.what`)}</span>
            <span className="s-fine">{T.t(`way.goal.${g}.for`)}</span>
          </button>
        ))}
      </section>
      <p className="s-fine">{T.t('way.uses.source')}</p>

      <div className="s-way-go">
        <label>{T.t('way.tier')}
          <select value={form.tier} onChange={(e) => set({ tier: Number(e.target.value) })}>
            {TIERS.map((n) => <option key={n} value={n}>{T.t('way.tierN', { n: String(n) })}</option>)}
          </select>
        </label>
        {meta?.generated && <span className="s-fine">{T.t('way.prices', { date: meta.updated ?? meta.generated })}</span>}
      </div>

      <ol className="s-way-steps">
        {steps.map((s, i) => (
          <li key={i} className="s-card s-way-step">
            <div className="s-way-step-head">
              <span className="s-way-num">{i + 1}</span>
              <strong>{T.t(`way.step.${s.kind}${s.kind === 'exalt' && s.uses[0]!.count > 1 ? '.fill' : ''}`, { goal: T.t(`way.goal.${s.into ?? form.goal}`) })}</strong>
              <span className="s-way-price">{prices[i] !== undefined ? unit(prices[i]) : T.t('way.noPrice')}</span>
            </div>
            <div className="s-way-flow">
              <WaystoneCard tier={form.tier} w={s.before} marks={s.removed} kind="out" note={s.removed.length ? T.t(`way.note.${s.kind}.before`, { goal: T.t(`way.goal.${s.into ?? form.goal}`) }) : undefined} />
              <StepArrow step={s} tier={form.tier} goal={form.goal} pool={pool} />
              <WaystoneCard tier={form.tier} w={s.after} marks={s.added} kind="new" note={T.t(`way.note.${s.kind}.after`, { goal: T.t(`way.goal.${s.into ?? form.goal}`), n: String(s.added.length) })} />
            </div>
          </li>
        ))}
      </ol>
      {noReroll && steps.length > 0 && <p className="s-fine">{T.t('way.noOmens')}</p>}
      <p className="s-card s-way-total">
        {total.missing.length === 0 ? T.t('way.total', { cost: unit(total.cost) })
          : total.cost > 0 ? T.t('way.totalSome', { cost: unit(total.cost), missing: total.missing.join(', ') })
          : T.t('way.totalMissing')}{' '}
        <span className="s-fine">{T.t('way.examples')}</span>
      </p>
    </div>
  );
}

/** The strip that switches between gear and waystones. */
function StepArrow({ step, tier, goal, pool }: { step: GuideStep; tier: number; goal: Goal; pool: number }) {
  const T = useI18n();
  const kind = step.into ?? 'rarity';
  return (
    <div className="s-way-arrow">
      <div className="s-way-items">
        {step.uses.map((u) => {
          const src = currencyArtUrl(u.name);
          return (
            <span key={u.name} className="s-way-item" title={u.name}>
              {src ? <img src={src} alt={u.name} width={48} height={48} loading="lazy" /> : <span className="s-way-noart">{u.name}</span>}
              {u.count > 1 && <span className="s-way-count" aria-label={`× ${u.count}`}>{u.count}</span>}
            </span>
          );
        })}
      </div>
      <div className="s-way-uses-names">{step.uses.map((u) => (u.count > 1 ? `${u.count} × ${u.name}` : u.name)).join(' + ')}</div>
      <svg width="140" height="16" viewBox="0 0 140 16" aria-hidden="true"><path d="M2 8h128" stroke="currentColor" strokeWidth="2" /><path d="M126 2l10 6-10 6" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
      <div className="s-fine">
        {T.t(`way.does.${step.kind}`, { goal: T.t(`way.goal.${kind}`), n: String(countKind(tier, kind)), total: String(pool) })}
        {step.kind === 'chaos-omens' && goal === 'waystones' && <> {T.t('way.why.waystones', { goal: T.t(`way.goal.${kind}`) })}</>}
      </div>
    </div>
  );
}

function WaystoneCard({ tier, w, marks, kind, note }: { tier: number; w: ExampleWaystone; marks: readonly number[]; kind: 'out' | 'new'; note: string | undefined }) {
  const T = useI18n();
  const art = tierArtUrl(tier);
  return (
    <div className={`s-way-stone ${w.rarity}`}>
      <div className="s-way-stone-head">
        {art && <img src={art} alt="" width={52} height={52} loading="lazy" />}
        <span>{w.rarity === 'normal' ? T.t('way.white', { n: String(tier) }) : T.t('way.rare', { n: String(w.mods.length) })}</span>
      </div>
      {w.mods.length === 0 && <div className="s-fine">{T.t('way.noMods')}</div>}
      {w.mods.map((m, i) => (
        <div key={m.id} className={`s-way-line${marks.includes(i) ? ` glow-${kind}` : ''}`}>
          <span className={`s-way-side ${m.side}`}>{m.side === 'prefix' ? 'P' : 'S'}</span>
          <span>{m.lines[0]} <span className="s-fine">· {T.t(`way.loot.${m.loot.kind}`, { v: String(m.loot.value) })}</span></span>
          {marks.includes(i) && <span className={`s-way-tag ${kind}`}>{T.t(kind === 'out' ? 'way.tag.removed' : 'way.tag.new')}</span>}
        </div>
      ))}
      {note && <div className={`s-way-callout ${kind}`}>{note}</div>}
      <div className="s-way-totals">
        {lootTotals(w).map((t) => <span key={t.kind}>{T.t(`way.total.${t.kind}`, { v: String(t.value) })}</span>)}
        {w.mods.length === 0 && <span>{T.t('way.total.none')}</span>}
      </div>
    </div>
  );
}
