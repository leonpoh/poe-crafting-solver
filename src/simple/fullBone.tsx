// A bone on a full item, on its step card: the bone takes a random mod off first, then shows three and one is kept. What
// each result lost and gained, and the note above the results saying what the player can and can't choose. Read off the
// item before the move and each result's item, never off the odds.
import { inRow, phrase } from '../lib/gameText.ts';
import { isCarved } from '../lib/itemMoves.ts';
import type { ReactNode } from 'react';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { ON_FULL } from '../lib/stateWords.ts';
import { asDrawn, BLOCKS, noted } from './lowRoll.ts';
import { offeredAs } from './twinNames.ts';
import { changedLines, nameOf } from './lineChanges.ts';
import type { MiniLine } from './MiniCard.tsx';

/** The side a full item's bone takes its mod off, by its omen; `any` with no omen; undefined for every other move. */
export function roomSide(label: string): 'prefix' | 'suffix' | 'any' | undefined {
  if (!/^Desecrat/i.test(label) || !ON_FULL.test(label)) return undefined;
  return /Sinistral/.test(label) ? 'prefix' : /Dextral/.test(label) ? 'suffix' : 'any';
}

/** One result: the item it leaves, whether it finishes the step, and what is left to spend from it. */
export interface BoneEnd {
  readonly lines: readonly MiniLine[]; readonly done: boolean; readonly left: number;
  /** The plan rerolls an offer whose best is this one (the Omen of Abyssal Echoes); undefined where it can't be told. */
  readonly thrown?: boolean | undefined;
  /** The plan starts over from it. */
  readonly over?: boolean;
}

const NUMBER = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const list = (xs: readonly string[], word: 'and' | 'or'): string => (xs.length < 2 ? xs[0] ?? '' : inRow([inRow(xs.slice(0, -1), ', '), xs[xs.length - 1]!], ` ${word} `));
const asIs = (t: string): string => t;
/**
 * The words of a mod that came off as the card draws it: on the player's own item its real roll. The words named the range asked
 * for, "You lost +(80–99) to maximum Life", beside "+105 to maximum Life removed" (2026-12-29). `before`: the item's lines in the
 * plan's words, `drawn`: the same lines as drawn.
 */
export const ownWords = (before: readonly MiniLine[], drawn: readonly MiniLine[]) => (t: string): string => drawn[before.findIndex((l) => l.t === t)]?.t ?? t;
const changed = (before: readonly MiniLine[], e: BoneEnd): MiniLine[] => changedLines(before, e.lines);
export const gainedOf = (before: readonly MiniLine[], e: BoneEnd): MiniLine[] => changed(before, e).filter((l) => l.added);
const lostOf = (before: readonly MiniLine[], e: BoneEnd): MiniLine[] => changed(before, e).filter((l) => l.removed);

/**
 * What a bone's result keeps, as the pick list names it, and what came off to make room for it. Its other offers are those of the
 * same `lost`: the bone takes a mod off first, and only then shows its three. A chance's "why" said "Keep nothing you need" and
 * "Keep the low roll of X removed, unwanted prefix lands" (2026-12-29).
 */
export function keptOf(before: readonly MiniLine[], e: BoneEnd): { readonly name: string | undefined; readonly lost: string } {
  return {
    name: list(gainedOf(before, e).map((l) => (l.k === 'junk' ? offeredAs(l, e.lines) ?? `any other ${l.side ?? 'mod'}` : asDrawn(l).t)), 'and') || undefined,
    lost: lostOf(before, e).map((l) => l.t).join('\n'),
  };
}

/**
 * What a result is, before where it goes on: "You lost X. " when the bone took a wanted mod off and left another, or
 * "No X on offer. " when nothing wanted went and nothing wanted came. The second is said only where X on offer would have
 * finished the step, so it was sure to be kept, and where X can be on offer: after another mod came off, X's own low roll is still on the
 * item and keeps it out (2026-12-30). `say`: a lost mod in the words the card draws it in (`ownWords`).
 */
export function boneResultWords(before: readonly MiniLine[], e: BoneEnd, all: readonly BoneEnd[], say: (t: string) => string = asIs): string {
  const gained = gainedOf(before, e);
  // An Essence's copy that made room for the same mod rolled is no loss: the item still has the mod (2026-12-30).
  const lost = lostOf(before, e).filter((l) => l.k === 'want' && !l.extra && !gained.some((g) => g.k === 'want' && nameOf(g) === nameOf(l)));
  if (lost.length > 0) return `${phrase('You lost {mod}.', { mod: list(lost.map((l) => say(l.t)), 'and') })} `;
  if (e.done || gained.some((l) => l.k === 'want')) return '';
  const wants = (x: BoneEnd): string[] => gainedOf(before, x).filter((l) => l.k === 'want' && !l.extra).map((l) => l.t);
  const off = keptOf(before, e).lost;
  const could = new Set(all.filter((x) => x.left < e.left && keptOf(before, x).lost === off).flatMap(wants));
  const ends = [...new Set(all.filter((x) => x.done).sort((a, b) => a.left - b.left).flatMap(wants))].filter((t) => could.has(t));
  // A mod the plan can't tell from another is said as both ("Fire or Lightning"): one list, or it read "A, B or C or D".
  const each = [...new Set(ends.flatMap((t) => t.split(/ or (?=[+\d(])/)))];
  // "No okay prefix on offer", never "No Any okay prefix" (okayMods.ts).
  return each.length > 0 ? `${phrase('No {mod} on offer.', { mod: list(each.map((t) => t.replace(/^Any (?=okay )/, '')), 'or') })} ` : '';
}

/** Where a junk mod sits against the line Whittling's plan draws, as its own line says it: "under modifier level 60". */
const bandOf = (l: MiniLine): string | undefined => /\b(?:under modifier level \d+|modifier level \d+\+)/.exec(`${l.t} ${l.note ?? ''}`)?.[0];
const LEVELED = / \((?:under modifier level \d+|modifier level \d+\+)\)$/;
/** How much dearer one junk mod must be to go on from than another before a list tells them apart by level: 0.3 ex of 207,416 is no reason to. */
const LEVEL_MATTERS = 1e-4;
/**
 * The names of the offers in a pick list, with the junk's modifier level where the plan ranks two of one name by it. On a plan
 * that plays Whittling "any other prefix" stood for junk Whittling takes next and junk it does not, up to 37% dearer to go on
 * from: "Anything else, it costs the same" (2026-12-30). `groups`: the offers a player picks among at once.
 */
export function leveled<T extends { readonly left: number }>(groups: readonly (readonly T[])[], name: (o: T) => string, gained: (o: T) => readonly MiniLine[]): (o: T) => string {
  const band = (o: T): string | undefined => { const l = gained(o); return l.length === 1 && l[0]!.k !== 'want' ? bandOf(l[0]!) : undefined; };
  const split = new Set(groups.flatMap((g) => g.filter((a) => band(a) && g.some((b) => name(b) === name(a) && band(b) && band(b) !== band(a)
    && Math.abs(a.left - b.left) > LEVEL_MATTERS * Math.abs(a.left))).map(name)));
  return (o) => { const n = name(o); const b = band(o); return b && split.has(n) ? `${n.replace(/ \([^()]*modifier level[^()]*\)/, '')} (${b})` : n; };
}

/** Orders that all agree, as one: undefined when two of them rank a pair the other way round. Where they leave it open, a named mod comes before the junk. */
function merged(orders: readonly (readonly string[])[]): string[] | undefined {
  const out: string[] = [];
  const left = orders.map((o) => [...o]);
  for (;;) {
    const heads = left.flatMap((o) => (o.length ? [o[0]!] : []));
    if (heads.length === 0) return out;
    const free = heads.filter((h) => left.every((o) => o.indexOf(h) <= 0));
    const next = free.find((h) => h !== REST && !/^any other /.test(h)) ?? free.find((h) => h !== REST) ?? free[0];
    if (next === undefined) return undefined;
    out.push(next);
    for (const o of left) if (o[0] === next) o.shift();
  }
}

/**
 * Each removal's offers in order, best first, the last ones said as one where it makes no difference which you take (both
 * start over, say): only a name that is among the equal last ones wherever it is offered. `all`: every offer of this removal is one
 * of those, so its names are kept.
 */
export function sameLast(groups: readonly { readonly lost: string; readonly ends: readonly { readonly name: string; readonly left: number }[] }[]): { lost: string; order: string[]; all?: true }[] {
  const all = groups.map((g) => ({ lost: g.lost, ends: g.ends.filter((e, i) => g.ends.findIndex((x) => x.name === e.name) === i) }));
  const lastOf = (ends: readonly { readonly name: string; readonly left: number }[]): string[] => {
    const worst = ends[ends.length - 1]?.left;
    return ends.filter((e) => e.left === worst || (worst !== undefined && Math.abs(e.left - worst) <= 1e-6 * Math.abs(worst))).map((e) => e.name);
  };
  const lasts = all.map((g) => lastOf(g.ends));
  const same = new Set(lasts.filter((x) => x.length > 1).flat().filter((n) => all.every((g, i) => !g.ends.some((e) => e.name === n) || lasts[i]!.includes(n))));
  const together = same.size > 1;
  return all.map((g) => {
    // Nothing is left to choose first: the names stay, or the note would say "pick anything else" alone.
    const names = [...new Set(g.ends.map((e) => (together && same.has(e.name) ? REST : e.name)))];
    // They tie with whatever is last here, so "anything else" closes the list.
    const order = names.includes(REST) ? [...names.filter((n) => n !== REST), REST] : names;
    return order.length === 1 && order[0] === REST ? { lost: g.lost, order: g.ends.map((e) => e.name), all: true } : { lost: g.lost, order };
  });
}
const REST = 'anything else, it costs the same';

/** Before the numbered list of offers, best first. */
export const PICK_FIRST = 'Pick the first one you’re offered:';
/** What to do when the three offered hold none of the offers above the line. The omen's rule: docs/engineering-notes.md, "Two grades of bone". */
export const REROLL = 'None of these on offer? Reroll all three once with the Omen of Abyssal Echoes, then go down this list again from the top.';
/**
 * The offers in the order to take them: "1. Cold Resistance 2. Any other prefix". `takes`: how many of them are taken
 * without a reroll; the reroll comes in after those, and the rest are for the new three. `why`: said under the list where the
 * plan rerolls a mod you want (`rerollWhy`).
 */
export function PickList({ names, takes, why }: { names: readonly string[]; takes?: number | undefined; why?: string | undefined }) {
  const items = (from: number, to: number): ReactNode => (
    <ol className="fl-pick">{names.slice(from, to).map((n, i) => <li key={n}><span className="fl-pick-n">{`${from + i + 1}. `}</span><b>{n.charAt(0).toUpperCase() + n.slice(1)}</b>{' '}</li>)}</ol>
  );
  const said = why && <div className="fl-reroll-why">{why}</div>;
  // Said without a reroll too: a wanted mod that counts as junk was in no line of the list, and nothing told why (2026-12-31).
  if (!takes || takes >= names.length) return <>{items(0, names.length)}{said}</>;
  return <>{items(0, takes)}<div className="fl-reroll">{REROLL}</div>{items(takes, names.length)}{said}</>;
}

/**
 * Why the plan rerolls offers that hold a mod you want (`wanted`): one of the mods still missing comes only from a bone (`bone`),
 * and an item holds one desecrated mod. With none of those, only that the reroll is the cheaper way on.
 */
export const rerollWhy = (wanted: readonly string[], bone: readonly string[]): string | undefined => {
  if (wanted.length === 0) return undefined;
  const got = list(wanted, 'or');
  return bone.length > 0 ? phrase('Reroll even if it offers {mod}. An item can hold one mod from a bone, and {want} needs that place.', { mod: got, want: list(bone, 'or') })
    : phrase('Reroll even if it offers {mod}: going on from there costs more than the reroll.', { mod: got });
};

/**
 * A mod you asked for that a bone can offer and the plan has no use for here (`foldUseless`). Where none of the missing mods comes
 * only from a bone, only that it is worth no more than junk: it read "and  needs that place" (2026-12-30).
 */
export const junkHere = (wanted: readonly string[], bone: readonly string[]): string => (bone.length > 0
  ? phrase('Here {mod} counts as junk. An item can hold one mod from a bone, and {want} needs that place.', { mod: list(wanted, 'or'), want: list(bone, 'or') })
  : phrase('Here {mod} counts as junk: going on from there costs the same as from a junk mod.', { mod: list(wanted, 'or') }));

interface Folded { readonly p: number; readonly by?: unknown; readonly kind: string; readonly item: EnginePolicyNode }
/**
 * A bone's results with every one the plan treats as junk counted in the junk one: it fills a place still missing (`lacks`: how
 * many an item has left, `now` before the move), yet the plan takes it off with the same orb, at the same cost, as a junk mod
 * there. `counted`: the ones folded in.
 */
export function foldUseless<R extends Folded>(rs: readonly R[], from: EnginePolicyNode, lacks: (n: EnginePolicyNode) => number, now: number): { results: readonly R[]; counted: readonly R[] } {
  const junk = (n: EnginePolicyNode, side: 'prefix' | 'suffix'): number => (side === 'prefix' ? n.junkPrefixes : n.junkSuffixes);
  const into = new Map<R, R>();
  for (const r of rs) {
    const n = r.item;
    if (r.kind === 'done' || !n.desecratedTarget || from.desecratedTarget || !/annul/i.test(n.action ?? '') || lacks(n) >= now) continue;
    const side = n.present.find((x) => isCarved(n, x))?.type;
    const peer = side && rs.find((x) => {
      const m = x.item;
      return x !== r && x.by === r.by && x.kind !== 'done' && m.desecratedJunk === side && junk(m, side) === junk(n, side) + 1 && m.blocked.length === n.blocked.length
        && m.present.length === n.present.length - 1 && m.action === n.action && Math.abs(m.expectedCost - n.expectedCost) <= 1e-6 * Math.abs(n.expectedCost);
    });
    if (peer) into.set(r, peer);
  }
  if (into.size === 0) return { results: rs, counted: [] };
  const p = (r: R): number => [...into].reduce((x, [a, b]) => (b === r ? x + a.p : x), r.p);
  return { results: rs.filter((r) => !into.has(r)).map((r) => (p(r) === r.p ? r : { ...r, p: p(r) })), counted: [...into.keys()] };
}

/**
 * How many offers of a list, best first, are taken without a reroll: all of them before the first the plan rerolls.
 * Undefined where nothing is rerolled, where it can't be told for one of them, or where the list is not in that order.
 */
export function takesOf(thrown: readonly (boolean | undefined)[]): number | undefined {
  const cut = thrown.indexOf(true);
  return cut > 0 && thrown.every((x, i) => x === i >= cut) ? cut : undefined;
}

/**
 * The low rolls a bone can offer and the plan never keeps: one of a mod still missing holds that mod's own place, one of the mod a
 * Flux is to make stops the Flux, and the three always hold another offer. "Any other prefix" and "Anything else, it costs the same"
 * stood for them too, on a shield whose bone took the low roll off already 384 ex to go on from against 76 (2026-12-30). `gained`:
 * what each end adds. `lows`: how each is drawn. `over`: per end, whether the plan starts over from it. None where every junk mod
 * does so too, or where a result keeps one and goes on.
 */
export function neverKept(gained: readonly (readonly MiniLine[])[], lows: readonly string[], over: readonly boolean[]): string[] {
  if (!gained.some((g, i) => !over[i] && g.some((l) => l.k === 'junk'))) return [];
  return [...new Set(lows)].filter((t) => !gained.some((g, i) => !over[i] && g.some((l) => l.k === 'low' && l.t.replace(BLOCKS, '') === t))).map(noted);
}
/**
 * `last` less the low rolls that sit on every item of `items`: an item holds one mod of a family, so a bone never shows a second one. A
 * ring's list named the low Lightning still on the item as an offer to take last, after another prefix came off (2026-12-30).
 */
export function canCome(last: readonly string[], items: readonly (readonly MiniLine[])[]): readonly string[] {
  const bare = (t: string): string => t.replace(BLOCKS, '').replace(/ \([^()]*modifier level[^()]*\)/, '');
  return last.filter((t) => items.length === 0 || !items.every((ls) => ls.some((l) => l.k === 'low' && !l.added && !l.removed && bare(l.t) === bare(t))));
}
/** A pick list with those at its end: what was "anything else, it costs the same" is any other mod but them. */
export const withLast = (names: readonly string[], last: readonly string[], one: string): string[] =>
  (last.length === 0 ? [...names] : [...new Set(names.filter((n) => !last.includes(noted(n))).map((n) => (n.toLowerCase() === REST ? `any other ${one}` : n))), ...last]);

/**
 * How a list names an offer: as its result draws it. A resistance past the one that counts is drawn "Junk: Fire Resistance", and the
 * list said "+(21–25)% to Fire Resistance" of it (2026-12-30). Where a list stands for one that counts too, the mod's own words stay.
 * A low roll that blocks yours says so, as those at the end of the list do: "4. Junk: low Strength 5. Junk: low Fire Resistance (blocks yours)" (2026-12-30).
 * `gained`: what each offer of the list adds.
 */
export const drawnAs = (gained: readonly (readonly MiniLine[])[]) => (name: string): string => {
  const of = gained.flat().filter((l) => l.t === name);
  if (of.length === 0) return name;
  return of.every((l) => l.extra) ? asDrawn(of[0]!).t : of.every((l) => l.blocks) ? noted(name) : name;
};
/** Whether every offer costs the same to go on from. */
const tied = (ends: readonly { readonly left: number }[]): boolean => ends.every((e) => Math.abs(e.left - ends[0]!.left) <= 1e-6 * Math.abs(ends[0]!.left));

/**
 * The note above the results: which mods can come off, and which of the three offers to keep, best first. `why`: of the mods a list
 * rerolls, by their words, why. Asked of each list by itself: one list said "1. Any okay prefix" and then "Reroll even if it
 * offers Any okay prefix", which was true only of another mod taken off (2026-12-29). `counted`: the results counted in the junk
 * one (`foldUseless`), whose mod is said to be junk only under the list of the same removal, and never where that list says to
 * take it: "1. Physical Damage" stood over "Here Physical Damage counts as junk" (2026-12-30).
 */
export function boneNote(side: 'prefix' | 'suffix' | 'any', before: readonly MiniLine[], ends: readonly BoneEnd[], why?: (rerolled: readonly string[], junk: readonly string[]) => string | undefined, say: (t: string) => string = asIs, counted: readonly BoneEnd[] = [], last: readonly string[] = []): ReactNode {
  const one = side === 'any' ? 'mod' : side;
  const loose = before.filter((l) => !l.fractured && (side === 'any' || l.side === side)).length;
  const locked = before.some((l) => l.fractured && (side === 'any' || l.side === side));
  const plain = (e: BoneEnd): string => list(gainedOf(before, e).map((l) => (l.k === 'junk' ? offeredAs(l, e.lines) ?? `any other ${one}` : l.t)), 'and') || `any other ${one}`;
  const lostAs = (e: BoneEnd): string => list(lostOf(before, e).map((l) => (l.extra ? asDrawn(l).t : say(l.t))), 'and');
  // What to keep depends on what came off only when the plan ranks two offers differently after two removals.
  const byLoss = new Map<string, { readonly lost: string; readonly ends: BoneEnd[] }>();
  for (const e of [...ends].sort((a, b) => a.left - b.left)) {
    const lost = lostAs(e);
    const g = byLoss.get(lost);
    if (g) g.ends.push(e); else byLoss.set(lost, { lost, ends: [e] });
  }
  const name = leveled([...byLoss.values()].map((g) => g.ends), plain, (e) => gainedOf(before, e));
  const grouped = sameLast([...byLoss.values()].map((g) => ({ lost: g.lost, ends: g.ends.map((e) => ({ name: name(e), left: e.left })) })));
  /** What the list calls "anything else". */
  const rest = new Set(ends.map(name).filter((n) => !grouped.some((g) => !g.all && g.order.includes(n))));
  // An offer named twice (two items it can leave) is rerolled only if both are; one of each can't be told apart in game.
  const sureOf = (ends: readonly BoneEnd[]) => (n: string): boolean | undefined => {
    const said = new Set(ends.filter((e) => (n === REST ? rest.has(name(e)) : name(e) === n)).map((e) => e.thrown));
    return said.size === 1 ? [...said][0] : undefined;
  };
  const orders = grouped.map(({ lost, order }) => ({ lost, order, takes: takesOf(order.map(sureOf(byLoss.get(lost)!.ends))) }));
  // One list for every removal, unless two of them rank the offers differently, or reroll on different ones.
  // A removal whose every offer is among "anything else" adds no line of its own: the one list read "2. Anything else, it costs the
  // same 3. Any other prefix" (2026-12-30).
  const closed = grouped.some((g) => g.order.includes(REST));
  // Junk named by its level after one removal and without it after another is no order over both: the one list read "2. Any other
  // prefix (modifier level 64+) … 4. +4 to Level of all Minion Skills 5. Any other prefix", junk above the wanted mod (2026-12-30).
  const names = new Set(grouped.flatMap((g) => g.order));
  const mixed = [...names].some((n) => LEVELED.test(n) && names.has(n.replace(LEVELED, '')));
  // The same for a removal with one offer drawn, at that same cost: "2. Anything else, it costs the same 3. +(120–139) to maximum Life" (2026-12-30).
  const least = grouped.filter((g) => g.order.includes(REST)).map((g) => byLoss.get(g.lost)!.ends);
  const rests = (g: { readonly lost: string }): boolean => closed && least.every((of) => tied([of[of.length - 1]!, ...byLoss.get(g.lost)!.ends]));
  const all = mixed && grouped.length > 1 ? undefined : merged(grouped.map((g) => ((closed && g.all) || rests(g) ? [REST] : g.order)));
  const takes = all && takesOf(all.map(sureOf(ends)));
  const single = orders.length > 1 && takes === undefined && orders.some((o) => o.takes !== undefined) ? undefined : all;
  const wantedOf = (of: readonly BoneEnd[]): string[] => [...new Set(of.flatMap((e) => gainedOf(before, e)).filter((l) => l.k !== 'junk').map((l) => l.t))];
  const whyOf = (of: readonly BoneEnd[], names: readonly string[], lost?: string): string | undefined => why?.(wantedOf(of.filter((e) => e.thrown === true)),
    wantedOf(counted.filter((e) => lost === undefined || lostAs(e) === lost)).filter((t) => !names.includes(t)));
  // Seven offers were ranked where the plan starts over from every one of them (a shield, 2026-12-30).
  // The low rolls the plan never keeps start over too, so they cost no more where every offer does.
  const lastOf = (of: readonly BoneEnd[]): readonly string[] => canCome(last, of.map((e) => changed(before, e)));
  const even = (of: readonly BoneEnd[]): boolean => tied(of) && (lastOf(of).length === 0 || of.every((e) => e.over === true));
  const any = (g: { readonly ends: readonly BoneEnd[] }): boolean => even(g.ends) && (new Set(g.ends.map(name)).size > 1 || g.ends.every((e) => gainedOf(before, e).every((l) => l.k === 'junk')));
  const listed = (names: readonly string[], of: readonly BoneEnd[]): string[] => withLast(names, lastOf(of), one).map(drawnAs(of.map((e) => gainedOf(before, e))));
  // Every removal must leave nothing to choose: a quiver's bone that always shows the wanted mod (a boss omen, three mods in its pool) has
  // one offer after each removal, and the card said to keep any of the three where only one finishes the item (2026-12-30).
  return (
    <>
      {loose > 1 && `You can’t choose which ${one} comes off: each of the ${NUMBER[loose] ?? loose}${locked ? ' that aren’t fractured' : ''} is equally likely. `}
      {loose > 1 ? 'After that it shows three mods and you keep one. ' : 'It then shows three mods and you keep one. '}
      {single && [...byLoss.values()].every(any) ? 'Keep any of them: it costs the same.' : single
        ? <>{PICK_FIRST}<PickList names={listed(single, ends)} takes={takes} why={whyOf(ends, single)} /></>
        : orders.map((o) => (any(byLoss.get(o.lost)!)
          ? <div key={o.lost}>{phrase('If it took off {mods}, keep any of them: it costs the same.', { mods: o.lost })}</div>
          : <div key={o.lost}>{phrase('If it took off {mods}, pick the first one you’re offered:', { mods: o.lost })}<PickList names={listed(o.order, byLoss.get(o.lost)!.ends)} takes={o.takes} why={whyOf(byLoss.get(o.lost)!.ends, o.order, o.lost)} /></div>))}
    </>
  );
}
