// "Which mod should be fractured?" (the maintainer's design, 2026-12-31, https://claude.ai/artifact/GmoCLGq38g2gxcyn6eRtr1): a
// section of its own under the cost card, there whenever a solve is done. For each wanted mod: fracture it yourself, buy it already
// fractured at a price, or both; then what the WHOLE craft costs each way, dearest included (`each`, compareBases.ts), against the
// plan on screen. Only mods on the player's list. The plan stays until the player presses "Use".
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { loadGearTrade, type GearTrade } from '../lib/gearTrade.ts';
import type { ReadRates } from '../lib/listingPrice.ts';
import { tradeUrl } from '../lib/tradeLink.ts';
import { baseSearch, OTHERS_ON_FRACTURED, readPrice, type BoughtBase, type StartKind, type TypedPrice } from './boughtBases.ts';
import type { BaseResult, CompareDeps } from './compareBases.ts';
import type { BaseRow, InUse } from './FindBases.tsx';
import { rich, useI18n } from './I18n.tsx';
import { MiniCard, type MiniLine } from './MiniCard.tsx';
import { perUnit, PRICE_UNITS, PriceBox } from './PriceBox.tsx';
import type { StageSpec } from './stageSpec.ts';
import type { Caps, ItemLook } from './StateStrip.tsx';

export interface FractureRow extends BaseRow {
  /** A Fracturing Orb can lock it: not a Bloodforged mod, which is made fractured, nor another beside one. */
  readonly self: boolean;
  /** Fractured already: on the pasted item the plan works from, or by the plan on screen itself. */
  readonly has?: 'item' | 'plan';
}
/** The plan on screen as solved, that every way is compared with. */
export interface PlanNow { readonly cost: number; readonly bound: 'exact' | 'lower' | 'upper'; readonly from: 'white' | 'item' | 'lock'; readonly modId?: string }

export interface FractureChoiceProps<P> {
  readonly rows: readonly FractureRow[];
  readonly data: PatchData; readonly baseId: string; readonly level: number;
  readonly shown: string | undefined; readonly league: string | undefined;
  readonly look: ItemLook; readonly caps: Caps; readonly rates: ReadRates;
  readonly money: (exalts: number) => string;
  readonly now: PlanNow;
  /** What a white base costs, for a mod the player fractures. */
  readonly basePrice: number;
  readonly compare: (bases: readonly BoughtBase[], update: CompareDeps<StageSpec, P>['update'], signal: AbortSignal) => Promise<unknown>;
  readonly using: InUse | null;
  readonly onUse: (r: BaseResult<P> | null) => void;
}

type Known<P> = BaseResult<P> & { readonly cost: number };
const known = <P,>(r: BaseResult<P>): r is Known<P> => (r.state === 'done' || r.state === 'soFar') && r.cost !== undefined;
const sameStart = (a: { readonly base: BoughtBase }, b: { readonly base: BoughtBase }): boolean => a.base.modId === b.base.modId && a.base.kind === b.base.kind;
/** Each start is worked out two ways that read the same (boughtBases.ts `shapesOf`): the cheaper of them, or the first while neither is known. */
export function perStart<P>(results: readonly BaseResult<P>[]): BaseResult<P>[] {
  const rank = (r: BaseResult<P>): number => (known(r) ? r.cost : Infinity);
  return results.filter((r, i) => !results.some((o, j) => j !== i && sameStart(o, r) && (rank(o) < rank(r) || (rank(o) === rank(r) && j < i))));
}

export function FractureChoice<P>({ rows, data, baseId, level, shown, league, look, caps, rates, money, now, basePrice, compare, using, onUse }: FractureChoiceProps<P>) {
  const { t, tp } = useI18n();
  const [view, setView] = useState<'open' | 'busy' | 'done'>('open');
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [prices, setPrices] = useState<Readonly<Record<string, TypedPrice>>>({});
  const [trade, setTrade] = useState<GearTrade | null>(null);
  const [got, setGot] = useState<{ readonly results: readonly BaseResult<P>[]; readonly fraction: number }>({ results: [], fraction: 0 });
  const [stopped, setStopped] = useState(false);
  const run = useRef<AbortController | null>(null);
  const answer = useRef<HTMLDivElement | null>(null);
  useEffect(() => () => run.current?.abort(), []);
  useEffect(() => {
    let live = true;
    loadGearTrade().then((x) => { if (live) setTrade(x); }, () => undefined);
    return () => { live = false; };
  }, []);

  const per = useMemo(() => perUnit(rates), [rates]);
  const urls = useMemo(() => {
    const out = new Map<string, { readonly url: string; readonly loose: boolean }>();
    if (!trade || !league) return out;
    for (const row of rows) {
      const found = baseSearch(trade, data, baseId, row, 'fractured', level, shown, caps);
      if (found) out.set(row.modId, { url: tradeUrl({ league, ...found.search }), loose: found.loose });
    }
    return out;
  }, [trade, league, rows, data, baseId, level, shown, caps]);

  const starts = rows.flatMap((r): BoughtBase[] => {
    const price = readPrice(prices[r.modId], per);
    const base = { modId: r.modId, tierDisplay: r.tierDisplay };
    return r.has === 'item' ? [] : [...(r.self && !r.has && !off.has(r.modId) ? [{ ...base, kind: 'self' as const, price: basePrice }] : []),
      ...(typeof price === 'number' ? [{ ...base, kind: 'fractured' as const, price }] : [])];
  });
  const rowOf = (modId: string | undefined): FractureRow | undefined => rows.find((r) => r.modId === modId);
  const exactNow = now.bound === 'exact';
  const saysNow = exactNow ? money(now.cost) : t(now.bound === 'lower' ? 'cost.atLeast' : 'cost.atMost', { cost: money(now.cost) });
  /** A price as the player typed it when they pressed Compare: the boxes are locked until they change their choices. */
  const typed = (modId: string): string => { const p = prices[modId]; return p ? `${p.text.trim()} ${PRICE_UNITS.find(([u]) => u === p.unit)?.[1] ?? ''}` : ''; };
  const wayText = (kind: StartKind, modId: string): string => (kind === 'self' ? t('fm.way.self') : t('fm.way.buy', { price: typed(modId) }));

  const start = (): void => {
    const ctl = new AbortController();
    run.current = ctl;
    setStopped(false);
    setGot({ results: [], fraction: 0 });
    setView('busy');
    void compare(starts, (results, fraction) => setGot({ results, fraction }), ctl.signal).then(() => {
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

  const shownResults = perStart(got.results);
  const best = shownResults.filter(known).sort((a, b) => a.cost - b.cost)[0];
  const isOn = (r: BaseResult<P>): boolean => using !== null && using.modId === r.base.modId && using.kind === r.base.kind && using.shape === r.shape;

  const choice = (r: FractureRow) => (
    <li key={r.modId} className="fm-row">
      <div>
        <p className={`fb-t fb-${r.side}`}>{r.text} <span className="fb-tier">{typeof r.tier === 'number' ? t('fb.tier', { tier: r.tier }) : ''}{r.orBetter ? ` ${t('card.orBetter')}` : ''}</span></p>
        {urls.get(r.modId)?.loose && <p className="fb-roll">{t('buy.loose')}</p>}
      </div>
      {r.has ? <div><span className="fm-tag">{t(`fm.has.${r.has}`)}</span></div>
        : r.self ? (
          <label className="fm-self">
            <input type="checkbox" checked={!off.has(r.modId)} aria-label={`${t('fm.colSelf')}: ${r.text}`} onChange={() => setOff((s) => { const n = new Set(s); if (!n.delete(r.modId)) n.add(r.modId); return n; })} />
            <span className="fm-wide">{t(off.has(r.modId) ? 'fm.off' : 'fm.on')}</span><span className="fm-narrow">{t('fm.colSelf')}</span>
          </label>
        ) : <p className="fb-roll">{t('fm.madeFractured')}</p>}
      {r.has === 'item' ? <p className="fb-roll">{t('fm.uses')}</p> : (
        <div>
          <p className="fm-narrow fb-roll">{t('fm.colBuy')}</p>
          <PriceBox price={prices[r.modId]} set={(x) => setPrices((m) => ({ ...m, [r.modId]: x }))} rates={rates} what={r.text} url={urls.get(r.modId)?.url} noSearch={trade !== null && !!league} />
        </div>
      )}
    </li>
  );

  return (
    <section className="s-card fb fm" aria-labelledby="fm-h">
      <h2 id="fm-h">{t('fm.head')}</h2>
      {view !== 'done' ? (
        <>
          <p className="fb-note fm-intro">{t('fm.intro')}</p>
          <div className="fm-cols" aria-hidden="true"><span>{t('fm.colMods')}</span><span>{t('fm.colSelf')}</span><span>{t('fm.colBuy')}</span></div>
          <fieldset className="fb-set" disabled={view === 'busy'}><ul className="fb-list">{rows.map(choice)}</ul></fieldset>
          {view === 'open' ? (
            <div className="fb-foot">
              <button type="button" className="s-primary" disabled={starts.length === 0} onClick={start}>{starts.length === 0 ? t('fm.none') : tp('fm.compare', starts.length)}</button>
              <p className="s-fine">{t('fm.fine')}</p>
            </div>
          ) : (
            <div className="fb-foot fb-busy">
              <div className="fb-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(got.fraction * 100)} aria-label={t('fm.progress')}><i style={{ width: `${got.fraction * 100}%` }} /></div>
              <p role="status"><b>{t('fm.busy')}</b> {best ? t('fm.soFar', { cost: money(best.cost), mod: rowOf(best.base.modId)?.text ?? '' }) : ''}</p>
              <button type="button" className="s-secondary" onClick={stop}>{t(best ? 'fm.stop' : 'fb.stop')}</button>
            </div>
          )}
        </>
      ) : (
        <div className="fb-body" ref={answer} tabIndex={-1}>
          {answerPart()}
          <div>
            <h3 className="fb-h3">{t('fm.all')}</h3>
            <p className="fb-note">{t('fm.vs', { cost: saysNow })}</p>
          </div>
          {listPart()}
          {stopped && <p className="s-fine">{t('fb.stopped')}</p>}
          <p className="s-fine">{t('fb.assumes')} {t('fb.even')}{shownResults.some((r) => r.base.kind === 'fractured') ? ` ${t('fm.clears', { n: OTHERS_ON_FRACTURED })}` : ''}</p>
          <button type="button" className="s-secondary fm-change" onClick={() => setView('open')}>{t('fm.change')}</button>
        </div>
      )}
    </section>
  );

  function answerPart() {
    if (!best) return <p className="fb-verdict">{t('fb.noneWorked')}</p>;
    if (best.cost >= now.cost) {
      // A plan known only as "at least" may still cost more than this way: no verdict, the list says what is known.
      return now.bound === 'lower' ? null : (
        <div className="fb-stay">
          <p className="fb-verdict">{t('fm.keep')}</p>
          <p className="s-muted">{t('fb.why.white', { cost: money(best.cost), white: saysNow })}</p>
        </div>
      );
    }
    const row = rowOf(best.base.modId)!;
    const line: MiniLine = { t: row.text, k: 'want', side: row.side, tier: row.tier, fractured: true };
    const twin = shownResults.filter(known).find((r) => r !== best && r.base.modId === best.base.modId);
    const on = isOn(best);
    return (
      <div className="fb-best">
        <MiniCard rarity="rare" base={look.base} lines={[line]} art={look.art} level={level} caps={caps} />
        <div>
          <p className="fb-verdict">{t(best.base.kind === 'self' ? 'fm.verdict.self' : 'fb.verdict.already', { mod: row.text })}</p>
          <p className="fb-cost">{rich(t(best.state === 'soFar' ? 'cost.atMost' : 'cost.about'), { cost: <b>{money(best.cost)}</b> })}{' '}
            <span>{exactNow ? t('fm.instead', { cost: saysNow, saved: money(now.cost - best.cost) }) : t('fb.instead', { cost: saysNow })}</span></p>
          {twin && <p className="s-muted">{t(twin.base.kind === 'self' ? 'fm.twin.self' : 'fm.twin.buy', { cost: money(twin.cost) })}</p>}
          {on ? <button type="button" className="s-secondary" onClick={() => onUse(null)}>{t('fm.back')}</button>
            : <button type="button" className="s-primary" onClick={() => onUse(best)}>{t('fb.use')}</button>}
          {on && <p className="s-fine" role="status">{t('fm.using')}</p>}
        </div>
      </div>
    );
  }

  function listPart() {
    type Line = { readonly key: string; readonly name: string; readonly side: string; readonly way: string; readonly cost: number | undefined; readonly say: string; readonly r?: Known<P> };
    const lines: Line[] = shownResults.map((r) => {
      const row = rowOf(r.base.modId);
      return { key: `${r.base.kind}|${r.base.modId}`, name: row?.text ?? r.base.modId, side: row?.side ?? '', way: wayText(r.base.kind, r.base.modId), cost: r.cost,
        say: r.state === 'done' ? money(r.cost!) : r.state === 'soFar' ? t('fb.atMost', { cost: money(r.cost!) }) : t(r.state === 'failed' ? 'fb.failed' : 'fb.notDone'), ...(known(r) ? { r } : {}) };
    });
    const mine = rowOf(now.modId);
    lines.push({ key: 'now', name: mine?.text ?? t('fm.nothing'), side: mine?.side ?? '', way: t(`fm.now.${now.from}`), cost: now.cost, say: saysNow });
    lines.sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity));
    const most = Math.max(...lines.map((l) => l.cost ?? 0));
    const against = (cost: number): { readonly words: string; readonly good: boolean } => {
      // As the two costs read: "same" where they are drawn alike.
      if (money(cost) === money(now.cost)) return { words: t('fm.same'), good: false };
      return cost < now.cost ? { words: t('fm.saves', { cost: money(now.cost - cost) }), good: true } : { words: t('fm.more', { cost: money(cost - now.cost) }), good: false };
    };
    return (
      <ol className="fm-res">
        {lines.map((l) => {
          const diff = l.r && exactNow ? against(l.r.cost) : null;
          return (
            <li key={l.key} className={l.r && l.r === best && best.cost < now.cost ? 'on' : ''}>
              <div><p className={`fb-t${l.side ? ` fb-${l.side}` : ''}`}>{l.name}</p><p className="fb-roll">{l.way}</p></div>
              <i aria-hidden="true">{l.cost !== undefined && most > 0 && <b style={{ width: `${(l.cost / most) * 100}%` }} />}</i>
              <strong>{l.say}</strong>
              <span className={`fm-diff${diff?.good ? ' fm-good' : ''}`}>{diff?.words}</span>
              {l.r && (isOn(l.r) ? <span className="fm-tag fm-using">{t('fm.inUse')}</span>
                : <button type="button" className="s-secondary" aria-label={`${t('fm.use')}: ${l.name}, ${l.way}`} onClick={() => onUse(l.r!)}>{t('fm.use')}</button>)}
            </li>
          );
        })}
      </ol>
    );
  }
}
