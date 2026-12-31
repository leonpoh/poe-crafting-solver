// WHICH MODS A MOVE TOOK OFF AND WHICH IT LANDED: the one place that says it. The solver names every mod it follows (`PolicyMod.id`),
// so two items are compared by which mod each one is, never by its words: an Essence's Lightning Damage and a rolled one read alike,
// one mod can count as wanted on one item and as a second copy on the next, and both were once told apart by guesses.
import type { EnginePolicyEdge, EnginePolicyNode, PolicyMod } from './engineTypes.ts';

/** What a mod counts as on an item: one asked for, a low roll of one, or one in the way of one. */
export type Part = 'want' | 'low' | 'way';
export interface Held { readonly mod: PolicyMod; readonly part: Part }

const heldOn = (n: EnginePolicyNode): Held[] => [
  ...n.present.map((mod) => ({ mod, part: 'want' as const })), ...n.blocked.map((mod) => ({ mod, part: 'low' as const })),
  ...(n.obstacles ?? []).map((mod) => ({ mod, part: 'way' as const })),
];

/** Whether two mods are one. A plan saved before its mods had ids goes by side, words and where they came from. */
export const sameMod = (a: PolicyMod, b: PolicyMod): boolean =>
  (a.id !== undefined && b.id !== undefined ? a.id === b.id : a.text === b.text && a.type === b.type && a.essence === b.essence);

/**
 * Whether `x` is the mod a bone placed. A plan saved before its mods had ids names it by its words, which an essence's copy of the mod
 * shares: a bone never places that one, so it is the other copy, at its tier or below it (`blocked`). A ring's Rarity of Items found
 * is a prefix and a suffix: the state says which side the bone's is on (the untouched suffix was drawn green, 2026-12-29).
 */
export const isCarved = (n: EnginePolicyNode, x: PolicyMod): boolean => {
  if (n.boneId !== undefined && x.id !== undefined) return x.id === n.boneId;
  const it = (y: PolicyMod): boolean => y.text === n.desecratedTarget && (n.desecratedSide === undefined || y.type === n.desecratedSide);
  return it(x) && x === ([...n.present, ...n.blocked].find((y) => it(y) && !y.essence) ?? n.present.find(it));
};

/**
 * Whether `x` is a mod an orb or a reforge locked: in an old plan by its side too, where the item holds these words on both, and by where
 * it came from, where it holds an Essence's copy and a rolled one. Both were drawn locked, and an Orb of Annulment that took the low
 * rolled one off showed nothing removed (2026-12-30).
 */
export const isLocked = (n: EnginePolicyNode, x: PolicyMod): boolean => {
  if (n.lockedIds !== undefined && x.id !== undefined) return n.lockedIds.includes(x.id);
  if (n.fracturedAlso?.includes(x.text)) return true;
  const all = [...n.present, ...n.blocked, ...(n.obstacles ?? [])].filter((y) => y.text === n.fracturedTarget && (n.fracturedSide === undefined || y.type === n.fracturedSide));
  return x === (all.find((y) => (y.essence !== undefined) === (n.fracturedMade === true)) ?? all[0]);
};
/** Whether the bone's mod or the first locked one is another on `b` than on `a`. */
export const marksTurned = (a: EnginePolicyNode, b: EnginePolicyNode): boolean =>
  (a.boneId ?? a.desecratedTarget) !== (b.boneId ?? b.desecratedTarget) || (a.lockedIds?.[0] ?? a.fracturedTarget) !== (b.lockedIds?.[0] ?? b.fracturedTarget);
/** Whether `x` is the crafted mod a liquid emotion added. */
export const isCrafted = (n: EnginePolicyNode, x: PolicyMod): boolean => n.craftedTarget !== undefined && sameMod(n.craftedTarget, x);

/** A mod's words with every number out: an essence's Movement Speed is "30% increased", the rolled one "#% increased". */
const bare = (t: string): string => t.replace(/\n/g, ' and ').replace(/\+?\(?\d[\d.]*(?:[–-]\d[\d.]*)?\)?|\+?#/g, 'X').replace(/\+X/g, 'X');
/** Whether two mods' words are one mod's. No data links an Essence's mod with the rolled one like it, so this is the one place that goes by words. */
export const alikeWords = (a: string, b: string): boolean => bare(a) === bare(b);
/** Whether two mods are one to the player: the rolled one and an Essence's like it (`alikeWords`). */
export const alike = (a: PolicyMod, b: PolicyMod): boolean => a.type === b.type && alikeWords(a.text, b.text);

/**
 * The named mods `to` holds and `from` does not, and the other way round. A low roll and a good one of a mod are two mods: the
 * family holds one, so one came off as the other landed. A wanted mod that counts as in the way on the other item never moved.
 */
export function movedMods(from: EnginePolicyNode, to: EnginePolicyNode): { readonly landed: readonly Held[]; readonly gone: readonly Held[] } {
  const left = heldOn(from), landed: Held[] = [];
  for (const x of heldOn(to)) {
    const i = left.findIndex((y) => (x.part === 'low') === (y.part === 'low') && sameMod(x.mod, y.mod));
    if (i < 0) landed.push(x); else left.splice(i, 1);
  }
  return { landed, gone: left };
}

/**
 * Whether `x` moved beside the same mod, one that stays: a Fire Resistance landing on an item that has an Essence's. The item holds
 * the mod either way, so nothing asked for was won or lost. Not of okay mods, which read alike and count one by one.
 * `without`: the item `x` is not on. There the one that stays has to count as wanted, whatever it counts as beside `x`.
 * `realOf`: what a group's Essence mod really is (`RealOf`): beside a Cold Resistance the solver keeps as Lightning's, a rolled Lightning
 * was called the copy and a rolled Cold the mod won, under a picture that said the opposite (2026-12-31).
 */
export const isCopy = (x: PolicyMod, without: EnginePolicyNode, beside: EnginePolicyNode, realOf?: RealOf): boolean => x.okay !== true && without.present.some((y) =>
  y.type === x.type && !sameMod(x, y) && wordsOf(y, realOf).some((w) => alikeWords(w, x.text)) && beside.present.concat(beside.obstacles ?? []).some((z) => sameMod(y, z)));

/** The mods the plan's essences really make for a mod it keeps under another's words (realFinish.ts `essences`), by their text; none where it is what it says. */
export type RealOf = (x: PolicyMod) => readonly string[] | undefined;
const wordsOf = (y: PolicyMod, realOf?: RealOf): readonly string[] => (y.essence ? realOf?.(y) : undefined) ?? [y.text];

/** Moves that take off one mod at most, and none where they add more than one (Greater Exaltation). */
const ONE_OFF = /^(?:Exalt|Chaos|Desecrate|Perfect Essence|Essence|Annul|Augment|Regal)/;
/**
 * `moved` without a low roll the solver only calls by another name now. It folds two mods it can't tell apart, and calls one of a pair by
 * what the other is: a low "Fire or Lightning Resistance" is Fire's on one item and Lightning's once the good roll of one is on it. So one
 * Exalted Orb read "lands, and lands below your tier", and a Chaos Orb took two mods off (2026-12-31). No such orb does either.
 */
function renamed({ landed, gone }: ReturnType<typeof movedMods>, action: string): ReturnType<typeof movedMods> {
  if (!ONE_OFF.test(action)) return { landed, gone };
  const wants = (xs: readonly Held[], x: Held): boolean => xs.some((y) => y.part === 'want' && sameMod(y.mod, x.mod));
  for (const now of landed) {
    if (now.part !== 'low') continue;
    const was = gone.find((y) => y.part === 'low' && y.mod.type === now.mod.type && (wants(landed, y) || wants(gone, now)));
    if (was) return { landed: landed.filter((x) => x !== now), gone: gone.filter((x) => x !== was) };
  }
  return { landed, gone };
}

/**
 * `movedMods` less the wanted mods that took each other's place: a Chaos Orb that takes the rolled Cold Resistance off an item and lands
 * it again, or the Essence's off and the rolled one on, read "Cold Resistance lands, Cold Resistance removed".
 */
export function countedMoves(from: EnginePolicyNode, to: EnginePolicyNode, action = ''): ReturnType<typeof movedMods> {
  const { landed, gone } = renamed(movedMods(from, to), action), left = [...gone];
  const stays = landed.filter((x) => {
    const i = x.part !== 'want' ? -1 : left.findIndex((y) => y.part === 'want' && !y.mod.okay && alike(y.mod, x.mod));
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
  return { landed: stays, gone: left };
}

/** What a finish did to the wanted mods, by their words. `either`: it finishes with one of `landed`, and which one is not known. */
export interface FinishMoves { readonly landed: readonly string[]; readonly gone: readonly string[]; readonly either?: true }

type End = NonNullable<EnginePolicyEdge['ends']>[number];
const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/**
 * What a move into the goal did, from each item it can finish as (`EnginePolicyEdge.ends`): the goal is drawn as one item, so the two
 * drawn items say nothing of it. Where the finishes differ, only what they share is said, or the one mod each of them landed.
 */
export function finishMoves(from: EnginePolicyNode, goal: EnginePolicyNode, edge: EnginePolicyEdge | undefined): FinishMoves {
  const ends = edge?.ends;
  if (!ends?.length) {
    // A plan saved before 2026-12-31, whose finished item spells an Essence's mod as the rolled one: by words alone. With a mod "lost" to
    // the drawn item and more than one landed, the finish is another one than the drawn, and none can be named.
    const less = (a: EnginePolicyNode, b: EnginePolicyNode): string[] => { const left = b.present.map((x) => x.text); return a.present.flatMap(({ text }) => { const i = left.indexOf(text); if (i >= 0) { left.splice(i, 1); return []; } return b.present.some((x) => x.text === text && !x.okay) ? [] : [text]; }); };
    const [won, lost] = [less(goal, from), less(from, goal)];
    return won.length > 1 && lost.length ? { landed: [], gone: [] } : { landed: won, gone: lost };
  }
  const every = (of: (x: End) => readonly string[]): string[] => of(ends[0]!).filter((t) => ends.every((x) => of(x).includes(t)));
  if (ends.every((x) => same(x.landed, ends[0]!.landed))) return { landed: ends[0]!.landed, gone: every((x) => x.gone) };
  const shared = every((x) => x.landed);
  if (shared.length === 0 && ends.every((x) => x.landed.length === 1)) return { landed: [...new Set(ends.flatMap((x) => x.landed))], gone: every((x) => x.gone), either: true };
  return { landed: shared, gone: every((x) => x.gone) };
}
