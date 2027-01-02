// Buying a half-made item instead of crafting it (the maintainer's designs, 2026-12-20 and 2026-12-28): the two that save
// the most in the cost card ("Or skip the start: buy one of these"), so a player sees them before step 1, and "Buy this
// item instead" on every step card whose item is worth buying. Each has a trade search for that item (buyInstead.ts
// `buySearch`) and a price box; the price says buy or craft, counting a new one bought on every miss. "Start from this
// item" opens the plan at that card, counts the item at the player's price in the cost card, and turns the card's "Start
// over on a new base" into "Buy another". The page never asks the trade site anything (GGG ToS §7).
import { flushSync } from 'react-dom';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { EngineMarkovResult, PolicyMod } from '../lib/engineTypes.ts';
import { loadGearTrade, type GearTrade } from '../lib/gearTrade.ts';
import { tradeUrl } from '../lib/tradeLink.ts';
import type { ReadRates } from '../lib/listingPrice.ts';
import { ItemCard, type CardItem } from './ItemCard.tsx';
import { MiniCard, type MiniLine } from './MiniCard.tsx';
import { PLAN_GOTO, type PlanGoto } from '../overlay/overlayEvents.ts';
import { magicLimits } from '../../packages/engine/src/item.ts';
import type { Caps, ItemLook } from './StateStrip.tsx';
import { readPrice, type TypedPrice } from './boughtBases.ts';
import { allOffers, alwaysLocked, askedBy, bestOffers, buySearch, listedCaps, pastGroup, verdict, type AlsoPaid, type BuyOffer, type BuyStage, type BuyTarget } from './buyInstead.ts';
import { perUnit, PriceBox } from './PriceBox.tsx';
import { modWords } from './words.ts';
import { rich, useI18n } from './I18n.tsx';

/** An item the player chose to buy, at the price they typed (exalts). */
export interface Bought { readonly offer: BuyOffer; readonly price: number }

interface Shared {
  /** The cost card's. */
  readonly offers: readonly BuyOffer[];
  /** The offer a step card's item is, by its stage and any of its states. */
  readonly at: (stage: number, nodeKeys: readonly string[]) => BuyOffer | undefined;
  readonly whole: number;
  readonly bought: Bought | null;
  readonly setBought: (b: Bought | null) => void;
  /** The price typed for each offer: one for the cost card and the step card. */
  readonly typed: ReadonlyMap<string, TypedPrice>;
  readonly setTyped: (offer: BuyOffer, v: TypedPrice) => void;
  /** An offer's trade search; undefined where its item has none. */
  readonly link: (offer: BuyOffer) => { readonly url: string; readonly loose: boolean } | undefined;
  /** Offers opened on the whole-plan view, where a card's panel stays closed until asked for. */
  readonly open: ReadonlySet<string>;
  readonly setOpen: (offer: BuyOffer) => void;
  readonly look: ItemLook;
  /** The offer's mods every copy has fractured (`alwaysLocked`). */
  readonly locked: (offer: BuyOffer) => ReadonlySet<PolicyMod>;
  readonly caps: Caps;
  /** The slots a listing of the offered item has (`listedCaps`). */
  readonly listed: (offer: BuyOffer) => { readonly prefixes: number; readonly suffixes: number };
  readonly level: number;
  readonly money: (exalts: number) => string;
  readonly rates: ReadRates;
  readonly unit: Unit;
  readonly onGo: (offer: BuyOffer) => void;
  /** The rune an item with more suffixes than usual was made with (`BuyOffer.runeIn`), as the game names it. */
  readonly runeName: string | undefined;
}

export type Unit = 'exalt' | 'divine';

const idOf = (o: BuyOffer): string => `${o.stage}|${o.key}`;

const BuyContext = createContext<Shared | null>(null);

/** The part of a planner stage this reads: its solve, and what says its items are not this solve's own. */
export interface BuyStageLike {
  readonly result: { readonly markov: EngineMarkovResult };
  readonly carry?: { readonly cases?: unknown } | undefined;
  readonly spec: { readonly zero?: unknown; readonly req?: { readonly targets: readonly BuyTarget[] } };
}

/** Each item's search, built when its card is first drawn: a big plan passes through thousands of items. */
function remembered(make: Shared['link']): Shared['link'] {
  const made = new Map<string, ReturnType<Shared['link']>>();
  return (o) => {
    const k = idOf(o);
    if (!made.has(k)) made.set(k, make(o));
    return made.get(k);
  };
}

/** Keyed by the craft where it is used, and `plan` by which of its plans is shown: a new one starts with nothing bought or typed. Not in the key:
 *  the prices typed on "Which base should you start with?" stand inside, and a plan found while the player types one would take the box away. */
export function BuyProvider({ plan, stages, first, finish, also, runeName, owned, away = false, data, baseId, targets, caps, level, shown, league, sockets, look, money, divine, rates, unit, onGo, children }: {
  plan: string;
  stages: readonly BuyStageLike[]; first: number; finish: number;
  /** The parts of `finish` that buying an item changes. A fresh object each draw: read by its values. */
  also?: AlsoPaid | undefined;
  runeName?: string | undefined;
  /** A craft from an item the player holds: nothing is offered (its items may hold what the states don't mark). */
  owned: boolean;
  /** Another plan is on the page (one from a bought base, FindBases.tsx): an item bought here waits until this one is back. */
  away?: boolean;
  data: PatchData; baseId: string; targets: readonly BuyTarget[];
  caps: Caps; level: number; shown: string | undefined;
  /** The least rune sockets each item to buy has (sockets.ts); absent: any. */
  sockets?: number | undefined;
  league: string | undefined; look: ItemLook; money: (exalts: number) => string; divine: number | undefined;
  /** What a trade listing's price is read with, for "Fill in the price". */
  rates?: ReadRates;
  /** The unit the results read in: a price box starts in it. */
  unit: Unit;
  /** Open the plan at the offer's card. */
  onGo: (offer: BuyOffer) => void;
  children: ReactNode;
}) {
  const alsoSig = JSON.stringify(also ?? null);
  const rune = useMemo(() => (JSON.parse(alsoSig) as AlsoPaid | null)?.rune, [alsoSig]);
  const all = useMemo(() => {
    // Fracture first's steps start from a fractured item their states do not mark: a search would ask for it unfractured.
    if (owned || away || stages.some((st) => st.spec.zero !== undefined)) return [];
    const parts: BuyStage[] = stages.map((st) => ({ markov: st.result.markov, ...(st.carry?.cases ? { skip: true } : {}) }));
    return allOffers(parts, first, finish, askedBy(data, targets), (JSON.parse(alsoSig) as AlsoPaid | null) ?? undefined);
  }, [stages, first, finish, alsoSig, owned, away, data, targets]);
  const whole = useMemo(() => first + finish + stages.reduce((a, st) => a + st.result.markov.expectedCost, 0), [stages, first, finish]);
  const [bought, setBought] = useState<Bought | null>(null);
  const [typed, setTypedMap] = useState<ReadonlyMap<string, TypedPrice>>(new Map());
  const [open, setOpenSet] = useState<ReadonlySet<string>>(new Set());
  const [trade, setTrade] = useState<GearTrade | null>(null);
  const [of, setOf] = useState(plan);
  if (of !== plan) { setOf(plan); setBought(null); setTypedMap(new Map()); setOpenSet(new Set()); }
  useEffect(() => {
    if (all.length === 0 || !league) return;
    let live = true;
    loadGearTrade().then((x) => { if (live) setTrade(x); }, () => undefined);
    return () => { live = false; };
  }, [all, league]);
  const link = useMemo(
    () => remembered((o) => {
      if (!trade || !league) return undefined;
      const found = buySearch(trade, data, baseId, o, targets, listedCaps(o, caps, rune), level, shown, stages[o.stage]?.spec.req?.targets);
      return found && { url: tradeUrl({ league, ...found.search, minSockets: sockets }), loose: found.loose };
    }),
    [trade, league, data, baseId, targets, caps, rune, level, shown, stages, sockets],
  );
  const offers = useMemo(() => bestOffers(all, pastGroup(data, targets)), [all, data, targets]);
  const at = useMemo(() => {
    const by = new Map<string, BuyOffer>();
    for (const o of all) for (const k of o.keys) by.set(`${o.stage}|${k}`, o);
    return (stage: number, nodeKeys: readonly string[]) => {
      // A card can stand for several look-alike items: the one worth least, so the card never promises too much.
      let worst: BuyOffer | undefined;
      for (const k of nodeKeys) { const o = by.get(`${stage}|${k}`); if (!o) return undefined; if (!worst || o.worth < worst.worth) worst = o; }
      return worst;
    };
  }, [all]);
  const value: Shared = {
    offers, at, whole, bought: away ? null : bought, setBought, typed, link, open, look, locked: (o) => alwaysLocked(data, o, targets), caps, listed: (o) => listedCaps(o, caps, rune), level, money, rates: rates ?? (divine === undefined ? {} : { divine }), unit, onGo, runeName,
    setTyped: (o, v) => setTypedMap((m) => new Map(m).set(idOf(o), v)),
    setOpen: (o) => setOpenSet((m) => new Set(m).add(idOf(o))),
  };
  return <BuyContext.Provider value={value}>{children}</BuyContext.Provider>;
}

/** The item a bought offer stands for, at the player's price, for the cost card. Null when none was bought. */
export function useBought(): { readonly bought: Bought; readonly whole: number; readonly undo: () => void; readonly go: () => void } | null {
  const s = useContext(BuyContext);
  if (!s?.bought) return null;
  const { bought } = s;
  return { bought, whole: s.whole, undo: () => s.setBought(null), go: () => s.onGo(bought.offer) };
}

/**
 * What the page draws of the plan's start once an item is bought: `then` with that item as a card, `children` otherwise.
 * Until 2026-12-29 the page went on saying it started from a white base, and drew one.
 */
export function BoughtOr({ then, children }: { then: (item: CardItem) => ReactNode; children: ReactNode }) {
  const s = useContext(BuyContext);
  const { t } = useI18n();
  if (!s?.bought) return <>{children}</>;
  const { offer } = s.bought;
  const cap = offer.rarity === 'magic' ? magicLimits(s.caps) : s.caps;
  // The mods it must hold besides the wanted ones; any more it may hold read as open slots ("any suffix").
  const others = (['prefix', 'suffix'] as const).flatMap((side) => Array.from({ length: offer.others[`${side}es`][0] }, () => ({ lines: [t(`buy.other.${side}`)], side, kind: 'junk' as const })));
  const used = (side: 'prefix' | 'suffix'): number => offer.mods.filter((m) => m.type === side).length + offer.others[`${side}es`][0];
  const card: CardItem = {
    rarity: offer.rarity, base: s.look.base, ...(s.look.art ? { art: s.look.art } : {}), properties: [t('card.itemLevel', { level: s.level })],
    slots: { prefixes: used('prefix'), maxPrefixes: Math.max(cap.prefixes, used('prefix')), suffixes: used('suffix'), maxSuffixes: Math.max(cap.suffixes, used('suffix')) },
    lines: [...linesOf(offer, s).map((l) => ({ lines: [l.t], ...(l.side ? { side: l.side } : {}), ...(l.tier !== undefined ? { tier: l.tier } : {}), ...(l.fractured ? { fractured: true } : {}) })), ...others],
  };
  return <>{then(card)}</>;
}

/** The start card: the item bought, or the plan's own. */
export function StartCard({ item }: { item: CardItem }) {
  return <BoughtOr then={(card) => <ItemCard item={card} />}><ItemCard item={item} /></BoughtOr>;
}

/** Whether this part starts at an item the player buys. */
export function useStartsBought(stage: number): boolean {
  return useContext(BuyContext)?.bought?.offer.stage === stage;
}

/**
 * A part of the craft: folded while the bought item is already past it. Its cards stay on the page, because a start over on
 * a new white base goes back to them: a jump there opens the fold (jumpCard, or the map's own event).
 */
export function PartFold({ stage, last, title, children }: {
  stage: number;
  /** The craft's last part. */
  last: number;
  title: string; children: ReactNode;
}) {
  const { t } = useI18n();
  const at = useContext(BuyContext)?.bought?.offer.stage;
  const skipped = at !== undefined && stage < at;
  // A miss in the last part buys another item: only elsewhere can the plan still go back to a white base.
  const buysAgain = useBuyAgain(last) !== null;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!skipped) return;
    const on = (e: Event) => { if ((e as CustomEvent<PlanGoto>).detail.stage === stage) flushSync(() => setOpen(true)); };
    window.addEventListener(PLAN_GOTO, on, { capture: true });
    return () => window.removeEventListener(PLAN_GOTO, on, { capture: true });
  }, [skipped, stage]);
  if (!skipped) return <>{children}</>;
  return (
    <section className="s-card s-skip">
      <h2>{title}</h2>
      <p className="s-muted">{t('buy.skipWhy', { n: at + 1 })}{!buysAgain && ` ${t('buy.skipAgain')}`}</p>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>{t('buy.skipShow')}</summary>
        {children}
      </details>
    </section>
  );
}

/** Whether this part starts at an item bought with the plan's rune already in it: nothing to socket. */
export function useRuneBought(stage: number): boolean {
  const b = useContext(BuyContext)?.bought;
  return b?.offer.stage === stage && b.offer.runeIn === true;
}

/** Inside the step an item was bought for: what a start over does instead, buy another. Null elsewhere. */
export function useBuyAgain(stage: number): (() => void) | null {
  const s = useContext(BuyContext);
  if (!s?.bought || s.bought.offer.stage !== stage || !verdict(s.bought.offer, s.bought.price).again) return null;
  const { offer } = s.bought;
  return () => s.onGo(offer);
}

/** The offers, for the cost card: nothing when no item is worth buying, or once one is bought. */
export function BuyOffers() {
  const s = useContext(BuyContext);
  const { t } = useI18n();
  if (!s || s.bought) return null;
  const shown = s.offers.filter((o) => s.link(o));
  if (shown.length === 0) return null;
  return (
    <div className="bi" role="group" aria-labelledby="bi-h">
      <h3 id="bi-h" className="bi-h">{t('buy.head')}</h3>
      <div className="bi-list">{shown.map((o) => <Offer key={idOf(o)} s={s} offer={o} />)}</div>
    </div>
  );
}

function linesOf(offer: BuyOffer, { look, locked }: Shared): MiniLine[] {
  const gold = locked(offer);
  return offer.mods.map((m) => {
    const words = modWords(m.text);
    return {
      t: look.wanted(words, m.type).join(', '), k: 'want' as const, side: m.type,
      ...(m.essence ? { tier: 'essence' as const } : m.tier !== undefined ? { tier: look.tier?.(words, m.tier, m.type) ?? m.tier } : {}),
      ...(gold.has(m) ? { fractured: true } : {}),
    };
  }).sort((a, b) => (a.side === b.side ? 0 : a.side === 'prefix' ? -1 : 1));
}

/** A count of items for a sentence: whole from two up, one decimal between one and two. */
const countWords = (n: number): string => (n < 1.95 ? n.toFixed(1) : Math.round(n).toLocaleString('en-US'));
/** Under this many items on average, one is enough to say. */
const ONE = 1.05;

/** Why more than one is bought: the move that misses, or the step as a whole. Empty where one is enough. */
function useWhy(offer: BuyOffer): string {
  const { t } = useI18n();
  const n = offer.tries ? 1 / offer.tries.chance : 1;
  if (n < 1.95) return '';
  const move = offer.move?.replace(/\s*[(+].*$/, '');
  return move ? t('buy.whyMove', { move, n: countWords(n) }) : t('buy.whyTry', { n: countWords(n) });
}

/** One in the cost card: the item, what it is worth, how many, and its price box. */
function Offer({ s, offer }: { s: Shared; offer: BuyOffer }) {
  const { t } = useI18n();
  const lines = linesOf(offer, s);
  const why = useWhy(offer);
  const n = verdict(offer, 0).items;
  const others: MiniLine[] = (['prefix', 'suffix'] as const).flatMap((side) => {
    const [a, b] = offer.others[`${side}es`];
    if (b === 0) return [];
    if (a === 0) return [{ t: t(`buy.any.${side}`), k: 'junk' as const, side }];
    return Array.from({ length: a }, () => ({ t: t(`buy.other.${side}`), k: 'junk' as const, side }));
  });
  const all = [...lines, ...others].sort((a, b) => (a.side === b.side ? 0 : a.side === 'prefix' ? -1 : 1));
  // The slots in use are only said where the item has one exact count of them.
  const exact = offer.others.prefixes[0] === offer.others.prefixes[1] && offer.others.suffixes[0] === offer.others.suffixes[1];
  return (
    <div className="bi-offer">
      <div className="bi-item">
        <MiniCard rarity={offer.rarity} base={s.look.base} lines={all} art={s.look.art} level={s.look.itemLevel}
          {...(exact ? { caps: offer.rarity === 'magic' ? magicLimits(s.caps) : { prefixes: s.caps.prefixes, suffixes: Math.max(s.caps.suffixes, all.filter((l) => l.side === 'suffix').length) } } : {})} />
      </div>
      <div className="bi-body">
        <div className="bi-text">
          <p className="bi-what">{t(offer.rarity === 'magic' ? 'buy.magic' : 'buy.rare', { mods: lines.map((l) => l.t).join(' · ') })}</p>
          <p className="bi-math">{rich(t(n < ONE ? 'buy.under' : 'buy.underMany', { n: countWords(n) }), { worth: <b>{s.money(offer.worth)}</b> })}{why && ` ${why}`}</p>
        </div>
        <Choice s={s} offer={offer} lines={lines} />
        <button type="button" className="sc-link" onClick={() => s.onGo(offer)}>{t('buy.see')}</button>
      </div>
    </div>
  );
}

/** The price box, and once a price is in it, what the craft costs each way and which to do. */
function Choice({ s, offer, lines }: { s: Shared; offer: BuyOffer; lines: readonly MiniLine[] }) {
  const { t } = useI18n();
  const why = useWhy(offer);
  const link = s.link(offer);
  const per = perUnit(s.rates);
  const typed = s.typed.get(idOf(offer)) ?? { text: '', unit: per[s.unit] ? s.unit : 'exalt' };
  const price = readPrice(typed, per) ?? undefined;
  const v = price === undefined ? undefined : verdict(offer, price);
  const mods = lines.map((l) => l.t).join(' · ');
  const locked = lines.filter((l) => l.fractured);
  const count = (side: 'prefixes' | 'suffixes'): string => {
    const [a, b] = offer.others[side];
    const cap = (offer.rarity === 'magic' ? magicLimits(s.caps) : s.listed(offer))[side];
    const free = cap - offer.mods.filter((m) => `${m.type}es` === side).length;
    return b === 0 ? t('buy.none') : a === b ? String(a) : a > 0 ? t('buy.range', { a, b }) : b >= free ? t('buy.any') : t('buy.upTo', { n: b });
  };
  return (
    <>
      <div className="hb-price">
        <p className="hb-label">{t('buy.each')}</p>
        <PriceBox price={typed} set={(p) => s.setTyped(offer, p)} rates={s.rates} what={mods} url={link?.url} noSearch={false} />
      </div>
      {v && price !== undefined && (
        <div role="status">
          <ul className="hb-vs" aria-label={t('buy.vs')}>
            <li className={v.buy ? 'on' : ''}>
              <span>{t('buy.way')}<small>{v.items < ONE ? t('buy.wayOne', { rest: s.money(v.total - price) })
                : <>{t('buy.wayMany', { n: countWords(v.items), items: s.money(v.items * price), rest: s.money(v.total - v.items * price) })}{why && ` ${why}`}</>}</small></span>
              <b>{s.money(v.total)}</b>
            </li>
            <li className={v.buy ? '' : 'on'}><span>{t('buy.craft')}<small>{t('buy.craftNow')}</small></span><b>{s.money(s.whole)}</b></li>
          </ul>
          <div className="hb-ans">
            <p className="hb-say">{v.buy ? t('buy.yes', { saved: s.money(s.whole - v.total) }) : t('buy.no', { price: s.money(price) })}</p>
            {v.buy && <button type="button" className="s-primary" onClick={() => { s.setBought({ offer, price }); s.onGo(offer); }}>{t('buy.start')}</button>}
          </div>
        </div>
      )}
      <p className="hb-fine">
        {t('buy.asks', { mods, level: s.level, p: count('prefixes'), s: count('suffixes') })} {locked.length > 0 ? t('buy.skipLocked', { mods: locked.map((l) => l.t).join(' · ') }) : t('buy.skip')}
        {link?.loose && ` ${t('buy.loose')}`}{offer.runeIn && s.runeName && ` ${t('buy.runeIn', { rune: s.runeName })}`}
      </p>
    </>
  );
}

/** The offer on a step card, if its item is worth buying and has a search; the bought item's own card too. */
function useCardOffer(stage: number, nodeKeys: readonly string[]): { readonly s: Shared; readonly offer: BuyOffer; readonly bought: Bought | null } | null {
  const s = useContext(BuyContext);
  const offer = s?.at(stage, nodeKeys);
  if (!s || !offer || !s.link(offer)) return null;
  if (s.bought) return idOf(s.bought.offer) === idOf(offer) ? { s, offer, bought: s.bought } : null;
  return { s, offer, bought: null };
}

const panelId = (o: BuyOffer): string => `hb-${o.stage}-${o.key}`;

/** "Buy this item instead", under the item a step card holds: opens its panel and goes to it. */
export function BuyButton({ stage, nodeKeys }: { stage: number; nodeKeys: readonly string[] }) {
  const { t } = useI18n();
  const got = useCardOffer(stage, nodeKeys);
  if (!got || got.bought) return null;
  const { s, offer } = got;
  return (
    <button type="button" className="hb-jump" onClick={() => {
      flushSync(() => s.setOpen(offer));
      const el = document.getElementById(panelId(offer));
      el?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      el?.focus({ preventScroll: true });
    }}>{t('buy.jump')} <span aria-hidden="true">↓</span></button>
  );
}

/** The panel across a step card's foot. `always`: one card is on screen, so it is open; else once its button is pressed. */
export function BuyPanel({ stage, nodeKeys, always }: { stage: number; nodeKeys: readonly string[]; always: boolean }) {
  const { t } = useI18n();
  const got = useCardOffer(stage, nodeKeys);
  if (!got) return null;
  const { s, offer, bought } = got;
  if (!bought && !always && !s.open.has(idOf(offer))) return null;
  const id = panelId(offer);
  const v = bought && verdict(offer, bought.price);
  return (
    <section className="hb" id={id} tabIndex={-1} aria-labelledby={`${id}-h`}>
      {bought && v ? (
        <div className="hb-ans hb-using">
          <div>
            <h3 id={`${id}-h`}>{t('buy.using')}</h3>
            <p className="hb-sub">{v.items < ONE ? t('buy.usingOne', { price: s.money(bought.price) }) : t('buy.usingMany', { price: s.money(bought.price), n: countWords(v.items) })}{offer.runeIn && s.runeName && ` ${t('buy.runeIn', { rune: s.runeName })}`}</p>
          </div>
          <button type="button" className="s-secondary" onClick={() => s.setBought(null)}>{t('buy.goBack')}</button>
        </div>
      ) : (
        <>
          <h3 id={`${id}-h`}>{t('buy.ask')}</h3>
          <p className="hb-sub">{rich(t('buy.saves'), { worth: <b>{s.money(offer.worth)}</b> })}</p>
          <Choice s={s} offer={offer} lines={linesOf(offer, s)} />
        </>
      )}
    </section>
  );
}

/** The cost card's figures and words for a bought item. */
export function boughtWords(b: Bought): { readonly total: number; readonly rest: number; readonly many: string | null } {
  const v = verdict(b.offer, b.price);
  return { total: v.total, rest: v.total - v.items * b.price, many: v.items < ONE ? null : countWords(v.items) };
}
