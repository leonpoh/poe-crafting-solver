// "You'll probably get something better": under a plan's cost, what the craft really lands as (src/lib/finishes.ts).
// The plan is asked for the lowest rolls a player accepts, so its cost buys a better item than the one asked for most of
// the time (the maintainer's call, 2026-12-22). One point first, in a sentence and a picture; every mod's
// chance of each tier is behind a click, a row a mod and a column a tier (the maintainer's call, 2026-12-27).
import { Fragment, type CSSProperties } from 'react';
import type { TargetInput } from '../lib/engineTypes.ts';
import type { Finishes } from '../lib/finishes.ts';
import { ItemCard, type CardItem } from './ItemCard.tsx';
import { askedCard, finishCard, landedRange, percent, shortName, type ModsById } from './finishWords.ts';
import { useI18n } from './I18n.tsx';

/** Below this share of crafts beating the ask, there is nothing to say. */
export const WORTH_SAYING = 0.05;

export function LikelyResult({ finishes, asked, targets, mods, quality, estimate }: {
  finishes: Finishes; asked: CardItem; targets: readonly TargetInput[]; mods: ModsById;
  /** The item's quality line, when `mods` and `asked` count it. */
  quality?: string | undefined;
  /** Some of the odds the plan is played with are assumed weights. */
  estimate: boolean;
}) {
  const T = useI18n();
  const { t } = T;
  const { better, typical, odds, runs } = finishes;
  if (better < WORTH_SAYING) return null;
  const lit = better >= 0.95 ? 10 : Math.max(1, Math.round(better * 10));
  const withQuality = (c: CardItem): CardItem => (quality ? { ...c, properties: [quality] } : c);
  const tierAsked = new Map(targets.map((x) => [x.modId, x.tierDisplay]));
  const beats = typical.some((l) => l.tier < (tierAsked.get(l.modId) ?? 0));
  const sideOf = (id: string): string => (mods.get(id)?.type === 'suffix' ? 'su' : 'pr');
  // Every tier any of the mods landed on, down to the lowest: a mod that can't land on one of them has a dash there.
  const lowest = Math.max(1, ...odds.flatMap((o) => o.tiers.map((x) => x.tier)));
  const columns = Array.from({ length: lowest }, (_, i) => lowest - i);

  return (
    <section className="s-card s-likely" aria-label={t(better > 0.5 ? 'av.title' : 'av.titleMight')}>
      <div className="s-lk-glance">
        <div>
          <h3 className="s-lk-big">{t(better > 0.5 ? 'av.title' : 'av.titleMight')}</h3>
          <p className="s-lk-plain">{lit === 10 ? t('av.ledeAll') : t('av.lede', { n: lit })}</p>
          <ul className="s-lk-ten" aria-hidden="true">
            {Array.from({ length: 10 }, (_, i) => <li key={i} className={i < lit ? undefined : 'no'}>{asked.art && <img src={asked.art} alt="" loading="lazy" />}</li>)}
          </ul>
          <p className="s-lk-tenkey"><span>{t('av.tenBetter', { n: lit })}</span>{lit < 10 && <span>{t('av.tenNot', { n: 10 - lit })}</span>}</p>
        </div>
        {beats && (
          <div className="s-lk-pair">
            <div><h4>{t('av.asked')}</h4><ItemCard item={withQuality(askedCard(asked, T.lang))} /></div>
            <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 16h23M18 7l9 9-9 9" /></svg>
            <div><h4>{t('av.typical')}</h4><ItemCard item={withQuality(finishCard(typical, asked, mods))} /></div>
          </div>
        )}
      </div>
      <details className="s-fold">
        <summary>{t('av.all')}</summary>
        <h4>{t('av.odds')} <small>{t('av.oddsFrom', { n: T.num(runs) })}</small></h4>
        <div className="s-lk-scroll">
          <table className="s-lk-tiers" style={{ '--n': lowest } as CSSProperties}>
            <thead><tr><td />{columns.map((tier) => <th key={tier} scope="col">{t('av.tier', { tier })}</th>)}</tr></thead>
            <tbody>
              {odds.map((o) => (
                <tr key={o.modId} className={sideOf(o.modId)}>
                  <th scope="row">{shortName(o.modId, mods, T.lang)}{o.share < 0.995 && <small>{t('av.landed', { pct: percent(o.share) })}</small>}</th>
                  {columns.map((tier) => {
                    const at = o.tiers.find((x) => x.tier === tier);
                    if (!at) return <td key={tier} className="none">–</td>;
                    // Each half of a two-number mod stays whole where the cell wraps.
                    const range = landedRange({ modId: o.modId, tier }, mods).split(' / ');
                    return (
                      <td key={tier} style={{ '--w': at.share } as CSSProperties}>
                        <b>{percent(at.share)}</b>
                        <span>{range.map((r, i) => <Fragment key={i}>{i > 0 && ' / '}<i>{r}</i></Fragment>)}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>{t('av.foot')}{estimate && <> {t('av.estimate')}</>}</p>
      </details>
    </section>
  );
}
