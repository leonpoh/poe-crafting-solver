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

/** A mod's words with its numbers out: an Essence's Lightning Damage prints a number where the rolled one has a range. */
const bare = (t: string): string => t.replace(/[\d.]+(?:–[\d.]+)?/g, '#');
/**
 * Whether `x` moved beside the same mod, one that stays: a Fire Resistance landing on an item that has an Essence's. The item holds
 * the mod either way, so nothing asked for was won or lost. Not of okay mods, which read alike and count one by one.
 * `without`: the item `x` is not on. There the one that stays has to count as wanted, whatever it counts as beside `x`.
 */
export const isCopy = (x: PolicyMod, without: EnginePolicyNode, beside: EnginePolicyNode): boolean => x.okay !== true && without.present.some((y) =>
  y.type === x.type && !sameMod(x, y) && bare(y.text) === bare(x.text) && beside.present.concat(beside.obstacles ?? []).some((z) => sameMod(y, z)));

/**
 * `movedMods` less the wanted mods that took each other's place: a Chaos Orb that takes the rolled Cold Resistance off an item and lands
 * it again, or the Essence's off and the rolled one on, read "Cold Resistance lands, Cold Resistance removed".
 */
export function countedMoves(from: EnginePolicyNode, to: EnginePolicyNode): ReturnType<typeof movedMods> {
  const { landed, gone } = movedMods(from, to), left = [...gone];
  const stays = landed.filter((x) => {
    const i = x.part !== 'want' ? -1 : left.findIndex((y) => y.part === 'want' && !y.mod.okay && y.mod.type === x.mod.type && bare(y.mod.text) === bare(x.mod.text));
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
