// The cost card's line per part, and each part's own list of what it costs (partCosts.ts works the numbers out).
import type { ReactNode } from 'react';
import { useI18n } from './I18n.tsx';
import { NEW_BASE, type CostLine } from './partCosts.ts';
import type { Rates } from '../lib/currency.ts';
import { moneyWords } from './money.ts';

export interface CostRow { readonly key: string; readonly label: string; readonly cost: string; readonly more?: string | undefined }

/** What the whole craft's cost is made of, a line each, and the whole below them. */
export function CostRows({ rows, total }: { rows: readonly CostRow[]; total: string }) {
  const { t } = useI18n();
  return (
    <ul className="pc-rows" data-testid="cost-rows">
      {rows.map((r) => <li key={r.key}><b>{r.label}</b><span className="pc-cost">{r.cost}</span>{r.more && <small>{r.more}</small>}</li>)}
      <li className="pc-all"><b>{t('parts.whole')}</b><span className="pc-cost">{total}</span></li>
    </ul>
  );
}

/** An amount as a list writes it: one used less than once in twenty crafts is there for its cost, so never "0". */
const amountOf = (c: number): string => {
  const n = Math.abs(c);
  const s = n < 0.05 ? n.toPrecision(1) : n < 10 ? (Math.round(n * 10) / 10).toString() : Math.round(n).toLocaleString('en');
  return c < 0 ? `−${s}` : s;
};

/** What a part costs, dearest first: in the unit its heading is in, and as fine as a cost of that size is written. */
export function PartCosts({ lines, cost, part, rates, inDivine, icon, nameOf }: {
  lines: readonly CostLine[];
  /** What the list adds up to; undefined for a list of amounts alone (an item bought partway). */
  cost: number | undefined;
  /** The part's number, as its heading says it; undefined for a craft done in one. */
  part: number | undefined;
  rates: Rates; inDivine: boolean;
  icon: (name: string) => ReactNode; nameOf: (name: string) => ReactNode;
}) {
  const { t } = useI18n();
  const per = rates.divine ?? 0;
  const div = inDivine && per > 0 && (cost ?? 0) >= per / 100;
  const one = div ? per : 1;
  const unit = div ? 'div' : 'ex';
  // A part under one divine is written to the hundredth, so its lines are too.
  const fine = div && (cost ?? 0) < one;
  const least = fine ? 0.01 : 0.1;
  const words = (x: number): string => (x < 0 ? `−${words(-x)}` : x < (one * least) / 2 ? t('parts.under', { cost: `${least} ${unit}` })
    : fine ? `${(x / one).toFixed(2)} ${unit}` : x < one ? `${(x / one).toFixed(1)} ${unit}` : moneyWords(x, rates, div));
  return (
    <div className="pc-list">
      <h3>{cost === undefined ? t('plan.buy') : part === undefined ? t('parts.costsOne') : t('parts.costs', { n: part })}</h3>
      <ul className="s-shop pc-items">
        {lines.map((x) => (
          <li key={`${x.name}${x.back ? '-back' : ''}`} data-base={x.name === NEW_BASE || undefined}>
            {icon(x.name)}
            <span className="s-times">{amountOf(x.count)}</span>
            <span className="s-shop-name">{x.back ? t('parts.fluxBack', { flux: x.name }) : nameOf(x.name)}</span>
            {x.cost !== undefined && <span className="pc-cost">{words(x.cost)}</span>}
          </li>
        ))}
      </ul>
      {cost !== undefined && <p className="pc-sum"><span>{part === undefined ? t('parts.craft') : t('parts.sum', { n: part })}</span><span>{moneyWords(cost, rates, div)}</span></p>}
    </div>
  );
}
