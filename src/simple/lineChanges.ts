// WHAT IS NEW ON A CARD'S ITEM AND WHAT CAME OFF IT. Each line says which of the solver's mods it is (`MiniLine.id`), so the two items
// are compared by that and by the marks a mod keeps for good, never by the words it is drawn in.
import type { MiniLine } from './MiniCard.tsx';

/** A line's mod by name, without who put it there (`MiniLine.mark`): "(essence)", "(crafted)". */
export const nameOf = (l: Pick<MiniLine, 't' | 'mark'>): string => (l.mark !== undefined && l.t.endsWith(l.mark) ? l.t.slice(0, -l.mark.length) : l.t);

/** Plain junk is any mod of its side: the solver follows no more of it. A junk mod it names is told apart as the others are. */
export const isPlain = (l: MiniLine): boolean => l.k === 'junk' && l.id === undefined && !l.locked && !l.crafted;
/**
 * Whether a mod before the move can be this one after it. A bone's mod stays a bone's and no other becomes one; a lock is never lost.
 * `reforge`: the move makes a new, fractured mod out of the one it marks, so a mod that is locked only after it is that one.
 */
function sameLine(was: MiniLine, now: MiniLine, reforge: boolean): boolean {
  if (was.side !== now.side || !was.desecrated !== !now.desecrated || (was.fractured && !now.fractured) || (reforge && now.fractured && !was.fractured)) return false;
  return isPlain(was) || isPlain(now) ? isPlain(was) && isPlain(now) : (was.id ?? was.t) === (now.id ?? now.t);
}

/** `l` drawn as `as` is: still the mod it was. */
const inRoleOf = ({ id }: MiniLine, { id: _i, ...role }: MiniLine): MiniLine => ({ ...role, ...(id === undefined ? {} : { id }) });
/** The mod a second copy stands beside, and the copy ("Junk: second X"): both are one mod to the player. */
const isPair = (want: MiniLine, copy: MiniLine): boolean => want.k === 'want' && want.spare === undefined && copy.spare !== undefined && want.side === copy.side && want.t.startsWith(copy.spare)
  // A bone's mod or a locked one is told from its copy by its colour: that one is said to have moved, whichever it is.
  && !want.desecrated && !copy.desecrated && !want.fractured && !copy.fractured;

/** `now` with each mod that was not on the item before marked as added, then the ones that came off, marked as removed. */
export function changedLines(was: readonly MiniLine[], now: readonly MiniLine[], reforge = false): MiniLine[] {
  const left = [...was], out: MiniLine[] = [...now], open = new Set(now.keys());
  // The mods whose lock did not change first: of two junk mods, the one a Fracturing Orb locked is not the one that stayed as it was.
  for (const exact of [true, false]) for (const i of [...open]) {
    const at = left.findIndex((l) => sameLine(l, now[i]!, reforge) && (!exact || !l.fractured === !now[i]!.fractured));
    if (at < 0) continue;
    left.splice(at, 1);
    open.delete(i);
  }
  // Of two copies of a mod, the second is the one that moved: the item had the mod before, and still has it. The solver always calls the
  // Essence's the second, so a rolled one landing beside it was marked as the mod won, over words that said it is not needed. Only where
  // the one that stays was the mod asked for: a weaker copy never was, and beside it the good one's landing marked a junk mod NEW.
  const counted = (ls: readonly MiniLine[], l: MiniLine): boolean => ls.some((x) => x.k === 'want' && x.spare === undefined && (x.id ?? x.t) === (l.id ?? l.t));
  for (const i of [...open]) {
    const j = now.findIndex((l, k) => !open.has(k) && isPair(now[i]!, l) && counted(was, l));
    if (j < 0) continue;
    [out[i], out[j]] = [inRoleOf(now[j]!, now[i]!), inRoleOf(now[i]!, now[j]!)];
    open.delete(i);
    open.add(j);
  }
  const gone = left.map((l) => { const copy = was.find((x) => !left.includes(x) && isPair(l, x) && counted(now, x)); return copy ? inRoleOf(l, copy) : l; });
  for (const i of open) out[i] = { ...out[i]!, added: true };
  return [...out, ...gone.filter((l) => !l.fractured).map((l) => ({ ...l, removed: true }))];
}
