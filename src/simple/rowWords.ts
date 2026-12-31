// A RESULT IN WORDS, WHERE NO ITEM IS DRAWN BESIDE THEM (the recipe view): they say what the one-step view's item shows. The roll's own
// words leave some of it out: "nothing you need" over a second copy of a mod you asked for (2.7 of a boots craft), a Chaos Orb's wanted
// mod taken off beside what landed, and a mod "for part 2" called unwanted (a scan of the recipe view, 2026-12-29).
import type { Change } from '../lib/stateWords.ts';
import { changeSaid, isJunk, isOne, type Did } from './cardFacts.ts';
import type { MiniLine } from './MiniCard.tsx';
import type { ItemLook } from './StateStrip.tsx';
import { modWords } from './words.ts';

export interface RowNames {
  /** A mod by its text, with the numbers asked for. */
  readonly name: (text: string) => string;
  readonly look: Pick<ItemLook, 'wanted' | 'bothSides' | 'anyTier'>;
  /** A mod that came off, in the words the card draws it in. */
  readonly cameOff: (t: string) => string;
  readonly levels: boolean;
}

/** An essence's mod reads like the rolled one: named without where it came from. */
const plain = (t: string): string => t.replace(/ \((?:essence|crafted)\)$/, '');
const asJunk = (l: MiniLine): string => (l.k === 'junk' && !l.later && l.side && (l.spare !== undefined || l.inWay || /^Junk (prefix|suffix)/.test(l.t)) ? `unwanted ${l.side}` : l.t);

/** `shown`: the lines of the item the result leaves, as the card marks them. */
export function rowWords(did: Did, shown: readonly MiniLine[], { name, look, cameOff, levels }: RowNames): string {
  const on = shown.filter((l) => l.added), off = shown.filter((l) => l.removed);
  /** The numbers of the side the mod is on, where both sides ask for the same words (`ItemLook.bothSides`). */
  const sided = (text: string): string => {
    const w = modWords(text);
    if (!look.bothSides?.(w)) return name(text);
    const changed = shown.filter((l) => l.k === 'want' && l.side && (l.added || l.removed) && l.t.startsWith(look.wanted(w, l.side).join(', ')));
    // Both sides changed at once: which is which isn't told.
    return changed.length === 1 ? look.wanted(w, changed[0]!.side).join(', ') : name(text);
  };
  const later = (c: Change): MiniLine | undefined => (c.on === 'lands' && isJunk(c) && isOne(c) ? on.find((l) => l.later && l.side === c.side) : undefined);
  const say = (c: Change): string => {
    const text = c.mods?.[0];
    if (isOne(c) && text !== undefined) {
      // Where no tier is too low, a roll that blocks the mod is another of its family.
      if (c.on === 'lands' && c.as === 'low' && look.anyTier?.(modWords(text))) return `a different mod that blocks ${name(text)} lands`;
      if (c.on === 'removed' && c.as === 'want') return `${cameOff(sided(text))} removed`;
    }
    const words = changeSaid(c, sided, levels), part = later(c);
    return part ? `${part.t}${words.slice(`unwanted ${c.side}`.length)}` : words;
  };
  const said = did.changes.map(say);
  // A mod the roll's words don't name, which the item shows landed or gone.
  const names = did.changes.flatMap((c) => (c.mods ?? []).map((t) => (c.on === 'removed' && c.as === 'want' && isOne(c) ? cameOff(sided(t)) : sided(t))));
  const gone = did.changes.flatMap((c) => (c.on === 'removed' && !isJunk(c) ? (c.mods ?? []).map((t) => (c.as === 'want' && isOne(c) ? cameOff(sided(t)) : sided(t))) : []));
  let landed = did.changes.some((c) => c.on === 'lands' && isOne(c));
  let out: string[];
  if (did.changes.length === 0 && !did.done && on.length > 0) {
    out = [`${on.map(asJunk).join(' and ')} lands`];
    names.push(...on.map(asJunk));
    landed = true;
  } else out = did.changes.length > 0 ? said : [did.done ? 'this part’s goal is reached' : 'nothing you need'];
  for (const l of on) if (l.k === 'want' && !names.some((n) => n.includes(plain(l.t)))) { out.unshift(`${l.t} lands`); names.push(l.t); landed = true; }
  // The junk copy of a mod already there: the words say only what it took the place of.
  for (const l of on) if (l.spare !== undefined && !landed) { out.push(`${asJunk(l)} lands`); landed = true; }
  for (const l of off) if (l.k === 'want' && !gone.some((n) => n.endsWith(plain(l.t)))) { out.push(`${l.t} removed`); gone.push(l.t); }
  const w = out.join(', ');
  return w.charAt(0).toUpperCase() + w.slice(1);
}
