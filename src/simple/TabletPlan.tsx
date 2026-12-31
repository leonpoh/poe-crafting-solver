// A solved Precursor Tablet craft on the Atlas crafting page, laid out like the gear plan: what it costs and what an
// average craft uses, the steps one card at a time, what is worth selling if it lands on the way, the tip to start
// from a Magic tablet, and whether crafting to sell pays. The numbers are the full planner's (TabletResult.tsx), read
// off the same solve with the same helpers (lib/tablets.ts, lib/profit.ts); only the drawing is this page's.
import { useMemo, useState, type ReactNode } from 'react';
import type { EngineMarkovResult, EnginePolicyNode } from '../lib/engineTypes.ts';
import { formatBoundedCost, formatIn, shareOfCrafts, type CostUnit, type Rates } from '../lib/currency.ts';
import type { ReadRates } from '../lib/listingPrice.ts';
import { boxText, FillPrice } from './FillPrice.tsx';
import { parsePrice } from '../lib/startingItem.ts';
import { daysOld, type PriceEntry, type TypedPrice } from '../lib/tabletPrices.ts';
import {
  CURATED, CURATED_TIERS, START_NAMES, aTablet, WATCH_TIERS, plainBreakEven, searchIsLoose, setPriceKey, spendBreakdown, standIns as listStandIns,
  standInFilters, summarizePlan, tradeStatsFor, watchText,
  type StartKind, type TabletBase, type WatchEntry, type WatchMod, type WatchTier,
} from '../lib/tablets.ts';
import { shareWithin } from '../lib/profit.ts';
import { FULL_USES, tradeUrl } from '../lib/tradeLink.ts';
import { START_OVER, describeItem } from '../lib/stateWords.ts';
import valuable from '../../data/tablets/valuable.json';
import { baseArtUrl, currencyArtUrl } from './art.ts';
import { LevelLadder } from './LevelLadder.tsx';
import type { ItemLook } from './StateStrip.tsx';
import { LADDER_CARDS, itemsOf, levelsOf, walkthrough } from './words.ts';

/** One solve and everything it was asked: the tablet, the modifiers wanted, the watch list replayed. */
export interface SolvedTablet {
  readonly tablet: TabletBase;
  readonly chosen: readonly string[];
  /** The list the solver replayed: `markov.replay.seen[i]` is the odds of `watch[i]`. */
  readonly watch: readonly WatchEntry[];
  readonly markov: EngineMarkovResult;
  /** The tablet the craft starts from. The model prices the start overs; this first one is added here. */
  readonly plainCost: number;
  readonly start: StartKind;
}

export type WatchChange = { hide: WatchEntry } | { remove: WatchEntry } | { add: readonly WatchMod[] } | { showHidden: true };

const TIER_TITLE: Record<WatchTier, string> = {
  yours: 'Yours', superJackpot: 'Super jackpot', jackpot: 'Jackpot', veryGood: 'Very good', good: 'Good',
};

/** A count readably: 72, 3.2, 0.4. */
const howMany = (n: number): string => (n >= 10 ? Math.round(n).toLocaleString('en') : `${+n.toFixed(1)}`);

/** The picture for a line of what a craft uses: the orb, or the tablet for a tablet bought. */
function artFor(name: string, tablet: string): string | undefined {
  if (/tablet/i.test(name)) return baseArtUrl(tablet);
  const plain = name.replace(/^(?:Greater|Perfect) /, '');
  const orb = /^Transmutation/.test(plain) ? 'Orb of Transmutation' : /^Augmentation/.test(plain) ? 'Orb of Augmentation'
    : /^Regal/.test(plain) ? 'Regal Orb' : /^Exalted/.test(plain) ? 'Exalted Orb' : /^Chaos/.test(plain) ? 'Chaos Orb'
      : /^Annulment/.test(plain) ? 'Orb of Annulment' : /^Orbs? of Alchemy/.test(plain) ? 'Orb of Alchemy' : undefined;
  return orb ? currencyArtUrl(orb) : undefined;
}

/** Small pictures of what a move uses, for the step cards. */
function Icons({ names, size = 22 }: { names: readonly string[]; size?: number }) {
  const shown = names.map((n) => ({ n, src: currencyArtUrl(n) })).filter((x) => x.src);
  if (shown.length === 0) return null;
  return (
    <span className="s-icons" aria-hidden="true">
      {shown.map((x) => <img key={x.n} src={x.src} alt="" title={x.n} width={size} height={size} loading="lazy" />)}
    </span>
  );
}

/** The price a player put on a curated set (valuable.json), by its key: shown as a hint in its price box. */
const CURATED_PRICE = new Map(CURATED_TIERS.flatMap((tier) => CURATED.tiers[tier].flatMap((e) => (e.price
  ? e.tablets.map((t) => [setPriceKey(t, e.mods.map(({ id, min, max }) => ({ id, ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) }))), e.price] as const)
  : []))));
const PRICED_ON: string = (valuable as { pricedOn?: string }).pricedOn ?? '';

/** A price box: the number and its unit, committed on blur (a half-typed "1" is not a claim). */
function PriceBox({ unit: fallback, units, price, onPrice, label, hint, url, rates }: {
  unit: CostUnit; units: readonly CostUnit[]; price: TypedPrice | undefined; onPrice: (p: PriceEntry | undefined) => void; label: string; hint?: string | undefined;
  /** The set's trade search, and what a listing's price is read with: "Fill in the price" (FillPrice.tsx). */
  url: string; rates: ReadRates;
}) {
  const [unit, setUnit] = useState(units.find((u) => u.key === price?.unit) ?? fallback);
  const [text, setText] = useState(price === undefined ? '' : String(+(price.ex / unit.perExalt).toFixed(4)));
  const typed = parsePrice(text);
  const bad = text.trim() !== '' && typed === undefined;
  const commit = (u: CostUnit = unit): void => onPrice(typed === undefined ? undefined : { ex: typed * u.perExalt, unit: u.key });
  return (
    <span className="s-tab-pricebox">
      <input type="text" inputMode="decimal" value={text} aria-label={label} aria-invalid={bad} placeholder={hint ?? 'price'}
        onChange={(e) => setText(e.target.value)} onBlur={() => commit()} />
      <select aria-label={`Unit: ${label}`} value={unit.key} onChange={(e) => {
        const u = units.find((x) => x.key === e.target.value) ?? unit;
        setUnit(u);
        if (text.trim() !== '') commit(u);
      }}>
        {units.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
      </select>
      {bad && <span className="s-fine s-bad">not a number</span>}
      {!bad && price !== undefined && daysOld(price) > 0 && <span className="s-fine">typed {daysOld(price)} day{daysOld(price) === 1 ? '' : 's'} ago</span>}
      {url && <FillPrice url={url} rates={rates} text={text} what={label}
        onFill={(p) => { const v = boxText(p / unit.perExalt); setText(v); onPrice({ ex: p, unit: unit.key }); return v; }} />}
    </span>
  );
}

const RANK = { normal: 0, magic: 1, rare: 2 } as const;

export function TabletPlan({ solved: { tablet, chosen, watch, markov, plainCost, start }, league, rates, orbPrices, prices, onPrice, recounting, unit, units, onUnit, onWatch, hiddenCount }: {
  solved: SolvedTablet;
  league: string | undefined;
  rates: Rates;
  orbPrices: Readonly<Record<string, number | undefined>>;
  prices: Readonly<Record<string, TypedPrice>>;
  onPrice: (key: string, price: PriceEntry | undefined) => void;
  recounting: boolean;
  unit: CostUnit;
  units: readonly CostUnit[];
  onUnit: (key: CostUnit['key']) => void;
  onWatch: (change: WatchChange) => void;
  hiddenCount: number;
}) {
  const [startOne] = START_NAMES[start];
  const cost = markov.feasible ? plainCost + markov.expectedCost : undefined;
  const fmt = (ex: number): string => formatIn(unit, ex);
  const all = [...tablet.prefixes, ...tablet.suffixes];
  const modText = (id: string): string => all.find((m) => m.id === id)?.text ?? id;
  const label = (mods: readonly WatchMod[]): string[] => mods.map((m) => watchText(modText(m.id), m));
  const keyOf = (mods: readonly WatchMod[]): string => setPriceKey(tablet.id, mods);
  const asMods = (ids: readonly string[]): WatchMod[] => ids.map((id) => ({ id }));
  const rp = markov.replay;
  const sales = rp?.sales;
  const revenue = sales?.revenue ?? 0;
  const net = sales && rp && revenue > 0 ? plainCost + rp.meanCost - revenue : undefined;
  const spread = rp?.costPercentiles.length ? rp.costPercentiles.map((c) => c + plainCost) : undefined;
  const plan = rp ? summarizePlan(rp.movesPerCraft, start) : undefined;
  const uses = rp ? spendBreakdown(rp.movesPerCraft, plainCost, rp.meanCost, (k) => orbPrices[k], start, rp.spendByMove) : [];
  const exact = markov.bound === 'exact' && markov.feasible && Number.isFinite(markov.expectedCost);
  // A price beats the craft only when it is above what the craft can cost: a ceiling or the exact cost, never a
  // floor (at least X: the craft may cost more than the price).
  const beats = (ex: number): boolean => cost !== undefined && markov.bound !== 'lower' && ex > cost;
  const describe = (n: EnginePolicyNode): string => describeItem(n, 'A plain tablet', false);
  const drawn = useMemo(() => (exact ? { levels: levelsOf(markov), ladder: walkthrough(markov, describe, LADDER_CARDS) } : null),
    [markov, exact]);
  const look: ItemLook = useMemo(() => ({
    base: tablet.name, ...(baseArtUrl(tablet.name) ? { art: baseArtUrl(tablet.name)! } : {}), wanted: (text: string) => [text],
  }), [tablet]);
  const standIns = useMemo(() => {
    const table = markov.routes;
    if (!table || !exact) return [];
    const at = new Map<string, number>(table.keys.map((k, i) => [k, i]));
    return listStandIns((key) => { const i = at.get(key); return i === undefined ? undefined : table.value[i]; }, markov.expectedCost, plainCost);
  }, [markov, plainCost, exact]);
  // Every tablet the plan can leave in your hands, and its next move: the steps follow the crafts that go well.
  const moves = useMemo(() => {
    const seen = new Set<string>();
    return markov.nodes.filter((n) => !n.isGoal && !n.isRestart && n.action)
      .map((n) => ({ n, tablet: describe(n) }))
      .filter(({ tablet: t }) => (seen.has(t) ? false : (seen.add(t), true)))
      .sort((a, b) => RANK[a.n.rarity] - RANK[b.n.rarity] || b.n.present.length - a.n.present.length || a.tablet.localeCompare(b.tablet));
  }, [markov]);
  const why: Record<'fresh' | 'chaos' | 'mixed' | 'direct', string> = {
    fresh: `It starts a fresh tablet whenever a roll misses. At these prices that is cheaper than fixing a wrong roll with Chaos Orbs (${orbPrices.chaos === undefined ? 'no price' : fmt(orbPrices.chaos)} each, and each swaps a random modifier), when a new ${startOne} costs ${fmt(plainCost)}.`,
    chaos: `It keeps one tablet and rerolls it with Chaos Orbs: at these prices a Chaos Orb (${orbPrices.chaos === undefined ? 'no price' : fmt(orbPrices.chaos)}) costs less than a new ${startOne} (${fmt(plainCost)}) rolled back up.`,
    mixed: `It takes whichever costs less from where the tablet stands: a new ${startOne} (${fmt(plainCost)}) or a Chaos Orb (${orbPrices.chaos === undefined ? 'no price' : fmt(orbPrices.chaos)}).`,
    direct: 'What you asked for is common enough that most crafts land it on the way up (Transmute, Augment, Regal, Exalt), with no starting over or rerolling.',
  };
  const targetPrice = prices[keyOf(asMods(chosen))];
  const sale = targetPrice?.ex;
  const anyPriced = watch.some((e) => prices[keyOf(e.mods)]);
  const listing: ReadRates = { ...rates, orbs: orbPrices };
  const tradeFor = (mods: readonly WatchMod[]): string => (league ? tradeUrl({ league, baseName: tablet.name, rarity: 'nonunique', require: [FULL_USES], stats: tradeStatsFor(mods) }) : '');
  const tradeLink = (mods: readonly WatchMod[], what: string): ReactNode => {
    const url = tradeFor(mods);
    return url ? (
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Search on trade: ${what}`}
        title={searchIsLoose(mods) ? 'This modifier shares its wording with a similar one, so the search may list both.' : 'Opens the trade site with this search filled in'}>
        Search on trade{searchIsLoose(mods) ? ' ≈' : ''}
      </a>
    ) : null;
  };

  return (
    <section className="s-card s-result s-tab-result" aria-label="Your tablet plan">
      <div className="s-tab-result-head">
        <h2>{chosen.map(modText).join(' · ')}</h2>
        <label className="s-tab-unit">Show prices in
          <select value={unit.key} onChange={(e) => onUnit(e.target.value as CostUnit['key'])}>
            {units.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
          </select>
        </label>
      </div>

      {cost === undefined ? <p className="s-error">{markov.reason ?? 'No route reaches this tablet.'}</p> : (
        <div className="s-best s-tab-cost">
          <p className="s-fine s-tab-kicker">THIS CRAFT COSTS</p>
          <p className="s-big"><b>{markov.bound === 'exact' ? 'about ' : ''}{formatBoundedCost(markov.bound, cost, rates, unit)}</b></p>
          <p className="s-muted">
            On average, following the steps below: the {startOne} you start from and the Exalted Orbs that fill it to four modifiers
            included.{markov.bound === 'lower' ? ' The solve stopped early, so this is the least it can cost.' : markov.bound === 'upper' ? ' The solve stopped early, so this is the most it should cost.' : ''}
          </p>
          {spread && rp && (
            <p className="s-muted">Half the crafts cost less than {fmt(spread[50]!)}; to be 9 in 10 sure, bring about {fmt(spread[90]!)}{rp.runs < 500 ? ' (a long craft, so a rough read)' : ''}.</p>
          )}
          {!rp && markov.replayReason && <p className="s-muted">Not played out ({markov.replayReason}), so there is no spread and nothing is sold on the way.</p>}
          {uses.length > 0 && (
            <ul className="s-tab-uses" aria-label="An average craft uses">
              {uses.map((u) => {
                const art = artFor(u.name, tablet.name);
                return <li key={u.name}>{art && <img src={art} alt="" width={30} height={30} loading="lazy" />}<b>{howMany(u.count)}</b> {u.name}</li>;
              })}
            </ul>
          )}
          {plan && <p>{why[plan.strategy]} No Annulment Orbs: on a tablet they rarely pay for themselves.</p>}
          {net !== undefined && (
            <p className="s-tab-net">About <b>{fmt(net)}</b> net after selling what you hit on the way ({fmt(revenue)} a craft back). When the tablet holds a set you priced and selling beats carrying on, fill it to four modifiers, sell it, and start a fresh tablet.</p>
          )}
        </div>
      )}

      {drawn && drawn.levels.length > 0 && (
        <div className="s-tab-steps">
          <h3>Your steps</h3>
          <LevelLadder levels={drawn.levels} steps={drawn.ladder} idPrefix={`tab-${Math.round(markov.expectedCost)}`} caps={{ prefixes: 2, suffixes: 2 }}
            look={look} estimate redo={`start a new ${startOne}`} tip={false}
            {...(markov.nodes.find((n) => n.isGoal) ? { goal: markov.nodes.find((n) => n.isGoal)! } : {})}
            icons={(l) => <Icons names={itemsOf(l).filter((n) => n !== 'New white base')} />} money={fmt} />
        </div>
      )}
      {moves.length > 0 && (
        <details className="s-tab-moves">
          <summary>Holding a different tablet?</summary>
          <p className="s-fine">Whatever a roll leaves you holding, the plan’s next move for it. “Stop” means the plan starts a fresh tablet instead: this one can still be run or sold, the plan just counts it at nothing.</p>
          <div className="s-tab-table">
            <table>
              <thead><tr><th>You hold</th><th>Next</th><th>Still to spend</th></tr></thead>
              <tbody>
                {moves.map(({ n, tablet: t }) => {
                  const stop = n.action === START_OVER;
                  return (
                    <tr key={n.key}>
                      <td>{t}</td>
                      <td className={stop ? 's-tab-stop' : ''}>{stop ? `Stop: run or sell it, start a new ${startOne}` : <><Icons names={itemsOf(n.action ?? '')} size={18} /> {n.action}</>}</td>
                      <td>{stop ? '—' : fmt(n.expectedCost)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <div className="s-tab-watch">
        <h3>Worth selling if it lands</h3>
        <p className="s-fine" aria-live="polite">
          {recounting ? 'Recounting with your prices…'
            : anyPriced ? 'Your prices are counted: the cost above has you selling these whenever that pays.'
              : 'Type a price and the cost above counts you selling them.'}
        </p>
        {WATCH_TIERS.map((tier) => {
          const rows = watch.flatMap((entry, i) => (entry.tier === tier ? [{ entry, seen: rp?.seen[i], sold: sales?.perEntry[i] }] : []));
          if (rows.length === 0) return null;
          return (
            <div key={tier} className={`s-tab-tier ${tier}`}>
              <h4><span className="s-tab-dot" aria-hidden="true" />{TIER_TITLE[tier]}</h4>
              <ul>
                {rows.map(({ entry, seen, sold }) => {
                  const key = keyOf(entry.mods);
                  const words = label(entry.mods).join(' + ');
                  const price = prices[key];
                  const curated = CURATED_PRICE.get(key);
                  return (
                    <li key={key}>
                      <span className="s-tab-watch-mods">{label(entry.mods).map((w, j) => <span key={j}>{w}</span>)}</span>
                      <span className="s-fine">
                        {seen !== undefined ? `turns up in ${shareOfCrafts(seen)} of crafts` : exact ? 'odds not played out' : 'no odds while the cost is only a bound'}
                        {price && sold !== undefined && <> · {sold >= 1 ? `you’d sell about ${howMany(sold)} a craft` : `you’d sell one in ${shareOfCrafts(sold)} of crafts`}</>}
                        {price && beats(price.ex) && <> · worth more than the tablet you asked for</>}
                        {entry.note && <> · {entry.note}</>}
                      </span>
                      {tradeLink(entry.mods, words)}
                      <PriceBox key={key} url={tradeFor(entry.mods)} rates={listing} unit={unit} units={units} price={price} onPrice={(p) => onPrice(key, p)} label={`Price of ${aTablet(tablet.name)} with ${words}`}
                        hint={curated ? `${curated} (${PRICED_ON})` : undefined} />
                      <button type="button" className="s-link" onClick={() => onWatch(entry.tier === 'yours' ? { remove: entry } : { hide: entry })}
                        aria-label={`${entry.tier === 'yours' ? 'Remove' : 'Hide'} ${words}`}>{entry.tier === 'yours' ? 'Remove' : 'Hide'}</button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {CURATED_PRICE.size > 0 && <p className="s-fine">Grey prices in the boxes are a player’s, from the trade site on {PRICED_ON}, in an earlier league: check today’s before you count on them.</p>}
        <AddOwn tablet={tablet} chosen={chosen} onAdd={(mods) => onWatch({ add: mods })} />
        {hiddenCount > 0 && (
          <button type="button" className="s-link" onClick={() => onWatch({ showHidden: true })}>{hiddenCount} hidden: show {hiddenCount === 1 ? 'it' : 'them'} again</button>
        )}
      </div>

      {start === 'plain' && plainCost > 0 && standIns.length > 0 && (
        <div className="s-tab-tip">
          <h3>Cheaper start</h3>
          <p className="s-fine">A Magic tablet holding one modifier you don’t need can stand in for a plain one ({fmt(plainCost)}). Pay no more than this:</p>
          <ul>
            {standIns.map((s) => {
              const url = league ? tradeUrl({ league, baseName: tablet.name, rarity: 'magic', craftable: true, require: [FULL_USES, ...standInFilters(s)], stats: [] }) : '';
              return (
                <li key={s.side}>
                  Magic with one {s.side} you don’t need: worth up to <b>{fmt(s.worth)}</b>
                  {url && <> · <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Search on trade for a Magic ${tablet.name} with one ${s.side}`}>Search on trade</a></>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {cost !== undefined && (
        <details className="s-tab-sell">
          <summary>Is it worth crafting to sell?</summary>
          <p className="s-tab-sale">What the tablet you asked for sells for: {tradeLink(asMods(chosen), chosen.map(modText).join(' + '))}{' '}
            <PriceBox key={keyOf(asMods(chosen))} url={tradeFor(asMods(chosen))} rates={listing} unit={unit} units={units} price={targetPrice} onPrice={(p) => onPrice(keyOf(asMods(chosen)), p)} label={`Price of ${aTablet(tablet.name)} with ${chosen.map(modText).join(', ')}`} />
          </p>
          {sale === undefined ? <p className="s-fine">Type its price to see whether it pays.</p> : !exact ? (
            // A bound is not a cost to subtract: against a floor a loss can read as a profit, and against a ceiling a
            // profit as a loss (as the gear tabs' Craft to sell says, CraftToSell.tsx).
            <p className="s-fine">The cost above is only a bound, so this cannot say yet whether crafting it pays.</p>
          ) : (() => {
            const spend = net !== undefined && rp ? plainCost + rp.meanCost : cost;
            const per = sale + revenue - spend;
            const most = rp ? plainBreakEven(spendBreakdown(rp.movesPerCraft, plainCost, rp.meanCost, (k) => orbPrices[k], start, rp.spendByMove), sale + revenue) : undefined;
            return (
              <>
                <p className={per >= 0 ? 's-tab-pays' : 's-tab-loses'}>
                  {per >= 0 ? `It pays: about ${fmt(per)} a craft on average.` : `It loses about ${fmt(-per)} a craft on average.`}
                </p>
                <p className="s-fine">Spend {fmt(spend)}{revenue > 0 ? `, get back ${fmt(revenue)} selling on the way` : ''}, sell it for {fmt(sale)}.</p>
                {most !== undefined && <p className="s-fine">Pays while a {startOne} costs {fmt(most)} or less (you typed {fmt(plainCost)}). At another price the plan adapts, so the real line may sit a little higher.</p>}
                <p className="s-fine">Pays while it sells for {fmt(spend - revenue)} or more.</p>
                {spread && <p className="s-fine">Spend up to what it sells for and you finish {Math.round(shareWithin(spread, sale) * 100)}% of the time.</p>}
              </>
            );
          })()}
        </details>
      )}
    </section>
  );
}

/** "Add your own" to the watch list: one modifier, or two that have to land together. */
function AddOwn({ tablet, chosen, onAdd }: { tablet: TabletBase; chosen: readonly string[]; onAdd: (mods: readonly WatchMod[]) => void }) {
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const options = [...tablet.prefixes, ...tablet.suffixes].filter((m) => !chosen.includes(m.id));
  const pick = (value: string, set: (v: string) => void, aria: string, none: string) => (
    <select aria-label={aria} value={value} onChange={(e) => set(e.target.value)}>
      <option value="">{none}</option>
      {(['prefix', 'suffix'] as const).map((side) => (
        <optgroup key={side} label={side === 'prefix' ? 'Prefixes' : 'Suffixes'}>
          {options.filter((m) => m.side === side).map((m) => <option key={m.id} value={m.id}>{m.text}</option>)}
        </optgroup>
      ))}
    </select>
  );
  return (
    <div className="s-tab-addown">
      <span className="s-fine">Add your own:</span>
      {pick(first, setFirst, 'A modifier to watch for', 'a modifier')}
      {first && pick(second, setSecond, 'And a second one, on the tablet with it', 'and, with it (optional)')}
      <button type="button" className="s-secondary" disabled={!first} onClick={() => {
        onAdd([{ id: first }, ...(second && second !== first ? [{ id: second }] : [])]);
        setFirst(''); setSecond('');
      }}>Add to the list</button>
    </div>
  );
}
