// The next part of a craft as its cards draw it once a part is finished: from the very item that finished it.
//
// The page draws part 2 from part 1's likeliest ending, and "Go on to part 2" draws it anew from the item clicked (SimpleApp's
// StageView, `fromEnding`). The strip read every copy against the first drawing: an item that ended part 1 another way (a junk
// prefix beside the Life) was on no card of it, so the strip kept calling it part 1's finished item, orb after orb. This finds
// that item's own drawing, for the strip to read and the page to draw.
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import { englishItemText } from '../lib/itemTextLang.ts';
import { withGraph } from '../lib/leanPlan.ts';
import type { PartDone } from '../simple/LevelLadder.tsx';
import { AND } from '../simple/carry.ts';
import { NO_CHOICES, readPastedItem } from '../lib/pasteItem.ts';
import { askedOf, matchItem, readsRunes, type ItemMatch, type MatchStage, type Place } from './matchItem.ts';

/** A stage as the page draws it. */
export type OverlayStage = MatchStage & {
  /** Drawn once per way the part before ends, `plans` those cases: the Desecration used, then not (SimpleApp's `carry.cases`). */
  readonly cased?: boolean;
  /** Fracture first's Part 0: rolling its mod is followed by locking it in (lockIn.ts). */
  readonly lockIn?: boolean;
  /** This part drawn from the item a card of the part before finishes as (SimpleApp's `routesFrom`). */
  readonly fromEnding?: (((key: string, yours?: string, shown?: PartDone['shown']) => Pick<EngineMarkovResult, 'nodes' | 'edges'> | null | undefined | 'done') & {
    /** Whether this part's plan throws that item away for a new base. `exact`: only for a finish with that much junk (carry.ts). */
    readonly over?: (key: string, yours?: string, shown?: PartDone['shown'], exact?: boolean) => boolean;
  }) | undefined;
};

/** The part finished last (`stage`) and how: what the page drew the next part from. */
export type Ended = { readonly stage: number; readonly how: PartDone };

/** Each route's plan, built once: a big one is packed (`withGraph`), and every copy asks. */
const drawnAs = new WeakMap<object, EngineMarkovResult>();

/** The part a click on "Go on to part 2" finished: the one whose cards hold the card it came from, as the page reads it. */
export function finishedBy(stages: readonly OverlayStage[], how: PartDone): Ended | undefined {
  const { from } = how;
  if (from === undefined) return undefined;
  const read = stages.findIndex((_, i) => stages[i + 1]?.fromEnding?.(from, how.yours, how.shown) !== undefined);
  const stage = read >= 0 ? read : stages.findIndex((s) => s.plans.some((m) => m.nodes.some((n) => n.key === from)));
  return stage < 0 ? undefined : { stage, how };
}

/** The stages as the page draws them now. A cased part drawn from an item keeps its place among the cases. */
export function drawnStages(stages: readonly OverlayStage[], ended: Ended | undefined): readonly OverlayStage[] {
  const next = ended && stages[ended.stage + 1];
  if (!next || ended.how.from === undefined) return stages;
  const route = next.fromEnding?.(ended.how.from, ended.how.yours, ended.how.shown);
  if (!route || route === 'done') return stages;
  const at = next.cased && !ended.how.spent ? 1 : 0;
  let drawn = drawnAs.get(route);
  if (!drawn) { drawn = withGraph(next.plans[at] ?? next.plans[0]!, route); drawnAs.set(route, drawn); }
  const own = drawn;
  const plans = next.plans.map((m, i) => (i === at ? own : m));
  return stages.map((s, i) => (i === ended.stage + 1 ? { ...s, plans } : s));
}

/** How many of a part's cards are asked how their item finishes, at most: each may draw a route. */
const ASKED = 40;

/** The mods the next part wants that the item already holds, which the part before counted as junk: at their tier, or below it (`low`). */
function landedAhead(data: PatchData, stages: readonly OverlayStage[], text: string, stage: number, low = false): readonly string[] {
  const now = new Set(stages[stage]!.req.targets.map((t) => t.modId));
  // The resistances a Flux turns into the wanted one too: a Cold Resistance too low for it was still plain junk on part 2's card (2026-12-30).
  const ahead = askedOf(data, stages[stage + 1]!).filter((t) => !t.okay && !now.has(t.modId));
  const rows = readPastedItem(readsRunes(data, stages), text, NO_CHOICES)?.rows ?? [];
  return ahead.filter((t) => rows.some((r) => {
    const tier = r.tierDisplay ?? r.assumed?.tierDisplay;
    return (r.modId === undefined ? r.modIds.includes(t.modId) : r.modId === t.modId) && (low ? tier !== undefined && tier > t.tierDisplay : tier === undefined || tier <= t.tierDisplay);
  })).map((t) => t.modId);
}

/**
 * An item that finished part `at.stage` and is on no card of the next part as drawn: the ending to draw that part from, and
 * where the item is on it. `from`: the card the player was on, asked first. `drawn`: the item's card there as drawn, where it
 * has one. It is the item's own unless it calls a low roll of a mod that part wants plain junk: undefined, then, to keep it.
 */
export function endedAs(data: PatchData, stages: readonly OverlayStage[], text: string, at: Place, rest: { jp: number; js: number }, from?: Place, drawn?: Place): { readonly ended: Ended; readonly next: Extract<ItemMatch, { kind: 'match' }> } | undefined {
  const next = stages[at.stage + 1];
  if (!next?.fromEnding || (drawn && !callsLowJunk(data, stages, text, at.stage, drawn))) return undefined;
  const tried = new Set<unknown>();
  for (const how of waysEnded(data, stages, text, at, rest, from)) {
    const route = next.fromEnding(how.from!, how.yours, how.shown);
    if (!route || route === 'done' || tried.has(route)) continue;
    tried.add(route);
    const ended: Ended = { stage: at.stage, how };
    const r = matchItem(data, drawnStages(stages, ended), text, at);
    if (r.kind === 'match' && r.stage === at.stage + 1 && !(drawn && !lowOn(drawnStages(stages, ended), r))) return { ended, next: r };
  }
  return undefined;
}

/** Whether the card a match opens names a low roll. */
const lowOn = (stages: readonly OverlayStage[], at: Place): boolean => (stages[at.stage]?.plans[at.plan ?? 0]?.nodes.find((n) => n.key === at.key)?.blocked.length ?? 0) > 0;
/** Whether the item holds a low roll of a mod the next part wants, and its card there names none. */
const callsLowJunk = (data: PatchData, stages: readonly OverlayStage[], text: string, stage: number, drawn: Place): boolean =>
  landedAhead(data, stages, text, stage, true).length > 0 && !lowOn(stages, drawn);

/** Whether the next part's plan throws away an item that finished part `at.stage`: it has no card for it, but a move to say. */
export function thrownOut(data: PatchData, stages: readonly OverlayStage[], text: string, at: Place, rest: { jp: number; js: number }, from?: Place): boolean {
  const over = stages[at.stage + 1]?.fromEnding?.over;
  return over !== undefined && waysEnded(data, stages, text, at, rest, from).some((how) => over(how.from!, how.yours, how.shown, true));
}

/** The endings of part `at.stage` an item that finished it may be of, the card the player was on first. */
function waysEnded(data: PatchData, stages: readonly OverlayStage[], text: string, at: Place, rest: { jp: number; js: number }, from?: Place): readonly PartDone[] {
  const plan = stages[at.stage]?.plans[at.plan ?? 0];
  if (!plan) return [];
  const goals = new Set(plan.nodes.filter((n) => n.isGoal).map((n) => n.key));
  const ends = new Set(plan.edges.filter((e) => goals.has(e.to)).map((e) => e.from));
  const keys = [...(from?.stage === at.stage && ends.delete(from.key) ? [from.key] : []), ...ends].slice(0, ASKED);
  const spent = /^\{[^}]*Desecrated|\(desecrated\)/m.test(englishItemText(text));
  // A mod of the next part's that landed early is wanted there, not junk. Read as junk, the item was on no card of any drawing:
  // the strip said "Done" over whatever card the next part was left on (2026-12-29).
  const early = landedAhead(data, stages, text, at.stage);
  // A low roll of one is that part's own card too: it blocks the mod asked for (2026-12-30).
  const low = landedAhead(data, stages, text, at.stage, true);
  const shown = low.length > 0 ? { ...rest, low } : rest;
  return (early.length > 0 ? [early.join(AND), undefined] : [undefined])
    .flatMap((yours) => keys.map((key): PartDone => ({ spent, from: key, shown, ...(yours === undefined ? {} : { yours }) })));
}
