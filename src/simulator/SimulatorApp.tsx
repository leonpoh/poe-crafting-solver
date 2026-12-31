// The crafting simulator (/simulator/): pick a base, click orbs on it, see what each click rolled and the odds of the
// next one, and what it all cost at today's prices. Three columns as the approved mockup (2026-12-21) draws them:
// the item, the currency, and the next click's odds; a base bar above. The rules and odds are the engine's
// (packages/engine/src/emulate.ts); this file only draws them. sim.ts holds the arithmetic.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { EmuAdded, EmuMove } from '../../packages/engine/src/emulate.ts';
import { moveCheck } from '../../packages/engine/src/emulate.ts';
import { TABLET_CATEGORY } from '../../packages/engine/src/types.ts';
import { limitsOf, magicLimits } from '../../packages/engine/src/item.ts';
import { loadEngine, priceBasis, type Engine } from '../lib/engine.ts';
import { formatIn, pickUnit, type Rates } from '../lib/currency.ts';
import { ItemCard } from '../simple/ItemCard.tsx';
import { baseArtUrl, baseDropLevel } from '../simple/art.ts';
import { BASE_PLACEHOLDER_DIV, NEW_CRAFT_SPARE, craftLink, type SharedCraft } from '../simple/share.ts';
import {
  ANCIENT_WORDS, ORBS, STRENGTH_WORDS, boneChoices, cardOf, click, clickPrice, currencyArt, currencyName, echoesPrice, essenceAdds, essenceChoices,
  hasStrengths, itemText, keepOffer, moveOf, offerWords, boneFor, offersFor, oddsOf, omenChoices, pricesFor, targetOf, whiteSim,
  type OddsRow, type OddsTier, type OmenId, type OrbKind, type Selected, type SimItem, type Strength,
} from './sim.ts';
import { decodeSim, encodeSim, SIM_PARAM } from './simShare.ts';

/** A currency or omen spent, and what it cost (undefined: no price). */
interface Spend { readonly name: string; readonly cost: number | undefined }
/** A click made: what it spent (the omen apart, at its own price) and what it did. */
interface Made extends Spend { readonly said: string; readonly omen?: Spend | undefined }
/**
 * A bone's three offers, waiting for a pick, with everything about the click that opened them: the player can pick another
 * orb or omen meanwhile, and that must not change what this click was, what it cost or what a reroll draws on.
 */
interface Offers {
  readonly list: readonly EmuAdded[];
  /** The item the bone lands on: the one on screen, less the mod a full item lost to make room (`lost`, its words). */
  readonly left: SimItem;
  readonly lost?: string | undefined;
  readonly move: Extract<EmuMove, { kind: 'desecrate' }>;
  readonly name: string;
  readonly price?: number | undefined;
  /** The omen the click spent; the Omen of Abyssal Echoes only once it has rerolled (it is charged then). */
  readonly omen?: Spend | undefined;
  /** The Omen of Abyssal Echoes' name while its one reroll is still to use. */
  readonly echoes?: string | undefined;
}
interface History {
  readonly items: readonly SimItem[]; readonly made: readonly Made[]; readonly at: number;
  /** The craft a Reset, or a new base or item level, put aside: Undo at the first item brings it back. */
  readonly before?: Aside | undefined;
  /** The craft that Undo put aside in turn: Redo at the last item goes back to it. */
  readonly after?: Aside | undefined;
}
interface Aside { readonly hist: History; readonly starred: ReadonlySet<string> }

const DEFAULT_BASE = 'Stellar Amulet';
const DEFAULT_LEVEL = 82;
const LEVELS = Array.from({ length: 100 }, (_, i) => 100 - i);

/** Every game base the simulator offers: one per name, with its family and kind. */
function allBases(data: PatchData): { id: string; name: string; kind: string }[] {
  const seen = new Set<string>();
  const out: { id: string; name: string; kind: string }[] = [];
  for (const b of data.bases.values()) {
    if (b.category === TABLET_CATEGORY) continue;
    for (const name of b.bases ?? []) {
      if (seen.has(name)) continue;
      seen.add(name);
      out.push({ id: b.id, name, kind: b.category.replace(/_/g, ' ') });
    }
  }
  return out.sort((a, b) => a.kind.localeCompare(b.kind) || (baseDropLevel(b.name) ?? 0) - (baseDropLevel(a.name) ?? 0) || a.name.localeCompare(b.name));
}

/** The filter chips over the odds list, by the mod's tags. */
const CHIPS: { key: string; label: string; test: (tags: readonly string[]) => boolean }[] = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'life', label: 'Life & mana', test: (t) => t.includes('life') || t.includes('mana') },
  { key: 'res', label: 'Resistances', test: (t) => t.includes('resistance') },
  { key: 'attr', label: 'Attributes', test: (t) => t.includes('attribute') },
  { key: 'def', label: 'Defences', test: (t) => t.includes('defences') || t.includes('armour') || t.includes('evasion') || t.includes('energy_shield') },
  { key: 'dmg', label: 'Damage & crit', test: (t) => t.includes('damage') || t.includes('critical') || t.includes('attack') || t.includes('caster') || t.includes('speed') },
];

const pct = (p: number): string => {
  const x = p * 100;
  if (x >= 99.95 && p < 1) return '99.9%';
  return x >= 10 ? `${Math.round(x)}%` : x >= 1 ? `${x.toFixed(1)}%` : x >= 0.1 ? `${x.toFixed(2)}%` : x > 0 ? '<0.1%' : '0%';
};
const oneIn = (p: number): string => (p <= 0 ? '' : p >= 0.5 ? '' : `1 in ${p > 0.01 ? (1 / p).toFixed(1).replace(/\.0$/, '') : Math.round(1 / p).toLocaleString('en')}`);

/** What a player most likely wants next on an item of this shape, and the orb for it. */
function nextHint(item: SimItem): { text: string; orb: OrbKind } {
  const s = item.state;
  const n = s.prefixes.length + s.suffixes.length;
  const lim = limitsOf(s.base);
  // A base with no slot while Magic (an Absent Amulet) takes no Transmutation.
  if (s.rarity === 'normal' && magicLimits(lim).prefixes + magicLimits(lim).suffixes === 0) return { text: 'This base holds no modifier while Magic: Alchemy makes it Rare with four.', orb: 'alchemy' };
  if (s.rarity === 'normal') return { text: 'Transmute makes it Magic with one modifier, or Alchemy makes it Rare with four.', orb: 'transmute' };
  if (s.rarity === 'magic') return n < magicLimits(lim).prefixes + magicLimits(lim).suffixes ? { text: 'Augment adds another modifier, or Regal makes it Rare with one more.', orb: 'augment' } : { text: 'Regal makes it Rare and adds a modifier.', orb: 'regal' };
  const max = lim.prefixes + lim.suffixes;
  if (n < max) return { text: `Exalt adds a modifier (this item would have ${n + 1} of ${max}).`, orb: 'exalt' };
  return { text: 'The item is full: Chaos swaps a modifier, Annul removes one.', orb: 'chaos' };
}

export function SimulatorPage({ engine }: { engine?: Engine }) {
  const [eng, setEng] = useState<Engine | null>(engine ?? null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (engine) return;
    loadEngine().then(setEng, (e: unknown) => setFailed(e instanceof Error ? e.message : String(e)));
  }, [engine]);
  if (failed) return <p className="sim-msg" role="alert">The game data did not load ({failed}). Reload the page to try again.</p>;
  if (!eng) return <p className="sim-msg" aria-live="polite">Loading the game data…</p>;
  return <Simulator eng={eng} />;
}

function Simulator({ eng }: { eng: Engine }) {
  const { data } = eng;
  const bases = useMemo(() => allBases(data), [data]);
  const rates: Rates = useMemo(() => priceBasis(eng).rates ?? {}, [eng]);
  const asOf = useMemo(() => priceBasis(eng).asOf?.slice(0, 10), [eng]);

  const start = useMemo((): SimItem => {
    const shared = (() => { try { return decodeSim(new URLSearchParams(window.location.search).get(SIM_PARAM) ?? '', data); } catch { return null; } })();
    if (shared) return shared;
    const b = bases.find((x) => x.name === DEFAULT_BASE) ?? bases[0]!;
    return whiteSim(data.bases.get(b.id)!, b.name, DEFAULT_LEVEL);
  }, [data, bases]);
  const [badLink] = useState(() => { const link = new URLSearchParams(window.location.search).get(SIM_PARAM); return link !== null && !decodeSim(link, data); });
  const [hist, setHist] = useState<History>({ items: [start], made: [], at: 0 });
  const item = hist.items[hist.at]!;
  const [sel, setSel] = useState<Selected>({ kind: nextHint(start).orb });
  const [strength, setStrength] = useState<Strength>('base');
  const [omen, setOmen] = useState<OmenId>('none');
  const [starred, setStarred] = useState<ReadonlySet<string>>(new Set());
  const [offers, setOffers] = useState<Offers | null>(null);
  const [chip, setChip] = useState('all');
  const [search, setSearch] = useState('');
  const [weights, setWeights] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [picker, setPicker] = useState(false);
  const [flash, setFlash] = useState(0);
  const [copied, setCopied] = useState('');

  const prices = useMemo(() => pricesFor(eng.prices, item.state), [eng, item.state]);
  const essences = useMemo(() => essenceChoices(data, item.state), [data, item.state]);
  const bones = useMemo(() => boneChoices(item.state), [item.state]);
  const omens = omenChoices(sel, item.state.base.category);
  const omenNow = omens.some((o) => o.id === omen) ? omen : 'none';
  const move = moveOf(sel, strength, omenNow);
  const check = moveCheck(data, item.state, move);
  const price = clickPrice(prices, sel, strength, omenNow);
  const name = currencyName(sel, strength);
  const odds = useMemo(() => oddsOf(data, item.state, moveOf(sel, strength, omenNow), starred), [data, item.state, sel, strength, omenNow, starred]);
  const hint = nextHint(item);
  const adds = 'essence' in sel ? essenceAdds(data, sel.essence) : undefined;

  const atEnd = hist.at >= hist.items.length - 1;
  const spent = hist.made.slice(0, hist.at).flatMap((m): Spend[] => (m.omen ? [m, m.omen] : [m]));
  const total = spent.reduce((s, m) => s + (m.cost ?? 0), 0);
  const unpriced = spent.filter((m) => m.cost === undefined).length;
  const unit = pickUnit(Math.max(total, price ?? 0), rates);
  const money = (x: number): string => formatIn(unit, x);

  const push = useCallback((next: SimItem, m: Made) => {
    setHist((h) => ({ items: [...h.items.slice(0, h.at + 1), next], made: [...h.made.slice(0, h.at), m], at: h.at + 1, before: h.before }));
    setFlash((f) => f + 1);
  }, []);

  const omenPick = omens.find((o) => o.id === omenNow);
  const omenName = omenPick?.name;
  const omenSpent: Spend | undefined = omenPick && { name: omenPick.name, cost: prices.omens[omenPick.priceId] };
  /** The currency alone; the omen is spent at its own price. */
  const ownPrice = clickPrice(prices, sel, strength, 'none');
  const use = (): void => {
    if (offers) return;
    if (!check.ok) return;
    if (move.kind === 'desecrate') {
      const bone = boneFor(data, item, move, Math.random);
      if (bone) setOffers({ ...bone, move, price: ownPrice, name, ...(omenNow === 'echoes' ? { echoes: omenName } : { omen: omenSpent }) });
      return;
    }
    const r = click(data, item, move, Math.random);
    if (!r) return;
    push(r.item, { name, cost: ownPrice, said: r.said, omen: omenSpent });
    // An essence is spent with its click; keep the same pick for the next one only while it still applies.
  };
  const keep = (o: EmuAdded): void => {
    if (!offers) return;
    const r = keepOffer(data, offers.left, o, Math.random, offers.lost);
    push(r.item, { name: offers.name, cost: offers.price, said: r.said, omen: offers.omen });
    setOffers(null);
  };
  const reroll = (): void => {
    if (!offers?.echoes) return;
    setOffers({ ...offers, list: offersFor(data, offers.left, offers.move, Math.random), omen: { name: offers.echoes, cost: echoesPrice(prices) }, echoes: undefined });
  };
  // A bone whose offers are still open is the last thing used, and is in no click yet: Undo closes it and steps back nothing.
  const undo = (): void => {
    if (offers) { setOffers(null); return; }
    if (hist.at === 0 && hist.before) { swapTo({ ...hist.before.hist, after: { hist, starred } }, hist.before.starred); return; }
    setHist((h) => ({ ...h, at: Math.max(0, h.at - 1) }));
  };
  const cantUndo = hist.at === 0 && !offers && !hist.before;
  const redo = (): void => {
    setOffers(null);
    if (atEnd && hist.after) { swapTo(hist.after.hist, hist.after.starred); return; }
    setHist((h) => ({ ...h, at: Math.min(h.items.length - 1, h.at + 1) }));
  };
  /** Nothing clicked and nothing on the item: a fresh start loses nothing. */
  const untouched = hist.items.length === 1 && item.state.prefixes.length + item.state.suffixes.length === 0;
  const startOn = (first: SimItem): void => {
    setOffers(null);
    setHist({ items: [first], made: [], at: 0, before: untouched ? hist.before : { hist, starred } });
  };
  /** A craft put aside, back on the bench. On another base or level the stars and the pick were for that one. */
  const swapTo = (to: History, stars: ReadonlySet<string>): void => {
    const s = to.items[to.at]!;
    setHist(to);
    if (s.baseName === item.baseName && s.state.level === item.state.level) return;
    setStarred(stars);
    setSel({ kind: nextHint(s).orb });
    setOmen('none');
  };
  const cantReset = hist.at === 0 && hist.items.length === 1;
  const reset = (): void => {
    setOffers(null);
    if (cantReset) return;
    startOn(hist.items[0]!);
    setSel({ kind: nextHint(hist.items[0]!).orb });
  };
  const goTo = (i: number): void => { setOffers(null); setHist((h) => ({ ...h, at: i })); };
  const newBase = (id: string, baseName: string, level: number): void => {
    const b = data.bases.get(id);
    if (!b) return;
    const w = whiteSim(b, baseName, level);
    startOn(w);
    setStarred(new Set());
    setSel({ kind: 'transmute' });
    setOmen('none');
  };

  // Keys: F use, Q undo, E redo, R reset; never while typing in a box.
  const keys = useRef({ use, undo, redo, reset });
  useEffect(() => { keys.current = { use, undo, redo, reset }; });
  useEffect(() => {
    const on = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'f') { e.preventDefault(); keys.current.use(); }
      else if (k === 'q') { e.preventDefault(); keys.current.undo(); }
      else if (k === 'e') { e.preventDefault(); keys.current.redo(); }
      else if (k === 'r') { e.preventDefault(); keys.current.reset(); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const byMouse = useRef(false);
  // A bone used from the phone's bar opened its offers out of sight, further down: bring them into view.
  const offersBox = useRef<HTMLDivElement>(null);
  const showOffers = (): void => { offersBox.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); };
  const picking = offers !== null;
  useEffect(() => {
    const at = picking ? offersBox.current?.getBoundingClientRect() : undefined;
    if (at && (at.top < 0 || at.bottom > window.innerHeight - 70)) showOffers();
  }, [picking]);

  const toggleStar = (id: string): void => setStarred((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const onItem = new Set([...item.state.prefixes, ...item.state.suffixes].map((p) => p.modId));
  const wantedHere = [...starred].filter((id) => onItem.has(id)).length;

  // The odds rows, filtered.
  const q = search.trim().toLowerCase();
  const chipTest = CHIPS.find((c) => c.key === chip)!.test;
  const shown = odds.rows.filter((r) => (!q || r.text.toLowerCase().includes(q)) && chipTest(data.mods.get(r.modId)?.tags ?? []));
  /** A side's share is of every roll, so it is left out while a filter or a search hides some of its rows. */
  const filtered = q !== '' || chip !== 'all';
  const sumOf = (rows: readonly OddsRow[]): number => rows.reduce((s, r) => s + r.p, 0);
  const sideShare = (side: 'prefix' | 'suffix'): number => sumOf(odds.rows.filter((r) => r.side === side)) / sumOf(odds.rows);
  const limit = all ? Infinity : 14;
  // Each side's list stops at `limit` rows, so "Show all" is offered whenever either side is cut, whatever the total.
  const cut = !all && (['prefix', 'suffix'] as const).some((side) => shown.filter((r) => r.side === side).length > limit);

  const tileCheck = (k: OrbKind) => moveCheck(data, item.state, moveOf({ kind: k }, strength, 'none'));
  const tilePrice = (k: OrbKind) => clickPrice(prices, { kind: k }, strength, 'none');
  const tileStar = (k: OrbKind): number | undefined => {
    if (starred.size === 0 || !tileCheck(k).ok) return undefined;
    return oddsOf(data, item.state, moveOf({ kind: k }, strength, 'none'), starred).starChance;
  };

  const bridge = (white: boolean): string => {
    const targets = [...starred].map((id) => targetOf(data, item, id));
    const craft: SharedCraft = {
      startMode: white ? 'white' : 'paste', baseId: item.state.base.id, baseName: item.baseName, level: item.state.level,
      startText: white ? '' : itemText(data, item), targets, runes: [], baseDiv: BASE_PLACEHOLDER_DIV, budgetDiv: '', spare: NEW_CRAFT_SPARE,
      split: 'auto', fracture: false, whittle: false,
    };
    return craftLink(craft, { origin: window.location.origin, pathname: '/' });
  };
  const share = async (): Promise<void> => {
    const url = `${window.location.origin}/simulator/?${SIM_PARAM}=${encodeSim(item)}`;
    try { await navigator.clipboard.writeText(url); setCopied('Link copied'); } catch { setCopied(url); }
  };

  const strengthOk = hasStrengths(sel.kind);
  const art = currencyArt(name);
  const useWords = check.ok ? `Use ${name}` : `Can't use ${name}`;

  return (
    <div className="sim">
      <div className="sim-head">
        <h1>PoE2 crafting simulator</h1>
        <p className="sim-lede">Click real orbs on a real item, with the game's modifier odds and today's prices. Nothing is spent.</p>
        <div className="sim-head-act">
          <a className="sim-ghost" href="#how">How to use</a>
          <button type="button" className="sim-ghost" onClick={() => { void share(); }}>Share this item</button>
          {copied && <span className="sim-fine" role="status">{copied}</span>}
        </div>
      </div>

      {badLink && item === start && <p className="sim-block" role="status">This link could not be read, so here is a new item.</p>}

      <section className="sim-base" aria-label="Base">
        {baseArtUrl(item.baseName) && <img src={baseArtUrl(item.baseName)} alt="" width={44} height={44} />}
        <div className="sim-base-name"><span className="sim-cap">Base</span><b>{item.baseName}</b> <span className="sim-fine">{item.state.base.category.replace(/_/g, ' ')}</span></div>
        <label className="sim-lvl">Item level{' '}
          <select value={item.state.level} onChange={(e) => newBase(item.state.base.id, item.baseName, Number(e.target.value))}>
            {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>
        <button type="button" className="sim-ghost" aria-expanded={picker} onClick={() => setPicker((p) => !p)}>{picker ? 'Close' : 'Change base'}</button>
        {hist.at > 0 && <span className="sim-fine">Changing the base or item level starts a new item.</span>}
      </section>
      {picker && <BasePickerPanel bases={bases} current={item.baseName} onPick={(b) => { newBase(b.id, b.name, item.state.level); setPicker(false); }} />}

      <div className="sim-grid">
        <section className="sim-col sim-item" aria-label="Item">
          <div className="sim-colh">
            <h2>Item</h2>
            <div className="sim-tools">
              <button type="button" className="sim-ghost" onClick={undo} disabled={cantUndo}>Undo</button>
              <button type="button" className="sim-ghost" onClick={redo} disabled={atEnd && !hist.after}>Redo</button>
              <button type="button" className="sim-ghost" onClick={reset} disabled={cantReset}>Reset</button>
            </div>
          </div>
          <div className={`sim-bench ${flash % 2 ? 'hitA' : flash ? 'hitB' : ''}`}>
            <ItemCard item={cardOf(data, item)} />
            {item.state.prefixes.length + item.state.suffixes.length === 0 && <p className="sim-fine sim-center">No modifiers yet.</p>}
          </div>
          <p className="sim-said" aria-live="polite">
            {hist.at > 0 ? <><b>{hist.made[hist.at - 1]!.name}</b> {hist.made[hist.at - 1]!.said}. </> : null}
            <span>Next: {hint.text}</span>
          </p>
          {starred.size > 0 && (
            <p className="sim-wanted">Wanted on item: <b>{wantedHere} of {starred.size}</b> <span aria-hidden="true">{[...starred].map((id) => (onItem.has(id) ? '★' : '☆')).join('')}</span></p>
          )}
          {starred.size > 0 && (
            <div className="sim-bridge">
              <b>Get your {starred.size} starred modifier{starred.size === 1 ? '' : 's'} for real</b>
              <p className="sim-fine">The planner works out the cheapest way to craft them, step by step.</p>
              <div className="sim-bridge-act">
                {item.state.rarity !== 'normal' && <a className="sim-btn2" href={bridge(false)}>Plan it from this item</a>}
                <a className="sim-btn2" href={bridge(true)}>From a white base</a>
              </div>
            </div>
          )}
          <details className="sim-legend">
            <summary>What the tags mean</summary>
            <p>P1 is a prefix at tier 1 (the best), S3 a suffix at tier 3. The grey numbers are the tier's range. A gold line is fractured (locked), a green one desecrated.</p>
          </details>
        </section>

        <section className="sim-col sim-cur" aria-label="Currency">
          <div className="sim-colh"><h2>Currency</h2></div>
          <div className="sim-tabs" role="tablist" aria-label="Orb strength">
            {(['base', 'greater', 'perfect'] as const).map((s) => (
              <button key={s} type="button" role="tab" aria-selected={strength === s} className={strength === s ? 'on' : ''} onClick={() => setStrength(s)}>
                {s === 'base' ? 'Regular' : s === 'greater' ? 'Greater' : 'Perfect'}
              </button>
            ))}
          </div>
          <p className="sim-fine sim-pad">{STRENGTH_WORDS[strength]}</p>
          <div className="sim-tiles">
            {ORBS.map((o) => {
              const c = tileCheck(o.kind);
              const p = tilePrice(o.kind);
              const st = tileStar(o.kind);
              const nm = (hasStrengths(o.kind) ? o.names[strength] : undefined) ?? o.names.base;
              const on = sel.kind === o.kind;
              return (
                <button key={o.kind} type="button" className={`sim-tile${on ? ' on' : ''}${c.ok ? '' : ' off'}`} aria-pressed={on}
                  title={c.ok ? o.effect : c.reason} onClick={() => { setSel({ kind: o.kind }); setOmen('none'); }}>
                  {currencyArt(nm) ? <img src={currencyArt(nm)} alt="" width={44} height={44} /> : <span className="sim-noart" />}
                  <span className="sim-tn">{o.short}{c.ok ? '' : <span aria-hidden="true"> 🔒</span>}</span>
                  <span className="sim-tp">{p === undefined ? 'no price' : money(p)}</span>
                  {st !== undefined && st > 0 && <span className="sim-badge" title="Chance this click gives a starred modifier">{pct(st)} ★</span>}
                </button>
              );
            })}
          </div>

          {/* A box picked with the mouse lets go of the focus, so F and the other keys work again; one worked from the
              keyboard keeps it, or its arrow keys would stop after one step. */}
          <div className="sim-rows" onPointerDown={() => { byMouse.current = true; }} onKeyDown={() => { byMouse.current = false; }}
            onChange={(e) => { if (byMouse.current) (e.target as unknown as HTMLElement).blur(); }}>
            <label>Omen{' '}
              <select value={omenNow} onChange={(e) => setOmen(e.target.value as OmenId)} disabled={omens.length === 0}>
                <option value="none">{omens.length === 0 ? 'None for this currency' : 'No omen'}</option>
                {omens.map((o) => <option key={o.id} value={o.id}>{o.name}: {o.hint}{prices.omens[o.priceId] === undefined ? ' (no price)' : ''}</option>)}
              </select>
            </label>
            <label>Essence{' '}
              <select value={sel.kind === 'essence' || sel.kind === 'perfect-essence' ? sel.essence.key : ''}
                onChange={(e) => { const x = essences.find((s) => s.key === e.target.value); if (x) { setSel({ kind: x.level === 'perfect' ? 'perfect-essence' : 'essence', essence: x }); setOmen('none'); } }}>
                <option value="">Pick an essence ({essences.length})</option>
                {essences.map((x) => <option key={x.key} value={x.key}>{x.name}{x.attribute ? ` (${x.attribute})` : ''}</option>)}
              </select>
            </label>
            <label>Bone{' '}
              <select value={sel.kind === 'bone' ? sel.grade : ''} disabled={bones.length === 0}
                onChange={(e) => { const b = bones.find((x) => x.grade === e.target.value); if (b) { setSel({ kind: 'bone', grade: b.grade, name: b.name }); setOmen('none'); } }}>
                <option value="">{bones.length === 0 ? 'No bone works on this base' : 'Pick a bone'}</option>
                {bones.map((b) => <option key={b.grade} value={b.grade}>{b.name}{b.grade === 'ancient' ? ` (${ANCIENT_WORDS})` : b.grade === 'gnawed' ? ' (item level 64 or lower)' : ''}</option>)}
              </select>
            </label>
          </div>

          {offers ? (
            <div className="sim-offers" ref={offersBox} role="group" aria-label="Pick one of the three offers">
              {offers.lost && <p className="s-muted">No room, so the bone took off {offers.lost}.</p>}
              <b>Keep one of these {offers.list.length}:</b>
              {offers.list.map((o) => (
                <button key={o.modId} type="button" className="sim-offer" onClick={() => keep(o)}>
                  <span className={o.side === 'prefix' ? 'sim-px' : 'sim-sx'}>{o.side === 'prefix' ? 'Prefix' : 'Suffix'}</span> {offerWords(data, o)}
                </button>
              ))}
              {offers.echoes && <button type="button" className="sim-ghost" onClick={reroll}>Reroll the three (Omen of Abyssal Echoes{echoesPrice(prices) === undefined ? ', no price' : `, ${money(echoesPrice(prices)!)}`})</button>}
            </div>
          ) : (
            <button type="button" className={`sim-use${check.ok ? '' : ' dis'}`} onClick={use} aria-disabled={!check.ok} aria-label={`${useWords}${omenName ? ` with ${omenName}` : ''} (key F)`}>
              {art && <img src={art} alt="" width={32} height={32} />}
              <span><span className="sim-use-n">{useWords}</span> <span className="sim-kbd" aria-hidden="true">F</span>
                <span className="sim-use-sub">{check.ok ? `${price === undefined ? 'no price' : money(price)}${omenName ? ` with ${omenName}` : ''}${odds.starChance !== undefined ? ` · ${pct(odds.starChance)} ★` : ''}` : check.reason}</span>
              </span>
            </button>
          )}
          {!check.ok && sel.kind !== hint.orb && !offers && tileCheck(hint.orb).ok && (
            <button type="button" className="sim-link" onClick={() => { setSel({ kind: hint.orb }); setOmen('none'); }}>
              Pick {ORBS.find((o) => o.kind === hint.orb)!.names.base} instead
            </button>
          )}
          <p className="sim-keys sim-wide" aria-hidden="true"><span className="sim-kbd">F</span> Use <span className="sim-kbd">Q</span> Undo <span className="sim-kbd">E</span> Redo <span className="sim-kbd">R</span> Reset</p>

          <h3 className="sim-cap">Your clicks</h3>
          {hist.made.length === 0 ? <p className="sim-fine">None yet. Each click shows here; click one to go back to it.</p> : (
            <ol className="sim-trail">
              {hist.made.map((m, i) => (
                <li key={i}>
                  <button type="button" className={i + 1 === hist.at ? 'now' : i + 1 > hist.at ? 'undone' : ''} onClick={() => goTo(i + 1)}
                    aria-label={`Go back to after click ${i + 1}: ${m.name} ${m.said}`}>
                    <span className="sim-num">{i + 1}</span>
                    {currencyArt(m.name) ? <img src={currencyArt(m.name)} alt="" width={22} height={22} /> : null}
                    <span className="sim-trail-t"><b>{m.name}</b>{m.omen ? ` + ${m.omen.name}` : ''}: {m.said}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="sim-col sim-odds" aria-label="Next click">
          <div className="sim-colh"><h2>Next click</h2></div>
          <div className="sim-tip">
            <b>{name}{omenName ? ` + ${omenName}` : ''}</b>
            <span>{omenPick ? omenPick.effect : sel.kind === 'essence' ? 'Makes a Magic item Rare and adds its modifier for sure.' : sel.kind === 'perfect-essence' ? 'Removes a random modifier from a Rare item and adds its own for sure. If its side is full, it removes one from that side.' : sel.kind === 'bone' ? 'Desecrates a Rare item: shows 3 modifiers, you keep one.' : ORBS.find((o) => o.kind === sel.kind)!.effect}</span>
            {adds && <span>Adds this {adds.side}: <span className={adds.side === 'prefix' ? 'sim-px' : 'sim-sx'}>{adds.words}</span></span>}
            {'essence' in sel && sel.essence.attribute && <span className="sim-fine">Here this essence can give more than one attribute, and the simulator gives the one you pick. Whether the game lets you choose isn't confirmed.</span>}
            {!strengthOk && strength !== 'base' && <span className="sim-fine">This currency has no Greater or Perfect version.</span>}
          </div>
          {!check.ok ? <p className="sim-block" role="note">{check.reason}</p> : (
            <>
              {starred.size > 0 && odds.starChance !== undefined && (
                <p className="sim-want"><b>{odds.approx || odds.estimate ? 'About ' : ''}{pct(odds.starChance)}</b> chance this click gives a starred modifier ({starred.size} starred)</p>
              )}
              {odds.starHit !== undefined && (
                <p className="sim-want"><b>{pct(odds.starHit)}</b> chance this click {odds.what === 'removes' ? 'takes off' : 'locks'} a starred modifier ({wantedHere} on the item)</p>
              )}
              {odds.note && <p className="sim-fine">{odds.note}</p>}
              {odds.estimate && <p className="sim-fine">{odds.estimate === 'all' ? 'These chances are estimates: nobody publishes how often these modifiers roll.' : '≈ marks an estimate: nobody publishes how often that modifier rolls. The other chances can be a little off too.'}</p>}
              <div className="sim-filter">
                <input type="search" placeholder="Find a modifier" aria-label="Find a modifier" value={search} onChange={(e) => setSearch(e.target.value)} />
                <button type="button" className="sim-ghost" aria-pressed={weights} onClick={() => setWeights((w) => !w)}>{weights ? 'Hide weights' : 'Show weights'}</button>
              </div>
              <div className="sim-chips">
                {CHIPS.map((c) => <button key={c.key} type="button" className={chip === c.key ? 'on' : ''} aria-pressed={chip === c.key} onClick={() => setChip(c.key)}>{c.label}</button>)}
              </div>
              {starred.size === 0 && odds.what !== 'removes' && odds.what !== 'fractures' && <p className="sim-fine">Star the modifiers you want to see your odds.</p>}
              {(['prefix', 'suffix'] as const).map((side) => {
                const rows = shown.filter((r) => r.side === side);
                if (rows.length === 0) return null;
                return (
                  <div key={side} className="sim-group">
                    <h3 className="sim-cap">{side === 'prefix' ? 'Prefixes' : 'Suffixes'}{!filtered && (odds.what === 'adds' || odds.what === 'each') ? ` · ${pct(sideShare(side))} of rolls` : ''}</h3>
                    <ul className="sim-olist">
                      {rows.slice(0, limit).map((r) => <Row key={r.modId} r={r} starred={starred.has(r.modId)} onStar={() => toggleStar(r.modId)} weights={weights} open={open === r.modId} onOpen={() => setOpen((o) => (o === r.modId ? null : r.modId))} />)}
                    </ul>
                  </div>
                );
              })}
              {cut && <button type="button" className="sim-link" onClick={() => setAll(true)}>Show all {shown.length}</button>}
              {shown.length === 0 && <p className="sim-fine">No modifier matches.</p>}
              {odds.locked.length > 0 && (
                <details className="sim-locked">
                  <summary>Needs a higher item level ({odds.locked.length})</summary>
                  <ul>{odds.locked.map((l) => <li key={l.modId}>{l.text} <span className="sim-fine">item level {l.level}</span></li>)}</ul>
                </details>
              )}
            </>
          )}
          <div className="sim-spent">
            <span className="sim-cap">Spent</span>
            <b>{spent.length === 0 ? 'nothing yet' : money(total)}</b>
            {unpriced > 0 && <span className="sim-fine"> plus {unpriced} with no price</span>}
            {spent.length > 0 && (
              <ul className="sim-spent-list">
                {Object.entries(spent.reduce<Record<string, { n: number; c: number; priced: boolean }>>((acc, m) => {
                  const a = acc[m.name] ?? { n: 0, c: 0, priced: true };
                  a.n += 1; a.c += m.cost ?? 0; a.priced &&= m.cost !== undefined;
                  acc[m.name] = a;
                  return acc;
                }, {})).map(([n, a]) => (
                  <li key={n}>{currencyArt(n) && <img src={currencyArt(n)} alt="" width={18} height={18} />} {a.n}× {n}: {a.priced ? money(a.c) : 'no price'}</li>
                ))}
              </ul>
            )}
            <p className="sim-fine">Odds: PoE2 patch 1.0 modifier weights (poe2db, RePoE). Prices: poe.ninja{asOf ? `, updated ${asOf}` : ''}. <a href="#odds">How the odds work</a></p>
          </div>
        </section>
      </div>

      {/* The phone's bar: Undo, Use and a jump to the odds, where a thumb reaches them. */}
      <div className="sim-phonebar">
        <button type="button" onClick={undo} disabled={cantUndo}>Undo</button>
        <button type="button" className="sim-phone-use" onClick={offers ? showOffers : use} disabled={!offers && !check.ok}>{offers ? `Pick one of the ${offers.list.length}` : check.ok ? `Use ${ORBS.find((o) => o.kind === sel.kind)?.short ?? 'it'}` : "Can't use"}</button>
        <a href="#odds-panel" onClick={(e) => { e.preventDefault(); document.querySelector('.sim-odds')?.scrollIntoView({ behavior: 'smooth' }); }}>Odds ↓</a>
      </div>
    </div>
  );
}

/** "T3 (31–35)"; without the brackets for a mod with nothing to roll, without the T for one only an essence gives. */
const tierWords = (t: OddsTier): string => [t.number === 'essence' ? '' : `T${t.number}`, t.range && `(${t.range})`].filter(Boolean).join(' ');

function Row({ r, starred, onStar, weights, open, onOpen }: { r: OddsRow; starred: boolean; onStar: () => void; weights: boolean; open: boolean; onOpen: () => void }) {
  const best = r.tiers[0];
  return (
    <li className={starred ? 'on' : ''}>
      <button type="button" className={`sim-star${starred ? ' on' : ''}`} aria-pressed={starred} aria-label={`${starred ? 'Unstar' : 'Star'} ${r.text}`} onClick={onStar}>{starred ? '★' : '☆'}</button>
      <span className="sim-pct"><b>{r.estimate ? '≈' : ''}{pct(r.p)}</b><small>{oneIn(r.p)}</small></span>
      <button type="button" className="sim-otext" aria-expanded={open} onClick={onOpen}>
        <span className={`${r.side === 'prefix' ? 'sim-px' : 'sim-sx'}${r.desecrated ? ' sim-dx' : ''}`}>{r.text}</span>
        <span className="sim-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(2, r.p * 100 * 3))}%` }} /></span>
        <span className="sim-fine">{best ? `${r.tiers.length === 1 ? '' : 'best '}${tierWords(best)}` : ''}{weights && r.weight !== undefined ? ` · weight ${r.estimate ? 'about ' : ''}${r.weight.toLocaleString('en')}` : ''}</span>
      </button>
      {open && (
        <ul className="sim-tiers">
          {r.tiers.map((t) => <li key={t.name}>{t.number === 'essence' ? '' : `T${t.number} `}{t.name}{t.range ? `: ${t.range}` : ''} · item level {t.ilvl} · {pct(t.p)}</li>)}
        </ul>
      )}
    </li>
  );
}

function BasePickerPanel({ bases, current, onPick }: { bases: readonly { id: string; name: string; kind: string }[]; current: string; onPick: (b: { id: string; name: string }) => void }) {
  const kinds = useMemo(() => [...new Set(bases.map((b) => b.kind))], [bases]);
  const [kind, setKind] = useState(() => bases.find((b) => b.name === current)?.kind ?? kinds[0]!);
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const list = needle.length >= 2 ? bases.filter((b) => b.name.toLowerCase().includes(needle) || b.kind.toLowerCase().includes(needle)) : bases.filter((b) => b.kind === kind);
  return (
    <section className="sim-picker" aria-label="Pick a base">
      <div className="sim-picker-row">
        <label>Item kind{' '}
          <select value={kind} onChange={(e) => { setKind(e.target.value); setQ(''); }}>
            {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
        <label>Search{' '}<input type="search" value={q} placeholder="Type a base name" onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      <ul className="sim-picker-list">
        {list.map((b) => (
          <li key={`${b.id}:${b.name}`}>
            <button type="button" className={b.name === current ? 'on' : ''} onClick={() => onPick(b)}>
              {baseArtUrl(b.name) ? <img src={baseArtUrl(b.name)} alt="" width={36} height={36} loading="lazy" /> : <span className="sim-noart" />}
              <span>{b.name}<small>{b.kind}{baseDropLevel(b.name) !== undefined ? ` · drops from level ${baseDropLevel(b.name)}` : ''}</small></span>
            </button>
          </li>
        ))}
      </ul>
      {list.length === 0 && <p className="sim-fine">No base matches.</p>}
    </section>
  );
}
