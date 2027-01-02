// "Three ways to get it" (the maintainer's design, 2026-12-27): on a fracture-first plan's step 0, roll the item, buy a base
// with the mod and fracture it, or buy one already fractured. Each bought way has its trade search and a price box, and
// says the most a base is worth before any price is typed. "Use this for Step 0" puts it in the plan (stepZeroWays.ts).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { loadGearTrade, type GearTrade } from '../lib/gearTrade.ts';
import type { ReadRates } from '../lib/listingPrice.ts';
import { tradeUrl } from '../lib/tradeLink.ts';
import { baseSearch, OTHERS_ON_FRACTURED, readPrice, type TypedPrice, type WantedBase } from './boughtBases.ts';
import type { StepZeroPrices } from './fractureFirst.ts';
import { rich, useI18n } from './I18n.tsx';
import { perUnit, PriceBox } from './PriceBox.tsx';
import { cheapestZeroWay, fractureSearch, MODS_TO_FRACTURE, wayCost, worthUnder, type BoughtWay, type ZeroWay } from './stepZeroWays.ts';

export type ZeroPrices = Readonly<Partial<Record<BoughtWay, TypedPrice>>>;

export interface StepZeroWaysProps {
  readonly want: WantedBase;
  /** The mod as the step's title names it. */
  readonly text: string;
  /** Rolling step 0, from the plan as solved: its cost, and how often its orb lands. */
  readonly rolled: number; readonly success: number;
  readonly orbs: StepZeroPrices;
  /** The runes each item needs (newBase.ts), and what they cost together. */
  readonly runes?: { readonly names: string; readonly cost: number } | undefined;
  readonly data: PatchData; readonly baseId: string; readonly level: number; readonly shown: string | undefined; readonly league: string | undefined;
  /** The least rune sockets each base to buy has (sockets.ts); absent: any. */
  readonly sockets?: number | undefined;
  readonly limits: { readonly prefixes: number; readonly suffixes: number };
  readonly rates: ReadRates;
  readonly money: (exalts: number) => string;
  /** What the whole plan costs with step 0 rolled. */
  readonly white: number;
  readonly prices: ZeroPrices; readonly setPrices: (p: ZeroPrices) => void;
  /** The way in the plan on the page, and the price it was put there at. */
  readonly using: { readonly way: BoughtWay; readonly price: number } | null;
  readonly onUse: (way: BoughtWay, price: number) => void; readonly onBack: () => void;
  /** Opens "Start from a bought base?"; absent where it isn't offered. */
  readonly onOther?: (() => void) | undefined;
}

export function StepZeroWays({ want, text, rolled, success, orbs, runes, data, baseId, level, shown, league, sockets, limits, rates, money, white, prices, setPrices, using, onUse, onBack, onOther }: StepZeroWaysProps) {
  const { t, game } = useI18n();
  const [trade, setTrade] = useState<GearTrade | null>(null);
  useEffect(() => {
    let live = true;
    loadGearTrade().then((x) => { if (live) setTrade(x); }, () => undefined);
    return () => { live = false; };
  }, []);
  const { modId, tierDisplay } = want;
  const { prefixes, suffixes } = limits;
  const found = useMemo(() => {
    if (!trade || !league) return null;
    const mod = { modId, tierDisplay };
    const link = (s: ReturnType<typeof baseSearch>) => s && { url: tradeUrl({ league, ...s.search, minSockets: sockets }), loose: s.loose };
    return { buy: link(fractureSearch(trade, data, baseId, mod, level, { prefixes, suffixes }, shown)), locked: link(baseSearch(trade, data, baseId, mod, 'fractured', level, shown)) };
  }, [trade, league, data, baseId, modId, tierDisplay, level, prefixes, suffixes, shown, sockets]);

  const per = perUnit(rates);
  const typed = (w: BoughtWay): number | undefined => readPrice(prices[w], per) ?? undefined;
  const runeWords = (times: number): string => (runes && runes.cost > 0 ? ` ${t(times > 1 ? 'total.runesEach' : 'total.runes', { rune: runes.names, cost: money(times * runes.cost) })}` : '');
  const costOf = (w: BoughtWay): number | undefined => { const x = typed(w); return x === undefined ? undefined : wayCost(w, x, orbs, runes?.cost); };
  const costs: Record<ZeroWay, number | undefined> = { roll: rolled, buy: costOf('buy'), locked: costOf('locked') };
  const any = costs.buy !== undefined || costs.locked !== undefined;
  const best = cheapestZeroWay(costs);
  const now: ZeroWay = using?.way ?? 'roll';
  const n = MODS_TO_FRACTURE;
  const annuls = OTHERS_ON_FRACTURED;

  const row = (w: ZeroWay, body: string, box?: ReactNode) => {
    const cost = costs[w];
    const under = w === 'roll' ? 0 : worthUnder(w, rolled, orbs, runes?.cost);
    return (
      <li className={any && best === w ? 'on' : ''} aria-current={now === w ? 'true' : undefined}>
        <div className="zw-what">
          <p className="zw-t">{t(`zw.${w}`)}</p>
          <p className="zw-d">{body}{w !== 'roll' && found?.[w]?.loose ? ` ${t('buy.loose')}` : ''}</p>
        </div>
        {box}
        <p className="zw-cost">
          {cost !== undefined ? <><b>{money(cost)}</b><span>{t(now === w ? 'zw.now' : any && best === w ? 'zw.cheapest' : 'zw.step')}</span></>
            : under > 0 && <span>{rich(t(w === 'buy' ? 'zw.underEach' : 'zw.under'), { cost: <strong>{money(under)}</strong> })}</span>}
        </p>
      </li>
    );
  };
  const box = (w: BoughtWay) => (
    <PriceBox price={prices[w]} set={(p) => setPrices({ ...prices, [w]: p })} rates={rates} what={`${game(text)}: ${t(`zw.${w}`)}`} url={found?.[w]?.url} noSearch={found !== null && !found[w]} />
  );
  const buyAt = typed('buy');
  const same = using !== null && best === using.way && typed(using.way) === using.price;

  return (
    <section className="zw" aria-labelledby="zw-h">
      <h3 id="zw-h">{t('zw.head')}</h3>
      <ul className="zw-list">
        {row('roll', t('zw.rollBody', { n: Math.round(1 / success) }))}
        {row('buy', buyAt === undefined ? t('zw.buyBody', { n }) : t('zw.buyCost', { n, bases: money(n * buyAt), orbs: money(n * orbs.fracturing) }) + runeWords(n), box('buy'))}
        {row('locked', costs.locked === undefined ? t('zw.lockedBody') : t('zw.lockedCost', { n: annuls, cost: money(annuls * orbs.annul) }) + runeWords(1), box('locked'))}
      </ul>
      {(any || using) && (
        <div className="zw-answer" role="status">
          <div>
            {same || (using && best === 'roll' && !any) ? (
              <><p className="zw-verdict">{t(`zw.using.${using.way}`)}</p><p className="s-muted">{t('zw.usingBody')}</p></>
            ) : best === 'roll' ? <p className="zw-verdict">{t('zw.pickRoll')}</p> : (
              <><p className="zw-verdict">{t(`zw.${best}`)}</p>
                <p className="s-muted">{rich(t('zw.drops'), { cost: <b>{money(white - rolled + costs[best]!)}</b>, white: money(white) })}</p></>
            )}
          </div>
          {best !== 'roll' && !same && <button type="button" className="s-primary" onClick={() => onUse(best, typed(best)!)}>{t('zw.use')}</button>}
          {using && <button type="button" className="s-secondary" onClick={onBack}>{t('zw.back')}</button>}
        </div>
      )}
      <p className="s-fine zw-fine">{t('zw.fine', { n, level })}{onOther && <> <button type="button" className="sc-link" onClick={onOther}>{t('zw.different')}</button></>}</p>
    </section>
  );
}

/** The cost card's one line about step 0's ways: what step 0 is of the total, and a link to the choices. */
export function StepZeroHint({ cost, onSee }: { cost: string; onSee: () => void }) {
  const { t } = useI18n();
  return <p className="s-muted zw-hint">{t('zw.hint', { cost })} <button type="button" className="sc-link" onClick={onSee}>{t('zw.see')}</button></p>;
}
