// A RESULT IN WORDS, WHERE NO ITEM IS DRAWN BESIDE THEM (the recipe view): they say what the one-step view's item shows. The roll's own
// words leave some of it out: "nothing you need" over a second copy of a mod you asked for (2.7 of a boots craft), a Chaos Orb's wanted
// mod taken off beside what landed, and a mod "for part 2" called unwanted (a scan of the recipe view, 2026-12-29).
import { inRow, phrase } from '../lib/gameText.ts';
import { some, type Change } from '../lib/stateWords.ts';
import { changeSaid, isJunk, isOne, withOthers, type Did } from './cardFacts.ts';
import { isPlain, nameOf } from './lineChanges.ts';
import type { MiniLine } from './MiniCard.tsx';
import type { ItemLook } from './StateStrip.tsx';
import { modWords } from './words.ts';

export interface RowNames {
  /** A mod by its text, with the numbers asked for. */
  readonly name: (text: string) => string;
  readonly look: Pick<ItemLook, 'wanted' | 'bothSides' | 'anyTier' | 'notEssence'>;
  /** A mod that came off, in the words the card draws it in. */
  readonly cameOff: (t: string) => string;
  readonly levels: boolean;
  /** The next part's number. */
  readonly nextPart: number;
}

const asJunk = (l: MiniLine): string => (l.k === 'junk' && !l.later && l.side && (l.spare !== undefined || l.inWay || isPlain(l)) ? `unwanted ${l.side}` : l.t);

/** `shown`: the lines of the item the result leaves, as the card marks them. */
export function rowWords(roll: Did, shown: readonly MiniLine[], { name, look, cameOff, levels, nextPart }: RowNames): string {
  const did = withOthers(roll, look.anyTier && ((t) => look.anyTier!(modWords(t))));
  const on = shown.filter((l) => l.added), off = shown.filter((l) => l.removed);
  /** The numbers of the side the mod is on, where both sides ask for the same words (`ItemLook.bothSides`). */
  const sided = (text: string): string => {
    const w = modWords(text);
    if (!look.bothSides?.(w)) return name(text);
    const changed = shown.filter((l) => l.k === 'want' && l.side && (l.added || l.removed) && nameOf(l) === inRow(look.wanted(w, l.side), ', '));
    // Both sides changed at once: which is which isn't told.
    return changed.length === 1 ? look.wanted(w, changed[0]!.side).join(', ') : name(text);
  };
  /** The mods "for part 2" of a change: the next part may want them, so none is "unwanted", landed or taken off (2026-12-31). */
  const later = (c: Change): readonly MiniLine[] => {
    const n = c.n ?? 1, of = isJunk(c) && !c.bone && !c.mods?.length ? (c.on === 'lands' ? on : c.on === 'removed' ? off : []).filter((l) => l.later && l.side === c.side) : [];
    // No orb takes off two.
    return of.length >= n && (n === 1 || c.on === 'lands') ? of.slice(0, n) : [];
  };
  const say = (c: Change): string => {
    const text = c.mods?.[0];
    if (isOne(c) && text !== undefined) {
      if (c.on === 'removed' && c.as === 'want') return phrase('{mod} removed', { mod: cameOff(sided(text)) });
      // An item with an Essence's mod and a rolled one alike: with the rolled one still there, the Essence's went, and that can be another
      // card. Both read "unwanted prefix removed" of the same mod, and a player had no way to tell which card was theirs (2026-12-31).
      if (c.on === 'removed' && c.as === 'inWay' && shown.some((l) => !l.added && !l.removed && l.t === sided(text))) return phrase('{mod} removed', { mod: `${sided(text)} (${look.notEssence?.(modWords(text)) ? 'crafted' : 'essence'})` });
    }
    const words = changeSaid(c, sided, levels), part = later(c).map((l) => l.t);
    if (part.length > 1) return phrase('{junk} for part {n} land', { junk: some(part.length, c.side!), n: `${nextPart}` });
    return part.length === 0 ? words : c.on === 'removed' ? phrase('{mod} removed', { mod: part[0]! }) : `${part[0]}${words.slice(`unwanted ${c.side}`.length)}`;
  };
  const said = did.changes.map(say);
  // A mod the roll's words don't name, which the item shows landed or gone.
  const names = did.changes.flatMap((c) => (c.mods ?? []).map((t) => (c.on === 'removed' && c.as === 'want' && isOne(c) ? cameOff(sided(t)) : sided(t))));
  // A second copy that came off is a mod the words name, whichever of the two the item shows gone.
  const gone = did.changes.flatMap((c) => (c.on === 'removed' ? (c.mods ?? []).map((t) => (c.as === 'want' && isOne(c) ? cameOff(sided(t)) : sided(t))) : []));
  let landed = did.changes.some((c) => c.on === 'lands' && isOne(c));
  let out: string[];
  if (did.changes.length === 0 && !did.done && on.length > 0) {
    out = [on.length === 1 ? `${asJunk(on[0]!)} lands` : phrase('{mod} lands', { mod: inRow(on.map(asJunk), ' and ') })];
    names.push(...on.map(asJunk));
    landed = true;
  } else out = did.changes.length > 0 ? said : [did.done ? 'this part’s goal is reached' : 'nothing you need'];
  for (const l of on) if (l.k === 'want' && !names.some((n) => n.includes(nameOf(l)))) { out.unshift(phrase('{mod} lands', { mod: l.t })); names.push(l.t); landed = true; }
  // The junk copy of a mod already there: the words say only what it took the place of.
  for (const l of on) if (l.spare !== undefined && !landed) { out.push(`${asJunk(l)} lands`); landed = true; }
  for (const l of off) if (l.k === 'want' && !gone.some((n) => n.endsWith(nameOf(l)))) { out.push(phrase('{mod} removed', { mod: l.t })); gone.push(l.t); }
  const w = inRow(out, ', ');
  return w.charAt(0).toUpperCase() + w.slice(1);
}
