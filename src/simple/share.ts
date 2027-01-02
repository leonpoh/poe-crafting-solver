// A craft on the simple page, as a link a player can send ("?c=…") and as what this device remembers
// between visits. One encoding serves both, so a remembered craft and a shared one read the same way.
//
// A link is UNTRUSTED input (anyone can paste one): it decodes field by field, each one clamped or
// checked against the game data, and a link that isn't a craft decodes to null. Decoding never throws.
// Only the inputs are kept, never a result: a stored plan could outlive the prices or data it came from.
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { TypedPrice } from './boughtBases.ts';
import { RUNES, runesFor } from '../../packages/engine/src/runes.ts';
import { listAltered, listBloodforged, listDesecrated, listMods, listPerfectEssences } from '../lib/engine.ts';
import { PREFS_PREFIX } from '../lib/currencyPrefs.ts';
import { parsePrice } from '../lib/startingItem.ts';
import { ELEMENTS, type Element } from './pseudo.ts';
import { readAvoid, type AvoidList } from './avoidList.ts';

export interface SharedTarget {
  readonly modId: string;
  readonly tierDisplay: number;
  readonly slot?: number;
  readonly need?: number;
  readonly pseudo?: { readonly el: Element; readonly min: number };
}

export interface SharedCraft {
  readonly startMode: 'white' | 'paste';
  readonly baseId: string;
  /** The game base the player picked ("Bladed Shoes"), when they picked one by name. */
  readonly baseName?: string;
  readonly level: number;
  /** The pasted item they start from ("An item with mods"), or one picked mod by mod, written out as one (startPick.ts). */
  readonly startText: string;
  readonly targets: readonly SharedTarget[];
  readonly runes: readonly string[];
  /** Price boxes, in divine, kept as typed ("" = empty). */
  readonly baseDiv: string;
  readonly budgetDiv: string;
  /** The same two as typed, when typed in another currency than divine (priceField.ts). */
  readonly baseTyped?: TypedPrice;
  readonly budgetTyped?: TypedPrice;
  /** What the item they start from costs to buy, in divine and as typed. Absent: one they own. */
  readonly startDiv?: string;
  readonly startTyped?: TypedPrice;
  readonly spare: boolean;
  readonly split: 'auto' | 'prefixes' | 'suffixes';
  /** The craft form's extra options (orbOptions.ts): weigh the Fracturing Orb and Forgemarks, the Omen of Whittling. */
  readonly fracture: boolean;
  readonly whittle: boolean;
  /** "Anything except mods I don't want": what is crossed out, and the lowest okay tiers. Absent: another choice. */
  readonly avoid?: AvoidList;
  /** "Quality you want", in percent (qualityPlan.ts). Absent: the usual one for the item. */
  readonly quality?: number;
  /** On a base with one rune socket more than usual (sockets.ts), which every trade search then asks for. */
  readonly extraSocket?: true;
}

/** The base price box's starting value, in divine. A placeholder, said so on screen: no price site lists
 *  white bases (poe.ninja's PoE2 pages read the Currency Exchange, which trades no gear). A link written for a
 *  craft no player has priced carries it too: an empty box counts every new base as FREE. */
export const BASE_PLACEHOLDER_DIV = '1';
/** "Other open slots" on a new craft: anything is fine. */
export const NEW_CRAFT_SPARE = true;

export interface DecodedCraft {
  readonly craft: SharedCraft;
  /** Mods the link named that this base no longer offers: left out, and said so on screen. */
  readonly dropped: number;
}

/** The URL parameter a shared craft travels in. */
export const SHARE_PARAM = 'c';
/** Where this device keeps the last craft. */
export const CRAFT_KEY = `${PREFS_PREFIX}simple.craft.v1`;

const VERSION = 1;
/** A pasted item is a few hundred characters; this keeps a link (and storage) from being a dumping ground. */
const MAX_TEXT = 4000;
const MAX_TARGETS = 24;
/** More mods than any base offers. */
const MAX_AVOID = 200;
/** The quality box's three digits; what an item can't reach is said on the page. */
const MAX_QUALITY = 999;
const SPLITS = ['auto', 'prefixes', 'suffixes'] as const;

type WireTarget = [string, number, number?, number?, string?, number?];
interface Wire {
  v: number; m: 'w' | 'p'; b: string; n?: string; lv: number; st?: string; t: WireTarget[];
  ru?: string[]; bd?: string; bg?: string; sp: 0 | 1; o: 'a' | 'p' | 's';
  /** The extra options, 1 = weighed. Absent in a craft saved before 2026-12-16, which weighed both. */
  fr?: 0 | 1; wh?: 0 | 1;
  /** The mods not wanted (avoidMods.ts), each id less its base's (`/FireResistance`): a link names dozens. */
  av?: { tier: number; no: string[]; also: string[]; own: Record<string, number> };
  /** The quality wanted, in percent; absent: the usual one. */
  q?: number;
  /** 1: a base with one rune socket more than usual. */
  es?: 1;
  /** The price boxes as typed in exalted or chaos orbs, beside `bd` and `bg`. */
  bt?: WirePrice; gt?: WirePrice;
  /** The starting item's price, in divine and as typed. */
  pd?: string; pt?: WirePrice;
}
type WirePrice = [string, 'e' | 'c'];
const wirePrice = (p: TypedPrice): WirePrice => [p.text, p.unit === 'chaos' ? 'c' : 'e'];

export function encodeCraft(c: SharedCraft): string {
  const wire: Wire = {
    v: VERSION,
    m: c.startMode === 'paste' ? 'p' : 'w',
    b: c.baseId,
    ...(c.baseName ? { n: c.baseName } : {}),
    lv: c.level,
    ...(c.startMode === 'paste' && c.startText.trim() ? { st: c.startText.slice(0, MAX_TEXT) } : {}),
    t: c.targets.map((t): WireTarget => {
      const row: WireTarget = [t.modId, t.tierDisplay];
      if (t.slot !== undefined || t.pseudo) row.push(t.slot ?? 0, t.need ?? 1);
      if (t.pseudo) row.push(t.pseudo.el, t.pseudo.min);
      return row;
    }),
    ...(c.runes.length ? { ru: [...c.runes] } : {}),
    ...(c.baseDiv ? { bd: c.baseDiv } : {}),
    ...(c.budgetDiv ? { bg: c.budgetDiv } : {}),
    ...(c.baseDiv && c.baseTyped ? { bt: wirePrice(c.baseTyped) } : {}),
    ...(c.budgetDiv && c.budgetTyped ? { gt: wirePrice(c.budgetTyped) } : {}),
    ...(c.startMode === 'paste' && c.startDiv ? { pd: c.startDiv, ...(c.startTyped ? { pt: wirePrice(c.startTyped) } : {}) } : {}),
    sp: c.spare ? 1 : 0,
    o: c.split === 'prefixes' ? 'p' : c.split === 'suffixes' ? 's' : 'a',
    fr: c.fracture ? 1 : 0,
    wh: c.whittle ? 1 : 0,
    ...(c.avoid ? { av: shorter(c.avoid, c.baseId) } : {}),
    ...(c.quality !== undefined ? { q: c.quality } : {}),
    ...(c.extraSocket ? { es: 1 as const } : {}),
  };
  return toBase64Url(JSON.stringify(wire));
}

/** Read a link's or storage's payload against today's game data. Null when it isn't a craft. */
export function decodeCraft(payload: string, data: PatchData): DecodedCraft | null {
  try {
    return decodeOrNull(payload, data);
  } catch {
    return null;
  }
}

function decodeOrNull(payload: string, data: PatchData): DecodedCraft | null {
  if (typeof payload !== 'string' || payload.length > 20_000) return null;
  const parsed: unknown = JSON.parse(fromBase64Url(payload));
  if (!parsed || typeof parsed !== 'object') return null;
  const w = parsed as Record<string, unknown>;
  if (w.v !== VERSION) return null;
  const base = typeof w.b === 'string' ? data.bases.get(w.b) : undefined;
  if (!base || typeof w.b !== 'string') return null;
  const baseId = w.b;

  const runeIds = new Set(runesFor(base).map((r) => r.id));
  const runes = (Array.isArray(w.ru) ? w.ru : [])
    .filter((id): id is string => typeof id === 'string' && runeIds.has(id) && RUNES.some((r) => r.id === id))
    .filter((id, i, all) => all.indexOf(id) === i);

  // The mods the page offers for this base: those it can roll (with its runes), and the desecrated,
  // perfect-essence, Altered Collarbone and Bloodforged ones the mod search lists too (SimpleApp `mods`). A kind
  // left out here is a target the player picked that a link or a reload drops (Bloodforged, until 2026-12-14).
  const own = listMods(data, baseId, runes);
  const offered = new Map([...own.prefixes, ...own.suffixes, ...listDesecrated(data, baseId),
    ...listPerfectEssences(data, baseId), ...listAltered(data, baseId), ...listBloodforged(data, baseId)]
    .map((m) => [m.id, m.tiers.length]));

  let dropped = 0;
  const rows = (Array.isArray(w.t) ? w.t : []).slice(0, MAX_TARGETS);
  const seen = new Set<string>();
  const targets: SharedTarget[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || typeof row[0] !== 'string') { dropped++; continue; }
    const tiers = offered.get(row[0]);
    const slot = int(row[2], 0, 99, 0);
    // One mod once per slot: two pseudo resistances may both list "+#% to all Elemental Resistances", and
    // a lone mod may sit in a pseudo resistance too. Only a repeat in the same slot is a repeat.
    const key = `${row[0]}\u0000${slot}`;
    const el = ELEMENTS.find((e) => e === row[4]);
    // Outside a pseudo resistance a mod is wanted once, alone or in one group (the page's mod search adds it
    // once, and grouping moves the lone row): a second copy took a second position (`positionsOf`).
    const plainKey = slot > 0 && el ? null : `${row[0]}\u0000plain`;
    if (!tiers || seen.has(key) || (plainKey !== null && seen.has(plainKey))) { dropped++; continue; }
    seen.add(key);
    if (plainKey !== null) seen.add(plainKey);
    targets.push({
      modId: row[0],
      tierDisplay: int(row[1], 1, tiers, tiers),
      ...(slot > 0 ? { slot, need: int(row[3], 1, MAX_TARGETS, 1) } : {}),
      ...(slot > 0 && el ? { pseudo: { el, min: int(row[5], 1, 999, 1) } } : {}),
    });
  }
  // A group left with one member is no group (as when a player removes the other one), and a group never
  // needs more members than it has: a link can say any number, or lose a member this base no longer offers.
  const tidy = targets.map((t) => {
    if (t.slot === undefined) return t;
    const members = targets.filter((x) => x.slot === t.slot).length;
    if (members < 2 && !t.pseudo) return { modId: t.modId, tierDisplay: t.tierDisplay };
    return t.need !== undefined && t.need > members ? { ...t, need: members } : t;
  });

  const long = (id: string): string => (id.startsWith('/') ? baseId + id : id);
  const avoid = w.av === undefined ? null : readAvoid(longer(w.av, long), (id) => offered.get(id));

  const startText = typeof w.st === 'string' ? w.st.slice(0, MAX_TEXT) : '';
  const name = typeof w.n === 'string' && (base.bases ?? []).includes(w.n) ? w.n : undefined;
  const baseTyped = typedPrice(w.bt, w.bd), budgetTyped = typedPrice(w.gt, w.bg);
  const paste = w.m === 'p' && startText.trim() !== '';
  const startDiv = paste ? priceText(w.pd) : '', startTyped = paste ? typedPrice(w.pt, w.pd) : undefined;
  return {
    craft: {
      startMode: paste ? 'paste' : 'white',
      baseId,
      ...(name ? { baseName: name } : {}),
      level: int(w.lv, 1, 100, 82),
      startText,
      targets: tidy,
      runes,
      baseDiv: priceText(w.bd),
      budgetDiv: priceText(w.bg),
      ...(baseTyped ? { baseTyped } : {}),
      ...(budgetTyped ? { budgetTyped } : {}),
      ...(startDiv ? { startDiv } : {}),
      ...(startTyped ? { startTyped } : {}),
      spare: w.sp !== 0,
      split: SPLITS[['a', 'p', 's'].indexOf(String(w.o))] ?? 'auto',
      // A craft saved before the options existed was solved with both weighed (orbOptions.ts `LEGACY_OPTIONS`).
      fracture: w.fr !== 0,
      whittle: w.wh !== 0,
      ...(avoid ? { avoid } : {}),
      ...(typeof w.q === 'number' && Number.isFinite(w.q) ? { quality: int(w.q, 0, MAX_QUALITY, 0) } : {}),
      ...(w.es === 1 ? { extraSocket: true as const } : {}),
    },
    dropped,
  };
}

/** A list with every mod's id cut to what follows its base's (`Boots_dex/FireResistance` as `/FireResistance`). */
function shorter(a: AvoidList, baseId: string): NonNullable<Wire['av']> {
  const cut = (id: string): string => (id.startsWith(`${baseId}/`) ? id.slice(baseId.length) : id);
  return { tier: a.tier, no: a.no.map(cut), also: a.also.map(cut), own: Object.fromEntries(Object.entries(a.own).map(([id, n]) => [cut(id), n])) };
}

/** The same list off a link, its ids whole again; anything that isn't one is left for `readAvoid` to refuse. */
function longer(x: unknown, long: (id: string) => string): unknown {
  if (!x || typeof x !== 'object') return null;
  const { tier, no, also, own } = x as Record<string, unknown>;
  const ids = (l: unknown): unknown => (Array.isArray(l) ? l.slice(0, MAX_AVOID).map((id) => (typeof id === 'string' ? long(id) : null)) : null);
  return { tier, no: ids(no), also: ids(also),
    own: own && typeof own === 'object' ? Object.fromEntries(Object.entries(own).slice(0, MAX_AVOID).map(([id, n]) => [long(id), n])) : {} };
}

/** A whole number in [lo, hi], or the fallback when it isn't a number at all. */
function int(x: unknown, lo: number, hi: number, fallback: number): number {
  if (typeof x !== 'number' || !Number.isFinite(x)) return fallback;
  return Math.min(hi, Math.max(lo, Math.round(x)));
}

/** A price box holds a few characters; this is room for any price a player types, separators and all. */
const MAX_PRICE_TEXT = 40;

/**
 * A price box's text, as typed, when it is a price the page reads (`parsePrice`: "0,5", "1 250", "1,250.5", "1.250,5").
 * Anything else is empty. A stricter test of its own dropped prices the page itself reads, so a link or a
 * reload turned a typed "1 250" base into the placeholder and lost the budget.
 */
function priceText(x: unknown): string {
  return typeof x === 'string' && x.length <= MAX_PRICE_TEXT && parsePrice(x) !== undefined ? x : '';
}

/** A price typed in exalted or chaos orbs, read only beside its price in divine. */
function typedPrice(x: unknown, div: unknown): TypedPrice | undefined {
  if (!Array.isArray(x) || priceText(div) === '' || (x[1] !== 'e' && x[1] !== 'c')) return undefined;
  const text = priceText(x[0]);
  return text === '' ? undefined : { text, unit: x[1] === 'c' ? 'chaos' : 'exalt' };
}

function toBase64Url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** The link to this page with the craft in it, and `extra` parameters (a saved plan's id). Any other query is
 *  dropped, so links never nest. */
export function craftLink(c: SharedCraft, loc: { origin: string; pathname: string } = window.location, extra: Record<string, string> = {}): string {
  const more = Object.entries(extra).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
  return `${loc.origin}${loc.pathname}?${SHARE_PARAM}=${encodeCraft(c)}${more}`;
}

/** What a shared link carries (the craft, or another parameter), if the page was opened from one. */
export function linkedPayload(search: string = window.location.search, param: string = SHARE_PARAM): string | null {
  try {
    return new URLSearchParams(search).get(param);
  } catch {
    return null;
  }
}

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage full or blocked (a private window): the page still works, it just won't remember.
  }
}

/** A short fingerprint of a craft's solve inputs, so Start crafting resumes only the craft it was on. */
export function fingerprint(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36) + s.length.toString(36);
}
