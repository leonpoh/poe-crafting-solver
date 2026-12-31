// WHERE EVERY CARD OF A PLAN IS: its level, its number on the page, and which cards stand for which items. Worked out with nothing
// drawn, so the ladder (LevelLadder.tsx) and the tests read the same places.
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { cardRows, twinFinder, type CardRow as Row } from './cardRows.ts';
import type { Result } from './cardResults.ts';
import { nextName, wantedCount } from './cardWords.tsx';
import { junkLevelsOf } from './keyLevels.ts';
import type { ItemLook } from './StateStrip.tsx';
import { modWords, type Level, type WalkStep } from './words.ts';

/** Whether a card says where its junk sits: in a level that whittles or beside a look-alike, if the states it stands for agree on it. */
const saysLevels = ({ states, noted }: Row, whittles: boolean): boolean =>
  (whittles || noted) && states.every((st) => junkLevelsOf(st.node) === junkLevelsOf(states[0]!.node));

/**
 * One level's cards and its number on the page: the wanted mods its item holds as it enters the level, plus one. The cards, their
 * links and the plan map all number a level here, so a card is the same "2.4" wherever it is named.
 */
export function levelCards(L: Level, li: number, all: readonly WalkStep[], look: Pick<ItemLook, 'slotOf'>) {
  const steps = all.filter((st) => L.holds(st.node));
  const entry = (steps.find((x) => x.onRoute) ?? steps[0])?.node;
  const held = (entry && wantedCount(entry.present, look)) ?? L.have;
  return { li, steps, entry, held, no: held + 1, rows: cardRows(steps) };
}

/** The whole ladder: which level and which card ("2-4", card 2.4) each step is on. `named`: a mod as the cards write it. */
export function ladderIndex(levels: readonly Level[], steps: readonly WalkStep[], look: ItemLook, named?: (words: readonly string[]) => string) {
  // Looked up once per result of every card: a map, not a search, now that every state the plan reaches has a card.
  const levelByStep = new Map<number, number>();
  const stepByN = new Map(steps.map((x) => [x.n, x]));
  const levelOfStep = (n: number): number => {
    const kept = levelByStep.get(n);
    if (kept !== undefined) return kept;
    const st = stepByN.get(n);
    const lv = st ? levels.findIndex((L) => L.holds(st.node)) : -1;
    levelByStep.set(n, lv);
    return lv;
  };
  // Every numbered step's card, across all levels, numbered as its own level draws it: a result that leads into
  // another level links to the card holding that exact item. It used to link to the level's first card, so an
  // Annulment that took a wanted mod off a rare "went back to goal 2" and landed on 2.1, a Magic item (2026-12-09).
  const spotOfStep = new Map<number, string>();
  /** The item each card draws. */
  const itemAt = new Map<string, EnginePolicyNode>();
  const stepAt = new Map<string, WalkStep>();
  /** The cards that say where their junk sits against the Whittling line. */
  const notedSpots = new Set<string>();
  /** The move each card makes, by its spot: a link names it beside the card's number. */
  const moveAt = new Map<string, string>();
  const allRows: Row[] = [];
  let lastNo = 1, lastRows = 0;
  for (const [li, L] of levels.entries()) {
    const { steps: here, no, rows } = levelCards(L, li, steps, look);
    const whittles = here.some((st) => /Whittling/.test(st.label));
    rows.forEach((row, ri) => {
      if (saysLevels(row, whittles)) notedSpots.add(`${no}-${ri + 1}`);
      itemAt.set(`${no}-${ri + 1}`, row.states[0]!.node);
      stepAt.set(`${no}-${ri + 1}`, row.states[0]!);
      for (const st of row.states) spotOfStep.set(st.n, `${no}-${ri + 1}`);
      moveAt.set(`${no}-${ri + 1}`, nextName(row.states[0]!, look, named));
    });
    allRows.push(...rows);
    lastNo = no; lastRows = rows.length;
  }
  const twinOf = twinFinder(allRows);
  return { levelOfStep, spotOfStep, itemAt, stepAt, notedSpots, moveAt, twinOf, lastNo, lastRows };
}

/** One level: its cards, and what each stands for. `all`: every step of the plan. */
export function levelIndex(L: Level, li: number, all: readonly WalkStep[], look: ItemLook, notedSpots: ReadonlySet<string>, goal: EnginePolicyNode | undefined) {
  // Count and name from the item as it enters the level, so a mod it already holds is neither counted twice nor asked for again.
  // Cards: each state on the main route gets its own; states off it that take the same move fold together (cardRows.ts).
  const { steps, entry, held, rows } = levelCards(L, li, all, look);
  const byN = new Map(all.map((st) => [st.n, st]));
  // A level's number is the wanted mods held plus one, so the second part of a two-part craft carries on
  // from the first (2.1) instead of starting again at 1.
  const N = (i: number): number => i + 1 + (held - li);

  // Where each junk mod sits against the Whittling line is said only in a level that plays the Omen of
  // Whittling (there it decides the move: 4.3 is Whittled, its look-alike 4.5 annulled) or beside a card that
  // draws the same item with another move, and only on a card that stands for states agreeing on it; a result says it exactly when the card it leads to does.
  const whittles = steps.some((st) => /Whittling/.test(st.label));
  const agree = rows.map((r) => saysLevels(r, whittles));
  const notesOn = (ri: number | undefined): boolean => ri !== undefined && agree[ri] === true;
  /** The same of the card a result leads to, in this level or another. */
  const notesTo = (r: Pick<Result, 'toRow' | 'toSpot'>): boolean => (r.toSpot === undefined ? notesOn(r.toRow) : notedSpots.has(r.toSpot));
  const rowOf = new Map<number, number>();
  rows.forEach((r, i) => { for (const s of r.states) rowOf.set(s.n, i); });

  const sideOf = new Map<string, 'prefix' | 'suffix'>();
  for (const st of all) for (const x of [...st.node.present, ...st.node.blocked]) sideOf.set(modWords(x.text), x.type);
  for (const x of goal?.present ?? []) sideOf.set(modWords(x.text), x.type);
  return { steps, byN, entry, held, N, rows, notesOn, notesTo, rowOf, sideOf };
}
