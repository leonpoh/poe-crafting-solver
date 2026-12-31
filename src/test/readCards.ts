// Every card of a solved plan, read as the page reads it (cardResults.ts) with no page drawn: the item, each result's item and where
// its link leads. For the tests that check all of a plan's cards, not the few a click reaches.
import type { Engine } from '../lib/engine.ts';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import type { CardHead } from '../simple/cardHead.ts';
import type { CardReader, LevelFacts } from '../simple/cardResults.ts';
import { planView, spotIn } from '../simple/planView.ts';
import { finishReader, realIn } from '../simple/realFinish.ts';
import type { Caps, ItemLook } from '../simple/StateStrip.tsx';
import { LADDER_CARDS, levelsOf, walkOf, type WalkStep } from '../simple/words.ts';

export interface ReadCard { readonly spot: string; readonly step: WalkStep; readonly card: CardReader; readonly head: CardHead }

/** The plan's cards by their place on the page ("2-4", card 2.4). `part`: what a part of a longer craft reads them with. `cap`: how many
 *  cards the plan stops at: past it a result's item has no card, and says the move it needs first. */
export function readCards(engine: Engine, m: EngineMarkovResult, caps: Caps, look: ItemLook = { base: 'Item', wanted: (t) => [t] },
  part: Partial<Pick<LevelFacts, 'more' | 'redo' | 'redoFromFirst' | 'lockIn' | 'unwanted'>> = {}, cap = LADDER_CARDS): Map<string, ReadCard> {
  const finishOf = finishReader(engine, m), real = realIn(finishOf);
  const steps = walkOf(m, () => '', cap, real).steps(), levels = levelsOf(m, undefined, undefined, real), goal = m.nodes.find((n) => n.isGoal);
  const view = planView({ levels, steps, goal, finishOf, look, caps, ...part });
  const out = new Map<string, ReadCard>();
  levels.forEach((_, li) => {
    const L = view.level(li);
    L.rows.forEach((row, ri) => { const spot = spotIn(L, li, ri); out.set(spot, { spot, step: row.states[0]!, card: L.card(ri), head: L.head(ri) }); });
  });
  return out;
}
