// The line a bone's offer is thrown back over (an Omen of Abyssal Echoes), for one of its results. The bone settles the side
// before it shows anything and a reroll stays on it, so a plan has a line for three prefixes and another for three suffixes
// (packages/engine/src/bone.ts).
import type { EnginePolicyNode } from './engineTypes.ts';
import { isCarved } from './itemMoves.ts';

/** The side the mod a bone added sits on; undefined where the item does not say. */
export function boneSide(n: EnginePolicyNode): 'prefix' | 'suffix' | undefined {
  if (n.desecratedJunk) return n.desecratedJunk;
  if (n.desecratedTarget === undefined) return undefined;
  return n.desecratedSide ?? [...n.present, ...n.blocked].find((m) => isCarved(n, m))?.type;
}

/** The lines the plan reads the result `to` of the move at `node` against: both where its side is not known. */
export function barsFor(node: EnginePolicyNode, to: EnginePolicyNode): number[] {
  const { rerollAbove: prefix, rerollSuffix: suffix } = node;
  if (prefix === undefined) return [];
  if (suffix === undefined || suffix === prefix) return [prefix];
  const side = boneSide(to);
  return side === undefined ? [prefix, suffix] : [side === 'prefix' ? prefix : suffix];
}
