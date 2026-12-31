// The Precursor Tablet planner on the Atlas crafting page (AtlasView.tsx): the full planner's Tablets tab
// (src/features/tablets/) in this page's look. Same solve, same picker rules, same watch list and prices kept in this
// browser; what changed is the layout (the maintainer's go-ahead on the 2026-12-07 mockup): pictures of the tablets,
// a live card of the tablet you are building, and a result laid out like the gear plan (TabletPlan.tsx).
//
// English only for now, like the Tablets tab it came from; the page says so in other languages.
import { useMemo, useState } from 'react';
import type { Engine } from '../lib/engine.ts';
import { priceBasis } from '../lib/engine.ts';
import { boxText, FillPrice } from './FillPrice.tsx';
import { parsePrice } from '../lib/startingItem.ts';
import { priceUnits, type CostUnit } from '../lib/currency.ts';
import { toExcludedKeys, useExclusions } from '../lib/currencyPrefs.ts';
import { limitsFor, useEffort } from '../lib/searchEffort.ts';
import { FULL_USES, tradeUrl } from '../lib/tradeLink.ts';
import {
  ODDS_CREDIT, PER_SIDE, START_NAMES, THIN_EVIDENCE, listTablets, ruledOutBy, setPriceKey, standInFilters, standInJunk, watchList,
  type StartKind, type TabletBase, type TabletMod, type WatchMod,
} from '../lib/tablets.ts';
import { addMine, hide, prefsFor, readWatch, removeMine, unhideAll, type WatchStore } from '../lib/tabletWatch.ts';
import { readPrices, readShownUnit, writePrice, writeShownUnit, type PriceEntry, type TypedPrice } from '../lib/tabletPrices.ts';
import { useSolveRunner } from '../features/engine/useSolveRunner.ts';
import { baseArtUrl } from './art.ts';
import { ItemCard, type CardItem } from './ItemCard.tsx';
import { TabletPlan, type SolvedTablet, type WatchChange } from './TabletPlan.tsx';

export interface TabletsViewProps {
  readonly eng: Engine;
}

/** "1 in 7": the rolls it takes, on average, for one roll on that side to be this modifier. */
export const oneIn = (share: number): string => `1 in ${share > 0 ? Math.round(1 / share).toLocaleString('en') : '—'}`;

const START_LABEL: Record<StartKind, string> = {
  plain: 'A plain tablet',
  prefix: 'Magic, with one prefix you don’t need',
  suffix: 'Magic, with one suffix you don’t need',
};

export function TabletsView({ eng }: TabletsViewProps) {
  const tablets = useMemo(() => listTablets(eng.data), [eng]);
  const [tabletId, setTabletId] = useState('Tablets_ritual');
  const tablet = tablets.find((t) => t.id === tabletId) ?? tablets[0];
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [search, setSearch] = useState('');
  const basis = priceBasis(eng);
  const units = priceUnits(basis.rates);
  // The unit every number here is shown in, and the one a new price box starts in: chaos unless the player picked
  // another, remembered in this browser (shared with the full planner's Tablets tab).
  const [shownKey, setShownKey] = useState<CostUnit['key']>(readShownUnit);
  const shown = units.find((u) => u.key === shownKey) ?? units[0]!;
  const [startKind, setStartKind] = useState<StartKind>('plain');
  // Each start's price kept apart, so switching back and forth keeps both.
  const [startPrices, setStartPrices] = useState<Record<StartKind, { readonly text: string; readonly unit: CostUnit['key'] }>>(
    () => ({ plain: { text: '1', unit: shownKey }, prefix: { text: '1', unit: shownKey }, suffix: { text: '1', unit: shownKey } }));
  const startPrice = startPrices[startKind];
  const startUnit = units.find((u) => u.key === startPrice.unit) ?? units[0]!;
  const typed = parsePrice(startPrice.text);
  const startCost = typed === undefined ? undefined : typed * startUnit.perExalt;
  const [prices, setPrices] = useState<Record<string, TypedPrice>>(readPrices);
  const [watchStore, setWatchStore] = useState<WatchStore>(readWatch);
  const [solved, setSolved] = useState<SolvedTablet | null>(null);
  const [runErr, setRunErr] = useState<string | null>(null);
  const runner = useSolveRunner();
  const excludedKeys = toExcludedKeys(useExclusions());
  const effort = useEffort();
  const ruledOut = useMemo(() => ruledOutBy(eng.data, chosen), [eng, chosen]);

  if (!tablet) return null;
  const showIn = (key: CostUnit['key']): void => { setShownKey(key); writeShownUnit(key); };

  /** Solve a craft: the one picked now, or after a price or watch-list change, the one already solved, again. */
  const compute = (
    spec: { tablet: TabletBase; chosen: readonly string[]; plain: number | undefined; start: StartKind } = { tablet, chosen, plain: startCost, start: startKind },
    priceMap: Readonly<Record<string, TypedPrice>> = prices,
    store: WatchStore = watchStore,
  ): void => {
    const { tablet: tb, chosen: want, plain: cost, start } = spec;
    if (want.length === 0) return;
    // A Magic starting tablet is planned as holding the likeliest modifier on its side that the craft neither wants
    // nor is blocked by; a start over buys another of the same.
    const junk = start === 'plain' ? undefined : standInJunk(tb, want, ruledOutBy(eng.data, want), start);
    if (start !== 'plain' && !junk) { setRunErr('No modifier on that side can sit beside the ones you picked.'); return; }
    const watch = watchList(tb, want, prefsFor(store, tb.id));
    setRunErr(null);
    const picked = (side: readonly { id: string }[]): number => want.filter((id) => side.some((m) => m.id === id)).length;
    // The request is the Tablets tab's, word for word (TabletsTab.tsx): the same solve, so the same answer.
    runner.run({
      kind: 'lab',
      from: junk === undefined ? { baseId: tb.id, level: 100 } : {
        item: {
          baseId: tb.id, level: 100, rarity: 'magic',
          prefixes: start === 'prefix' ? [{ modId: junk, tierDisplay: 1 }] : [],
          suffixes: start === 'suffix' ? [{ modId: junk, tierDisplay: 1 }] : [],
        },
      },
      ...(junk === undefined ? {} : { rebuyable: true }),
      targets: want.map((modId) => ({ modId, tierDisplay: 1 })),
      ...(cost === undefined ? {} : { baseCost: cost }),
      // A tablet always runs with four modifiers: any slot still empty at the end is filled with an Exalt, counted.
      spare: { prefixes: PER_SIDE - picked(tb.prefixes), suffixes: PER_SIDE - picked(tb.suffixes) },
      fillOnFinish: true,
      smallLattice: true,
      watch: watch.map((e) => e.mods),
      sell: watch.map((e) => priceMap[setPriceKey(tb.id, e.mods)]?.ex ?? 0),
      effort: limitsFor(effort),
      // Never an Annulment Orb on a tablet (the maintainer's call, 2026-09-23).
      excluded: [...new Set([...excludedKeys, 'annul'])],
    }, {
      onResult: (res) => {
        if (res.kind !== 'lab') return;
        setSolved({ tablet: tb, chosen: want, watch, markov: res.markov, plainCost: cost ?? 0, start });
      },
      onError: (e, appUpdated) => {
        setSolved(null);
        setRunErr(appUpdated ? 'The site was updated while this ran. Reload the page and try again.'
          : e instanceof Error ? e.message : String(e));
      },
    });
  };
  const again = (priceMap: Readonly<Record<string, TypedPrice>>, store: WatchStore): void => {
    if (solved) compute({ tablet: solved.tablet, chosen: solved.chosen, plain: solved.plainCost, start: solved.start }, priceMap, store);
  };
  const onPrice = (key: string, price: PriceEntry | undefined): void => {
    const next = writePrice(key, price);
    setPrices(next);
    // A price for a set on the watch list recounts the craft: the plan then sells it whenever that pays.
    if (solved && solved.watch.some((e) => setPriceKey(solved.tablet.id, e.mods) === key)) again(next, watchStore);
  };
  const onWatch = (change: WatchChange): void => {
    if (!solved) return;
    const id = solved.tablet.id;
    const keyOf = (mods: readonly WatchMod[]): string => setPriceKey(id, mods);
    const next = 'hide' in change ? hide(watchStore, keyOf(change.hide.mods))
      : 'remove' in change ? removeMine(watchStore, id, keyOf(change.remove.mods), keyOf)
      : 'add' in change ? addMine(watchStore, id, change.add, keyOf)
      : unhideAll(watchStore, id);
    setWatchStore(next);
    again(prices, next);
  };
  const pickTablet = (id: string): void => {
    if (id === tablet.id) return;
    runner.cancel();
    setTabletId(id); setChosen([]); setSolved(null); setSearch('');
  };
  const toggle = (id: string): void => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const all = [...tablet.prefixes, ...tablet.suffixes];
  const modOf = (id: string): TabletMod | undefined => all.find((m) => m.id === id);
  const sideCount = (side: 'prefix' | 'suffix'): number => chosen.filter((id) => modOf(id)?.side === side).length;
  const card: CardItem = {
    // A Magic tablet holds one prefix and one suffix; a second on either side makes it Rare.
    rarity: chosen.length === 0 ? 'normal' : sideCount('prefix') <= 1 && sideCount('suffix') <= 1 ? 'magic' : 'rare',
    goal: true,
    name: 'Your tablet',
    base: tablet.name,
    ...(baseArtUrl(tablet.name) ? { art: baseArtUrl(tablet.name)! } : {}),
    lines: chosen.flatMap((id) => { const m = modOf(id); return m ? [{ lines: [m.text], side: m.side }] : []; }),
    slots: { prefixes: sideCount('prefix'), maxPrefixes: PER_SIDE, suffixes: sideCount('suffix'), maxSuffixes: PER_SIDE },
  };
  const needle = search.trim().toLowerCase();
  const trade = basis.league ? tradeUrl(startKind === 'plain'
    ? { league: basis.league, baseName: tablet.name, rarity: 'normal', craftable: true, require: [FULL_USES], stats: [] }
    : { league: basis.league, baseName: tablet.name, rarity: 'magic', craftable: true, require: [FULL_USES, ...standInFilters({ side: startKind, worth: 0 })], stats: [] }) : '';

  return (
    <div className="s-tab">
      <section className="s-tab-part" aria-labelledby="tab-which">
        <h2 id="tab-which">1. Which tablet</h2>
        <div className="s-tab-bases" role="group" aria-label="Which tablet">
          {tablets.map((t) => {
            const art = baseArtUrl(t.name);
            return (
              <button key={t.id} type="button" className={t.id === tablet.id ? 'on' : ''} aria-pressed={t.id === tablet.id} onClick={() => pickTablet(t.id)}>
                {art && <img src={art} alt="" width={44} height={44} loading="lazy" />}
                <span>{t.name}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="s-tab-part" aria-labelledby="tab-want">
        <h2 id="tab-want">2. What you want on it</h2>
        <div className="s-tab-want">
          <div className="s-tab-picker">
            <label className="s-sr" htmlFor="tab-search">Search tablet modifiers</label>
            <input id="tab-search" type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search modifiers" />
            <div className="s-tab-cols">
              {(['prefix', 'suffix'] as const).map((side) => {
                const mods = side === 'prefix' ? tablet.prefixes : tablet.suffixes;
                const count = mods.filter((m) => chosen.includes(m.id)).length;
                return (
                  <div key={side} className={`s-tab-col ${side}`}>
                    <h3>{side === 'prefix' ? 'Prefixes' : 'Suffixes'} <span>{count} of {PER_SIDE} picked</span></h3>
                    <ul>
                      {mods.filter((m) => needle === '' || m.text.toLowerCase().includes(needle)).map((m) => {
                        const picked = chosen.includes(m.id);
                        // A picked modifier is never blocked: it has to stay clickable to come off again.
                        const reason = picked ? undefined : ruledOut.get(m.id) ?? (count >= PER_SIDE ? 'this side is full: remove a picked one first' : undefined);
                        return (
                          <li key={m.id}>
                            <button type="button" className={picked ? 'on' : ''} aria-pressed={picked} disabled={reason !== undefined}
                              aria-label={picked ? `Remove ${m.text} from the tablet` : `Add ${m.text}`}
                              {...(reason ? { 'aria-describedby': `tab-why-${m.id}` } : {})}
                              onClick={() => toggle(m.id)}>
                              <span className="s-tab-mod">{m.text}</span>
                              <span className="s-fine">
                                {oneIn(m.share)} rolls on this side
                                {m.seen === 0 ? <> · never counted, so its odds are assumed</> : m.seen < THIN_EVIDENCE && <> · seen {m.seen} times, so rough</>}
                                {reason && <span id={`tab-why-${m.id}`}> · {reason}</span>}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="s-tab-card">
            <ItemCard item={card} />
            {chosen.length === 0 && <p className="s-fine">Click a modifier to add it. Click it again to remove it.</p>}
          </div>
        </div>
      </section>

      <section className="s-tab-part" aria-labelledby="tab-start">
        <h2 id="tab-start">3. What you start from</h2>
        <div className="s-tab-starts" role="group" aria-label="What you start from">
          {(['plain', 'prefix', 'suffix'] as const).map((k) => (
            <button key={k} type="button" className={startKind === k ? 'on' : ''} aria-pressed={startKind === k} onClick={() => setStartKind(k)}>{START_LABEL[k]}</button>
          ))}
        </div>
        <div className="s-tab-go">
          <label>What one costs you
            <span className="s-tab-price">
              <input type="text" inputMode="decimal" value={startPrice.text} aria-invalid={startPrice.text.trim() !== '' && typed === undefined}
                aria-label={`What one costs you: a ${START_NAMES[startKind][0]}`}
                onChange={(e) => setStartPrices((p) => ({ ...p, [startKind]: { ...p[startKind], text: e.target.value } }))} />
              <select aria-label="Unit of that price" value={startUnit.key}
                onChange={(e) => setStartPrices((p) => ({ ...p, [startKind]: { ...p[startKind], unit: e.target.value as CostUnit['key'] } }))}>
                {units.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
              </select>
            </span>
          </label>
          {trade && (
            <FillPrice url={trade} rates={{ ...basis.rates, orbs: eng.prices.currency }} text={startPrice.text}
              onFill={(p) => { const v = boxText(p / startUnit.perExalt); setStartPrices((was) => ({ ...was, [startKind]: { ...was[startKind], text: v } })); return v; }}>
              <a href={trade} target="_blank" rel="noopener noreferrer">{startKind === 'plain' ? 'Find a plain one on trade' : 'Find one on trade'}</a>
            </FillPrice>
          )}
          <button type="button" className="s-primary" onClick={() => compute()} disabled={runner.computing || chosen.length === 0}>
            {runner.computing ? 'Working…' : 'What does it cost?'}
          </button>
        </div>
        <p className="s-fine">
          {chosen.length === 0 ? 'Pick at least one modifier. ' : ''}
          Tablets have no poe.ninja price: type what you pay.
          {startCost === undefined && startPrice.text.trim() !== '' && ' That price isn’t a number, so the plan counts the tablets you buy as free.'}
        </p>
        {runner.computing && (
          <div className="s-tab-progress" role="status">
            <span>Working out the plan…</span>
            <button type="button" className="s-secondary" onClick={runner.cancel}>Cancel</button>
          </div>
        )}
        {runErr && <p className="s-error">{runErr}</p>}
      </section>

      {solved && (
        <TabletPlan solved={solved} league={basis.league} rates={basis.rates ?? {}} orbPrices={eng.prices.currency}
          prices={prices} onPrice={onPrice} recounting={runner.computing} unit={shown} units={units} onUnit={showIn} onWatch={onWatch}
          hiddenCount={watchStore.hidden.filter((k) => k.startsWith(`${solved.tablet.id}|`)).length} />
      )}

      <p className="s-fine s-tab-credit">
        Odds: {ODDS_CREDIT.who}’s rolling counts ({ODDS_CREDIT.rolls.toLocaleString('en')} modifiers seen). Tablet weights aren’t
        published, so the odds are estimates. Trade searches use Exiled Exchange 2’s ids. Prices you type stay in this browser.
        Plans never use an Annulment Orb.
      </p>
    </div>
  );
}

