// ONE PLAN, WORKED OUT ONCE FOR EVERY PLACE THAT SHOWS IT. The step cards, the recipe, the overlay's strip, the map and the tests all ask
// this for a card: which one it is, the item on it, what its move can do and where each result leads. Each used to work some of that out
// itself, and five scans in a row found two of them saying different things about one card (2026-12-31).
import { headOf, type CardHead } from './cardHead.ts';
import { cardReader, eitherNames, linesReader, type CardReader, type LevelFacts } from './cardResults.ts';
import type { CardRow } from './cardRows.ts';
import { wantedCount } from './cardWords.tsx';
import { keepsLowRolls } from './keyLevels.ts';
import { ladderIndex, levelIndex } from './ladderIndex.ts';
import { NONE } from './ownKept.ts';
import type { Level, WalkStep } from './words.ts';

/** What the plan is read with: its own items, how this page names and draws them, and what comes after it. */
export interface ViewOf extends Pick<LevelFacts, 'goal' | 'finishOf' | 'look' | 'caps'>, Partial<Pick<LevelFacts, 'more' | 'nextPart' | 'lockIn' | 'redo' | 'redoFromFirst' | 'unwanted'>> {
  readonly levels: readonly Level[]; readonly steps: readonly WalkStep[];
}
/** What the player's own item adds to a card: the mods still as they were pasted, and those an essence of an earlier part made. */
export type OwnItem = Pick<LevelFacts, 'rules' | 'madeOn' | 'ownOn'>;
const NO_OWN: OwnItem = { rules: { fixed: () => false, alike: () => false, made: () => undefined }, madeOn: () => [], ownOn: () => NONE };

/** One level: its cards and what they are read with. */
export interface LevelView extends ReturnType<typeof levelIndex> {
  readonly facts: LevelFacts;
  /** Card `ri` of the level, with every result of its move. */
  readonly card: (ri: number) => CardReader;
  /** The heading over card `ri`, or over the whole level. */
  readonly head: (ri?: number) => CardHead;
}

export type PlanView = ReturnType<typeof planView>;

/** Whether a plan ever keeps a low roll is asked of every item it reaches: once a plan, not once a draw. */
const lowKept = new WeakMap<readonly WalkStep[], boolean>();
const keepsLow = (steps: readonly WalkStep[]): boolean => {
  const known = lowKept.get(steps) ?? keepsLowRolls(steps.map((x) => x.node));
  lowKept.set(steps, known);
  return known;
};

export function planView({ levels, steps, goal, finishOf, look, caps, more = false, nextPart = 2, lockIn = false, redo, redoFromFirst = false, unwanted = { prefix: false, suffix: false } }: ViewOf) {
  /** A mod as it reads with the numbers asked for: "(75–89)% increased Spell Damage", and every mod the solver can't tell it from. */
  const named = (words: readonly string[]): string => [...new Set(words.flatMap((w) => finishOf?.twins?.get(w) ?? [w]).map((w) => look.wanted(w).join(', ')))].join(' or ');
  const index = ladderIndex(levels, steps, look, named);
  const linesOf = linesReader(look, named, nextPart, finishOf, goal, keepsLow(steps));
  const either = eitherNames(finishOf, look, named);
  /** The wanted mods the finished item holds, an "any 1 of" group once. */
  const total = goal ? wantedCount(goal.present, look) : (levels.at(-1)?.have ?? 0) + 1;
  const { levelOfStep, spotOfStep, notedSpots, twinOf } = index;
  const level = (li: number, own: OwnItem = NO_OWN): LevelView => {
    const L = levels[li]!, at = levelIndex(L, li, steps, look, notedSpots, goal);
    const facts: LevelFacts = {
      goal, finishOf, look, caps, named, until: L.until, more, nextPart, lockIn, redo, redoFromFirst, unwanted, ...own,
      li, N: at.N, levelOfStep, spotOfStep, rowOf: at.rowOf, byN: at.byN, sideOf: at.sideOf, twinOf, notesTo: at.notesTo, plainLines: linesOf, either,
    };
    const row = (ri: number): CardRow => at.rows[ri]!;
    return { ...at, facts, card: (ri) => cardReader(facts, row(ri).states[0]!, ri), head: (ri) => headOf(facts, total, at.entry, at.held, ri === undefined ? undefined : row(ri)) };
  };
  return { ...index, levels, steps, named, linesOf, either, total, level };
}

/** The card's place on the page ("2-4", card 2.4) a level's row has. */
export const spotIn = (v: Pick<LevelView, 'N'>, li: number, ri: number): string => `${v.N(li)}-${ri + 1}`;
