// Going on from one part of a split craft to the next (LevelLadder.tsx): which card of the next part holds the item
// the last part finished. Kept apart from LevelLadder.tsx, which is past the size the codebase keeps files under.
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { OKAY_TEXT } from '../lib/okayMods.ts';
import { isIt } from './essenceCarried.ts';
import { nameOf } from './lineChanges.ts';
import type { MiniLine } from './MiniCard.tsx';

/**
 * Sent right after PART_DONE, cancelable: the next part's ladder opens the card holding the item the last part
 * finished, and cancels the event so the page does not also jump to that goal's first card. That first card is
 * drawn from a clean item; a step 1 that finished with a mod on the side it left alone (a junk one, or one of
 * yours for step 2) linked to it, and the cards from there were for an item the player did not hold (2026-12-10).
 */
export const PART_ENTER = 'plan:part-enter';
/** `own`: the mods (a state's words) that are still the ones of the player's pasted item (ownKept.ts).
 * `low`: the mod this part wants that the player says is on the item below its tier (LevelLadder.tsx `lowToo`). */
export type PartEnter = { readonly low?: { readonly id: string; readonly text: string; readonly side: 'prefix' | 'suffix' }; readonly own?: readonly string[]; readonly from: number; readonly level: number; readonly rarity: EnginePolicyNode['rarity']; readonly lines: readonly MiniLine[] };

/** A wanted mod between two parts: an emotion's is the mod it reads as, an essence's another one than the rolled. */
const calledBy = (l: MiniLine): string => (l.mark === ' (crafted)' ? nameOf(l) : l.t);
/**
 * Whether an item drawn as `lines` is the item a card draws as `card`: the same wanted mods, and as many other mods
 * on each side. A line drawn without a side ("Any mod", on a finish that only had to fill the item) may sit on either.
 * A low roll the card names is on the item too: beside one a Flux can't finish the item (markovFromItem.ts `fluxTurns`), so
 * Life, a Cold Resistance and plain junk, finished by a Flux, opened the card of one still to craft (2026-12-29). A low roll of
 * the item may be plain junk on the card: the next part is read that way (carry.ts `describe`).
 */
export function sameItem(lines: readonly MiniLine[], card: readonly MiniLine[]): boolean {
  const kept = (ls: readonly MiniLine[]) => ls.filter((l) => !l.removed);
  const a = kept(lines), b = kept(card);
  const wants = (ls: readonly MiniLine[]) => ls.filter((l) => l.k === 'want').map(calledBy).sort().join('\n');
  if (wants(a) !== wants(b)) return false;
  // A mark a currency left (a Fracturing Orb's, a bone's) is part of the item: a desecrated junk prefix is not the
  // plain one the player holds (e2e S59, 2026-12-10: step 2 opened on a card whose bone was already spent).
  const marked = (ls: readonly MiniLine[], m: 'fractured' | 'desecrated') => ls.filter((l) => l[m])
    .map((l) => (l.k === 'want' ? calledBy(l) : `other ${l.side ?? ''}`)).sort().join('\n');
  if (marked(a, 'fractured') !== marked(b, 'fractured') || marked(a, 'desecrated') !== marked(b, 'desecrated')) return false;
  const lows = a.filter((l) => l.k === 'low').map((l) => l.t);
  if (b.some((l) => l.k === 'low' && !(lows.includes(l.t) && lows.splice(lows.indexOf(l.t), 1)))) return false;
  const other = (ls: readonly MiniLine[], side?: 'prefix' | 'suffix') => ls.filter((l) => l.k !== 'want' && l.side === side).length;
  const loose = other(a);
  if (other(a) + other(a, 'prefix') + other(a, 'suffix') !== other(b) + other(b, 'prefix') + other(b, 'suffix')) return false;
  return (['prefix', 'suffix'] as const).every((s) => other(b, s) >= other(a, s) && other(b, s) <= other(a, s) + loose);
}

/**
 * The finished item's lines, a second copy of a mod counted as any other mod: an essence can put a Fire Resistance beside
 * the rolled one, and with a Cold Resistance the three counted as every mod a boots craft wants, so "Go on to part 2" opened
 * "Your finished Bladed Shoes" with no Movement Speed on them (2026-12-29). Not where the next part wants both (`goal`).
 */
export function lessTwins(lines: readonly MiniLine[], goal: readonly MiniLine[]): MiniLine[] {
  return lines.map((l) => (l.k === 'want' && !l.removed && l.mark !== undefined
    && lines.some((x) => x !== l && !x.removed && x.mark === undefined && isIt(x, l))
    && goal.filter((g) => nameOf(g) === nameOf(l)).length < 2 ? { ...l, k: 'junk' } : l));
}

/**
 * The finished item's lines in the next part's words: of mods that part can't tell apart (realFinish.ts `twins`) its cards say "Fire
 * or Lightning", unless all of them are on. "Go on with it: Lightning" found no card and opened another item's (2026-12-29).
 * An essence's copy is on the item too: with the Fire an essence made, the Lightning was named "Fire or Lightning", the Fire then
 * read as a second copy of it, and a finished item opened a card with another orb to use on it (2026-12-30).
 */
export function asNamed(lines: readonly MiniLine[], twins: ReadonlyMap<string, readonly string[]> | undefined, one: (w: string) => string, all: (w: readonly string[]) => string): readonly MiniLine[] {
  if (!twins?.size) return lines;
  const on = new Set(lines.filter((l) => l.k === 'want' && !l.removed).map(nameOf));
  const as = new Map([...twins].flatMap(([w, like]) => (like.every((x) => on.has(one(x))) ? [] : [[one(w), all([w])] as const])));
  return lines.map((l) => (l.k === 'want' && as.has(l.t) ? { ...l, t: as.get(l.t)! } : l));
}

/**
 * The finished item's lines on a craft of "Anything except mods I don't want": an okay Essence's mod, which the next part has no
 * name for, is any okay mod there. `cards`: the wanted mods that part's cards name.
 */
export function asOkay(lines: readonly MiniLine[], cards: readonly MiniLine[]): readonly MiniLine[] {
  return lines.map((l) => {
    const okay = l.k === 'want' && l.tier === 'essence' && l.side ? OKAY_TEXT[l.side] : undefined;
    if (!okay || !cards.some((c) => c.t === okay) || cards.some((c) => isIt(c, l))) return l;
    const { tier: _t, stands: _s, mark: _m, ...rest } = l;
    return { ...rest, t: okay };
  });
}

/** The card of the next part holding the item: one on the plan's route first. Not found: -1. */
export function holding<S extends { readonly onRoute: boolean; readonly node: EnginePolicyNode }>(
  steps: readonly S[], d: PartEnter, linesOf: (n: EnginePolicyNode) => readonly MiniLine[]): S | -1 {
  const order = [...steps.filter((st) => st.onRoute), ...steps.filter((st) => !st.onRoute)];
  const on = order.filter((st) => st.node.rarity === d.rarity && sameItem(d.lines, linesOf(st.node)));
  // The card that names the low roll the player named, before one that calls it plain junk.
  return (d.low && on.find((st) => linesOf(st.node).some((l) => l.k === 'low'))) ?? on[0] ?? -1;
}

/**
 * Where an item no card draws goes: the first card of the goal its wanted mods reach, or the finished item when it
 * holds every mod of the part (`total`), never whatever card the ladder was left on.
 * A mod of an "any 1 of" group (`slotOf`) counts once and never more than the group needs: an item with both options and
 * nothing else opened the finished item, its Life never landed (2026-12-29).
 */
export function goalOf(d: PartEnter, total: number, slotOf?: (text: string) => { readonly slot: number; readonly need: number } | undefined): number | 'done' {
  const groups = new Map<number, number>();
  const wants = d.lines.filter((l) => {
    if (l.k !== 'want' || l.removed) return false;
    const s = slotOf?.(nameOf(l));
    if (!s) return true;
    const have = (groups.get(s.slot) ?? 0) + 1;
    groups.set(s.slot, have);
    return have <= s.need;
  }).length;
  return wants >= total ? 'done' : wants + 1;
}
