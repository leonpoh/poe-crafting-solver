// Every trade search the site makes, for every base and modifier, held against listings on a stand-in trade site
// (src/test/tradeSite.ts): the item it is for is found, and no item the plan can't use is. A search that says `loose` may
// find others (the page tells the player to look), but only for the reasons it is loose for.
//
// A plain run checks a sample; the scan of everything: TRADE_SCAN=1 npx vitest run src/simple/tradeSearches.test.ts
// (TRADE_SEED=n for other random items, TRADE_PART=i/n to share it out).
import { appendFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { limitsOf, magicLimits } from '../../packages/engine/src/item.ts';
import { takesCatalysts } from '../../packages/engine/src/quality.ts';
import { comesFractured } from '../../packages/engine/src/comesFractured.ts';
import type { Mod } from '../../packages/engine/src/types.ts';
import { gearSearch, loadGearTrade, readsLikeOthers, shareLine, TRADE_CATEGORY, whiteBaseSearch } from '../lib/gearTrade.ts';
import { heldItemSearch } from '../lib/heldItemSearch.ts';
import { plainBase } from '../lib/plainBase.ts';
import { tradeQuery, type TradeSearch } from '../lib/tradeLink.ts';
import { finds, modsOn, statsOf, type Form, type ListedMod, type Listing } from '../test/tradeSite.ts';
import { baseSearch } from './boughtBases.ts';
import { buySearch, type BuyOffer } from './buyInstead.ts';
import { fractureSearch } from './stepZeroWays.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const trade = await loadGearTrade();
const FULL = process.env['TRADE_SCAN'] === '1';
const [PART, PARTS] = (process.env['TRADE_PART'] ?? '0/1').split('/').map(Number) as [number, number];
const LOG = process.env['TRADE_LOG'];

let seed = Number(process.env['TRADE_SEED'] ?? 1);
const random = (): number => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(random() * xs.length)]!;

const LEVEL = 80;
const bases = [...data.bases.values()].filter((b) => b.category !== 'Tablets');
const mine = bases.filter((_, i) => (FULL ? i % PARTS === PART : i % 4 === 0));

const rowsOf = (m: Mod): number[] => (trade.mods[m.id] ?? []).flatMap((l) => (l ? [l[0]] : []));
const searchable = (m: Mod): boolean => (trade.mods[m.id]?.length ?? 0) > 0 && trade.mods[m.id]!.every((l) => l !== null);
/** Two mods that print the same lines (a rolled one and an Essence's). */
const twins = (a: Mod, b: Mod): boolean => a.id !== b.id && a.type === b.type && rowsOf(a).join() === rowsOf(b).join();
const clash = (a: Mod, b: Mod): boolean => a.id === b.id || (a.family !== null && a.family === b.family && a.source === b.source);

interface Wrong { readonly kind: string; readonly why: string; readonly base: string; readonly mods: string; readonly item: string }
const show = (l: Listing): string => `${l.rarity} ${l.base} ${l.mods.map((m) => `${m.mod.id.split('/')[1]}#${m.mod.tiers.length - m.tier}@${m.roll}/${m.form}${m.craftedFirst ? '+c' : ''}`).join(' ')}${l.corrupted ? ' corrupted' : ''}${l.mirrored ? ' mirrored' : ''}${l.sanctified ? ' sanctified' : ''}${l.unrevealed ? ' unrevealed' : ''} lvl${l.level}`;

/** Why a usable item may be missed: the search says no to it on purpose. */
type Missable = 'low roll' | 'added line' | 'slots';
interface Case { readonly item: Listing; readonly usable: boolean; readonly missable?: Missable | undefined }

const wrongs: Wrong[] = [];
let checked = 0;
function hold(kind: string, baseId: string, mods: readonly Mod[], found: { readonly search: Omit<TradeSearch, 'league'>; readonly loose: boolean }, cases: Iterable<Case>, looseMay: (l: Listing) => boolean): void {
  const q = tradeQuery(found.search);
  for (const c of cases) {
    checked++;
    const is = finds(trade, q, c.item, statsOf(trade, c.item));
    if (is === c.usable || (!is && c.missable) || (is && found.loose && looseMay(c.item))) continue;
    wrongs.push({ kind, why: is ? 'finds an item the plan cannot use' : 'misses the item itself', base: baseId, mods: mods.map((m) => m.id).join(' + '), item: show(c.item) });
  }
}

/** A mod on the item prints a line that gives away a mod adding to a wanted one's number (`addedLines`): left out, right or not. */
function addsLine(wants: readonly Mod[], others: readonly ListedMod[], pool: readonly { mod: Mod; form: Form }[]): boolean {
  const own = new Set(wants.flatMap(rowsOf));
  const extra = new Set(pool.filter((x) => x.form === 'rolled' && rowsOf(x.mod).some((r) => own.has(r))).flatMap((x) => rowsOf(x.mod)).filter((r) => !own.has(r)));
  return others.some((o) => rowsOf(o.mod).some((r) => extra.has(r)));
}
/** The tier asked for and the one below it read the same at their best ("0.6 charges per second"). */
const sameAsBelow = (m: Mod, display: number): boolean => {
  const at = m.tiers.length - display;
  const best = (t: number): string => JSON.stringify(m.tiers[t]!.ranges.map((r) => r[1]));
  return at > 0 && best(at) === best(at - 1);
};

/** What a base's listings share. */
function shell(baseId: string): Omit<Listing, 'mods' | 'rarity'> {
  const b = data.bases.get(baseId)!;
  return { base: plainBase(b.bases ?? []) ?? b.name, category: TRADE_CATEGORY[b.category]!, level: LEVEL, caps: limitsOf(b) };
}
/** The states no currency modifies, and the wrong item: none of them may ever be found. */
const spoiled = (l: Listing, corrupted = true): Case[] => [
  { mirrored: true }, { sanctified: true }, ...(corrupted ? [{ corrupted: true }, { level: LEVEL - 1 }] : []), { rarity: 'unique' as const }, { base: 'Another Base' },
].map((o) => ({ item: { ...l, ...o }, usable: false }));

/** The tiers to try, as the page counts them (1 the best). */
const tiersOf = (m: Mod): number[] => { const n = m.tiers.length; return FULL ? Array.from({ length: n }, (_, i) => i + 1) : [...new Set([1, Math.ceil(n / 2), n])]; };

/** Whether an item of this rarity and base can hold these mods at all: a Magic Dusk Amulet has no suffix. */
const possible = ({ rarity, caps, mods }: Listing): boolean => {
  const most = rarity === 'magic' ? magicLimits(caps) : caps;
  return (['prefix', 'suffix'] as const).every((side) => mods.filter((m) => m.mod.type === side).length <= most[`${side}es`]);
};

function* oneMod(kind: 'plain' | 'fractured' | 'toFracture' | 'held', baseId: string, want: Mod, display: number, pool: readonly { mod: Mod; form: Form }[]): Generator<Case> {
  const s = shell(baseId);
  const at = want.tiers.length - display;
  const rarity = kind === 'plain' ? 'magic' as const : 'rare' as const;
  const lock: Form = kind === 'fractured' ? 'fractured' : 'rolled';
  const other = want.type === 'prefix' ? 'suffix' : 'prefix';
  // Other mods on the item that share no line with the wanted one.
  const own = new Set(rowsOf(want));
  const apart = pool.filter((x) => !clash(x.mod, want) && !rowsOf(x.mod).some((r) => own.has(r)) && x.form === 'rolled');
  const some = (side: 'prefix' | 'suffix', n: number, form: Form = 'rolled'): ListedMod[] => {
    const out: ListedMod[] = [];
    for (let i = 0; i < 40 && out.length < n; i++) {
      const c = apart.filter((x) => x.mod.type === side); if (c.length === 0) break;
      const m = pick(c).mod;
      if (!out.some((o) => clash(o.mod, m))) out.push({ mod: m, tier: m.tiers.length - 1, roll: 1, form });
    }
    return out;
  };
  const item = (...mods: ListedMod[]): Listing => ({ ...s, rarity, mods });
  const w = (tier: number, roll: number, o: Partial<ListedMod> = {}): ListedMod => ({ mod: want, tier, roll, form: lock, ...o });
  // The item itself. A low roll may be missed where the tier below reads as high, or an average rounds: never the best one.
  for (let t = at; t < want.tiers.length; t++) for (const roll of [0, 0.5, 1]) yield { item: item(w(t, roll)), usable: true, missable: t === at && roll < 1 ? 'low roll' : undefined };
  yield* spoiled(item(w(at, 1)));
  // Every tier under it, at its best.
  for (let t = 0; t < at; t++) yield { item: item(w(t, 1)), usable: false };
  // Catalysts raise what a lower tier prints.
  if (at > 0 && takesCatalysts(data.bases.get(baseId)!)) yield { item: { ...item(w(at - 1, 1)), quality: 20 }, usable: false };
  yield { item: item(), usable: false };
  // The wrong forms.
  if (kind === 'fractured') {
    yield { item: item(w(at, 1, { form: 'rolled' })), usable: false };
    yield { item: item(w(at, 1, { form: 'rolled' }), ...some(other, 1, 'fractured')), usable: false };
    yield { item: item(w(at, 1), ...some(other, 1, 'fractured')), usable: false };
    // A Bloodvial's mod is never an Essence's.
    if (rowsHave(want, 'crafted') && want.source !== 'bloodforged') yield { item: item(w(at, 1, { craftedFirst: true })), usable: false };
    yield { item: item(w(at, 1), ...some(other, 2), ...some(want.type, 1)), usable: true };
  } else {
    if (rowsHave(want, 'fractured')) yield { item: item(w(at, 1, { form: 'fractured' })), usable: false };
    if (rowsHave(want, 'desecrated')) yield { item: item(w(at, 1, { form: 'desecrated' })), usable: false };
    if (rowsHave(want, 'crafted')) yield { item: item(w(at, 1, { form: 'crafted' })), usable: false };
    // On a side with room for it: a Magic item of a slot-moving base may have none on the other.
    const beside = some(kind === 'plain' && magicLimits(s.caps)[`${other}es`] < 1 ? want.type : other, 1)[0];
    if (beside) {
      yield { item: item(w(at, 1), beside), usable: kind === 'toFracture', missable: addsLine([want], [beside], pool) ? 'added line' : undefined };
      yield { item: item(w(at, 1), { ...beside, form: 'fractured' }), usable: false };
      if (kind !== 'plain') yield { item: item(w(at, 1), { ...beside, form: 'desecrated' }), usable: false };
    }
    if (kind !== 'plain') yield { item: { ...item(w(at, 1)), unrevealed: 1 }, usable: false };
    if (kind === 'toFracture') {
      const rest = [...some(want.type, 1), ...some(other, 2)];
      yield { item: item(w(at, 1), ...rest), usable: true, missable: 'slots' };
      yield { item: item(w(at, 1), ...some(want.type, s.caps[`${want.type}es`] - 1), ...some(other, s.caps[`${other}es`])), usable: s.caps.prefixes + s.caps.suffixes <= 4 };
    }
  }
  // Any other mod that shares a line, alone and over the best roll of the tier below.
  for (const x of pool) {
    // No orb locks a desecrated mod.
    if (x.mod.id === want.id || (kind === 'fractured' && x.form === 'desecrated') || !rowsOf(x.mod).some((r) => own.has(r))) continue;
    const top: ListedMod = { mod: x.mod, tier: x.mod.tiers.length - 1, roll: 1, form: kind === 'fractured' ? 'fractured' : x.form, ...(kind === 'fractured' && x.form === 'crafted' ? { craftedFirst: true as const } : {}) };
    // A twin (the same words on the same side, from another pool or a Bloodvial, locked like it) is the same item to a buyer.
    if (!(twins(x.mod, want) && (x.form === 'rolled' || x.form === 'fractured'))) yield { item: item(top), usable: false };
    if (at > 0 && !clash(x.mod, want)) yield { item: item(w(at - 1, 1), { ...top, form: kind === 'fractured' ? 'rolled' : top.form }), usable: false };
  }
}
const rowsHave = (m: Mod, form: string): boolean => rowsOf(m).every((r) => trade.rows[r]!.ids.some((id) => id.startsWith(`${form}.`)));

describe('every trade search, on a stand-in for the trade site', () => {
  it('finds a white base to start on, and only one that takes currency', () => {
    for (const b of bases) {
      const s = shell(b.id);
      const search = whiteBaseSearch(data, b.id, LEVEL, s.base);
      expect(search, b.id).toBeDefined();
      const white: Listing = { ...s, rarity: 'normal', mods: [] };
      hold('white base', b.id, [], { search: search!, loose: false }, [{ item: white, usable: true }, { item: { ...white, rarity: 'rare' }, usable: false }, ...spoiled(white)], () => false);
    }
    expect(wrongs.splice(0)).toEqual([]);
  });

  it('asks for the sockets only where the craft is on a base with one more than usual', () => {
    for (const b of bases) {
      const s = shell(b.id);
      const white: Listing = { ...s, rarity: 'normal', mods: [] };
      const search = whiteBaseSearch(data, b.id, LEVEL, s.base)!;
      const found = (min: number | undefined): boolean[] => [0, 1, 2, 3].map((sockets) => finds(trade, tradeQuery({ ...search, minSockets: min }), { ...white, sockets }));
      expect(found(undefined), b.id).toEqual([true, true, true, true]);
      expect(found(3), b.id).toEqual([false, false, false, true]);
    }
    expect(tradeQuery({ baseName: 'Greatsword', stats: [], minSockets: undefined })).toEqual(tradeQuery({ baseName: 'Greatsword', stats: [] }));
  });

  it('finds a base bought for one modifier: plain, fractured, to fracture, or to finish', () => {
    for (const b of mine) {
      const pool = modsOn(data, b.id);
      for (const { mod, form } of pool) {
        if (!['rolled', 'fractured'].includes(form) || !searchable(mod)) continue;
        const s = shell(b.id);
        for (const display of tiersOf(mod)) {
          const want = { modId: mod.id, tierDisplay: display };
          const held = heldItemSearch(trade, data, b.id, { slots: [[want]], rarity: 'rare', level: LEVEL });
          const all = {
            plain: baseSearch(trade, data, b.id, want, 'plain', LEVEL, s.base, s.caps), fractured: baseSearch(trade, data, b.id, want, 'fractured', LEVEL, s.base),
            toFracture: fractureSearch(trade, data, b.id, want, LEVEL, s.caps, s.base), held: held && { ...held, search: { ...held.search, baseName: s.base } },
          };
          for (const kind of form === 'fractured' ? ['fractured'] as const : ['plain', 'fractured', 'toFracture', 'held'] as const) {
            const found = all[kind];
            if (kind === 'plain' && magicLimits(s.caps)[`${mod.type}es`] < 1) { expect(found).toBeUndefined(); continue; }
            if (!found) { if (kind !== 'fractured' || rowsHave(mod, 'fractured')) wrongs.push({ kind, why: 'has no search', base: b.id, mods: mod.id, item: '' }); continue; }
            hold(kind, b.id, [mod], found, [...oneMod(kind, b.id, mod, display, pool)].filter((c) => possible(c.item)), () => sameAsBelow(mod, display) || (kind !== 'plain' && readsLikeOthers(trade, data, b.id, [mod.id])));
          }
        }
      }
    }
    report();
  }, 600_000);

  it('finds an item the full planner says to buy, by several of its modifiers and nothing else', () => {
    for (const b of mine) {
      const s = shell(b.id);
      const pool = modsOn(data, b.id).filter((x) => searchable(x.mod));
      for (let n = 0; n < (FULL ? 300 : 30); n++) heldCase(b.id, s, pool);
    }
    report();
  }, 600_000);

  it('finds the half-made item a step card offers, with as many other mods as the plan counts', () => {
    for (const b of mine) {
      const s = shell(b.id);
      const pool = modsOn(data, b.id).filter((x) => x.form !== 'desecrated' && x.form !== 'fractured' && searchable(x.mod) && !comesFractured(x.mod) && x.mod.text !== null);
      for (let n = 0; n < (FULL ? 400 : 150); n++) offerCase(b.id, s, pool);
    }
    report();
  }, 600_000);

  it('finds the finished item, "any N of" groups included', () => {
    for (const b of mine) {
      const s = shell(b.id);
      const pool = modsOn(data, b.id).filter((x) => searchable(x.mod));
      for (let n = 0; n < (FULL ? 400 : 40); n++) finishedCase(b.id, s, pool);
    }
    report();
  }, 600_000);
});

function report(): void {
  const found = wrongs.splice(0);
  if (LOG) appendFileSync(LOG, found.map((w) => `${w.kind}\t${w.why}\t${w.base}\t${w.mods}\t${w.item}\n`).join('') + `checked ${checked}, wrong ${found.length}\n`);
  expect(checked).toBeGreaterThan(1000);
  expect(found.slice(0, 10)).toEqual([]);
}

/** `n` mods that can sit on one item together: a family once, one crafted, one desecrated, the caps kept. */
function together(pool: readonly { mod: Mod; form: Form }[], n: number, caps: { prefixes: number; suffixes: number }, not: readonly Mod[] = []): { mod: Mod; form: Form }[] {
  const out: { mod: Mod; form: Form }[] = [];
  for (let i = 0; i < 60 && out.length < n; i++) {
    const x = pick(pool);
    if ([...not, ...out.map((o) => o.mod)].some((m) => clash(m, x.mod) || twins(m, x.mod))) continue;
    if (out.filter((o) => o.mod.type === x.mod.type).length >= caps[`${x.mod.type}es`]) continue;
    if (x.form !== 'rolled' && out.some((o) => o.form === x.form)) continue;
    out.push(x);
  }
  return out;
}

function offerCase(baseId: string, s: Omit<Listing, 'mods' | 'rarity'>, pool: readonly { mod: Mod; form: Form }[]): void {
  const magic = random() < 0.3;
  const caps = magic ? magicLimits(s.caps) : s.caps;
  const wants = together(magic ? pool.filter((x) => x.form === 'rolled') : pool, magic ? 1 + Math.floor(random() * 2) : 1 + Math.floor(random() * 3), caps);
  if (wants.length === 0) return;
  // The search answers a mod by its words, so an item whose mods share them is not offered (`listable`).
  if (new Set(wants.map((x) => x.mod.text)).size < wants.length) return;
  const display = wants.map((x) => 1 + Math.floor(random() * x.mod.tiers.length));
  const free = { prefixes: caps.prefixes - wants.filter((x) => x.mod.type === 'prefix').length, suffixes: caps.suffixes - wants.filter((x) => x.mod.type === 'suffix').length };
  const range = (n: number): [number, number] => { const a = Math.floor(random() * (n + 1)); return [a, a + Math.floor(random() * (n - a + 1))]; };
  const others = { prefixes: range(free.prefixes), suffixes: range(free.suffixes) };
  const offer = {
    stage: 0, key: 'k', keys: ['k'], rarity: magic ? 'magic' : 'rare', others, worth: 1, rest: 1, later: 0,
    mods: wants.map((x, i) => ({ text: x.mod.text!, type: x.mod.type, tier: display[i]!, ...(x.form === 'crafted' ? { essence: true } : {}) })),
  } as unknown as BuyOffer;
  const targets = wants.map((x, i) => ({ modId: x.mod.id, tierDisplay: display[i]! }));
  // One more mod its step still makes.
  const [missing] = together(pool.filter((x) => x.form === 'rolled' && !wants.some((w) => rowsOf(w.mod).some((r) => rowsOf(x.mod).includes(r)))), 1, s.caps, wants.map((x) => x.mod));
  const found = buySearch(trade, data, baseId, offer, targets, s.caps, LEVEL, s.base, missing ? [...targets, { modId: missing.mod.id, tierDisplay: 1 }] : targets);
  if (!found) { wrongs.push({ kind: 'offer', why: 'has no search', base: baseId, mods: '', item: '' }); return; }
  const own = new Set(wants.flatMap((x) => rowsOf(x.mod)));
  const unrelated = pool.filter((x) => x.form === 'rolled' && !rowsOf(x.mod).some((r) => own.has(r)) && x.mod.id !== missing?.mod.id && !(missing && (twins(x.mod, missing.mod) || rowsOf(x.mod).some((r) => rowsOf(missing.mod).includes(r)))));
  const fill = (p: number, q: number, from = unrelated): ListedMod[] | undefined => {
    const out = [...together(from.filter((x) => x.mod.type === 'prefix'), p, s.caps, wants.map((x) => x.mod)), ...together(from.filter((x) => x.mod.type === 'suffix'), q, s.caps, wants.map((x) => x.mod))];
    return out.length === p + q ? out.map((x) => ({ mod: x.mod, tier: Math.floor(random() * x.mod.tiers.length), roll: 1, form: 'rolled' })) : undefined;
  };
  const held = (roll: number, o: (i: number) => Partial<ListedMod> = () => ({})): ListedMod[] => wants.map((x, i) => ({ mod: x.mod, tier: x.mod.tiers.length - display[i]!, roll, form: x.form, ...o(i) }));
  const cases: Case[] = [];
  const put = (mods: ListedMod[], usable: boolean, missable?: Missable, o: Partial<Listing> = {}): void => { cases.push({ item: { ...s, rarity: offer.rarity, mods, ...o }, usable, missable }); };
  for (let p = 0; p <= free.prefixes; p++) for (let q = 0; q <= free.suffixes; q++) {
    const rest = fill(p, q);
    if (!rest) continue;
    const fits = p >= others.prefixes[0] && p <= others.prefixes[1] && q >= others.suffixes[0] && q <= others.suffixes[1];
    put([...held(1), ...rest], fits, addsLine(wants.map((x) => x.mod), rest, pool) ? 'added line' : undefined);
    put([...held(0), ...rest], fits, 'low roll');
    if (!fits) continue;
    // One wanted mod a tier low, or gone; a junk mod of a kind that takes a slot for good; the mod still to come at a low tier.
    wants.forEach((x, i) => { if (x.mod.tiers.length > display[i]!) put([...held(1, (j) => (j === i ? { tier: x.mod.tiers.length - display[i]! - 1 } : {})), ...rest], false); });
    wants.forEach((_, i) => put([...held(1).filter((_m, j) => j !== i), ...rest], false));
    if (rest.length > 0) for (const form of ['fractured', 'desecrated', ...(wants.some((x) => x.form === 'crafted') ? [] : ['crafted'])] as Form[]) put([...held(1), { ...rest[0]!, form }, ...rest.slice(1)], false);
    const slot = rest.findIndex((r) => r.mod.type === missing?.mod.type);
    if (missing && slot >= 0) put([...held(1), ...rest.filter((_, i) => i !== slot), { mod: missing.mod, tier: 0, roll: 1, form: 'rolled' }], false);
    // Another mod on a wanted one's line, over a tier too low.
    const adds = pool.filter((x) => x.form === 'rolled' && rowsOf(x.mod).some((r) => own.has(r)) && !wants.some((w) => clash(w.mod, x.mod)));
    for (const a of adds) {
      const k = rest.findIndex((r) => r.mod.type === a.mod.type);
      if (k < 0) continue;
      const over: ListedMod = { mod: a.mod, tier: a.mod.tiers.length - 1, roll: 1, form: 'rolled' };
      wants.forEach((x, i) => {
        if (x.mod.tiers.length > display[i]! && rowsOf(x.mod).some((r) => rowsOf(a.mod).includes(r))) put([...held(1, (j) => (j === i ? { tier: x.mod.tiers.length - display[i]! - 1 } : {})), ...rest.filter((_, j) => j !== k), over], false);
      });
    }
    for (const c of spoiled({ ...s, rarity: offer.rarity, mods: [...held(1), ...rest] })) cases.push(c);
  }
  const ids = wants.map((x) => x.mod.id);
  hold('offer', baseId, wants.map((x) => x.mod), found, cases, () => wants.some((x, i) => sameAsBelow(x.mod, display[i]!)) || shareLine(trade, ids)
    || readsLikeOthers(trade, data, baseId, ids, wants.filter((x) => x.form !== 'crafted').map((x) => x.mod.id)));
}

function heldCase(baseId: string, s: Omit<Listing, 'mods' | 'rarity'>, pool: readonly { mod: Mod; form: Form }[]): void {
  const wants = together(pool, 1 + Math.floor(random() * 4), s.caps);
  const display = wants.map((x) => 1 + Math.floor(random() * x.mod.tiers.length));
  const found = heldItemSearch(trade, data, baseId, { slots: wants.map((x, i) => [{ modId: x.mod.id, tierDisplay: display[i]! }]), rarity: 'rare', level: LEVEL })!;
  const form = (x: { mod: Mod; form: Form }): Partial<ListedMod> => (comesFractured(x.mod) ? { form: 'fractured', craftedFirst: true } : { form: x.form });
  const all = wants.map((x, i): ListedMod => ({ mod: x.mod, tier: x.mod.tiers.length - display[i]!, roll: 1, form: x.form, ...form(x) }));
  const item = (mods: ListedMod[]): Listing => ({ ...s, rarity: 'rare', mods });
  const cases: Case[] = [{ item: item(all), usable: true }, ...spoiled(item(all)).filter((c) => c.item.base === s.base)];
  all.forEach((m, i) => {
    cases.push({ item: item(all.filter((_, j) => j !== i)), usable: false });
    if (m.tier > 0) cases.push({ item: item(all.map((x, j) => (j === i ? { ...x, tier: x.tier - 1 } : x))), usable: false });
  });
  for (const extra of together(pool.filter((x) => x.form === 'rolled'), 3, s.caps, wants.map((x) => x.mod))) {
    if (all.filter((m) => m.mod.type === extra.mod.type).length < s.caps[`${extra.mod.type}es`]) cases.push({ item: item([...all, { mod: extra.mod, tier: 0, roll: 1, form: 'rolled' }]), usable: false });
  }
  const ids = wants.map((x) => x.mod.id);
  hold('held', baseId, wants.map((x) => x.mod), found, cases, () => wants.some((x, i) => sameAsBelow(x.mod, display[i]!)) || shareLine(trade, ids));
}

function finishedCase(baseId: string, s: Omit<Listing, 'mods' | 'rarity'>, pool: readonly { mod: Mod; form: Form }[]): void {
  const picked = together(pool, 1 + Math.floor(random() * 5), s.caps);
  // No two on one line: those are asked for by their sum, which other mods can make too (gearTrade.ts `summedLines`).
  const wants = picked.filter((x, i) => !picked.slice(0, i).some((y) => rowsOf(y.mod).some((r) => rowsOf(x.mod).includes(r))));
  if (wants.length === 0) return;
  const display = wants.map((x) => 1 + Math.floor(random() * x.mod.tiers.length));
  // The last few as one group, any `need` of them.
  const grouped = wants.length >= 3 && random() < 0.5 ? 2 + Math.floor(random() * (wants.length - 1)) : 0;
  const need = grouped ? 1 + Math.floor(random() * (grouped - 1)) : 0;
  const w = wants.map((x, i) => ({ modId: x.mod.id, tierDisplay: display[i]! }));
  const alone = wants.length - grouped;
  const slots = [...w.slice(0, alone).map((x) => [x]), ...(grouped ? [w.slice(alone)] : [])];
  const { search, loose } = gearSearch(trade, data, baseId, slots, [...w.slice(0, alone).map(() => 1), ...(grouped ? [need] : [])], s.base);
  const held = (roll: number): ListedMod[] => wants.map((x, i) => ({ mod: x.mod, tier: x.mod.tiers.length - display[i]!, roll, form: x.form }));
  const item = (mods: ListedMod[]): Listing => ({ ...s, rarity: 'rare', mods });
  const cases: Case[] = [];
  const all = held(1);
  for (let keep = 0; keep <= grouped; keep++) cases.push({ item: item(all.slice(0, alone + keep)), usable: keep >= need });
  cases.push({ item: item(held(0)), usable: true }, { item: { ...item(all), corrupted: true }, usable: true }, ...spoiled(item(all), false));
  for (let i = 0; i < alone; i++) {
    cases.push({ item: item(all.filter((_, j) => j !== i)), usable: false });
    if (all[i]!.form === 'rolled' && rowsHave(all[i]!.mod, 'fractured')) cases.push({ item: item(all.map((m, j) => (j === i ? { ...m, form: 'fractured' } : m))), usable: true });
  }
  hold('finished', baseId, wants.map((x) => x.mod), { search: { ...search, rarity: 'nonunique' }, loose }, cases, () => grouped > 0 && wants.slice(alone).some((x) => rowsOf(x.mod).length > 1));
}
