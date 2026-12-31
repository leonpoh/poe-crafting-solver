// A wanted mod's family taken by a roll too low, as a step card draws it. Kept apart from LevelLadder.tsx, which is past the
// size the codebase keeps files under.
import { alike, alikeWords } from '../lib/itemMoves.ts';
import { inRow, phrase, rememberLow } from '../lib/gameText.ts';
import type { EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import type { ItemLook } from './StateStrip.tsx';
import type { MiniLine } from './MiniCard.tsx';
import { modWords } from './words.ts';

/** Said after a low roll while it keeps a mod you asked for off the item. */
export const BLOCKS = ' (blocks yours)';
/** `t` with that note, once: "Junk: a different mod that blocks X (blocks yours)" said it twice on a bone's list (2026-12-30). */
export const noted = (t: string): string => (t.includes(' that blocks ') ? t : `${t}${BLOCKS}`);

/**
 * A wanted mod that landed below the tier you asked for. To the player it is junk, named by what it is, without numbers:
 * "(55–64)% increased Physical Damage, +(124–149) to Accuracy Rating" becomes "Junk: low Physical Damage and Accuracy Rating".
 */
const shortWords = (named: string, percent = false): string =>
  // Only the "to" a number leaves behind goes: without the other, "Adds (6–10) to (12–17) Physical Damage to Attacks" read
  // "low Adds Physical Damage Attacks" (2026-12-29). "Added" stays: a bow can want the flat Physical Damage and the increased
  // one, and an item with either one low read the same on two cards with different moves (2026-12-29).
  // "Gain Deflection Rating equal to (12–14)% of Evasion Rating" is its two ends: without the number it read "equal to of" (2026-12-30).
  named.replace(/\b(?:Gain )?(\S[^,]*?) equal to \(?[\d.–]+\)?% of /g, '$1 from ').replace(/\bGain (\S+) of /g, '$1 ').replace(/\bAdds (?=[\d(])(?!.*\bto (?:Attacks|Spells)\b)/g, 'added ').replace(/\bAdds (?=[\d(])/g, '').replace(/(?:\+?\([\d.]+–[\d.]+\)%?|\+?[\d.]+%?)(?: to\b)?/g, '').replace(/\b(increased|reduced)\b/g, percent ? '$1' : '')
    .replace(/,\s*/g, ' and ').replace(/\s+/g, ' ').trim()
    .replace(/(^| and )of (?=[A-Z])/g, '$1'); // "+(38–43)% of Armour also applies to …" read "low of Armour" (2026-12-30).
const lowWords = (named: string, how: 'low ' | 'second ' | '' = 'low ', percent = false): string => {
  const what = shortWords(named, percent);
  // The other languages say it from the mod's own line: the short name is no line of the game's.
  rememberLow(what, named);
  return phrase(`Junk: ${how}{mod}`, { mod: what });
};

/**
 * The junk second copy of a mod (`isSpare`), named: drawn as "Junk suffix" it read as another card's item, one with plain junk in its
 * place, where an Annulment can leave neither copy of the mod (a scan of every card, 2026-12-29).
 * `twin`: the rolled one beside it reads "Critical Hit Chance or Critical Damage Bonus", and where the other of the two landed
 * the item holds this mod once: a sword's essence was called the "second Critical Hit Chance" beside a Critical Damage (2026-12-30).
 */
export const spareLine = (mod: string, twin = false): string => lowWords(mod, twin ? '' : 'second ');

/**
 * A mod in the way (`EnginePolicyNode.obstacles`), named by its own words: a bone's "+X to Strength and Intelligence" on a craft that
 * wants both. Drawn as "Junk suffix" it read as plain junk: two results of one bone, and of the Orb of Annulment after it, were the
 * same picture and went on with different moves (2026-12-30).
 */
export const inWayLine = (text: string): string => lowWords(modWords(text).replace(/\bX\b/g, '1'), '');

/**
 * A line as the card draws it. A resistance past the one that counts (`MiniLine.extra`) is junk, named: a state with plain junk in
 * its place has a card of its own, and the plan can still turn this one with its Flux once the counted one is gone.
 */
export const asDrawn = (l: MiniLine): MiniLine => {
  if (!l.extra) return l;
  const { extra: _e, tier: _t, ...rest } = l;
  return { ...rest, t: lowWords(l.t, ''), k: 'junk' };
};

/**
 * A mod left on an item that has all its part wants, one landed low or twice included: junk, as the next part's card says.
 * `drawn`: on the result itself, a second copy the item held before the orb keeps its name, or the orb seemed to change it.
 */
export const leftover = (l: MiniLine, drawn = false): MiniLine => {
  if (drawn && (l.spare !== undefined || l.inWay) && !l.added) return l;
  if (l.removed || (l.k !== 'low' && l.spare === undefined && !l.inWay)) return l;
  const { id: _i, spare: _s, inWay: _w, note: _n, blocks: _b, ...rest } = l;
  return { ...rest, t: `Junk ${l.side}`, k: 'junk' };
};

/**
 * Finishes that leave the same item to the player, drawn once: what sets them apart is a low roll or a second copy, junk by then.
 * Not where the move takes a random mod off first (`takesOff`): there it is what came off. A shield's bone that took a low Fire off
 * and offered the Cold Resistance you want was counted as one that took junk off, so its pick list left Cold out: it said to take a
 * Fire Resistance, a Flux dearer, or to reroll (2026-12-30).
 */
export function foldFinishes<R extends { readonly p: number; readonly fin?: { readonly node: EnginePolicyNode; readonly flux?: string } | undefined; readonly then?: unknown; readonly by?: unknown }>(
  rs: readonly R[], linesOf: (n: EnginePolicyNode) => readonly MiniLine[], takesOff = false,
): readonly R[] {
  const met = new Map<unknown, R>();
  for (const r of rs) {
    const id = r.fin && !r.then ? JSON.stringify([r.by, r.fin.flux, r.fin.node.rarity, linesOf(r.fin.node).map((l) => (takesOff ? l : leftover(l)))]) : r;
    const was = met.get(id);
    met.set(id, was ? { ...(was.p >= r.p ? was : r), p: was.p + r.p } : r);
  }
  return met.size === rs.length ? rs : [...met.values()].sort((a, b) => b.p - a.p);
}

/**
 * Whether a percentage mod's low roll reads as another wanted mod's, a flat one of the same words: "Junk: low maximum Energy Shield"
 * was said of both on an amulet, and two cards with different moves drew the same item (2026-12-30). `wanted`: every wanted mod's words.
 */
export const lowTwin = (mod: string, wanted: readonly string[]): boolean =>
  /% increased\b/.test(mod) && wanted.some((x) => x !== mod && !/\bincreased\b/.test(x) && shortWords(x.replace(/\bX\b/g, '1')) === shortWords(mod.replace(/\bX\b/g, '1')));

/** `lowWords` for a wanted mod (by its words); where every tier of it is good enough, what blocks it is another mod of its family. */
export const lowLine = (look: Pick<ItemLook, 'anyTier' | 'lowTwin'>, mod: string, named: (w: readonly string[]) => string, side?: 'prefix' | 'suffix'): string => {
  const low = lowWords(named([mod]), 'low ', look.lowTwin?.(mod));
  return look.anyTier?.(mod, side) ? low.replace(/^Junk: low /, 'Junk: a different mod that blocks ') : low;
};

/**
 * Whether the mod you asked for still fits beside this low one: an Essence's copy keeps only another Essence's off (pool.ts `familiesOf`).
 * A ring's low Fire Resistance from an Essence "blocks yours", and its next Exalted Orb landed the Fire Resistance beside it (2026-12-31).
 */
export const fitsBeside = (low: PolicyMod, lacks: readonly (readonly PolicyMod[])[]): boolean => low.essence === true
  && lacks.some((g) => g.some((x) => x.essence !== true && alike(x, low)));

/**
 * Whether a low roll keeps a mod you asked for off the item: one of its family (the engine's: an item holds one mod of each)
 * is still missing. Beside the mod itself, an essence's copy of it, or another mod that fills its place, it blocks nothing:
 * a ring with the Fire Resistance asked for said its low Cold Resistance "blocks yours" (2026-12-29).
 * `lacks`: per place nothing fills yet, the mods that would (resultNotes.tsx `lacking`); undefined where the plan does not say.
 */
export function blocksWanted(low: PolicyMod, lacks: readonly (readonly PolicyMod[])[] | undefined, families: ItemLook['families']): boolean {
  if (!lacks) return true;
  if (fitsBeside(low, lacks)) return false;
  const own = families?.(modWords(low.text)) ?? [];
  return lacks.some((g) => g.some((x) => x.type === low.type && (x.text === low.text || families?.(modWords(x.text)).some((f) => own.includes(f)) === true)));
}

/** A mod's words with every number out: an essence's Movement Speed is "30% increased", the rolled one "X% increased". */
export const numberless = (text: string): string => modWords(text).replace(/[\d.]+(?:–[\d.]+)?/g, 'X');

/**
 * The mod on the item that a mod in the way is a second copy of: "any 2 of" counts different mods, so the solver puts the copy there.
 * Told by its words without the numbers: an Essence's Lightning Damage is "Adds # to #" where the rolled one is "Adds 1 to #", and an
 * Exalted Orb that landed the rolled one drew the Essence's as taken off (2026-12-30).
 */
export const copiedBy = (n: Pick<EnginePolicyNode, 'present'>, x: PolicyMod): PolicyMod | undefined =>
  n.present.find((y) => alike(y, x));

/**
 * Whether `x` is a second copy of a mod you asked for once: an essence can put a Fire Resistance beside the rolled one. The
 * copy is junk: it was drawn as wanted twice, then as junk by the next part (2026-12-29). Not in a group that wants two or
 * more: the plan counts both there. `made`: the words of the mod an essence's really is.
 * Where the pasted item's essence mod is fractured it never leaves, so the rolled one beside it is the copy: the fractured line
 * was drawn as new, with other numbers, whenever another Attack Speed landed (2026-12-30).
 */
export function isSpare(n: Pick<EnginePolicyNode, 'present'>, x: PolicyMod, look: Pick<ItemLook, 'slotOf' | 'fractured' | 'own'>, made: readonly string[]): boolean {
  const locked = (y: PolicyMod): boolean => look.fractured?.(modWords(y.text), y.type) === true && look.own?.(modWords(y.text), y.type)?.made === true;
  if (x.essence && locked(x)) return false;
  if (!x.essence && !x.okay && (look.slotOf?.(modWords(x.text))?.need ?? 1) <= 1
    && n.present.some((y) => y.essence && alike(y, x) && locked(y))) return true;
  if (!x.essence || x.okay || (look.slotOf?.(modWords(x.text))?.need ?? 1) > 1) return false;
  // An Essence that prints two ways, level by level, reads "Adds X to X … or Adds 1 to X …" (essenceTwins.ts): one mod still.
  const both = made.length === 1 ? made[0]!.split(' or ') : [], ways = made.length === 1 ? [made[0]!, ...(both.length === 2 && !alikeWords(both[0]!, both[1]!) ? [] : both)] : [];
  return n.present.some((y) => y !== x && !y.essence && !y.okay && y.type === x.type && ways.some((w) => alikeWords(y.text, w)));
}

/** A line's words as a sentence or a list says them, where the card draws the note beside them. */
export const lineWords = (l: MiniLine): string => (l.blocks ? noted(l.t) : asDrawn(l).t);

/**
 * A title's mods. Where a prefix and a suffix of the same words are both asked for (Rarity of Items found), it says which one the
 * item still lacks, with that side's numbers: it read as the one already on the item (2026-12-29).
 */
export function aimWords(aims: readonly string[], lacks: readonly (readonly PolicyMod[])[] | undefined, look: Pick<ItemLook, 'wanted' | 'bothSides'>, named: (w: readonly string[]) => string): string {
  return inRow([...new Set(aims.flatMap((w) => {
    const sides = look.bothSides?.(w) ? [...new Set((lacks ?? []).flat().filter((x) => modWords(x.text) === w).map((x) => x.type))] : [];
    return sides.length > 0 ? sides.map((s) => phrase(`{mod} (${s})`, { mod: inRow(look.wanted(w, s), ', ') })) : [named([w])];
  }))], ' or ');
}

/**
 * The side an orb that only adds a mod adds it to, where no wanted mod can land there: such a card fills that side before a
 * later move goes for the mod. An Exalted Orb with the Omen of Sinistral Exaltation said it "aims for Movement Speed", a
 * suffix (2026-12-30), and one on a jewel's suffixes that it aims for the Strength only a bone gives. `to`: the items it can
 * leave, none with a mod asked for that it did not hold. `whole`: they are every one of them, so a mod asked for on that side
 * is one the orb can't give, and not one left out for being rare. 'either': it can land on both sides, a wanted mod on neither.
 * A Chaos Orb that can land none of them is played to take a mod off: a Time-Lost jewel's said it aims for the maximum Mana only a bone gives.
 * An Orb of Transmutation too: a Portent Amulet holds no suffix while Magic, and its first card said it aims for Chaos Resistance (2026-12-30).
 * So does a bone on the Mark of the Abyssal Lord, which replaces the Mark and takes nothing else off: over a low Energy Shield it said it aims for Energy Shield.
 */
export function fillsSide(label: string, from: EnginePolicyNode, to: readonly (EnginePolicyNode | undefined)[], lacks: readonly (readonly PolicyMod[])[], whole = false): 'prefix' | 'suffix' | 'either' | undefined {
  if (/^Chaos/i.test(label)) return whole && lacks.length > 0 && to.length > 0 && !to.some((n) => !n || n.isGoal) ? 'either' : undefined;
  if (!(/^(?:Exalt|Augment|Regal|Transmut)/i.test(label) || (from.abyssMark && /^Desecrat/i.test(label))) || to.length === 0 || to.some((n) => !n || n.isGoal)) return undefined;
  const on = (n: EnginePolicyNode, side: 'prefix' | 'suffix'): number => [...n.present, ...n.blocked, ...(n.obstacles ?? [])].filter((x) => x.type === side).length + (side === 'prefix' ? n.junkPrefixes : n.junkSuffixes);
  const sides = (['prefix', 'suffix'] as const).filter((side) => to.some((n) => on(n!, side) > on(from, side)));
  if (sides.length === 2 && whole && lacks.length > 0) return 'either';
  return sides.length === 1 && lacks.length > 0 && (whole || !lacks.flat().some((x) => x.type === sides[0])) ? sides[0] : undefined;
}

/** `named`, with the numbers of the side the mods are on where both sides ask for the same words (`ItemLook.bothSides`). */
export const namedOn = (mods: readonly PolicyMod[], look: Pick<ItemLook, 'wanted' | 'bothSides'>, named: (w: readonly string[]) => string): string => {
  const words = mods.map((x) => modWords(x.text));
  return words.some((w) => look.bothSides?.(w)) ? inRow([...new Set(mods.flatMap((x, i) => look.wanted(words[i]!, x.type)))], ' or ') : named(words);
};
