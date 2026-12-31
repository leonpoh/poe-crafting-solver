// Two mods the solver can't tell apart (realFinish.ts `twins`), as a card names them. Kept apart from LevelLadder.tsx, which is
// past the size the codebase keeps files under.
import type { EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import type { MiniLine } from './MiniCard.tsx';
import { isCarved } from './StateStrip.tsx';

const markOf = (n: EnginePolicyNode, x: PolicyMod): string => `${isCarved(n, x)}${n.fracturedTarget === x.text || n.fracturedAlso?.includes(x.text) === true}`;

/** Whether the item's copies of these mods carry the same marks: with one of them green, the solver does not say which it is. */
export const markedAlike = (n: EnginePolicyNode, xs: readonly PolicyMod[]): boolean => new Set(xs.map((x) => markOf(n, x))).size <= 1;

/** A mod's words without where it came from, and without its numbers too. */
const plain = (t: string): string => t.replace(/ \((?:essence|crafted)\)$/, '');
const blank = (t: string): string => plain(t).replace(/\(?[\d.]+(?:–[\d.]+)?\)?/g, 'X');

/**
 * A Chaos Orb that takes the plain one of two such mods off and lands it again leaves an item that reads the same: that one is
 * drawn as taken off and NEW. The solver stores the item with the two names the other way round, so one orb was drawn taking
 * two resistances off and adding two (2026-12-29). Two low rolls the same way: that orb was drawn doing nothing, with a link to
 * a card that holds the same item (2026-12-30). Undefined where the item has no such pair.
 */
export function landedAgain(lines: readonly MiniLine[]): MiniLine[] | undefined {
  const marked = (l: MiniLine): boolean => !!l.desecrated || !!l.fractured;
  const i = lines.findIndex((l) => l.k !== 'junk' && !marked(l) && lines.some((x) => x !== l && x.k === l.k && x.t === l.t && x.side === l.side && marked(x)));
  return i < 0 ? undefined : [...lines.map((l, k) => (k === i ? { ...l, added: true } : l)), { ...lines[i]!, removed: true }];
}

/** The mod a "Junk: second X" line stands beside, by the words an offer has: a pick list names the mod, not what it is worth here. */
export const offeredAs = (l: MiniLine, item: readonly MiniLine[]): string | undefined =>
  (l.inWay ? l.t : l.spare === undefined ? undefined : item.find((x) => x.k === 'want' && x.side === l.side && x.tier !== 'essence' && blank(x.t).split(' or ').includes(blank(l.spare!)))?.t);
