// A price the player types for a base, in exalts, chaos or divines, with its trade search and "Fill in the price" (one
// press, one search: FillPrice.tsx). Shared by "Start from a bought base?" and step 0's three ways.
import type { ReadRates } from '../lib/listingPrice.ts';
import { bestUnit, readPrice, type PriceUnit, type TypedPrice } from './boughtBases.ts';
import { boxText, FillPrice } from './FillPrice.tsx';
import { useI18n } from './I18n.tsx';

export const PRICE_UNITS: readonly (readonly [PriceUnit, string])[] = [['exalt', 'ex'], ['chaos', 'chaos'], ['divine', 'div']];

/** What one of each unit is worth in exalted orbs; undefined where it has no rate. */
export const perUnit = (rates: ReadRates): Record<PriceUnit, number | undefined> => ({ exalt: 1, chaos: rates.chaos ?? rates.orbs?.chaos, divine: rates.divine ?? rates.orbs?.divine });

export function PriceBox({ price, set, rates, what, url, noSearch }: {
  price: TypedPrice | undefined; set: (p: TypedPrice) => void; rates: ReadRates;
  /** What is priced, for a screen reader: "Price with {what}". */
  what: string;
  /** The trade search, or undefined where there is none (`noSearch`: said) or it is still loading. */
  url: string | undefined; noSearch: boolean;
}) {
  const { t, game } = useI18n();
  const per = perUnit(rates);
  const p: TypedPrice = price ?? { text: '', unit: per.divine ? 'divine' : 'exalt' };
  return (
    <div className="fb-price">
      <span className="bi-in">
        <input type="text" inputMode="decimal" aria-label={t('fb.priceOf', { mod: what })} placeholder={t('fb.price')} value={p.text} onChange={(e) => set({ ...p, text: e.target.value })} />
        <select aria-label={t('fb.unitOf', { mod: what })} value={p.unit} onChange={(e) => set({ ...p, unit: e.target.value as PriceUnit })}>
          {PRICE_UNITS.filter(([u]) => per[u]).map(([u, words]) => <option key={u} value={u}>{words}</option>)}
        </select>
      </span>
      {url ? (
        <FillPrice url={url} rates={rates} text={p.text} what={game(what)}
          onFill={(x) => { const unit = bestUnit(x, per); const text = boxText(x / (per[unit] ?? 1)); set({ text, unit }); return text; }}>
          <a className="fb-link" href={url} target="_blank" rel="noopener noreferrer" aria-label={`${t('buy.search')}: ${game(what)}`}>{t('buy.search')} ↗</a>
        </FillPrice>
      ) : <span className="fb-link fb-roll">{noSearch ? t('fb.noSearch') : ''}</span>}
      {readPrice(price, per) === null && <p className="s-pc-problem" role="status">{t('buy.bad')}</p>}
    </div>
  );
}
