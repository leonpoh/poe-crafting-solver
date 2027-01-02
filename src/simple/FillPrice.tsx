// "Fill in the price" beside a trade link (the maintainer's call, 2026-12-26: on a press, never by itself): the price
// add-on (extension/) runs that link's own search in the player's browser and the average of the cheapest listings
// goes in the box, where the player can still change it. Nothing is saved or sent by filling a box.
//
// Without the add-on (phones, and players who haven't installed it) the link shows alone, exactly as before; where a
// store has it, a line says so once per page (`GetFiller`).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { averageOfListings, type ListingsPrice, type ReadRates } from '../lib/listingPrice.ts';
import { checkWithHelper, watchHelper } from '../lib/priceHelper.ts';
import { searchOfUrl } from '../lib/tradeLink.ts';
import { STORE_LINKS } from './extensionStores.ts';
import { useI18n } from './I18n.tsx';
import { onPhone } from './overlayDownload.ts';

/** Whether the add-on is installed: it says hello when it loads and when asked. */
export function useFiller(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => watchHelper(setOn), []);
  return on;
}

type Problem = { readonly k: 'none' | 'unpriced' | 'blocked' | 'failed' } | { readonly k: 'rate'; readonly s: number };
type State = { readonly k: 'idle' } | { readonly k: 'busy' }
  /** `text`: what the box read once filled; a player's own number there is no longer the listings' average. */
  | { readonly k: 'found'; readonly used: number; readonly text: string; readonly chance?: ListingsPrice['chance']; readonly about: string }
  | { readonly k: 'problem'; readonly problem: Problem };

export interface FillPriceProps {
  /** The trade link beside the box. One button, one search: a card with several prices has a button for each (the
   *  maintainer's call, 2026-12-27: checks stay manual). */
  readonly url: string | null | undefined;
  readonly rates: ReadRates;
  /** Put the price (exalted orbs) in the box, and say what it then reads. */
  readonly onFill: (price: number) => string;
  /** What the box reads now. */
  readonly text: string;
  /** What is priced, for a screen reader, where several buttons share a page. */
  readonly what?: string;
  /** The trade link itself, shown beside the button. */
  readonly children?: ReactNode;
}

/** A price as a box shows it: three significant digits, never "1e-7". */
export const boxText = (x: number): string => {
  const n = Number(x.toPrecision(3));
  return n >= 1e-6 ? String(n) : n.toFixed(12).replace(/0+$/, '');
};
/** A price in the unit it reads best in, for a box with a unit picker: divine orbs once it is worth one. */
export const inBestUnit = (exalts: number, divine: number | undefined): { readonly text: string; readonly unit: 'divine' | 'exalt' } =>
  (divine !== undefined && divine > 0 && exalts >= divine ? { text: boxText(exalts / divine), unit: 'divine' } : { text: boxText(exalts), unit: 'exalt' });

export function FillPrice({ url, rates, onFill, text, what, children }: FillPriceProps) {
  const { t, tp, num } = useI18n();
  const on = useFiller();
  const [state, setState] = useState<State>({ k: 'idle' });
  const run = useRef<AbortController | null>(null);
  // The box as it is when the answer comes, not as it was at the press.
  const latest = useRef(onFill);
  useEffect(() => { latest.current = onFill; });
  // Another item, or the card gone: an answer still on its way is for the old one.
  useEffect(() => () => { run.current?.abort(); run.current = null; setState({ k: 'idle' }); }, [url]);

  const fill = async (): Promise<void> => {
    const search = url ? searchOfUrl(url) : null;
    if (!search) { setState({ k: 'problem', problem: { k: 'failed' } }); return; }
    const ctl = new AbortController();
    run.current = ctl;
    setState({ k: 'busy' });
    const r = await checkWithHelper(search.league, search.query, ctl.signal);
    if (ctl.signal.aborted) return;
    run.current = null;
    if (!r.ok) {
      setState({ k: 'problem', problem: r.error === 'rate' ? { k: 'rate', s: r.retryAfter ?? 60 } : { k: r.error === 'blocked' ? 'blocked' : 'failed' } });
      return;
    }
    const read = averageOfListings(r.listings, rates);
    const about = read && inBestUnit(read.price, rates.divine ?? rates.orbs?.divine);
    setState(read && about ? { k: 'found', used: read.used, text: latest.current(read.price), chance: read.chance, about: `${about.text} ${about.unit === 'divine' ? 'div' : 'ex'}` }
      : { k: 'problem', problem: { k: r.listings.length === 0 ? 'none' : 'unpriced' } });
  };

  if (!on || !url) return <>{children}</>;
  const label = t('fill.go');
  // Spans throughout: a tablet's price box sits inside a paragraph.
  return (
    <span className="fp">
      <span className="fp-row">
        <button type="button" className="fp-go" disabled={state.k === 'busy'} onClick={() => void fill()} {...(what && state.k !== 'busy' ? { 'aria-label': `${label}: ${what}` } : {})}>
          {state.k === 'busy' ? t('fill.busy') : label}
        </button>
        {children}
      </span>
      <span role="status">
        {state.k === 'found' && state.text === text && <span className="fp-found">{state.used === 1 ? t('fill.foundOne') : t('fill.found', { n: state.used })} {state.chance && <>{tp('fill.chance', state.chance.high, {
          n: state.chance.low === state.chance.high ? num(state.chance.high) : `${num(state.chance.low)}–${num(state.chance.high)}`, price: state.about })} </>}{t('fill.change')}</span>}
        {state.k === 'problem' && (
          <span className="fp-bad">
            {state.problem.k === 'rate' ? t('fill.rate', { s: state.problem.s }) : t(`fill.${state.problem.k}`)}
          </span>
        )}
      </span>
    </span>
  );
}

/** Where to get the add-on, for a player on a computer without it. Nothing until a store lists it. */
export function GetFiller() {
  const { t } = useI18n();
  const on = useFiller();
  if (on || STORE_LINKS.length === 0 || onPhone()) return null;
  return <> <a href="#tools">{t('fill.get')}</a></>;
}
