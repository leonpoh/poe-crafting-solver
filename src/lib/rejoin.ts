// One modifier's two lines, back beside each other. The item reader matches a modifier printed on two lines only where
// they stand together in the data's order, and a plain copy may print them apart or the other way round: "+200 to Accuracy
// Rating" above "15% increased Light Radius", where the data has the light first, left the light "not read" on every such
// bow and helmet (15 of the first pasted lines counted, 2026-12-25).
import type { ItemBase, PatchData } from '../../packages/engine/src/types.ts';
import { resolveMod } from '../../packages/engine/src/pool.ts';
import { textBelow } from '../../packages/engine/src/signWords.ts';

/** A line with its numbers taken out: what two printings of one modifier share. */
export const shapeOfLine = (line: string): string => line.toLowerCase().replace(/#|\d+(?:\.\d+)?/g, '#').replace(/\s+/g, ' ').trim();

const kept = new WeakMap<ItemBase, readonly (readonly string[])[]>();
/** The line shapes of every modifier of `base` printed on two lines or more. */
function hybrids(data: PatchData, base: ItemBase): readonly (readonly string[])[] {
  let out = kept.get(base);
  if (!out) {
    const texts = new Set<string>();
    for (const pool of [base.pools.normal, base.pools.desecrated, base.pools.essence]) {
      for (const id of [...pool.prefixes, ...pool.suffixes]) {
        const mod = resolveMod(data, id);
        // A leech rate that rolls below zero is printed "slower" (signWords.ts): the same modifier, in other words.
        if (mod.text?.includes('\n')) for (const text of [mod.text, textBelow(mod)]) texts.add(text);
      }
    }
    out = [...texts].map((t) => t.split('\n').map(shapeOfLine));
    kept.set(base, out);
  }
  return out;
}

/**
 * The orders of `lines` (as indexes) that put an unread line beside the rest of a modifier it may be half of. The
 * caller reads each and keeps one only when it leaves fewer lines unread. `marks`: what the game marked each line; a line marked
 * the same is the other half before one that isn't (a fractured mana regeneration took a plain Light Radius, 2026-12-30).
 */
export function rejoinedOrders(data: PatchData, base: ItemBase, lines: readonly string[], unread: readonly string[], marks: readonly string[] = []): number[][] {
  const shapes = lines.map(shapeOfLine);
  const out: number[][] = [];
  for (const line of unread) {
    const at = lines.findIndex((l) => l.trim() === line);
    if (at < 0) continue;
    for (const parts of hybrids(data, base)) {
      const mine = parts.indexOf(shapes[at]!);
      if (mine < 0) continue;
      const own = parts.map((p, i) => {
        if (i === mine) return at;
        const could = shapes.flatMap((s, j) => (j !== at && s === p ? [j] : []));
        return could.find((j) => marks[j] === marks[at]) ?? could[0] ?? -1;
      });
      if (own.includes(-1) || new Set(own).size !== own.length) continue;
      const first = Math.min(...own);
      const rest = lines.map((_, i) => i).filter((i) => !own.includes(i));
      out.push([...rest.filter((i) => i < first), ...own, ...rest.filter((i) => i > first)]);
    }
  }
  return out;
}
