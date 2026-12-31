// The Profit crafts page's list (RecipeLibrary's profit view, `#profit-crafts`): one framed row per craft players priced
// on trade (profitShared.ts), ranked by the page's sort, the item drawn as the library's cards draw it (bronze frame, the
// game's name plate, the base's picture, the mods with their P/S tags and colours), then what it costs to make, what it
// sells for as players typed it, the expected profit, and a box to type today's trade price when it moved.
import { useEffect, useId, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { costWords, namedIn, GRADES } from './recipes.ts';
import { ASKED, gradeTiers, type Entry, type Filters } from './libraryBrowse.ts';
import { baseArtUrl, currencyArtUrl } from './art.ts';
import { modAtTierOrBetter } from './libraryRanges.ts';
import { ImplicitRows } from './ItemCard.tsx';
import { bestGradeOf, profitOf, sellKey, signClass, signKnown, surelyPays, type Profit, type Sells } from './libraryProfit.ts';
import { agoWords, type PricedTiers, type SellSpec, type SellSummary, type ThreePrices } from '../lib/sellPrice.ts';
import { askList } from './sellList.ts';
import { loadGearTrade, type GearTrade } from '../lib/gearTrade.ts';
import { parsePrice } from '../lib/startingItem.ts';
import { sellSearch } from './sellSearch.ts';
import { formatIn } from '../lib/currency.ts';
import { useI18n } from './I18n.tsx';
import type { ReadRates } from '../lib/listingPrice.ts';
import { boxText, FillPrice } from './FillPrice.tsx';

const inDiv = (exalts: number, divine: number): string => formatIn({ key: 'divine', label: 'div', perExalt: divine }, exalts);
/** A profit with its sign, and "≥"/"≤" when it is a bound: one wording for the rows and the summary above them. */
const signedProfit = (p: Profit, divine: number): string =>
  `${p.bound === 'lower' ? '≥ ' : p.bound === 'upper' ? '≤ ' : ''}${p.profit >= 0 ? '+' : '−'}${inDiv(Math.abs(p.profit), divine)}`;
/** "38 to 96 div, depending on luck": the worst and the best case's prices behind an average, or its floor when one is missing. */
function lucky([worst, average, best]: ThreePrices, divine: number, t: (k: string, p?: Record<string, string>) => string): string {
  if (average === null || best === null) return t('profit.atLeastAvg');
  const lo = Math.min(worst, average, best);
  const hi = Math.max(worst, average, best);
  return t('profit.luck', { low: inDiv(lo, divine).replace(/\sdiv$/, ''), high: inDiv(hi, divine) });
}
const DIVINE_ART = currencyArtUrl('Divine Orb');
/** A sum of money with the Divine Orb's picture before it, as the game shows currency. */
function Money({ text }: { text: string }) {
  return <span className="pf-money">{DIVINE_ART && <img src={DIVINE_ART} alt="" width={22} height={22} />}{text}</span>;
}

export interface ProfitListProps {
  readonly entries: readonly Entry[];
  readonly data: PatchData;
  readonly filters: Filters;
  readonly sells: Sells | undefined;
  readonly now: number;
  /** Exalted orbs per Divine Orb, the page's rate: a price shows in divine even for a grade with no cost yet. */
  readonly divine?: number | undefined;
  /** What a trade listing's price is read with, for "Fill in the price". */
  readonly rates?: ReadRates | undefined;
  readonly onOpen: (e: Entry, gradeId: string, label: string) => void;
  /** Each row's finished item, keyed as `sellKey`: what its trade link searches and a typed price is saved under. */
  readonly specs?: ReadonlyMap<string, SellSpec>;
  /** A price typed on a row was saved: the shared list's summary after it. */
  readonly onPriced?: (key: string, summary: SellSummary) => void;
}

export function ProfitList({ entries, data, filters, sells, now, divine, rates, onOpen, specs, onPriced }: ProfitListProps) {
  const T = useI18n();
  const { t } = T;
  // The trade site's stat ids, for each row's trade link: loaded once the list shows.
  const [trade, setTrade] = useState<GearTrade | null>(null);
  useEffect(() => {
    let live = true;
    loadGearTrade().then((x) => { if (live) setTrade(x); }, () => undefined);
    return () => { live = false; };
  }, []);
  const gradeName = (id: string): string => {
    if (id === ASKED) return t('lib.asked');
    const g = GRADES.find((x) => x.id === id);
    return g ? namedIn(T, `grade.${g.id}`, g.label) : id;
  };
  return (
    <div className="pf-list">
      {entries.map((e, i) => {
        const g = bestGradeOf(e, filters, sells);
        const title = e.recipe ? namedIn(T, `recipe.${e.recipe.recipe.id}`, e.title) : e.title;
        const titleId = `pf-${e.key.replace(/[^A-Za-z0-9_-]/g, '-')}`;
        const tiers = g ? gradeTiers(data, e, g.id) : new Map<string, number>();
        const art = baseArtUrl(e.base || undefined);
        const sell = g && sells ? sells.get(sellKey(e, g.id)) : undefined;
        const spec = g ? specs?.get(sellKey(e, g.id)) : undefined;
        // The search the price was read from: at the tiers it was priced at, where those beat the ones asked for.
        const at = new Map(sell?.tiers);
        const search = spec && trade ? sellSearch(trade, data, { ...spec, mods: spec.mods.map(([id, tier, slot, need]) => [id, at.get(id) ?? tier, slot, need] as const) }) : null;
        const p = g && sells ? profitOf(e, g, sells) : null;
        // The grade's cost carries the rate its prices were read at; a grade not worked out yet reads the page's.
        const div = g?.cost?.divine ?? (divine !== undefined && divine > 0 ? divine : undefined);
        const signed = p && div ? signedProfit(p, div) : null;
        const open = g ? () => onOpen(e, g.id, gradeName(g.id)) : undefined;
        // The plate names the base, as the game's plate names a rare with no name of its own: the craft's long name is the
        // heading screen readers read, and in the plate it wrapped to four or five lines. The mods are listed underneath.
        const plate = e.base || title;
        const ret = p && g?.cost && g.cost.exalts > 0 ? Math.round((100 * p.profit) / g.cost.exalts) : null;
        return (
          <article key={e.key} className="pf-row" aria-labelledby={titleId}>
            <span className="pf-rank" aria-hidden="true">{i + 1}</span>
            {/* The item, drawn as the library's cards draw it (libraryFrame.css): bronze frame and corners, the game's name
                plate, the picture, base and item level, then the mods with their P/S tags and colours. */}
            <div className="lib-card pf-card">
              <header className="lib-band">
                <div className="lib-card-title"><h2 id={titleId}><span className="s-sr">{i + 1}. </span>{open ? <button type="button" className="lib-title-open" onClick={open}><span className="s-sr">{title}</span><span aria-hidden="true">{plate}</span></button> : <><span className="s-sr">{title}</span><span aria-hidden="true">{plate}</span></>}</h2></div>
              </header>
              <div className="lib-art">{art && <img src={art} alt={e.base} loading="lazy" onError={(ev) => { ev.currentTarget.parentElement?.classList.add('lib-art-missing'); }} />}</div>
              <div className="lib-ident">
                {e.base && e.base !== plate && <p className="lib-base">{e.base}</p>}
                <p className="lib-sub">{t('lib.ilvl')}: <b>{e.level}</b></p>
              </div>
              <ImplicitRows base={e.base || undefined} />
              <div className="ic-sep lib-sep" role="separator" aria-hidden="true"><span /></div>
              <ul className="lib-mods">
                {e.mods.map((m) => {
                  const tier = tiers.get(m.id);
                  const one = (tier !== undefined ? modAtTierOrBetter(data, m.id, tier, e.level) : null) ?? m.text;
                  // A group (fire, cold or lightning resistance): the first one's numbers, every one's name, and how many.
                  const words = m.anyOf ? one.replace(/to \w+ Resistance$/, m.text.replace(/^.*?(to .* Resistance)$/, '$1')) : one;
                  return (
                    <li key={m.key} className={m.desecrated ? 'mc-desecrated' : m.side === 'suffix' ? 'mc-suffix' : 'mc-prefix'}>
                      <span className="lib-tag" title={tier !== undefined ? t('lib.tierOrBetter', { tier }) : undefined}>{m.side === 'prefix' ? 'P' : 'S'}{tier ?? ''}</span>
                      <span className="lib-mod-text">{words}{m.anyOf && <small className="pf-anyof"> ({t('card.anyOf', { need: m.anyOf.need, count: m.anyOf.ids.length })})</small>}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="pf-info">
              <div className="pf-nums">
                <div className="pf-cell">
                  <span className="pf-label">{t('profit.colCost')}</span>
                  {g?.cost ? <b><Money text={costWords(g.cost, T)} /></b> : <b className="pf-none">{t('lib.work')}</b>}
                  {/* A listed craft is one plan (the grade the player asked for): say what its cost holds, not "Open it". */}
                  {g && <small>{g.id === ASKED ? t('profit.baseIn') : gradeName(g.id)}</small>}
                </div>
                <div className="pf-cell">
                  <span className="pf-label">{t(sell?.three ? 'profit.colSellsAvg' : 'profit.colSells')}</span>
                  {sell && div ? <><b><Money text={`${sell.three?.includes(null) ? '≥ ' : '~'}${inDiv(sell.price, div)}`} /></b><small>{sell.three && `${lucky(sell.three, div, t)} · `}{sell.tiers && `${t('profit.reached')} · `}{t('profit.checked', { ago: agoWords(sell.at, now, t) })}</small>
                    <span className={`pf-tag${sell.confirmed ? ' pf-ok' : ''}`}>{sell.confirmed ? t('profit.confirmed', { n: sell.players }) : sell.players > 1 ? t('profit.checkedBy', { n: sell.players }) : t('profit.unconfirmed')}</span></>
                    : <><b className="pf-none">{t('profit.notChecked')}</b><small>{t('profit.notCheckedWhy')}</small></>}
                  {/* The search that gives this number, beside it (proximity): checking it is how a row stays true. */}
                  {search && <a className="pf-trade" href={search.url} target="_blank" rel="noopener noreferrer" aria-label={`${t('profit.checkTrade')} ${t('pc.newTab')}`}>{t('profit.checkTrade')} ↗</a>}
                </div>
                {/* A bound on the wrong side of the price ("≤ +1 div") can't tell a profit from a loss: no colour, no caption saying which. */}
                <div className={`pf-cell pf-profit${p && signClass(p) ? ` ${signClass(p)}` : ''}`}>
                  <span className="pf-label">{t('profit.colProfit')}</span>
                  <b>{signed ? <Money text={signed} /> : '—'}</b>
                  <small>{p && signKnown(p) ? t(p.profit >= 0 ? 'profit.perCraft' : 'profit.lossPerCraft') : t('profit.unknown')}{ret !== null && p?.bound === 'exact' ? ` · ${t('profit.return', { pct: `${ret > 0 ? '+' : ''}${ret}` })}` : ''}</small>
                </div>
              </div>
              {/* One main action per row (Hick's law), full width and easy to hit; a newer price folds away under it. */}
              <div className="pf-actions">
                {open && <button type="button" className="s-primary pf-open" onClick={open}>{t('profit.open')}</button>}
                {g && spec && <PriceMoved spec={spec} rowKey={sellKey(e, g.id)} divine={div} url={search?.url} rates={rates} tiers={sell?.tiers} onPriced={onPriced} />}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

/**
 * "Price changed?": folded under a row's Open the plan, a box to type the craft's cheapest trade price today (the row's
 * Check on trade link sits by the price it updates). A craft priced as one of its results (SellPicks.tsx) keeps those tiers:
 * its link searches them, so the new price is for the same item.
 * Saved to the shared price list as this player's check (POST /api/profit/price, server/profitListings.mjs), so the
 * row shows it at once and every player sees it next.
 */
function PriceMoved({ spec, rowKey, divine, url, rates, tiers, onPriced }: {
  spec: SellSpec; rowKey: string; divine: number | undefined; tiers: PricedTiers | undefined;
  /** The row's trade search. */
  url: string | undefined; rates: ReadRates | undefined;
  onPriced: ((key: string, summary: SellSummary) => void) | undefined;
}) {
  const { t } = useI18n();
  const [typed, setTyped] = useState('');
  const boxId = useId();
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const amount = parsePrice(typed);
  const price = amount !== undefined && amount > 0 && divine !== undefined ? amount * divine : null;
  const ready = price !== null && state !== 'saving';
  const save = async (): Promise<void> => {
    if (!ready || price === null) return;
    setState('saving');
    try {
      const sum = (await askList(spec, { price, tiers }))?.summary;
      if (!sum) { setState('failed'); return; }
      onPriced?.(rowKey, sum);
      setTyped('');
      setState('saved');
    } catch { setState('failed'); }
  };
  return (
    <details className="pf-moved">
      <summary>{t('profit.moved')}</summary>
      <form onSubmit={(ev) => { ev.preventDefault(); void save(); }}>
        <div className="pf-moved-box">
          <label htmlFor={boxId}>{t('profit.movedLabel')}</label>
          <span className="pf-moved-row">
            <input id={boxId} type="text" inputMode="decimal" value={typed} aria-invalid={typed.trim() !== '' && price === null}
              onChange={(ev) => { setTyped(ev.target.value); setState('idle'); }} />
            <button type="submit" className="s-secondary" disabled={!ready}>{t('pc.save')}</button>
          </span>
        </div>
        {url && divine !== undefined && rates && (
          <FillPrice url={url} rates={rates} text={typed} onFill={(p) => { const v = boxText(p / divine); setTyped(v); setState('idle'); return v; }} />
        )}
        {state === 'saved' && <small role="status">{t('profit.movedSaved')}</small>}
        {state === 'failed' && <small role="status">{t('pc.saveFailed')}</small>}
      </form>
    </details>
  );
}

/** Above the list: how many of the crafts shown make money, the best one, and how many have a trade price yet. */
export function ProfitSummary({ entries, filters, sells }: { entries: readonly Entry[]; filters: Filters; sells: Sells }) {
  const T = useI18n();
  const { t } = T;
  let profitable = 0;
  let priced = 0;
  let best: { title: string; text: string } | undefined;
  let bestN = -Infinity;
  for (const e of entries) {
    const g = bestGradeOf(e, filters, sells);
    if (!g) continue;
    if (sells.get(sellKey(e, g.id))) priced++;
    const p = profitOf(e, g, sells);
    if (!p || !g.cost) continue;
    if (surelyPays(p)) profitable++;
    if (p.profit > bestN) {
      bestN = p.profit;
      best = { title: e.recipe ? namedIn(T, `recipe.${e.recipe.recipe.id}`, e.title) : e.title, text: signedProfit(p, g.cost.divine) };
    }
  }
  return (
    <div className="pf-summary" role="status">
      <div><span>{t('profit.sumProfitable')}</span><b>{t('profit.sumOf', { n: profitable, total: entries.length })}</b></div>
      <div><span>{t('profit.sumBest')}</span><b>{best ? <Money text={best.text} /> : '—'}</b>{best && <small>{best.title}</small>}</div>
      <div><span>{t('profit.sumPriced')}</span><b>{t('profit.sumOf', { n: priced, total: entries.length })}</b></div>
    </div>
  );
}
