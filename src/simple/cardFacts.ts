// WHAT A RESULT IS, AS FACTS. A step card's results used to exist only as sentences ("Orb of Annulment, then go to step 6"),
// which the cards, the map and the notes then read back with patterns to learn where a result leads and what it did. Most step
// card bugs were one of those reads going wrong. The walk (words.ts) now says each result here, and its sentence is made
// from this: ask the facts, never the sentence.
import { inRow, phrase } from '../lib/gameText.ts';
import { changeWords, type Change } from '../lib/stateWords.ts';

/** Where a result ends up. */
export type End =
  | { readonly k: 'done' }
  /** The same step again. */
  | { readonly k: 'again' }
  | { readonly k: 'restart' }
  | { readonly k: 'step'; readonly n: number }
  /** Too far to follow, or a state with no move: the plan says only to go on. */
  | { readonly k: 'keep' };

/** What the plan does with a result. */
export interface After {
  readonly end: End;
  /** The move the item needs first, in the plan's words ("Orb of Annulment"), where its item has no card. */
  readonly move?: string;
  /** More moves follow that one before the end. */
  readonly far?: true;
  /** A start over is a new white base, a plan of its own: this plan began from a held item. */
  readonly white?: true;
  /** How often the end is a new base instead, where that is worth saying. */
  readonly newBase?: number;
  /** Beside a start over: where the rest of it ends. */
  readonly or?: { readonly end: End; readonly far?: true };
}

const pct = (p: number): string => `${Math.max(1, Math.round(p * 100))}%`;

/** How the move's own end is said after it: "then go to step 6". */
function thenWords(end: End, far: boolean, white: boolean): string {
  if (end.k === 'keep' || end.k === 'again') return 'then keep going the same way';
  if (end.k === 'done') return far ? 'then more moves until you are done' : 'and you are done';
  const to = end.k === 'restart' ? (white ? 'then start over on a new white base' : 'then start over from step 1') : `then go to step ${end.n}`;
  return far ? `then more moves, ${to}` : to;
}

/** The instruction a result reads as: "go to step 3", "Orb of Annulment, then go to step 6 (12% of the time: a new base)". */
export function afterWords(a: After): string {
  const white = a.white === true;
  if (a.move === undefined) {
    switch (a.end.k) {
      case 'done': return 'you are done';
      case 'again': return 'do this step again';
      case 'restart': return white ? 'start over on a new white base' : 'start over from step 1 with a new base';
      case 'step': return `go to step ${a.end.n}`;
      case 'keep': return 'keep going the same way';
    }
  }
  let to = thenWords(a.end, a.far === true, white);
  if (a.or && a.newBase !== undefined) {
    // The start over is the named move's own result and the finish is moves away: "Fracturing Orb, then start over (50%; otherwise
    // the item is finished)" was said of an item that still had to be annulled and filled (2026-12-30).
    const rest = a.or.end.k === 'done' ? (a.or.far && !a.far ? 'more moves until you are done' : 'the item is finished')
      : thenWords(a.or.end, a.or.far === true, white).replace(/^then /, '');
    to += ` (${pct(a.newBase)}; otherwise ${rest})`;
  } else if (a.newBase !== undefined) to += ` (${pct(a.newBase)} of the time: a new base)`;
  return `${a.move}, ${to}`;
}

/** What a result did to the item: every change, or none ("nothing that helps"). */
export interface Did {
  readonly changes: readonly Change[];
  /** It finishes the plan. */
  readonly done?: true;
}

const some = (did: Did, on: Change['on'], as?: Change['as']): boolean => did.changes.some((c) => c.on === on && (as === undefined || c.as === as));
/** One wanted mod landed below the tier asked for: taking a mod off can put that right. */
export const landsLow = (did: Did): boolean => landedTexts(did, 'low').length === 1;
/** Something landed or came off: a swap of one unwanted mod for another, or a lock, is neither. */
export const landsOrLoses = (did: Did): boolean => some(did, 'lands') || some(did, 'removed');
/** An unwanted mod landed, came off or was swapped, the bone's own coming off left out. */
export const touchesJunk = (did: Did): boolean => did.changes.some((c) => c.on === 'swapped' || ((c.on === 'lands' || (c.on === 'removed' && !c.bone)) && isJunk(c)));
/** The side whose unwanted mod was swapped for another, where that is told. */
export const swappedSide = (did: Did): 'prefix' | 'suffix' | undefined => did.changes.find((c) => c.on === 'swapped' && !c.bone)?.side;
/** The mods a result landed, low rolls included, by their words: the likeliest where it is one of several. */
export const landedTexts = (did: Did, as: 'want' | 'low'): readonly string[] => did.changes.flatMap((c) => (c.on === 'lands' && c.as === as ? c.mods?.slice(0, c.either ? 1 : undefined) ?? [] : []));
export const removedTexts = (did: Did, as: 'want' | 'low'): readonly string[] => did.changes.flatMap((c) => (c.on === 'removed' && c.as === as ? c.mods ?? [] : []));

/** `did` with its levels left unsaid: two rolls that differ in nothing else are one, away from the Omen of Whittling. */
export const unlevelledDid = (did: Did): Did => (did.changes.some((c) => c.level)
  ? { ...did, changes: did.changes.map(({ level: _l, ...c }) => c) } : did);

/**
 * `did` with what it calls a low roll of a mod said as what it is where every tier of that mod would do (`anyTier`): another mod of its
 * family. The item draws "a different mod that blocks X", and the recipe and the map said "the low roll of X removed" of it (2026-12-31).
 */
export const withOthers = (did: Did, anyTier: ((text: string) => boolean) | undefined): Did => (anyTier && did.changes.some((c) => c.as === 'low')
  ? { ...did, changes: did.changes.map((c): Change => (c.as === 'low' && c.mods?.length === 1 && anyTier(c.mods[0]!) ? { ...c, other: true } : c)) } : did);

/** The changes a finish's own item shows: the wanted mods it gained and lost. */
export const didOfMods = (gained: readonly string[], lost: readonly string[]): Did => ({
  done: true,
  changes: [...(gained.length ? [{ on: 'lands', as: 'want', mods: gained } as const] : []), ...lost.map((m) => ({ on: 'removed', as: 'want', mods: [m] } as const))],
});

/**
 * A finish's words where its item gained and lost no wanted mod: whatever wanted mods `did` names are left out. The plan draws every
 * finish as one item, so where one of several mods will do, a Regal Orb that only added a suffix read "Armour lands, Evasion
 * removed" at 94% (2026-12-30).
 */
export const didNoWanted = (did: Did): Did => ({ ...did, done: true, changes: did.changes.filter((c) => c.as !== 'want') });

/**
 * One change in the short words a card uses: "+(31–35)% to Cold Resistance lands, but below your tier", "unwanted suffix removed".
 * `name`: a mod by its text, with the numbers asked for. `levels`: how low junk sits is said, which only a Whittling move needs.
 */
export function changeSaid(full: Change, name: (text: string) => string, levels: boolean): string {
  const { level, ...bare } = full;
  const c: Change = { ...bare, ...(levels && level ? { level } : {}), ...(full.mods ? { mods: full.either ? [...new Set(full.mods.map(name))] : full.mods.map(name) } : {}) };
  const mods = inRow(c.mods ?? [], ' and ');
  const words = changeWords(c, 'modifier level');
  if (!isOne(c) || c.on === 'swapped' || c.on === 'locked') return words;
  if (c.other) return c.on === 'lands' ? words : phrase('a different mod that blocks {mod} removed', { mod: mods });
  if (c.on === 'lands') return c.as === 'low' ? phrase('{mod} lands, but below your tier', { mod: mods }) : isJunk(c) ? landsJunk(c, mods) : words;
  if (isJunk(c)) { const off = `${c.bone ? 'the desecrated' : 'unwanted'} ${c.side} removed`; return mods ? phrase(`${off} ({mod})`, { mod: mods }) : off; }
  if (c.as === 'want') return phrase('{mod} removed', { mod: mods });
  return c.as === 'low' ? phrase('the low roll of {mod} removed', { mod: mods }) : c.as === 'crafted' ? phrase('{mod} removed', { mod: c.said! }) : words.replace(/ is removed$/, ' removed');
}
const landsJunk = ({ side, level }: Change, mods: string): string => {
  const junk = mods ? phrase(`unwanted ${side} lands ({mod})`, { mod: mods }) : `unwanted ${side} lands`;
  return level ? phrase(level.under ? '{junk} under modifier level {n}' : '{junk} at modifier level {n} or above', { junk, n: `${level.at}` }) : junk;
};
/** A change of one mod: more than one is said in the plural. */
export const isOne = (c: Change): boolean => (c.mods?.length ?? 1) === 1 && (c.n ?? 1) === 1;
/** A change of a mod nobody asked for, in the way of a wanted one or not. */
export const isJunk = (c: Change): boolean => c.as === 'junk' || c.as === 'inWay';

/** A whole roll in those words. */
export const rollWords = (did: Did, name: (text: string) => string, levels: boolean): string =>
  (did.changes.length === 0 ? (did.done ? 'this part’s goal is reached' : 'nothing you need') : inRow(did.changes.map((c) => changeSaid(c, name, levels)), ', '));

/** Where a card's result leads, as the card and its links have it. */
export type Go =
  | { readonly k: 'finished' }
  /** A new white base with a plan of its own (a held item set aside). */
  | { readonly k: 'newWhite' }
  /** The plan's first card, in an earlier part of the craft. */
  | { readonly k: 'planStart' }
  /** What this part starts from is made or bought again. */
  | { readonly k: 'redo' }
  | { readonly k: 'newBase' }
  /** This card once more. */
  | { readonly k: 'again' }
  /** Another card of this level. */
  | { readonly k: 'card'; readonly row: number }
  | { readonly k: 'level'; readonly n: number; readonly back: boolean };

/** Does the result set the item aside? */
export const startsAnew = (go: Go): boolean => go.k === 'newWhite' || go.k === 'planStart' || go.k === 'redo' || go.k === 'newBase';
export const goKey = (go: Go): string => (go.k === 'card' ? `card ${go.row}` : go.k === 'level' ? `${go.back ? 'back to ' : ''}level ${go.n}` : go.k);
