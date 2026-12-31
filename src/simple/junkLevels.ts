import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { phrase, rememberLow } from '../lib/gameText.ts';
import { boneLine, lowRollLines } from './keyLevels.ts';
import { type ItemLook } from './StateStrip.tsx';
import { isLocked } from '../lib/itemMoves.ts';
import { modWords } from './words.ts';

/** The words for a mod in the band from level `from` (undefined: the lowest) to under `under`, by the wanted mods on `n`. */
function noteFor(n: EnginePolicyNode, look: ItemLook): (from: number | undefined, under: number | undefined) => string {
  // Wanted mods Whittling can reach: fractured ones never leave the item.
  const held = n.present.filter((x) => !isLocked(n, x) && !look.fractured?.(modWords(x.text), x.type))
    .map((x) => ({ name: shortName(modWords(x.text)), level: look.level?.(modWords(x.text), x.type) }))
    .filter((x): x is { name: string; level: number } => x.level !== undefined)
    .sort((a, b) => a.level - b.level);
  return (from, under) => {
    const band = from === undefined ? `under modifier level ${under}` : `modifier level ${from}+`;
    // The band runs up to `under`, or has no top: any wanted mod below that can be lower than this junk. The plan draws one line, the
    // lowest level it asks for, so an item holding only a level 75 mod said Whittling takes a "66+" junk mod first (2026-12-30).
    const first = from === undefined ? undefined : held.find((x) => x.level < (under ?? Infinity));
    if (first) return phrase('{band}: Whittling could take your {mod} instead', { band, mod: first.name });
    return held.length ? `${band}: Whittling takes it before your mods` : band;
  };
}

/** The level note of each low roll in `n.blocked`, where the plan says it (`kept`: keyLevels.ts `keepsLowRolls`). */
export function lowRollNotes(n: EnginePolicyNode, look: ItemLook, kept = false): (string | undefined)[] {
  const note = noteFor(n, look);
  const lines = n.lowJunk?.lines ?? [];
  return lowRollLines(n, kept).map((b) => (b === undefined ? undefined : b < 0 ? note(lines[lines.length - 1], undefined) : note(b > 0 ? lines[b - 1] : undefined, lines[b])));
}

/**
 * On a solve that plays the Omen of Whittling, the junk mods of one side as the solver sees them: each one's
 * modifier-level band (`lowJunk`), and which of the item's wanted mods Whittling could take before it. Whittling
 * removes the lowest-level mod, so two items that look alike can need different moves: one whose junk sits
 * under every wanted mod is Whittled; one whose junk sits higher is annulled instead (a player's report,
 * 2026-11-20). Lowest band first; junk at or above the top line after it; the bone's junk mod last, as `junkLines` draws it.
 */
export function levelNotes(n: EnginePolicyNode, side: 'prefix' | 'suffix', look: ItemLook): string[] {
  const lo = n.lowJunk;
  // The bone's junk mod is in none of the counts below: its own line is noted last.
  const bone = n.desecratedJunk === side;
  const total = (side === 'prefix' ? n.junkPrefixes : n.junkSuffixes) - (bone ? 1 : 0);
  if (!lo || total + (bone ? 1 : 0) <= 0) return [];
  const note = noteFor(n, look);
  const notes: string[] = [];
  const under = (i: number): string => note(i > 0 ? lo.lines[i - 1] : undefined, lo.lines[i]);
  for (const u of lo.under) {
    for (let c = 0; c < (side === 'prefix' ? u.prefixes : u.suffixes); c++) notes.push(under(lo.lines.indexOf(u.level)));
  }
  const top = lo.lines[lo.lines.length - 1];
  while (notes.length < total && top !== undefined) notes.push(note(top, undefined));
  const at = bone ? boneLine(n) : undefined;
  if (at !== undefined && top !== undefined) notes.push(at < 0 ? note(top, undefined) : under(at));
  return notes;
}

/** A wanted mod's words without its numbers, short enough for a card line: "Cold Damage", "Critical Hit Chance". */
const shortName = (words: string): string => {
  const short = words.replace(/[+-]?(\bX\b|\([\d.]+–[\d.]+\)|[\d.]+)%?/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/^Adds to /, '').replace(/^to /, '');
  // The other languages say it from the mod's own line: the short name is no line of the game's.
  rememberLow(short, words);
  return short;
};
