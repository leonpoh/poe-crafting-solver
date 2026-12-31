// "Start from a bought base?" (the maintainer's design, 2026-12-27, mockup https://claude.ai/artifact/7joG7mrzNcymjt6LQaqHCd):
// under the cost card, "Find bases to fracture" lists the wanted mods a base can be bought with, each with a price box,
// "Fill in the price" (one press, one search: FillPrice.tsx) and a trade link. "Compare" works out what each priced
// base makes the craft cost, fractured first or not (boughtBases.ts, compareBases.ts), and says which to buy. The plan
// on screen stays until the player presses "Use this plan". Drawn on one plan's key: a new plan starts it closed.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { loadGearTrade, type GearTrade } from '../lib/gearTrade.ts';
import type { ReadRates } from '../lib/listingPrice.ts';
import { tradeUrl } from '../lib/tradeLink.ts';
import { baseSearch, buyableMods, kindsOf, wantsForged, OTHERS_ON_FRACTURED, readPrice, type BaseKind, type BoughtBase, type Shape, type TypedPrice, type Way } from './boughtBases.ts';
import type { BaseResult, CompareDeps } from './compareBases.ts';
import type { StageSpec } from './stageSpec.ts';
import { perUnit, PriceBox } from './PriceBox.tsx';
import { MiniCard, type MiniLine } from './MiniCard.tsx';
import { magicLimits } from '../../packages/engine/src/item.ts';
import type { Caps, ItemLook } from './StateStrip.tsx';
import { rich, useI18n } from './I18n.tsx';

/** A wanted mod a base can be bought with, as the card draws it. */
export interface BaseRow { readonly modId: string; readonly tierDisplay: number; readonly text: string; readonly side: 'prefix' | 'suffix'; readonly tier: NonNullable<MiniLine['tier']>; readonly orBetter: boolean;
  /** The tabs it is on: a Bloodforged mod is only ever bought fractured (boughtBases.ts `kindsOf`). */
  readonly kinds: readonly BaseKind[]; readonly forged?: true }
/** Which of the compared plans is on screen. */
export interface InUse { readonly modId: string; readonly kind: BaseKind; readonly shape: Shape }

export interface FindBasesProps<P> {
  readonly rows: readonly BaseRow[];
  readonly data: PatchData; readonly baseId: string; readonly level: number;
  /** The base the page shows ("Gold Amulet"): searched for by name, as the other trade links do. */
  readonly shown: string | undefined;
  readonly league: string | undefined;
  readonly look: ItemLook;
  readonly caps: Caps;
  readonly rates: ReadRates;
  readonly money: (exalts: number) => string;
  /** What the plan from a white base costs in all. */
  readonly white: number;
  /** What rolling a mod alone on a white base costs, the base included; null when it can't be told. */
  readonly roll: (row: BaseRow, signal: AbortSignal) => Promise<number | null>;
  readonly compare: (bases: readonly BoughtBase[], update: CompareDeps<StageSpec, P>['update'], signal: AbortSignal) => Promise<unknown>;
  readonly using: InUse | null;
  readonly onUse: (r: BaseResult<P> | null) => void;
  /** Open from the start: the player asked for it on step 0 (StepZeroWays.tsx). */
  readonly startOpen?: boolean;
}

const keyOf = (kind: BaseKind, modId: string): string => `${kind}|${modId}`;
const KINDS: readonly BaseKind[] = ['plain', 'fractured'];
const forgedRow = (r: BaseRow): boolean => r.forged === true;
const known = <P,>(r: BaseResult<P>): r is BaseResult<P> & { readonly cost: number } => (r.state === 'done' || r.state === 'soFar') && r.cost !== undefined;

export function FindBases<P>(props: FindBasesProps<P>) {
  const { rows, data, baseId, level, shown, league, look, caps, rates, money, white, using, onUse, startOpen = false } = props;
  const { t, tp } = useI18n();
  const [view, setView] = useState<'closed' | 'open' | 'busy' | 'done'>(startOpen ? 'open' : 'closed');
  const [kind, setKind] = useState<BaseKind>(rows.some(forgedRow) ? 'fractured' : 'plain');
  const [prices, setPrices] = useState<Readonly<Record<string, TypedPrice>>>({});
  const [rolls, setRolls] = useState<ReadonlyMap<string, number | null>>(new Map());
  /** The rows dearest to roll first, set once every roll is in and never while a price is being typed. */
  const [order, setOrder] = useState<readonly string[] | null>(null);
  const [trade, setTrade] = useState<GearTrade | null>(null);
  const [got, setGot] = useState<{ readonly results: readonly BaseResult<P>[]; readonly fraction: number }>({ results: [], fraction: 0 });
  const [stopped, setStopped] = useState(false);
  const run = useRef<AbortController | null>(null);
  const answer = useRef<HTMLDivElement | null>(null);
  useEffect(() => () => run.current?.abort(), []);

  const opened = view !== 'closed';
  const latest = useRef({ rows, roll: props.roll, prices });
  useEffect(() => { latest.current = { rows, roll: props.roll, prices }; });
  useEffect(() => {
    if (!opened) return undefined;
    const ctl = new AbortController();
    loadGearTrade().then((x) => { if (!ctl.signal.aborted) setTrade(x); }, () => undefined);
    void (async () => {
      const costs = new Map<string, number | null>();
      for (const row of latest.current.rows) {
        const cost = await latest.current.roll(row, ctl.signal);
        if (ctl.signal.aborted) return;
        costs.set(row.modId, cost);
        setRolls(new Map(costs));
      }
      if (Object.values(latest.current.prices).some((p) => p.text.trim() !== '')) return;
      setOrder([...costs].sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).map(([id]) => id));
    })();
    return () => ctl.abort();
  }, [opened]);

  const per = useMemo(() => perUnit(rates), [rates]);
  const urls = useMemo(() => {
    const out = new Map<string, { readonly url: string; readonly loose: boolean }>();
    if (!trade || !league) return out;
    for (const row of rows) for (const k of row.kinds) {
      const found = baseSearch(trade, data, baseId, row, k, level, shown, caps);
      if (found) out.set(keyOf(k, row.modId), { url: tradeUrl({ league, ...found.search }), loose: found.loose });
    }
    return out;
  }, [trade, league, rows, data, baseId, level, shown, caps]);

  const priceAt = (k: BaseKind, modId: string) => readPrice(prices[keyOf(k, modId)], per);
  const priced = (k: BaseKind): BoughtBase[] => rows.filter((r) => r.kinds.includes(k)).flatMap((r) => {
    const price = priceAt(k, r.modId);
    return typeof price === 'number' ? [{ modId: r.modId, tierDisplay: r.tierDisplay, kind: k, price }] : [];
  });
  const bases = KINDS.flatMap(priced);
  const ordered = order ? [...rows].sort((a, b) => order.indexOf(a.modId) - order.indexOf(b.modId)) : rows;
  const forged = rows.find(forgedRow);
  const rowOf = (modId: string): BaseRow | undefined => rows.find((r) => r.modId === modId);
  const nameOf = (r: { readonly base: BoughtBase; readonly way: Way }): string => t(`fb.way.${r.way}`, { mod: rowOf(r.base.modId)?.text ?? r.base.modId });
  const itemName = shown ?? look.base;

  const start = (): void => {
    const ctl = new AbortController();
    run.current = ctl;
    setStopped(false);
    setGot({ results: [], fraction: 0 });
    setView('busy');
    void props.compare(bases, (results, fraction) => setGot({ results, fraction }), ctl.signal).then(() => {
      if (ctl.signal.aborted) return;
      setView('done');
      requestAnimationFrame(() => answer.current?.focus({ preventScroll: true }));
    }, () => { if (!ctl.signal.aborted) setView('open'); });
  };
  const stop = (): void => {
    run.current?.abort();
    const some = got.results.some(known);
    setStopped(some);
    setView(some ? 'done' : 'open');
  };

  const costs = [...got.results].filter(known).sort((a, b) => a.cost - b.cost);
  const best = costs[0];
  const checked = got.results.filter((r) => r.state === 'done' || r.state === 'over' || r.state === 'failed').length;

  const priceRow = (r: BaseRow) => {
    const k = keyOf(kind, r.modId);
    const link = urls.get(k);
    const roll = rolls.get(r.modId);
    return (
      <li key={k} className="fb-row">
        <div className="fb-mod">
          <p className={`fb-t fb-${r.side}`}>{r.text} <span className="fb-tier">{typeof r.tier === 'number' ? t('fb.tier', { tier: r.tier }) : ''}{r.orBetter ? ` ${t('card.orBetter')}` : ''}</span></p>
          <p className="fb-roll">{!rolls.has(r.modId) ? t('fb.rollWait') : typeof roll === 'number' ? t('fb.roll', { cost: money(roll) }) : t('fb.rollNone')}</p>
          {link?.loose && <p className="fb-roll">{t('buy.loose')}</p>}
        </div>
        <PriceBox price={prices[k]} set={(x) => setPrices((m) => ({ ...m, [k]: x }))} rates={rates} what={r.text} url={link?.url} noSearch={trade !== null && !!league} />
      </li>
    );
  };

  return (
    <section className="s-card fb" aria-labelledby="fb-h">
      <div className="fb-head">
        <div>
          <h2 id="fb-h">{t('fb.head')}</h2>
          {view !== 'done' && <p className="s-muted">{t('fb.intro', { base: itemName })}</p>}
        </div>
        {view === 'closed' && <button type="button" className="s-secondary fb-open" onClick={() => setView('open')}>{t('fb.open')}</button>}
      </div>
      {(view === 'open' || view === 'busy') && (
        <div className="fb-body">
          <div className="fb-seg" role="tablist" aria-label={t('fb.tabs')}>
            {KINDS.map((k) => {
              const n = priced(k).length;
              return <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{t(`fb.tab.${k}`)}{n > 0 && <span className="fb-n"> ({n})</span>}</button>;
            })}
          </div>
          <p className="fb-note">{t(`fb.note.${kind}`, { base: itemName, level, n: OTHERS_ON_FRACTURED })} {t('fb.blank')}{forged && <> {t(`fb.forged.${kind}`, { mod: forged.text, tab: t('fb.tab.fractured') })}</>}</p>
          <fieldset className="fb-set" disabled={view === 'busy'}><ul className="fb-list">{ordered.filter((r) => r.kinds.includes(kind)).map(priceRow)}</ul></fieldset>
          {view === 'open' ? (
            <div className="fb-foot">
              <button type="button" className="s-primary" disabled={bases.length === 0} onClick={start}>{bases.length === 0 ? t('fb.addPrice') : tp('fb.compare', bases.length)}</button>
              <p className="s-fine">{t('fb.fine')}</p>
            </div>
          ) : (
            <div className="fb-foot fb-busy">
              <div className="fb-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(got.fraction * 100)} aria-label={t('fb.progress')}><i style={{ width: `${got.fraction * 100}%` }} /></div>
              <p role="status"><b>{t('fb.checked', { done: checked, all: got.results.length })}</b>{' '}
                {best && best.cost < white ? t('fb.soFar', { cost: money(best.cost), way: nameOf(best) }) : best ? t('fb.soFarWhite') : ''}</p>
              <button type="button" className="s-secondary" onClick={stop}>{t('fb.stop')}</button>
            </div>
          )}
        </div>
      )}
      {view === 'done' && (
        <div className="fb-body" ref={answer} tabIndex={-1}>
          {answerPart()}
          <h3 className="fb-h3">{t('fb.all')}</h3>
          {comparedPart()}
          {stopped && <p className="s-fine">{t('fb.stopped')}</p>}
          <p className="s-fine">{t('fb.assumes')}{got.results.some((r) => r.way !== 'none') ? ` ${t('fb.even')}` : ''}{unpriced().length > 0 ? ` ${t('fb.unpriced', { mods: unpriced().join(', ') })}` : ''}</p>
          <button type="button" className="sc-link" onClick={() => setView('open')}>{t('fb.change')}</button>
        </div>
      )}
    </section>
  );

  /** The wanted mods with no price on either tab. */
  function unpriced(): string[] {
    return rows.filter((r) => !KINDS.some((k) => typeof priceAt(k, r.modId) === 'number')).map((r) => r.text);
  }

  function answerPart() {
    // Every way was dropped once it had cost more than the plan: none beats it, though none has a cost of its own.
    if (!best && !got.results.some((r) => r.state === 'over')) return <p className="fb-verdict">{t('fb.noneWorked')}</p>;
    if (!best || best.cost >= white) {
      return (
        <div className="fb-stay">
          <p className="fb-verdict">{t('fb.verdict.white')}</p>
          {best && <p className="s-muted">{t('fb.why.white', { cost: money(best.cost), white: money(white) })}</p>}
        </div>
      );
    }
    const row = rowOf(best.base.modId)!;
    const line: MiniLine = { t: row.text, k: 'want', side: row.side, tier: row.tier, ...(best.base.kind === 'fractured' ? { fractured: true } : {}) };
    const other = got.results.find((r) => r.base.modId === best.base.modId && r.base.kind === best.base.kind && r.shape !== best.shape && r.cost !== undefined);
    const on = using !== null && using.modId === best.base.modId && using.kind === best.base.kind && using.shape === best.shape;
    return (
      <div className="fb-best">
        <MiniCard rarity={best.base.kind === 'plain' ? 'magic' : 'rare'} base={look.base} lines={[line]} art={look.art} level={level} caps={caps} />
        <div>
          <p className="fb-verdict">{t(`fb.verdict.${best.way}`, { mod: row.text })}</p>
          <p className="fb-cost">{rich(t(best.state === 'soFar' ? 'cost.atMost' : 'cost.about'), { cost: <b>{money(best.cost)}</b> })} <span>{t('fb.instead', { cost: money(white) })}</span></p>
          <p className="s-muted">{best.way === 'already' ? t('fb.why.already', { n: OTHERS_ON_FRACTURED })
            : !other ? '' : t(`fb.why.${best.way === 'first' ? 'first' : 'later'}${other.state === 'over' ? 'Over' : ''}`, { cost: money(other.cost!) })}</p>
          {on ? <button type="button" className="s-secondary" onClick={() => onUse(null)}>{t('fb.back')}</button>
            : <button type="button" className="s-primary" onClick={() => onUse(best)}>{t('fb.use')}</button>}
          {on && <p className="s-fine" role="status">{t('fb.using')}</p>}
        </div>
      </div>
    );
  }

  function comparedPart() {
    type Line = { readonly key: string; readonly name: string; readonly cost: number | undefined; readonly say: string; readonly on: boolean };
    // A base bought fractured is worked out two ways that read the same (boughtBases.ts `shapesOf`): one line, the cheaper.
    const rank = (r: BaseResult<P>): number => (known(r) ? r.cost : r.state === 'over' ? 1e15 + r.cost! : Infinity);
    const shownResults = got.results.filter((r, i) => r.base.kind !== 'fractured'
      || !got.results.some((o, j) => j !== i && o.base.kind === 'fractured' && o.base.modId === r.base.modId && (rank(o) < rank(r) || (rank(o) === rank(r) && j < i))));
    const lines: Line[] = shownResults.flatMap((r, i): Line[] => {
      const say = r.state === 'over' ? t('fb.over', { cost: money(r.cost!) }) : r.state === 'soFar' ? t('fb.atMost', { cost: money(r.cost!) })
        : r.state === 'done' ? money(r.cost!) : t(r.state === 'failed' ? 'fb.failed' : 'fb.notDone');
      // Not worked out: its way is only known for a shape that has one.
      const name = r.cost === undefined && r.way !== 'already' && r.shape === 'whole' ? t('fb.way.whole', { mod: rowOf(r.base.modId)?.text ?? '' }) : nameOf(r);
      return [{ key: String(i), name, cost: r.cost, say, on: r === best && best.cost < white },
        ...(r.without === undefined ? [] : [{ key: `${i}w`, name: nameOf({ ...r, way: 'none' }), cost: r.without, say: money(r.without), on: false }])];
    });
    lines.push({ key: 'white', name: t('fb.way.white'), cost: white, say: money(white), on: !best || best.cost >= white });
    lines.sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity));
    const most = Math.max(...lines.map((l) => l.cost ?? 0));
    return (
      <ol className="fb-res">
        {lines.map((l) => (
          <li key={l.key} className={l.on ? 'on' : ''}>
            <span>{l.name}</span>
            <i aria-hidden="true">{l.cost !== undefined && most > 0 && <b style={{ width: `${(l.cost / most) * 100}%` }} />}</i>
            <strong>{l.say}</strong>
          </li>
        ))}
      </ol>
    );
  }
}

/** The rows for these targets (boughtBases.ts `buyableMods`), named as the item cards name them. */
export function baseRows<T extends { readonly modId: string; readonly tierDisplay: number }>(
  targets: readonly T[], d: { readonly sourceOf: (id: string) => string | undefined; readonly sideOf: (id: string) => 'prefix' | 'suffix' | undefined; readonly textOf: (t: T) => string; readonly tierOf: (t: T) => BaseRow['tier']; readonly caps?: Caps },
): BaseRow[] {
  const forged = wantsForged(targets, d.sourceOf);
  return buyableMods(targets, d.sourceOf).flatMap((x) => {
    const side = d.sideOf(x.modId);
    // No Magic item of this base holds a mod on this side (a Twisted Amulet's prefixes): bought fractured or not at all.
    const kinds = kindsOf(d.sourceOf(x.modId), forged).filter((k) => k !== 'plain' || magicLimits(d.caps)[`${side ?? 'prefix'}es`] > 0);
    return side && kinds.length > 0 ? [{ modId: x.modId, tierDisplay: x.tierDisplay, text: d.textOf(x), side, tier: d.tierOf(x), orBetter: x.tierDisplay > 1, kinds, ...(d.sourceOf(x.modId) === 'bloodforged' ? { forged: true as const } : {}) }] : [];
  });
}
