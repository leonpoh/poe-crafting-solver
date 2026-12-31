// Every card of a solved plan, read as the page reads it (cardResults.ts) with no page drawn: the item, each result's item and where
// its link leads. For the tests that check all of a plan's cards, not the few a click reaches.
import type { Engine } from '../lib/engine.ts';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import { cardReader, eitherNames, linesReader, type CardReader, type LevelFacts } from '../simple/cardResults.ts';
import { keepsLowRolls } from '../simple/keyLevels.ts';
import { ladderIndex, levelIndex } from '../simple/ladderIndex.ts';
import { NONE } from '../simple/ownKept.ts';
import { finishReader } from '../simple/realFinish.ts';
import type { Caps, ItemLook } from '../simple/StateStrip.tsx';
import { LADDER_CARDS, levelsOf, walkOf, type WalkStep } from '../simple/words.ts';

export interface ReadCard { readonly spot: string; readonly step: WalkStep; readonly card: CardReader }

/** The plan's cards by their place on the page ("2-4", card 2.4). `part`: what a part of a longer craft reads them with. `cap`: how many
 *  cards the plan stops at: past it a result's item has no card, and says the move it needs first. */
export function readCards(engine: Engine, m: EngineMarkovResult, caps: Caps, look: ItemLook = { base: 'Item', wanted: (t) => [t] },
  part: Partial<Pick<LevelFacts, 'more' | 'redo' | 'redoFromFirst' | 'lockIn' | 'unwanted'>> = {}, cap = LADDER_CARDS): Map<string, ReadCard> {
  const steps = walkOf(m, () => '', cap).steps(), levels = levelsOf(m), goal = m.nodes.find((n) => n.isGoal);
  const finishOf = finishReader(engine, m);
  const { levelOfStep, spotOfStep, notedSpots, twinOf } = ladderIndex(levels, steps, look);
  const named = (ws: readonly string[]): string => [...new Set(ws.flatMap((w) => finishOf?.twins?.get(w) ?? [w]).flatMap((w) => look.wanted(w)))].join(' or ');
  const plainLines = linesReader(look, named, 2, finishOf, goal, keepsLowRolls(steps.map((s) => s.node)));
  const out = new Map<string, ReadCard>();
  levels.forEach((L, li) => {
    const { byN, N, rows, notesTo, rowOf, sideOf } = levelIndex(L, li, steps, look, notedSpots, goal);
    const facts: LevelFacts = {
      goal, finishOf, look, caps, named, until: L.until, more: false, nextPart: 2, lockIn: false, redo: undefined, redoFromFirst: false,
      rules: { fixed: () => false, alike: () => false, made: () => undefined }, unwanted: { prefix: false, suffix: false }, madeOn: () => [], ownOn: () => NONE,
      ...part, li, N, levelOfStep, spotOfStep, rowOf, byN, sideOf, twinOf, notesTo, plainLines,
      either: eitherNames(finishOf, look, named),
    };
    rows.forEach((row, ri) => { const spot = `${N(li)}-${ri + 1}`; out.set(spot, { spot, step: row.states[0]!, card: cardReader(facts, row.states[0]!, ri) }); });
  });
  return out;
}
