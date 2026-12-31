// Which mods of the player's own item are still the ones they pasted, so a card can draw the real roll ("+105 to
// maximum Life") and not the tier asked for ("+(80–99)"), which may not even fit it (2026-12-29).
//
// The plan's states don't say: "Life is on the item" is the first Life or one rolled after it was lost, and on most
// plans both can reach the same card. The cards the player clicked through do say, one move at a time (`keptAfter`), so
// one-step view reads the path (`walkKept`). With every card on the page there is no path: there only a mod no move of
// the plan ever takes off is known (`neverLost`). Where it can't be known the card keeps the range.
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { inWayOf } from './cardRows.ts';
import { isReforge } from '../lib/stateWords.ts';
import type { FinishOf } from './realFinish.ts';
import type { ItemLook } from './StateStrip.tsx';
import { isStartOver, LADDER_CARDS, marksOn, modWords } from './words.ts';

/** The mods (by a state's words for them) known to be the pasted ones; `all`: the item is as it was pasted. */
export type Kept = ReadonlySet<string> | 'all';
export const NONE: ReadonlySet<string> = new Set<string>();

export interface KeptRules {
  /** A mod fractured on the pasted item: nothing takes it off. */
  readonly fixed: (text: string) => boolean;
  /** Two mods the solver may swap the names of (one slot's alternatives, or a Flux's resistances: realFinish.ts `twins`). */
  readonly alike: (a: string, b: string) => boolean;
  /** Whether the pasted mod whose roll the cards draw is an Essence's: which of two copies it is. */
  readonly made?: (text: string) => boolean | undefined;
}
/** `KeptRules.alike` for a plan. Without its table (`finishOf`) any two resistances may be a Flux's. */
export const alikeIn = (look: Pick<ItemLook, 'slotOf'>, finishOf: Pick<FinishOf, 'twins'> | undefined): KeptRules['alike'] => (a, b) => {
  const [x, y] = [modWords(a), modWords(b)];
  const slot = look.slotOf?.(x)?.slot;
  return (slot !== undefined && slot === look.slotOf?.(y)?.slot) || (finishOf ? finishOf.twins?.get(x)?.includes(y) === true : /Resistance$/.test(x) && /Resistance$/.test(y));
};

/** The page's look for the finished item: the mods still the pasted ones (`kept`) with their real rolls. */
export function ownLook(look: ItemLook, kept: ReadonlySet<string>): ItemLook {
  const mine = new Set([...kept].map(modWords));
  const own = (text: string, side?: 'prefix' | 'suffix') => (mine.has(text) ? look.own?.(text, side) : undefined);
  return look.own && mine.size ? { ...look, wanted: (t, side) => { const o = own(t, side); return o ? [o.t] : look.wanted(t, side); }, tier: (t, asked, side) => own(t, side)?.tier ?? look.tier?.(t, asked, side) ?? asked } : look;
}

/** The wanted mods of `n` that the item copied in game (`copied`, its text) still has with the roll of the pasted one. */
export function ownInText(copied: string | undefined, n: EnginePolicyNode | undefined, look: Pick<ItemLook, 'own'>): ReadonlySet<string> {
  if (!copied || !n || !look.own) return NONE;
  // Ctrl+Alt+C prints the tier's range behind each number: "+105(100-119) to maximum Life".
  const plain = (t: string) => t.replace(/\([\d.-]+[-–][\d.]+\)/g, '').trim();
  const lines = new Set(copied.split(/\r?\n/).map(plain));
  return new Set(n.present.map((x) => x.text).filter((t) => {
    const own = look.own!(modWords(t))?.t;
    return own !== undefined && (lines.has(plain(own)) || own.split(', ').every((l) => lines.has(plain(l))));
  }));
}

type Step = { readonly node: EnginePolicyNode; readonly label: string; readonly nextNode?: EnginePolicyNode; readonly otherwise: readonly { readonly node?: EnginePolicyNode }[] };

const only = (n: EnginePolicyNode, text: string) => { const of = n.present.filter((x) => x.text === text); return of.length === 1 ? of[0] : undefined; };
/** An Essence's copy of a mod and the rolled one, both on the item: "+31% to Cold Resistance (essence)" and another Cold Resistance. */
const twice = (n: EnginePolicyNode, text: string): boolean => { const of = n.present.filter((x) => x.text === text); return of.length === 2 && !!of[0]!.essence !== !!of[1]!.essence; };
const lockedOn = (n: EnginePolicyNode, text: string): boolean => n.fracturedTarget === text || n.fracturedAlso?.includes(text) === true;
/** What a player sees of an item: a move that swapped a mod and left this the same may have swapped any of them for its like. */
const seen = (n: EnginePolicyNode): string => JSON.stringify([
  n.rarity, n.present.map((x) => `${x.text}${x.essence ? '!' : ''}`).sort(), n.blocked.map((x) => x.text).sort(), n.junkPrefixes, n.junkSuffixes, inWayOf(n),
  marksOn(n), n.abyssMark, n.craftedTarget?.text, n.allowedMod, n.craftedJunk]);

/** The mods of `kept` this item holds. */
export const keptOn = (kept: Kept, n: EnginePolicyNode, rules: KeptRules): ReadonlySet<string> =>
  new Set(n.present.map((x) => x.text).filter((t) => kept === 'all' || kept.has(t) || rules.fixed(t)));

/** The mods still the pasted ones after one move took the item from `from` to `to`. `to` not known: only what never leaves. */
export function keptAfter(kept: Kept, from: EnginePolicyNode, to: EnginePolicyNode | undefined, label: string, rules: KeptRules): ReadonlySet<string> {
  const lost = to ? from.present.filter((x) => !to.present.some((y) => y.text === x.text)) : [];
  const same = !to || seen(from) === seen(to);
  return new Set([...keptOn(kept, from, rules)].filter((t) => {
    if (rules.fixed(t)) return !to || to.present.some((x) => x.text === t);
    // A second copy landed beside the pasted one, or both are still there: the item holds it, so its roll stays. A pasted +31% read
    // "+(21–25)%" once an Exalted Orb put another Cold Resistance on (2026-12-30). A marked one may be the other copy's mark.
    if (to && twice(to, t)) {
      const marked = [from, to].some((n) => n.desecratedTarget === t || n.craftedTarget?.text === t || lockedOn(n, t));
      return !same && !marked && !/\bAlch/i.test(label) && (twice(from, t) || !!only(from, t));
    }
    const b = to && only(to, t);
    // One of the two left: the pasted one, where that is the kind it was.
    if (b && twice(from, t)) return rules.made?.(t) === !!b.essence && from.desecratedTarget !== t && to.desecratedTarget !== t && !lockedOn(from, t) && !/\bAlch/i.test(label) && !isReforge(label);
    const a = only(from, t);
    if (!a || !b || !to) return false;
    if (lockedOn(from, t)) return true;
    // Rarity is a prefix and a suffix in the same words: the one on the other side is another mod.
    if (a.type !== b.type) return false;
    // A pasted desecrated mod that isn't desecrated any more was swapped for a fresh roll of the same mod: a Chaos Orb's new
    // "(16–19)% increased Rarity" opened a card with the pasted 16% (2026-12-30). An orb that only adds or removes can't have.
    if (!to.isGoal && from.desecratedTarget === t && to.desecratedTarget !== t && !/Annul|Exalt/i.test(label)) return false;
    // Only a bone makes a mod desecrated: one still so after any other move is the pasted one, whatever that move swapped.
    if (from.desecratedTarget === t && to.desecratedTarget === t && !/Desecrat|\bAlch/i.test(label)) return true;
    // An Orb of Alchemy replaces every mod; a Forgemark or a Bloodvial makes the mod it locks.
    if (same || /\bAlch/i.test(label) || (isReforge(label) && lockedOn(to, t))) return false;
    // Taken off and made again by the same move: a bone's, an essence's or an emotion's own. The drawn finished item has no marks.
    if (!to.isGoal && ((to.desecratedTarget === t && from.desecratedTarget !== t) || !!a.essence !== !!b.essence || (to.craftedTarget?.text === t && from.craftedTarget?.text !== t))) return false;
    return !lost.some((x) => rules.alike(x.text, t));
  }));
}

const resultsOf = (s: Step): EnginePolicyNode[] => [s.nextNode, ...s.otherwise.map((o) => o.node)].flatMap((n) => (n ? [n] : []));

/** `keptAfter` for a result clicked on the card of `from`: `to` says which items the card it opened stands for. */
export function walkKept(kept: Kept, from: Step | undefined, to: (n: EnginePolicyNode) => boolean, rules: KeptRules): Kept {
  const hits = from ? resultsOf(from).filter(to) : [];
  if (!from || hits.length === 0) return NONE;
  const each = hits.map((n) => keptAfter(kept, from.node, n, from.label, rules));
  return new Set([...each[0]!].filter((t) => each.every((k) => k.has(t))));
}

/** The start item's mods that no move of the plan, on any item it reaches, takes off or could have replaced. */
export function neverLost(steps: readonly Step[], rules: KeptRules): ReadonlySet<string> {
  const start = steps.find((s) => s.node.isStart)?.node;
  // Past the cap some items have no card, and what their moves do is not known here.
  if (!start || steps.length >= LADDER_CARDS) return new Set();
  const left = new Set(keptOn('all', start, rules));
  for (const s of steps) {
    if (left.size === 0) break;
    const outs = resultsOf(s).filter((n) => !n.isGoal && !isStartOver(n));
    for (const t of [...left]) if (!only(s.node, t) || !outs.every((n) => keptAfter(left, s.node, n, s.label, rules).has(t))) left.delete(t);
  }
  return left;
}

/** The cards walked (LevelLadder.tsx `Nav`), with what each still held of the pasted item when it was last reached. */
export interface OwnPath { readonly hist: readonly (string | undefined)[]; readonly at: number; readonly own: readonly Kept[] }
/**
 * `own` for the card at `at`. A card gone back to by a result holds the item as it is now, and so may the ones still
 * ahead of it: nothing is known of those until a result leads there again.
 */
export const ownAt = (own: readonly Kept[], at: number, kept: Kept, length: number): Kept[] =>
  Array.from({ length }, (_, i) => (i < at ? own[i] ?? NONE : i === at ? kept : NONE));
