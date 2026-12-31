// What a step card says about its item and its results, worked out from the items themselves: which wanted mods an item
// still lacks, and which of a Desecration's offers to keep. Kept apart from LevelLadder.tsx, which is past the size the
// codebase keeps files under.
import { inRow } from '../lib/gameText.ts';
import type { ReactNode } from 'react';
import type { EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import { drawnAs, junkHere, leveled, withLast, PICK_FIRST, PickList, takesOf } from './fullBone.tsx';
import type { MiniLine } from './MiniCard.tsx';
import { modWords } from './words.ts';

/**
 * What `item` still lacks: per wanted slot no mod of it fills, the mods that would. Read off the plan's own slots
 * (realFinish.ts `slots`), so an item with a mod and an essence's copy of it, or both of an "any 1 of" pair, fills one.
 * A plan kept without its table has only the finished item's mods to go by: there another wanted mod of the same side
 * (one of a group, or a resistance a Flux turns) is taken as filling the place of one it lacks.
 */
export function lacking(goal: EnginePolicyNode, item: EnginePolicyNode, slots?: readonly (readonly PolicyMod[])[]): (readonly PolicyMod[])[] {
  if (slots) return [...slots];
  const held = item.present.map((x) => ({ x, used: false }));
  const take = (fits: (x: PolicyMod) => boolean): boolean => {
    const hit = held.find((h) => !h.used && fits(h.x));
    if (hit) hit.used = true;
    return !!hit;
  };
  const named = goal.present.filter((g) => !take((x) => x.text === g.text && x.type === g.type && !x.okay === !g.okay));
  const again = (x: PolicyMod): boolean => !x.okay && goal.present.some((g) => g.text === x.text);
  return named.filter((g) => !take((x) => x.type === g.type && !x.okay === !g.okay && !again(x))).map((g) => [g]);
}

/** What a card aims for: the mods its level aims for (`until`) that would fill a slot its item lacks, else all it lacks. */
export function aimsOf(lacks: readonly (readonly PolicyMod[])[], until: readonly string[]): string[] {
  const names = [...new Set(lacks.flat().map((x) => modWords(x.text)))];
  const needed = until.filter((u) => names.includes(u));
  return needed.length ? needed : names;
}

/** One offer a Desecration can end in: its item, what the roll did, and what is left to pay from it. */
export interface Offer {
  readonly lines: readonly MiniLine[]; readonly what: string; readonly left: number;
  /** The plan rerolls an offer whose best is this one (the Omen of Abyssal Echoes); undefined where it can't be told. */
  readonly thrown?: boolean | undefined;
}

/** Two costs the solver can't tell apart. */
const TIE = 1e-6;

/**
 * The note above the results of a Desecration that shows three mods: which to keep, best first, each named by the mod it adds. Offers
 * that cost the same to go on from are said together, never ranked. With an Omen of Abyssal Echoes the list says where
 * the reroll comes in: after the last offer the plan takes. `last`: offers the plan never keeps (fullBone.tsx `neverKept`).
 */
export function keepNote(offers: readonly Offer[], why?: string, last: readonly string[] = []): ReactNode {
  const plain = (o: Offer): string => {
    const got = o.lines.filter((l) => l.added);
    return inRow(got.map((l) => (l.k === 'junk' && l.side && !l.inWay ? `any other ${l.side}` : l.t)), ' and ') || o.what;
  };
  const name = leveled([offers], plain, (o) => o.lines.filter((l) => l.added));
  const tiers: { left: number; names: string[] }[] = [];
  const said = new Set<string>();
  for (const o of [...offers].sort((a, b) => a.left - b.left)) {
    const n = name(o);
    if (said.has(n)) continue;
    said.add(n);
    const last = tiers[tiers.length - 1];
    if (last && (o.left === last.left || Math.abs(o.left - last.left) <= TIE * Math.abs(last.left))) last.names.push(n);
    else tiers.push({ left: o.left, names: [n] });
  }
  // Also where every offer reads alike: "Pick the first one: 1. Any other prefix" was the whole list where only how low the junk sits differed (2026-12-30).
  if (tiers.length === 1 && offers.length > 1 && last.length === 0) return <div>It shows three mods and you keep one. Keep any of them: it costs the same.</div>;
  // What each line of the list stands for, every offer of its names: rerolled only if all of them are.
  const thrown = tiers.map((t) => {
    const of = new Set(offers.filter((o) => t.names.includes(name(o))).map((o) => o.thrown));
    return of.size === 1 ? [...of][0] : undefined;
  });
  const junk = new Set(offers.flatMap((o) => o.lines).filter((l) => l.added && l.k === 'junk').map((l) => l.side));
  const drawn = drawnAs(offers.map((o) => o.lines.filter((l) => l.added)));
  const names = withLast(tiers.map((t, i) => (i > 0 && i === tiers.length - 1 && t.names.length > 1 ? 'anything else, it costs the same' : inRow(t.names.map(drawn), ' or '))), last, junk.size === 1 ? [...junk][0] ?? 'mod' : 'mod');
  return (
    <>
      <div>{`It shows three mods and you keep one. ${PICK_FIRST}`}</div>
      <PickList names={names.map((n) => n.charAt(0).toUpperCase() + n.slice(1))} takes={takesOf(thrown)} why={why} />
    </>
  );
}

/**
 * The note of a bone whose one result is a junk mod, where it can offer wanted mods that count as junk too (`useless`): over "100% Junk
 * prefix" the card said "keep the best of the three", and nothing of what a wanted mod among them is worth (2026-12-31).
 */
export const uselessNote = (useless: readonly string[], bone: readonly string[]): ReactNode => (useless.length === 0 ? null : (
  <div className="fl-keep"><div>It shows three mods and you keep one. Keep any of them: it costs the same.</div><div>{junkHere(useless, bone)}</div></div>
));
