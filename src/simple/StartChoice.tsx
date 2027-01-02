// "Which base should you start with?" (the maintainer's design, 2027-01-01; in the site's one design file): one card under the
// form for a craft that weighs the Fracturing Orb. Every start, top to bottom: a white base at the form's price, and for each
// wanted mod a Magic item with it, a Rare with it and three others, and one already fractured. It says what each is worth before
// any price is typed (baseWorth.ts), then what the WHOLE craft costs from each priced one, without and with a Fracturing Orb.
// The cheapest is picked first. Any other can be: the total and the plan below become that start's own, really solved plan.
// It replaced "Or skip the start", "Which mod should be fractured?" and "Start from a bought base?" on these crafts.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { loadGearTrade, type GearTrade } from '../lib/gearTrade.ts';
import type { ReadRates } from '../lib/listingPrice.ts';
import { tradeUrl } from '../lib/tradeLink.ts';
import type { Worth } from './baseWorth.ts';
import { baseSearch, readPrice, type BaseKind, type BoughtBase, type TypedPrice } from './boughtBases.ts';
import type { CompareDeps } from './compareBases.ts';
import type { BaseRow } from './FindBases.tsx';
import { rich, useI18n } from './I18n.tsx';
import { MiniCard, type MiniLine } from './MiniCard.tsx';
import { perUnit, PriceBox } from './PriceBox.tsx';
import type { StageSpec } from './stageSpec.ts';
import { cheapestStart, choiceOf, choicesOf, costOf, priceKey, type Choice, type Known } from './startChoice.ts';
import { fractureSearch } from './stepZeroWays.ts';
import type { Caps, ItemLook } from './StateStrip.tsx';

/** What the craft costs from the start the form asks for. `own`: a pasted item, not a white base. */
export interface FormStart { readonly cost: number; readonly bound: 'exact' | 'lower' | 'upper'; readonly own: boolean; readonly fractures: boolean;
  /** Its plan puts a Forgemark on, which fractures a mod too. */
  readonly marks?: boolean;
  /** The search goes on: it may still get cheaper. */
  readonly checking?: boolean;
  /** The base price as the form has it, with its unit; undefined: none typed. */
  readonly price?: string | undefined; readonly trade?: string | undefined }

export interface StartChoiceProps<P> {
  readonly rows: readonly BaseRow[];
  readonly data: PatchData; readonly baseId: string; readonly level: number;
  /** The base the page shows ("Gold Amulet"): searched for by name, as the other trade links do. */
  readonly shown: string | undefined; readonly league: string | undefined;
  /** The least rune sockets each base to buy has (sockets.ts); absent: any. */
  readonly sockets?: number | undefined;
  readonly look: ItemLook; readonly caps: Caps; readonly rates: ReadRates;
  readonly money: (exalts: number) => string;
  readonly form: FormStart;
  /** No other mod can be fractured beside a Bloodforged one: no start is fractured by the player. */
  readonly canFracture: boolean;
  readonly prices: Readonly<Record<string, TypedPrice>>; readonly setPrice: (key: string, p: TypedPrice) => void;
  /** What one mod's starts are worth, said as each is known (baseWorth.ts). `kept`: that kind of base never fractured, which takes the longest;
   *  `known`, what it is worth already. */
  readonly worth: (row: BaseRow, kept: { readonly kind: 'plain' | 'rare'; readonly known: number | undefined } | null, update: (w: Worth) => void, signal: AbortSignal) => Promise<void>;
  readonly compare: (bases: readonly BoughtBase[], update: CompareDeps<StageSpec, P>['update'], signal: AbortSignal) => Promise<unknown>;
  /** The start whose plan is on the page: 'form', a worked-out one, or null while the player has yet to price one. */
  readonly picked: 'form' | P | null;
  readonly onPick: (r: Known<P> | 'form') => void;
  readonly onStart: (() => void) | undefined;
}

export function StartChoice<P>(props: StartChoiceProps<P>) {
  const { rows, data, baseId, level, shown, league, sockets, look, caps, rates, money, form, canFracture, prices, setPrice, compare, picked, onPick, onStart } = props;
  const { t } = useI18n();
  const [trade, setTrade] = useState<GearTrade | null>(null);
  const [worth, setWorth] = useState<Readonly<Record<string, Worth>>>({});
  const [got, setGot] = useState<{ readonly results: Parameters<CompareDeps<StageSpec, P>['update']>[0]; readonly fraction: number; readonly busy: boolean }>({ results: [], fraction: 0, busy: false });
  /** The player has asked for costs: what a base not sized up yet is worth is no longer being worked out. */
  const [pricing, setPricing] = useState(false);
  const run = useRef<AbortController | null>(null);
  /** The work has just ended: the cheapest start goes on the page, once. The player picks from there. */
  const done = useRef(false);
  /** The start picked while others were still worked out, by the player or, once each has a figure, as the cheapest: it stays, and its plan follows
   *  as it gets cheaper. */
  const [mine, setMine] = useState<{ readonly modId: string; readonly kind: BaseKind; readonly choice: Choice } | 'form' | null>(null);
  const latest = useRef({ rows, worth: props.worth });
  useEffect(() => { latest.current = { rows, worth: props.worth }; });
  const sizing = useRef<AbortController | null>(null);
  useEffect(() => {
    let here = true;
    loadGearTrade().then((x) => { if (here) setTrade(x); }, () => undefined);
    return () => { here = false; run.current?.abort(); };
  }, []);
  // What a base is worth is read against the form's own start: that start found cheaper, they are worked out again, from kept answers.
  const against = money(form.cost);
  useEffect(() => {
    if (pricing) return;
    const ctl = new AbortController();
    sizing.current = ctl;
    void (async () => {
      const known = new Map<string, Worth>();
      const say = (row: BaseRow, w: Worth): void => {
        const had = known.get(row.modId);
        const most = (k: 'plain' | 'rare') => (w[k] === undefined ? {} : { [k]: Math.max(w[k], had?.[k] ?? 0) });
        const all: Worth = { ...had, ...w, ...most('plain'), ...most('rare') };
        known.set(row.modId, all);
        if (!ctl.signal.aborted) setWorth((x) => ({ ...x, [row.modId]: all }));
      };
      // Every mod's quick ones first: a base never fractured takes the longest.
      for (const kind of ['fractured', 'plain', 'rare'] as const) for (const row of latest.current.rows) {
        if (kind !== 'fractured' && !row.kinds.includes(kind)) continue;
        const kept = kind === 'fractured' ? null : { kind, known: known.get(row.modId)?.[kind] };
        try { await latest.current.worth(row, kept, (w) => say(row, w), ctl.signal); } catch { /* said as not known, below */ }
        if (ctl.signal.aborted) return;
        // A start still without a number once its work is over has none.
        if (row.kinds.includes(kind) && known.get(row.modId)?.[kind] === undefined) say(row, { [kind]: NaN });
      }
    })();
    return () => ctl.abort();
  }, [against, pricing]);

  const per = useMemo(() => perUnit(rates), [rates]);
  const urls = useMemo(() => {
    const out = new Map<string, { readonly url: string; readonly loose: boolean }>();
    if (!trade || !league) return out;
    for (const row of rows) for (const kind of row.kinds) {
      const found = kind === 'rare' ? fractureSearch(trade, data, baseId, row, level, caps, shown) : baseSearch(trade, data, baseId, row, kind, level, shown, caps);
      if (found) out.set(`${row.modId}|${kind}`, { url: tradeUrl({ league, ...found.search, minSockets: sockets }), loose: found.loose });
    }
    return out;
  }, [trade, league, rows, data, baseId, level, shown, caps, sockets]);

  const keyOf = (r: BaseRow, kind: BaseKind): string => priceKey(baseId, level, r, kind, sockets);
  const bases = rows.flatMap((r) => r.kinds.flatMap((kind): BoughtBase[] => {
    const price = readPrice(prices[keyOf(r, kind)], per);
    return typeof price === 'number' ? [{ modId: r.modId, tierDisplay: r.tierDisplay, kind, price }] : [];
  }));
  const same = (a: BoughtBase, b: BoughtBase): boolean => a.modId === b.modId && a.kind === b.kind && a.price === b.price;
  // A cost stands while its own price does: a start priced again shows none until it is worked out again.
  const results = got.results.filter((r) => bases.some((b) => same(b, r.base)));
  const fresh = bases.filter((b) => !got.results.some((r) => same(r.base, b)));
  const answered = results.length > 0;
  const best = cheapestStart(results, form.cost);
  const least = best?.cost ?? form.cost;
  const now = picked === 'form' || picked === null ? null : results.flatMap((r) => (r.plan === picked ? [r as Known<P>] : []))[0] ?? null;
  const rowOf = (modId: string): BaseRow | undefined => rows.find((r) => r.modId === modId);
  const base = shown ?? look.base;

  const start = (): void => {
    // What the typed prices need comes first: the search for what a base is worth makes way.
    setPricing(true);
    sizing.current?.abort();
    run.current?.abort();
    const ctl = new AbortController();
    run.current = ctl;
    setMine(null);
    setGot({ results: [], fraction: 0, busy: true });
    void compare(bases, (r, fraction) => { if (!ctl.signal.aborted) setGot({ results: r, fraction, busy: true }); }, ctl.signal).then(() => {
      if (ctl.signal.aborted) return;
      done.current = true;
      setGot((g) => ({ ...g, fraction: 1, busy: false }));
    }, () => { if (!ctl.signal.aborted) setGot((g) => ({ ...g, busy: false })); });
  };
  const stop = (): void => { run.current?.abort(); done.current = true; setGot((g) => ({ ...g, busy: false })); };
  useEffect(() => {
    if (got.busy || !done.current) return;
    done.current = false;
    if (mine === null && results.some((r) => r.plan !== undefined)) onPick(best ?? 'form');
  });
  /** Every start has a first figure: what is left only makes some of them cheaper. */
  const all = got.busy && results.length > 0 && bases.every((b) => choicesOf(b.kind, canFracture).every((c) => { const x = costOf(results, b.modId, b.kind, c); return x.best !== undefined || !x.busy; }));
  /** Once they do, the cheapest is the one picked, until the player picks or starts one. */
  useEffect(() => {
    if (all && mine === null && (best ? best.plan : 'form') !== picked) onPick(best ?? 'form');
  });
  useEffect(() => {
    if (!got.busy || mine === null || mine === 'form') return;
    const { best: x } = costOf(results, mine.modId, mine.kind, mine.choice);
    if (x && x.plan !== picked) onPick(x);
  });

  const about = (cost: number, bound: 'exact' | 'lower' | 'upper'): string => (bound === 'exact' ? money(cost) : t(bound === 'lower' ? 'cost.atLeast' : 'cost.atMost', { cost: money(cost) }));
  const radio = (key: string, label: string, say: string, on: boolean, cheapest: boolean, pick: (() => void) | undefined) => (
    <li key={key} className={`${on ? 'on' : ''}${pick ? '' : ' none'}`}>
      <button type="button" role="radio" aria-checked={on} disabled={!pick} onClick={pick}>
        <i aria-hidden="true" /><span>{label}{cheapest && <em>{t('sb.cheapest')}</em>}</span><b>{say}</b>
      </button>
    </li>
  );

  const white = (
    <div className={`sb-row sb-wide${picked === 'form' ? ' on' : ''}`}>
      <MiniCard rarity={form.own ? 'rare' : 'normal'} base={look.base} lines={[]} art={look.art} level={level} />
      <div>
        <h3>{t(form.own ? 'sb.own' : 'sb.white')}</h3>
        <p className="s-muted">{t(form.own ? 'sb.ownNote' : form.price ? 'sb.whiteNote' : 'sb.whiteFree')}</p>
        {!form.own && form.price && <p className="sb-form">{form.price}{form.trade && <> <a className="fb-link" href={form.trade} target="_blank" rel="noopener noreferrer" aria-label={`${t('buy.search')}: ${base}`}>{t('buy.search')} ↗</a></>}</p>}
        {form.checking && <p className="s-fine">{t('sb.still')}</p>}
      </div>
      <div>
        <p className="sb-from">{t('sb.from')}</p>
        <ul className="sb-costs" role="radiogroup" aria-label={t(form.own ? 'sb.own' : 'sb.white')}>
          {radio('form', t(form.own ? 'sb.useOwn' : form.fractures ? 'sb.orb' : form.marks ? 'sb.mark' : 'sb.keep'), about(form.cost, form.bound), picked === 'form', answered && (!got.busy || all) && !best, () => { setMine('form'); onPick('form'); })}
        </ul>
      </div>
    </div>
  );

  const startRow = (r: BaseRow, kind: BaseKind) => {
    const key = keyOf(r, kind);
    const link = urls.get(`${r.modId}|${kind}`);
    const title = t(`sb.kind.${kind}`);
    const line: MiniLine = { t: r.text, k: 'want', side: r.side, tier: r.tier, ...(kind === 'fractured' ? { fractured: true } : {}) };
    const others: MiniLine[] = kind === 'rare' ? [0, 1, 2].map(() => ({ t: t('sb.anyMod'), k: 'junk' as const })) : [];
    const w = worth[r.modId];
    const most = w?.[kind];
    const mine = results.some((x) => x.base.modId === r.modId && x.base.kind === kind);
    const costs = mine ? choicesOf(kind, canFracture) : [];
    const on = now !== null && now.base.modId === r.modId && now.base.kind === kind;
    return (
      <div key={kind} className={`sb-row${costs.length ? ' sb-wide' : ''}${on ? ' on' : ''}`}>
        <MiniCard rarity={kind === 'plain' ? 'magic' : 'rare'} base={look.base} lines={[line, ...others]} art={look.art} level={level} />
        <div>
          <h4>{title}</h4>
          <p className="s-muted sb-worth">{most === undefined ? (pricing ? '' : t('sb.worthWait')) : Number.isNaN(most) ? t('sb.worthNone')
            : money(most) === money(0) ? t('sb.worthNever') : rich(t('sb.worth'), { cost: <b>{money(most)}</b> })}</p>
          <PriceBox price={prices[key]} set={(x) => setPrice(key, x)} rates={rates} what={`${r.text}, ${title}`} url={link?.url} noSearch={trade !== null && !!league} />
          {link?.loose && <p className="s-fine">{t('buy.loose')}</p>}
        </div>
        {costs.length > 0 && (
          <div>
            <p className="sb-from">{t('sb.from')}</p>
            <ul className="sb-costs" role="radiogroup" aria-label={`${title}: ${r.text}`}>
              {costs.map((c) => {
                const { best: x, busy, dearer } = costOf(results, r.modId, kind, c);
                return radio(c, t(`sb.${c}`), x ? about(x.cost, x.state === 'soFar' ? 'upper' : 'exact') : t(busy && got.busy ? 'sb.busy' : dearer ? 'sb.dearer' : 'sb.failed'),
                  x !== undefined && x === now, (!got.busy || all) && x !== undefined && x === best, x ? () => { setMine({ modId: r.modId, kind, choice: c }); onPick(x); } : undefined);
              })}
            </ul>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="s-card sb" aria-labelledby="sb-h">
      <h2 id="sb-h">{t('sb.head')}</h2>
      <p className="sb-intro">{t(answered && (!got.busy || all) ? 'sb.introCosts' : form.own ? 'sb.introOwn' : 'sb.intro')}</p>
      <div className="sb-rows">{white}</div>
      {rows.map((r) => (
        <section key={r.modId} className="sb-mod">
          <h3 className={`fb-${r.side}`}>{t('sb.with', { mod: r.text })}</h3>
          <div className="sb-rows">{r.kinds.map((k) => startRow(r, k))}</div>
        </section>
      ))}
      {got.busy ? (
        <div className="fb-foot fb-busy">
          <div className="fb-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(got.fraction * 100)} aria-label={t('sb.working')}><i style={{ width: `${got.fraction * 100}%` }} /></div>
          <p role="status"><b>{t(all ? 'sb.finer' : 'sb.working')}</b></p>
          <button type="button" className="s-secondary" onClick={stop}>{t('fb.stop')}</button>
        </div>
      ) : (fresh.length > 0 || !answered) && (
        <div className="fb-foot">
          <button type="button" className="s-primary" disabled={bases.length === 0} onClick={start}>{t('sb.show')}</button>
          {bases.length === 0 && <p className="s-muted">{t('sb.needPrice')}</p>}
        </div>
      )}
      {(picked === 'form' || now) && (!got.busy || all || mine !== null) && answerPart()}
      {answered && !got.busy && <p className="s-fine">{t('fb.assumes')}{canFracture ? ` ${t('fb.even')}` : ''}{results.some((r) => r.base.kind === 'rare' && r.shape === 'keep') ? ` ${t('sb.othersGuess')}` : ''}</p>}
    </section>
  );

  function answerPart() {
    const cost = now?.cost ?? form.cost;
    const bound = now ? (now.state === 'soFar' ? 'upper' as const : 'exact' as const) : form.bound;
    const choice: Choice | 'form' = now ? choiceOf(now) : 'form';
    const mod = now ? rowOf(now.base.modId)?.text ?? '' : '';
    const words = !now ? t(form.own ? 'sb.plan.own' : 'sb.plan.white') : t(choice === 'locked' ? 'sb.plan.locked' : `sb.plan.${now.base.kind}.${choice}`, { base, mod });
    const dearer = money(cost) !== money(least) && cost > least;
    // Only where the orb goes on first: partway, its plan says when.
    const odds = choice === 'orb' && now && now.way === 'first' ? ` ${t('sb.odds')}` : '';
    return (
      <div className="sb-answer">
        <div>
          <p className="fb-verdict" role="status">{words}</p>
          {answered && (!got.busy || all) && <p className="s-muted">{dearer ? `${t('sb.more', { cost: money(cost - least) })}${odds}` : t('sb.isCheapest')}</p>}
        </div>
        <div className="sb-total"><p className="s-headline-cost">{rich(t(bound === 'lower' ? 'cost.atLeast' : bound === 'upper' ? 'cost.atMost' : 'cost.about'), { cost: <b>{money(cost)}</b> })}</p><p className="s-muted">{t('sb.whole')}</p></div>
        {onStart && <button type="button" className="s-primary s-start" data-tour="start-crafting" onClick={() => { setMine(now ? { modId: now.base.modId, kind: now.base.kind, choice: choiceOf(now) } : 'form'); onStart(); }}>{t('total.start')}</button>}
      </div>
    );
  }
}
