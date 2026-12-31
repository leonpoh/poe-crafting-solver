// "Mods you don't want": the list a player crosses mods out of (section 2, "Anything except mods I don't want"), and the
// list under the plan that says which mods are okay to land. What the crossed-out list means for the solver is
// avoidMods.ts; this file only draws it.
import { useState } from 'react';
import type { EngineMod } from '../lib/engineTypes.ts';
import { flipMod, setAll, type AvoidList, type AvoidRow, type AvoidView, type Side } from './avoidMods.ts';
import { useI18n } from './I18n.tsx';
import { fillValues } from './ItemCard.tsx';
import { modName, modWords } from './words.ts';
import { tierNumbers } from '../lib/modTemplate.ts';

type Tab = Side | 'desecrated';
const SIDES = ['prefix', 'suffix'] as const;
/** The tiers "Okay from" offers for every mod at once; a mod with fewer tiers takes its lowest. */
const TIERS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

export const inTab = (r: AvoidRow, tab: Tab): boolean => (tab === 'desecrated' ? r.desecrated : !r.desecrated && r.side === tab);

export function AvoidMods({ list, view, odds, problem, onChange }: {
  list: AvoidList;
  view: AvoidView;
  /** Per side, the chance that one new mod from a plain Exalted Orb is okay; undefined where nothing can roll. */
  odds: Readonly<Record<Side, number | undefined>>;
  /** Why the craft can't be worked out with this list, in the page's language. */
  problem?: string | undefined;
  onChange: (next: AvoidList) => void;
}) {
  const T = useI18n();
  const { t } = T;
  const [picked, setPicked] = useState<Tab>('prefix');
  const tabs = (['prefix', 'suffix', 'desecrated'] as const).filter((x) => view.rows.some((r) => inTab(r, x)));
  const tab = tabs.includes(picked) ? picked : tabs[0];
  if (!tab) return null;
  const rows = view.rows.filter((r) => inTab(r, tab));
  const numbers = (m: EngineMod, x: EngineMod['tiers'][number]): string => tierNumbers(x.text ?? m.text, x.values, (a, b) => t('range.pair', { a, b }));
  const name: Record<Tab, string> = { prefix: t('browse.prefixes'), suffix: t('browse.suffixes'), desecrated: t('browse.desecrated') };
  return (
    <div className="av">
      <h3>{t('avoid.title')}</h3>
      <p className="s-muted">{t('avoid.lede')}</p>
      <label className="av-all">{t('avoid.okayFrom')}
        <select value={list.tier} onChange={(e) => onChange({ ...list, tier: Number(e.target.value), own: {} })}>
          {TIERS.map((n) => <option key={n} value={n}>{n === 0 ? t('avoid.anyTier') : n === 1 ? t('avoid.tierOne') : t('avoid.tierUp', { tier: n })}</option>)}
        </select>
      </label>
      <div className="mb-tabs" role="tablist" aria-label={t('avoid.title')}>
        {tabs.map((x) => {
          const mine = view.rows.filter((r) => inTab(r, x));
          return (
            <button key={x} type="button" role="tab" aria-selected={tab === x} className="mb-tab" onClick={() => setPicked(x)}>
              {name[x]} <span className="mb-n">{t('avoid.count', { okay: mine.filter((r) => r.okay).length, all: mine.length })}</span>
            </button>
          );
        })}
      </div>
      {tab === 'desecrated' && <p className="s-fine">{t('avoid.desecrated')}</p>}
      <div className="av-tools">
        <button type="button" className="s-x" onClick={() => onChange(setAll(list, rows, true))}>{t('avoid.allOkay')}</button>
        <button type="button" className="s-x" onClick={() => onChange(setAll(list, rows, false))}>{t('avoid.crossAll')}</button>
      </div>
      <ul className="av-list" role="tabpanel" aria-label={name[tab]}>
        {rows.map((r) => (
          <li key={r.mod.id} className={`av-row${r.okay ? '' : ' no'}`}>
            <button type="button" className={`av-mod ${r.desecrated ? 'd' : r.side === 'prefix' ? 'p' : 's'}`} aria-pressed={!r.okay} onClick={() => onChange(flipMod(list, r))}>
              <span className="av-mark" aria-hidden="true">{r.okay ? '✓' : '✕'}</span>
              <span className="av-text">{modName(r.mod)}</span>
              <span className="s-sr">{r.okay ? t('avoid.okay') : t('avoid.no')}</span>
            </button>
            {!r.okay ? <span className="av-no" aria-hidden="true">{t('avoid.no')}</span> : r.mod.tiers.length > 1 && (
              <select aria-label={t('avoid.tierAria', { mod: modName(r.mod) })} value={r.tier}
                onChange={(e) => onChange({ ...list, own: { ...list.own, [r.mod.id]: Number(e.target.value) } })}>
                {r.mod.tiers.map((x) => (
                  <option key={x.display} value={x.display}>{x.display === r.mod.tiers.length ? t('tier.any', { range: numbers(r.mod, x) }) : t(x.display === 1 ? 'tier.best' : 'tier.orBetter', { tier: x.display, range: numbers(r.mod, x) })}</option>
                ))}
              </select>
            )}
          </li>
        ))}
      </ul>
      <div className="av-foot">
        <span>{t('avoid.odds')}</span>
        {SIDES.map((s) => {
          const p = odds[s];
          return p === undefined ? null : (
            <div key={s} className="av-odds">
              <span className={s === 'prefix' ? 'mc-prefix' : 'mc-suffix'}>{t(`avoid.side.${s}`)}</span>
              <span className="av-meter" aria-hidden="true"><i style={{ width: `${p * 100}%` }} /></span>
              <b>{T.pct(p)}</b>
            </div>
          );
        })}
        {SIDES.filter((s) => view.free[s]).map((s) => <p key={s} className="s-fine">{t(`avoid.free.${s}`)}</p>)}
        {problem && <p className="s-error" role="alert">{problem}</p>}
      </div>
    </div>
  );
}

/** A mod's line at the lowest tier that is okay, with its numbers ("+(26-30)% to Fire Resistance"). */
const lineAt = (mod: EngineMod, tier: number): string => {
  const at = mod.tiers.find((x) => x.display === tier);
  return at ? fillValues(at.text ?? mod.text, at.values).join(', ') : modWords(mod.text);
};

/** A mod you must have, at the tier asked. */
export interface MustHave { readonly mod: EngineMod; readonly side: Side; readonly tier: number }

/**
 * Under the plan: every mod that is okay to land, at its lowest okay numbers, to read a new roll against. The mods you must have
 * come first: the list says anything else is unwanted, and a Fire Resistance asked for was not on it (2026-12-30).
 */
export function OkayCheck({ view, open, must = [] }: { view: AvoidView; open: Readonly<Record<Side, number>>; must?: readonly MustHave[] }) {
  const { t } = useI18n();
  const sides = SIDES.filter((s) => open[s] > 0 && !view.free[s]);
  if (sides.length === 0) return null;
  return (
    <section className="s-card av-check">
      <h3>{t('avoid.checkTitle')}</h3>
      <p className="s-muted">{t('avoid.checkLede')}</p>
      {sides.map((s) => (
        <div key={s}>
          <h4 className={s === 'prefix' ? 'mc-prefix' : 'mc-suffix'}>{t(s === 'prefix' ? 'browse.prefixes' : 'browse.suffixes')}</h4>
          <ul>
            {[...must.filter((r) => r.side === s).map((r) => ({ ...r, desecrated: r.mod.source === 'desecrated' })), ...view.rows.filter((r) => r.side === s && r.okay)].map((r) => (
              <li key={r.mod.id} className={r.desecrated ? 'd' : s === 'prefix' ? 'p' : 's'}>
                <span>{lineAt(r.mod, r.tier)}</span> <span className="av-up">{r.tier === r.mod.tiers.length ? t('card.anyTier') : r.tier > 1 ? t('card.orBetter') : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {SIDES.filter((s) => open[s] > 0 && view.free[s]).map((s) => <p key={s} className="s-fine">{t(`avoid.free.${s}`)}</p>)}
    </section>
  );
}
