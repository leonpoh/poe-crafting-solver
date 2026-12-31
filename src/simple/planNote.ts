// What the solve server keeps beside an answer so a recipe's cost never reads the answer itself (a big step is tens
// of megabytes): the plan's finished states and what carrying step 1 into step 2 needs,
// and how many bases its quality is counted on. Worked out where the whole
// answer is at hand: since 2026-12-16 that is the browser that solved it (src/simple/serverCache.ts `sendPlan`), as
// the server runs no solver; server/goals.mjs reads the same functions for an answer it checked itself.
import { basesOf, type PlayedStep } from '../lib/qualityPlan.ts';
import { carryNoteOf, type CarryNote, type StepFlux } from './carry.ts';

/** One finished state, cut to what fracture first's step 0 is priced from (tools/recipes/fillCore.mjs `stepZeroCost`). */
export interface GoalNote {
  readonly isGoal: true;
  readonly isStart: boolean;
  readonly visitRate: unknown;
  readonly rarity: unknown;
  readonly junkPrefixes: unknown;
  readonly junkSuffixes: unknown;
  readonly present: unknown;
  readonly blocked: unknown;
  readonly obstacles?: unknown;
}

type NodeLike = Record<string, unknown> & { readonly isGoal?: unknown };

/** A solved answer's finished states. Absent where the drawn plan is not at hand (a packed head holds a long list only by reference): []. */
export function goalsOf(m: { readonly nodes?: unknown } | null | undefined): GoalNote[] {
  const nodes = Array.isArray(m?.nodes) ? (m.nodes as unknown[]) : [];
  return nodes.filter((n): n is NodeLike => n !== null && typeof n === 'object' && (n as NodeLike).isGoal === true).map((n) => ({
    isGoal: true, isStart: !!n.isStart, visitRate: n.visitRate, rarity: n.rarity, junkPrefixes: n.junkPrefixes, junkSuffixes: n.junkSuffixes,
    present: n.present ?? [], blocked: n.blocked ?? [], ...(n.obstacles ? { obstacles: n.obstacles } : {}),
  }));
}

interface ReqLike {
  readonly kind?: unknown;
  readonly rebuyable?: unknown;
  readonly from?: unknown;
}

/**
 * What an answer's note keeps to carry step 1 into step 2 (src/simple/carry.ts `carriedCost`), so a recipe's cost is
 * the total its opened plan shows: a step 1's endings (a Lab step from a white base, or one that can start over,
 * as fracture first's step 1 from its fractured Rare), a step 2's values (a step from an item). Null halves where the table is not at hand.
 */
export function carryNote(req: ReqLike | null | undefined, m: { readonly routes?: unknown; readonly flux?: StepFlux | undefined } | null | undefined): CarryNote {
  const parts = noteParts(req);
  const f = parts.endings ? m?.flux : undefined;
  return { ...carryNoteOf(m?.routes as Parameters<typeof carryNoteOf>[0], parts), ...(f ? { flux: { price: f.price, wanted: f.wanted, members: f.members, ...(f.kept?.length ? { kept: f.kept } : {}) } } : {}) };
}

/** Which halves of the note a step's answer keeps. A step's `endings` can take many seconds to walk (`endingsOnce`). */
export function noteParts(req: ReqLike | null | undefined): { readonly endings: boolean; readonly values: boolean } {
  const from = req?.from !== null && typeof req?.from === 'object' ? (req.from as Record<string, unknown>) : undefined;
  const fromWhite = req?.kind === 'lab' && typeof from?.baseId === 'string';
  // Fracture first's step 1 (from the fractured Rare, able to start over) can have a step 2 after it; a split's step 2
  // that can start over has none, and a big one's walk is not free (a white Quarterstaff's step 1 took 49 s).
  const item = req?.kind === 'lab' && from ? (from.item as { prefixes?: unknown; suffixes?: unknown } | undefined) : undefined;
  const listOf = (v: unknown): readonly unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
  const mods = [...listOf(item?.prefixes), ...listOf(item?.suffixes)];
  const rebuyable = req?.kind === 'lab' && req.rebuyable === true
    && mods.some((x) => x !== null && typeof x === 'object' && (x as { fractured?: unknown }).fractured === true);
  const fromItem = req?.kind === 'item' || (req?.kind === 'lab' && !!from && 'item' in from);
  return { endings: fromWhite || rebuyable, values: fromItem };
}

/** The whole note a browser sends up with a plan it solved (serverCache.ts `sendPlan`; read by server/goals.mjs `noteOf`). */
export const sentNote = (req: ReqLike, m: { readonly nodes?: unknown; readonly routes?: unknown; readonly replay?: unknown; readonly flux?: StepFlux | undefined }) =>
  ({ goals: goalsOf(m), carry: carryNote(req, m), bases: basesOf(m as PlayedStep) });
