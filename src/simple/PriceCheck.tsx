// "Sell it?": what the finished craft sells for, typed by the player, and what that means against what it costs (the
// maintainer's call, 2026-12-18, replacing the price check extension: "solver find the cost, then someone inputs the
// trade price, then if it's profitable we put it into the profit craft page"). The card links the craft's exact trade
// search (gearTrade.ts, tradeLink.ts); the player opens it, reads the cheapest listing and types its price here. The
// page never asks the trade site anything itself (GGG ToS §7); the player's own add-on can, on a press (FillPrice.tsx).
//
// A saved price goes to the shared price list (server/sellPrices.mjs) with its time, for every player who opens the
// craft; and when the plan on screen costs less to make than that price, the plan is saved, and a
// button shares the craft in the Discord's #profit-crafts (ShareProfit.tsx, 2026-12-29). The server still keeps its list of
// crafts that pay (server/profitListings.mjs, which reads the cost off the saved plan), though no page shows it.
// A typed price can be a mistake or a joke: the list shows how many players typed one and when, and hides a price far
// from the others once three players have typed one (sellPrices.mjs `summaryOf`).
//
// This is the one-price card: for a craft that always lands the same item, and one whose results can't be played out. A
// craft that can land better than asked lets the player pick the tiers it is priced at (SellPicks.tsx, 2026-12-27).
//
// The answers: whether crafting it to sell pays (break-even first: trade shows asking prices, not sales), how often
// one craft costs less than it sells for, how many to craft in a row, and for a player who wants the item for
// themselves, crafting's spread against buying's one price. A cost that is only a bound says what it can and no more.
import { useEffect, useId, useMemo, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { loadGearTrade } from '../lib/gearTrade.ts';
import { sellSearch } from './sellSearch.ts';
import { agoWords, type ListingRates, type SellSpec, type SellSummary } from '../lib/sellPrice.ts';
import { craftSpec, raiseOf } from './sellQuality.ts';
import { askList, MAX_PRICE } from './sellList.ts';
import { parsePrice } from '../lib/startingItem.ts';
import { planRuns } from '../lib/profit.ts';
import { budgetFor, chanceWithin, inTen } from './budget.ts';
import { rich, useI18n } from './I18n.tsx';
import { ShareProfit, profitText } from './ShareProfit.tsx';
import { FillPrice, inBestUnit } from './FillPrice.tsx';

export interface PriceCheckProps {
  readonly data: PatchData;
  readonly baseId: string;
  /** The one base the craft is on ("Gold Amulet"), when the page knows it: the search asks for that base only. */
  readonly baseName?: string | undefined;
  readonly targets: readonly { readonly modId: string; readonly tierDisplay: number; readonly slot?: number; readonly need?: number }[];
  /** A ring's or an amulet's quality once finished, in percent. */
  readonly quality?: number | undefined;
  /** The item's rune sockets, where the craft is on a base with one more than usual (sockets.ts). */
  readonly sockets?: number | undefined;
  /** The league the price sheet is from: the search and the shared list are that league's. */
  readonly league: string | undefined;
  /** The divine orb's rate, for a price typed in divine orbs. */
  readonly rates: ListingRates;
  readonly money: (exalts: number) => string;
  /** What the whole craft costs (the cost card's number, its first base included), and how sure that is. */
  readonly cost: number;
  readonly bound: 'exact' | 'lower' | 'upper';
  /** What one craft costs played out, 100 equally likely values (budget.ts `craftCosts`); null when unknown. */
  readonly costs: readonly number[] | null;
  /** The craft starts from an item the player holds: no base is counted, and it is never listed. */
  readonly owned: boolean;
  /**
   * Save the plan on screen and give its link's id, so a craft that pays can be shared on Discord; null when it
   * can't be saved. Absent while the planner is still looking for a cheaper plan: the price is kept, not shared.
   */
  readonly onShare?: (() => Promise<string | null>) | undefined;
  /** The craft in words and its saved plan's link, for the Discord message; `tiers`: the result it was priced at. */
  readonly describe?: ((id: string, tiers?: ReadonlyMap<string, number>) => { what: string; link: string }) | undefined;
}

type Unit = 'divine' | 'exalt';
/** `pays`: the saved price beats the cost, as this card reads it. `text`: the Discord message, for a craft that pays whose
 *  plan was saved and whose base has a price (`noBase`: a free base makes any craft look like it pays). */
type Saving = { readonly state: 'idle' } | { readonly state: 'saving' }
  | { readonly state: 'saved'; readonly text: string | null; readonly noBase: boolean; readonly pays: boolean } | { readonly state: 'failed' };

/** 101 percentiles from 100 sorted, equally likely costs: what `planRuns` reads. */
function percentilesOf(costs: readonly number[]): number[] {
  return Array.from({ length: 101 }, (_, i) => costs[Math.min(costs.length - 1, Math.round((i * (costs.length - 1)) / 100))]!);
}

export default function PriceCheck({ data, baseId, baseName, targets, quality, sockets, league, rates, money, cost, bound, costs, owned, onShare, describe }: PriceCheckProps) {
  const T = useI18n();
  const { t } = T;
  const spec: SellSpec | null = useMemo(() => (league && targets.length > 0 ? craftSpec(data, baseId, league, targets, baseName, quality, sockets) : null), [data, baseId, baseName, league, targets, quality, sockets]);
  const specKey = spec ? JSON.stringify(spec) : '';
  const [search, setSearch] = useState<{ key: string; url: string; loose: boolean } | null>(null);
  const [shared, setShared] = useState<{ key: string; s: SellSummary } | null>(null);
  const divine = rates.divine ?? rates.orbs?.divine;
  const [unit, setUnit] = useState<Unit>(divine !== undefined && divine > 0 ? 'divine' : 'exalt');
  const [typed, setTyped] = useState('');
  const boxId = useId();
  const [saving, setSaving] = useState<Saving>({ state: 'idle' });
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(id); }, []);

  // The trade search for the finished item (sellSearch.ts): loaded with the stat ids the first time a card wants one.
  useEffect(() => {
    if (!spec) return;
    let live = true;
    loadGearTrade().then((trade) => {
      const found = live ? sellSearch(trade, data, spec, raiseOf(data, spec, rates.orbs)) : null;
      if (found) setSearch({ key: specKey, ...found });
    }, () => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- specKey stands for spec
  }, [specKey, data, rates.orbs]);

  // What the shared list already knows about this craft.
  useEffect(() => {
    if (!spec) return;
    let live = true;
    askList(spec).then((a) => { if (live && a?.summary) setShared({ key: specKey, s: a.summary }); }, () => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- specKey stands for spec
  }, [specKey]);

  if (!spec || !league) return null;
  const known = shared?.key === specKey ? shared.s : null;
  const ready = search?.key === specKey ? search : null;
  const perUnit = unit === 'divine' ? divine : 1;
  const amount = parsePrice(typed);
  const mine = amount !== undefined && amount > 0 && perUnit !== undefined && amount * perUnit <= MAX_PRICE ? amount * perUnit : undefined;
  const bad = typed.trim() !== '' && mine === undefined;
  // The answers read the price being typed, else the shared one.
  const price = mine ?? known?.price;
  // Shared only when it pays for sure: from a white base, a cost that is no floor, below the price.
  const pays = (p: number): boolean => !owned && bound !== 'lower' && Number.isFinite(cost) && p > cost;

  const save = async (): Promise<void> => {
    if (mine === undefined) return;
    setSaving({ state: 'saving' });
    try {
      const paid = pays(mine);
      const share = paid && onShare ? await onShare() : null;
      const a = await askList(spec, { price: mine }, share ?? undefined);
      if (!a) { setSaving({ state: 'failed' }); return; }
      if (a.summary) setShared({ key: specKey, s: a.summary });
      setTyped('');
      setNow(Date.now());
      const told = share !== null && !a.noBase ? describe?.(share) : undefined;
      const text = told ? profitText({ ...told, cost: money(cost), atMost: bound === 'upper', price: money(mine), profit: money(mine - cost) }) : null;
      setSaving({ state: 'saved', text, noBase: a.noBase, pays: paid });
    } catch { setSaving({ state: 'failed' }); }
  };

  return (
    <section className="s-card s-pricecheck" aria-label={t('pc.title')}>
      <h3 className="s-pc-title">{t('pc.title')}</h3>
      {known ? (
        <>
          <p className="s-pc-price">{rich(t('pc.sells'), { price: <b>{money(known.price)}</b> })}</p>
          <p className="s-fine">{known.players > 1 ? t('pc.typedMany', { ago: agoWords(known.at, now, t), players: known.players }) : t('pc.typedOne', { ago: agoWords(known.at, now, t) })}</p>
        </>
      ) : (
        <p className="s-muted">{t('pc.noneYet')}</p>
      )}

      {/* Two numbered steps in the order they are done (search, then type), the price box with its unit and Save in one
          row: the button sits where the eye and the pointer already are (Fitts), and the steps show how close it is. */}
      <form className="s-pc-type" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <ol className="s-pc-steps">
          {ready && (
            <li>
              <FillPrice url={ready.url} rates={rates} text={typed}
                onFill={(p) => { const b = inBestUnit(p, divine); setUnit(b.unit); setTyped(b.text); setSaving({ state: 'idle' }); return b.text; }}>
                <a href={ready.url} target="_blank" rel="noopener noreferrer" aria-label={`${t('pc.search')} ${t('pc.newTab')}`}>
                  {t('pc.search')} ↗
                </a>
              </FillPrice>
            </li>
          )}
          <li>
            <div className="s-pc-box">
              <label htmlFor={boxId}>{t('pc.typeLabel')}</label>
              <span className="s-pc-boxrow">
                <input id={boxId} type="text" inputMode="decimal" value={typed} onChange={(e) => { setTyped(e.target.value); setSaving({ state: 'idle' }); }}
                  placeholder={t('pc.typeHint')} aria-invalid={bad} />
                {divine !== undefined && divine > 0 && (
                  <select value={unit} onChange={(e) => setUnit(e.target.value === 'exalt' ? 'exalt' : 'divine')} aria-label={t('pc.unit')}>
                    <option value="divine">div</option>
                    <option value="exalt">ex</option>
                  </select>
                )}
                <button type="submit" className="s-primary" disabled={mine === undefined || saving.state === 'saving'}>{t('pc.save')}</button>
              </span>
            </div>
          </li>
        </ol>
      </form>
      {bad && <p className="s-pc-problem" role="status">{t('pc.badPrice')}</p>}
      {saving.state === 'saving' && <p className="s-fine" role="status">{t('pc.saving')}</p>}
      {saving.state === 'failed' && <p className="s-pc-problem" role="status">{t('pc.saveFailed')}</p>}
      {saving.state === 'saved' && (saving.text !== null ? <ShareProfit text={saving.text} /> : (
        <p className="s-fine" role="status">
          {t(saving.noBase ? 'pc.savedNoBase' : owned || bound === 'lower' || saving.pays ? 'pc.savedOnly' : bound === 'upper' ? 'pc.savedCantTell' : 'pc.saved')}
        </p>
      ))}

      {price !== undefined && <Answers price={price} cost={cost} bound={bound} costs={costs} money={money} owned={owned} loose={ready?.loose ?? false} />}
      {price === undefined && Number.isFinite(cost) && bound !== 'lower' && (
        <p className="s-fine">{rich(t('pc.breakEven'), { cost: <b>{money(cost)}</b> })}</p>
      )}
    </section>
  );
}

function Answers({ price, cost, bound, costs, money, owned, loose }: {
  price: number; cost: number; bound: PriceCheckProps['bound']; costs: readonly number[] | null;
  money: (ex: number) => string; owned: boolean; loose: boolean;
}) {
  const T = useI18n();
  const { t } = T;
  const [runsOpen, setRunsOpen] = useState(false);
  const exact = bound === 'exact' && costs !== null && costs.length > 0;
  const runs = useMemo(() => (runsOpen && exact && price > cost ? planRuns(percentilesOf(costs), cost, price) : null), [runsOpen, exact, costs, cost, price]);

  if (!Number.isFinite(cost)) return null;
  const b = (x: number) => <b>{money(x)}</b>;
  // A floor still being worked out: only a price below it can be called.
  if (bound === 'lower' && price >= cost) {
    return <div className="s-pc-answer" role="status"><p>{rich(t('pc.waiting'), { cost: b(cost) })}</p></div>;
  }
  // A ceiling: a price above it pays for sure, by at least the difference; below it nothing can be said.
  if (bound === 'upper' && price <= cost) {
    return <div className="s-pc-answer" role="status"><p>{rich(t('pc.cantTell'), { cost: b(cost), price: b(price) })}</p></div>;
  }
  const pays = price > cost;
  // Below a floor the loss is at least the difference: the cost is no average, so never "about".
  const floor = bound === 'lower';
  return (
    <div className="s-pc-answers" role="status">
      <div className={`s-pc-answer ${pays ? 's-pc-up' : 's-pc-down'}`}>
        <p className="s-pc-kicker">{t('pc.toSell')}</p>
        {pays ? (
          <>
            <p className="s-pc-head">{rich(t('pc.pays'), { cost: b(cost) })}</p>
            <p>{rich(t(bound === 'upper' ? 'pc.atLeastProfit' : 'pc.profit'), { price: b(price), cost: b(cost), profit: b(price - cost) })}</p>
          </>
        ) : (
          <>
            <p className="s-pc-head">{rich(t(floor ? 'pc.losesAtLeast' : 'pc.loses'), { loss: b(cost - price) })}</p>
            <p>{rich(t(floor ? 'pc.needsAtLeast' : 'pc.needs'), { price: b(price), cost: b(cost) })}</p>
          </>
        )}
        <p className="s-pc-asking">{t('pc.asking')}</p>
        {exact && <p>{t('pc.often', { odds: inTen(chanceWithin(costs, price), T), price: money(price) })}</p>}
        {exact && pays && (
          <details className="s-pc-runs" onToggle={(e) => setRunsOpen((e.target as HTMLDetailsElement).open)}>
            <summary>{t('pc.howMany')}</summary>
            {runs && runs.rows.length > 0 && (
              <div className="s-pc-tablewrap">
                <table>
                  <thead><tr><th>{t('pc.runCrafts')}</th><th>{t('pc.runAhead')}</th><th>{t('pc.runProfit')}</th><th>{t('pc.runBring')}</th></tr></thead>
                  <tbody>
                    {runs.rows.map((r) => (
                      <tr key={r.crafts} className={r.crafts === runs.best ? 's-pc-best' : undefined}>
                        <td>{r.crafts === runs.best ? t('pc.runBest', { n: r.crafts }) : r.crafts}</td>
                        <td>{inTen(r.ahead, T)}</td>
                        <td>{money(r.profit)}</td>
                        <td>{money(r.bankroll)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="s-fine">{t('pc.runNote', { price: money(price) })}</p>
          </details>
        )}
      </div>
      <p className="s-pc-own">
        <b>{t('pc.own')}</b>{' '}
        {pays
          ? (exact ? t('pc.ownCraft', { sure: money(budgetFor(costs, 0.9)), price: money(price) }) : t('pc.ownCraftBound'))
          : t(floor ? 'pc.ownBuyAtLeast' : 'pc.ownBuy', { price: money(price), cost: money(cost) })}
      </p>
      {loose && <p className="s-pc-asking">{t('pc.loose')}</p>}
      {owned && <p className="s-fine">{t('pc.owned')}</p>}
    </div>
  );
}
