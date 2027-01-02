// "Sell it?" for a craft that can land better than asked: one of its results, a tier picked for each mod, one trade search
// and one price (the maintainer's call, 2026-12-27: "allow them to change the mods", in place of three prices for the worst,
// average and best result). It starts at a common result (`startTiers`, src/lib/sellPicks.ts) and says how many crafts are at
// least as good as the one picked: a price few of them reach is never called worth crafting, and never listed.
//
// Saving is PriceCheck.tsx's: the shared list, and the Profit crafts page when the price beats the cost. A result at least half
// of the crafts reach is saved as the craft's price, with its tiers; a rarer one only as the price of an item with those
// mods. A price of three typed before 2026-12-27 shows until a newer one is typed. The page never asks the trade site
// anything itself (GGG ToS §7); a player with the add-on fills the price with a press (FillPrice.tsx).
import { useEffect, useId, useMemo, useState } from 'react';
import { loadGearTrade, type GearTrade } from '../lib/gearTrade.ts';
import type { Finishes } from '../lib/finishes.ts';
import { agoWords, type PricedTiers, type SellSummary } from '../lib/sellPrice.ts';
import { askedTiers, COMMON, reachOf, startTiers, type Tiers } from '../lib/sellPicks.ts';
import { parsePrice } from '../lib/startingItem.ts';
import { sellSearch } from './sellSearch.ts';
import { craftSpec, raiseOf } from './sellQuality.ts';
import { askList, MAX_PRICE } from './sellList.ts';
import { landedRange, shortName, type ModsById } from './finishWords.ts';
import { rich, useI18n } from './I18n.tsx';
import { ShareProfit, profitText } from './ShareProfit.tsx';
import { boxText, FillPrice } from './FillPrice.tsx';
import type { PriceCheckProps } from './PriceCheck.tsx';

export interface SellPicksProps extends Omit<PriceCheckProps, 'costs' | 'bound'> {
  readonly bound: 'exact' | 'upper';
  readonly finishes: Finishes;
  readonly mods: ModsById;
}

type Saving = 'idle' | 'saving' | 'failed' | { readonly text: string | null; readonly noBase: boolean; readonly pays: boolean; readonly rare: boolean };

const same = (a: Tiers, b: Tiers): boolean => a.size === b.size && [...a].every(([id, tier]) => b.get(id) === tier);

export default function SellPicks({ data, baseId, baseName, targets, quality, sockets, league, rates, money, cost, bound, owned, onShare, describe, finishes, mods }: SellPicksProps) {
  const T = useI18n();
  const { t } = T;
  const boxId = useId();
  const asked = useMemo(() => askedTiers(targets), [targets]);
  const start = useMemo(() => startTiers(finishes, targets), [finishes, targets]);
  const [trade, setTrade] = useState<GearTrade | null>(null);
  /** What the shared list said, by the item asked about; null: it has no price. */
  const [listed, setListed] = useState<Readonly<Record<string, SellSummary | null>>>({});
  const [picked, setPicked] = useState<Tiers | null>(null);
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState<Saving>('idle');
  const [now, setNow] = useState(() => Date.now());

  const spec = useMemo(() => (league && targets.length > 0 ? craftSpec(data, baseId, league, targets, baseName, quality, sockets) : null), [data, baseId, baseName, league, targets, quality, sockets]);
  const specKey = spec ? JSON.stringify(spec) : '';
  const known = listed[specKey] ?? null;

  // The result last priced for this craft, where this plan still commonly lands it; a price with no tiers is for the lowest asked.
  const kept = useMemo<Tiers | null>(() => {
    if (!known || known.three) return null;
    if (!known.tiers) return asked;
    const was: Tiers = new Map(known.tiers);
    const fits = was.size === asked.size && [...asked].every(([id, tier]) => (was.get(id) ?? Infinity) <= tier);
    return fits && reachOf(finishes, targets, was) >= COMMON ? was : null;
  }, [known, asked, finishes, targets]);
  const tiers = picked ?? kept ?? start;
  const reach = useMemo(() => reachOf(finishes, targets, tiers), [finishes, targets, tiers]);
  const rare = reach < COMMON;

  // The item with the picked tiers: what the search asks for, and what a rare result's price is saved as.
  const item = useMemo(() => (league && spec ? craftSpec(data, baseId, league, targets.map((x) => ({ ...x, tierDisplay: tiers.get(x.modId)! })), baseName, quality, sockets) : null), [data, baseId, baseName, league, spec, targets, tiers, quality, sockets]);
  const itemKey = item ? JSON.stringify(item) : '';

  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(id); }, []);
  useEffect(() => {
    let live = true;
    loadGearTrade().then((x) => { if (live) setTrade(x); }, () => undefined);
    return () => { live = false; };
  }, []);
  const ask = picked ? item : spec;
  const askKey = picked ? itemKey : specKey;
  useEffect(() => {
    if (!ask || askKey in listed) return;
    let live = true;
    askList(ask).then((a) => { if (live && a) setListed((was) => ({ ...was, [askKey]: a.summary })); }, () => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- askKey stands for ask; `listed` only says it was asked before
  }, [askKey]);

  const search = useMemo(() => (trade && item && spec ? sellSearch(trade, data, item, raiseOf(data, spec, rates.orbs)) : null), [trade, item, spec, data, rates.orbs]);

  if (!spec || !item || !league || !Number.isFinite(cost)) return null;
  const divine = rates.divine ?? rates.orbs?.divine;
  // Divine orbs once the craft costs one, as the cost card reads.
  const inDiv = divine !== undefined && divine > 0 && cost >= divine;
  const perUnit = inDiv ? divine : 1;
  const unit = inDiv ? 'div' : 'ex';

  // The list's price for the very result picked: the craft's own, or one saved for an item with these mods.
  const own = listed[itemKey] ?? null;
  const old = picked === null && known?.three !== undefined;
  const shared = old || (known && kept && same(tiers, kept)) ? known : own && !own.three && !own.tiers ? own : null;
  const amount = typed === undefined ? undefined : parsePrice(typed);
  const mine = amount !== undefined && amount > 0 && amount * perUnit <= MAX_PRICE ? amount * perUnit : null;
  const price = typed === undefined ? shared?.price ?? null : mine;
  const bad = typed !== undefined && typed.trim() !== '' && mine === null;

  const profit = price === null ? 0 : price - cost;
  const pays = price !== null && profit > 0;
  // Below a cost known only as "at most", a loss isn't sure.
  const sure = pays || bound === 'exact';
  const about = (x: number, low: boolean) => rich(t(low ? 'cost.atLeast' : 'cost.about'), { cost: money(x) });
  const verdict = price === null ? 'pc.a.would' : pays ? (rare ? 'pc.p.lucky' : 'pc.a.worth') : sure ? 'pc.a.notWorth' : 'pc.a.cantTell';
  const tone = price === null || !sure || (pays && rare) ? '' : pays ? ' up' : ' down';

  const tenth = Math.round(reach * 10);
  const oneIn = reach > 0 ? Number((1 / reach).toPrecision(2)) : 0;
  const often = reach === 0 ? t('pc.p.none', { n: T.num(finishes.runs) })
    : reach >= 0.95 ? t('pc.p.all')
      : !rare ? t('pc.p.most', { n: tenth })
        : tenth >= 2 ? t('pc.p.onlyTenths', { n: tenth }) : t('pc.p.onlyOneIn', { n: T.num(oneIn) });

  const canSave = mine !== null && saving !== 'saving';
  const save = async (): Promise<void> => {
    if (mine === null) return;
    setSaving('saving');
    try {
      const paid = !owned && pays && !rare;
      const share = paid && onShare ? await onShare() : null;
      const at: PricedTiers | undefined = same(tiers, asked) ? undefined : [...tiers];
      const a = await (rare ? askList(item, { price: mine }) : askList(spec, { price: mine, tiers: at }, share ?? undefined));
      if (!a) { setSaving('failed'); return; }
      setListed((was) => ({ ...was, [rare ? itemKey : specKey]: a.summary }));
      setTyped(undefined);
      setNow((was) => Math.max(was, a.summary?.at ?? was));
      const told = share !== null && !a.noBase ? describe?.(share, tiers) : undefined;
      const text = told ? profitText({ ...told, cost: money(cost), atMost: bound === 'upper', price: money(mine), profit: money(mine - cost), often: reach >= 0.95 ? undefined : tenth }) : null;
      setSaving({ text, noBase: a.noBase, pays: paid, rare });
    } catch { setSaving('failed'); }
  };
  const pick = (modId: string, tier: number): void => {
    setPicked(new Map(tiers).set(modId, tier));
    // The price typed was for the other result.
    setTyped(undefined);
    setSaving('idle');
  };

  return (
    <section className="s-card s-pricecheck s-sellpicks" aria-label={t('pc.title')}>
      <h3 className="s-pc-title">{t('pc.title')}</h3>
      <div role="status">
        <p className={`s-lk-big${tone}`}>{t(verdict)}</p>
        {price !== null && (
          <div className="s-sp-sum">
            <div><span>{t('profit.colSells')}</span><b>{money(price)}</b></div>
            <i aria-hidden="true">−</i>
            <div><span>{t('pc.a.costs')}</span><b>{bound === 'upper' ? rich(t('cost.atMost'), { cost: money(cost) }) : money(cost)}</b></div>
            <i className="s-sp-eq" aria-hidden="true">=</i>
            <div className={`s-sp-keep${tone}`}>
              <span>{t(pays ? (rare ? 'pc.p.hit' : 'pc.a.make') : sure ? 'pc.a.lose' : 'pc.a.soFar')}</span>
              <b>{pays ? about(profit, bound === 'upper') : sure ? about(-profit, false) : <>−{money(-profit)}</>}</b>
            </div>
          </div>
        )}
        {price === null ? <p className="s-lk-plain">{t('pc.a.add')}</p>
          : !sure ? <p className="s-lk-plain">{rich(t('pc.cantTell'), { cost: money(cost), price: money(price) })}</p>
            : !pays && <p className="s-lk-plain">{t('pc.p.below')}</p>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="s-sp-grid">
          <div>
            <p className="s-sp-how">{t('pc.p.start')}</p>
            <ul className="s-sp-mods">
              {targets.map((x) => {
                const m = mods.get(x.modId);
                const at = tiers.get(x.modId)!;
                // The tiers the crafts landed it at, and the one asked for, lowest first.
                const seen = finishes.odds.find((o) => o.modId === x.modId)?.tiers.map((y) => y.tier) ?? [];
                const choices = [...new Set([x.tierDisplay, ...seen, at])].sort((a, b) => b - a);
                const of = x.slot === undefined ? null : targets.filter((y) => y.slot === x.slot);
                return (
                  <li key={x.modId} className={m?.source === 'desecrated' ? 'de' : m?.type === 'suffix' ? 'su' : 'pr'}>
                    <label htmlFor={`${boxId}-${x.modId}`}>{shortName(x.modId, mods, T.lang)}{of && of.length > 1 && <small> ({t('card.anyOf', { need: Math.min(of.length, x.need ?? 1), count: of.length })})</small>}</label>
                    <select id={`${boxId}-${x.modId}`} value={at} onChange={(e) => pick(x.modId, Number(e.target.value))}>
                      {choices.map((tier) => <option key={tier} value={tier}>{t('av.tier', { tier })}: {landedRange({ modId: x.modId, tier }, mods)}</option>)}
                    </select>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="s-sp-price">
            <label htmlFor={boxId}>{t('pc.p.price')}</label>
            <span className="s-sp-in">
              <input id={boxId} type="text" inputMode="decimal" value={typed ?? (shared ? boxText(shared.price / perUnit) : '')} aria-invalid={bad}
                onChange={(e) => { setTyped(e.target.value); setSaving('idle'); }} />
              {unit}
            </span>
            <FillPrice url={search?.url} rates={rates} text={typed ?? ''}
              onFill={(p) => { const v = boxText(p / perUnit); setTyped(v); setSaving('idle'); return v; }}>
              {search && <a href={search.url} target="_blank" rel="noopener noreferrer" aria-label={`${t('pc.p.search')} ${t('pc.newTab')}`}>{t('pc.p.search')} ↗</a>}
            </FillPrice>
            {bad && <p className="s-pc-problem" role="status">{t('pc.badPrice')}</p>}
            {typed === undefined && shared && (
              <p className="s-fine">{old ? t('pc.p.old', { ago: agoWords(shared.at, now, t) })
                : shared.players > 1 ? t('pc.typedMany', { ago: agoWords(shared.at, now, t), players: shared.players }) : t('pc.typedOne', { ago: agoWords(shared.at, now, t) })}</p>
            )}
          </div>
        </div>
        <p className={`s-sp-odds${rare ? ' low' : ''}`} role="status"><b>{often}</b>{rare ? <> {t('pc.p.fewNote')}</> : reach < 0.95 && <> {t('pc.p.rest')}</>}</p>
        <div className="s-sp-act">
          <button type="submit" className="s-primary" disabled={!canSave}>{t('pc.save')}</button>
          <p className="s-fine">{t('pc.a.asking')}{owned && <> {t('pc.owned')}</>}</p>
        </div>
      </form>
      {saving === 'saving' && <p className="s-fine" role="status">{t('pc.saving')}</p>}
      {saving === 'failed' && <p className="s-pc-problem" role="status">{t('pc.saveFailed')}</p>}
      {typeof saving === 'object' && (saving.text !== null ? <ShareProfit text={saving.text} /> : (
        <p className="s-fine" role="status">
          {t(saving.rare ? 'pc.p.savedRare' : saving.noBase ? 'pc.savedNoBase' : owned || saving.pays ? 'pc.savedOnly' : bound === 'upper' ? 'pc.savedCantTell' : 'pc.saved')}
        </p>
      ))}
    </section>
  );
}
