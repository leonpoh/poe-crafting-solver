// A shared craft's plan, kept for good on the server (server/shares.mjs). Copying a link to a craft that has
// been worked out sends the plan on screen — every step's request and answer, and the prices it was worked
// out on — and the link carries its id beside the craft (`?c=…&p=…`). Opening the link fetches that plan and
// shows it exactly, at the prices of the day it was shared, without solving anything. When the plan can't be
// saved or fetched, the link still carries the craft (share.ts), and the page works it out again.
import type { Rates } from '../lib/currency.ts';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import { ABYSS_ESSENCE, ON_THE_MARK } from '../lib/stateWords.ts';
import { openSaved, savedAs, withGraph } from '../lib/leanPlan.ts';
import { PackedList, planPieces, planReader } from '../lib/planStream.ts';
import type { StepZero } from './fractureFirst.ts';
import { readZero } from './savedFracture.ts';
import { waysOf } from './savedWays.ts';

/** `zero`: on a fracture-first plan's step 0, the step as the page priced it (savedFracture.ts). */
export interface SharedStage { readonly req: SolveRequest; readonly result: SolveResult; readonly zero?: StepZero }
export interface SharedPlan {
  readonly v: 1;
  /** The craft, as the link spells it (share.ts). */
  readonly craft: string;
  /** The price sheet's date, and the conversions the plan was shown with. */
  readonly asOf?: string;
  readonly rates: Rates;
  readonly stages: readonly SharedStage[];
  /** The game data's patch it was worked out on (absent on plans saved before 2026-12-01, all of patch 0.5.0). */
  readonly patch?: string;
}

/** The patch of a plan saved before plans carried one. */
export const PLAN_PATCH_BEFORE = '0.5.0';

/**
 * The most steps a plan the page shows can hold (SimpleApp's `copyLink` sends every order's steps, and each step
 * 2 a cheaper one replaced, `superseded`). From a white base: prefixes first (2 steps), suffixes first (2) and
 * fracture first (3: step 0, 1 and 2), and each of the three orders' step 2 superseded by one that can start over
 * (restartStep.ts): 10. From a held item: the two splits and the craft all at once, 5, with no second round.
 */
export const LARGEST_PAGE_PLAN = 10;
/**
 * The most steps a saved plan may hold, here and on the server (server/shares.mjs `MAX_STAGES`, which must match).
 * It was 8 on both until 2026-11-21, below what the page sends: a 3-mod craft with fracture first and its step 2s
 * superseded was refused, and the link carried only the craft. Room above the largest plan for an order added later.
 */
export const MAX_SHARED_STAGES = 16;

/** The URL parameter a saved plan's id travels in. */
export const PLAN_PARAM = 'p';
/**
 * Set on a saved plan's link the recipe library opens: each step is asked of this browser and the server first,
 * and the plan is shown at today's prices when every step is answered so, else exactly as saved (SimpleApp `run`).
 */
export const TODAY_PARAM = 'today';
/** Where a link was opened from, when the site opened it (`library`, or `mine`: My crafts): what the page says it opened. */
export const OPEN_FROM_PARAM = 'from';
const ID = /^[A-Za-z0-9_-]{22}$/;

/**
 * How long a save may take, from sending the plan to reading its id, before it is given up on: the server's own
 * clock on a request (Node's `requestTimeout`, 300 s by default, which server/solveServer.mjs keeps), so a save
 * the server could still have taken is never dropped, plus a little for the short answer to come back.
 */
export const SAVE_GIVE_UP_MS = 330_000;

/** Whether this browser can gzip: every current one can (CompressionStream). */
const ZIP = typeof CompressionStream === 'function';

/**
 * The plan's text, gzipped where the browser can. A plan is tens of megabytes of JSON on a big craft: a 3-mod
 * belt's was about 121 MB (2026-11-25), past what the server takes sent plain (32 MB, server/solveServer.mjs),
 * so its link fell back to the craft alone. It zips to about a fifteenth. Written and zipped a piece at a time
 * (planStream.ts): as one string a Best items plan was ~310 MB beside the plan itself (2026-12-30).
 */
async function zipped(plan: SharedPlan): Promise<BodyInit> {
  const pieces = planPieces({ ...plan, stages: plan.stages.map((s) => ({ ...s, result: { ...s.result, markov: savedAs(s.result.markov) } })) });
  if (!ZIP) return [...pieces].join('');
  const text = new TextEncoder();
  const zip = new CompressionStream('gzip');
  const out = new Response(zip.readable).arrayBuffer();
  const into = zip.writable.getWriter();
  try {
    for (const p of pieces) await into.write(text.encode(p));
    await into.close();
  } catch (e) {
    await into.abort(e).catch(() => undefined);
    await out.catch(() => undefined);
    throw e;
  }
  return out;
}

/**
 * Save a plan; its id, or null when the server can't take it (offline, too big, full, or no answer in time).
 *
 * While it runs, the share button reads "Saving…" and can't be pressed (SimpleApp `copyLink`). It had no clock:
 * a server that never answered held the button there for good, and the player got no link at all, not even the
 * craft-only one the page gives when a save fails. Upload progress can't be watched with fetch, so the clock is
 * on the whole save, not on silence (as `loadPlan`'s is), and it runs until the id is read.
 */
export async function savePlan(plan: SharedPlan): Promise<string | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), SAVE_GIVE_UP_MS);
  try {
    const body = await zipped(plan);
    const res = await fetch('/api/share', {
      method: 'POST', headers: { 'content-type': 'application/json', ...(typeof body === 'string' ? {} : { 'content-encoding': 'gzip' }) },
      body, signal: ctl.signal,
    });
    if (!res.ok) return null;
    const { id } = (await res.json()) as { id?: unknown };
    return typeof id === 'string' && ID.test(id) ? id : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** How long a plan's fetch may go without a byte arriving before it is given up on. */
const LOAD_STALL_MS = 15_000;

/**
 * A saved plan, or null when there is none, it can't be reached, or it isn't a plan.
 *
 * The clock runs until the last byte, not the headers: it used to be cleared once the headers were in, so a
 * server that stalled mid-plan held the opened link for good, the page showing neither the plan nor the craft
 * worked out afresh. It is a clock on SILENCE, re-armed by every piece of the body, because a plan is megabytes
 * on a big craft and may take longer than that in all on a slow line while never going quiet.
 */
export async function loadPlan(id: string): Promise<SharedPlan | null> {
  if (!ID.test(id)) return null;
  const ctl = new AbortController();
  let t: ReturnType<typeof setTimeout> | undefined;
  const arm = (): void => { clearTimeout(t); t = setTimeout(() => ctl.abort(), LOAD_STALL_MS); };
  try {
    arm();
    const res = await fetch(`/api/share/${id}`, { signal: ctl.signal });
    if (!res.ok) return null;
    return readPlan(await bodyPlan(res, arm));
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** A saved plan read from a response as its bytes arrive (planStream.ts), calling `progress` at each piece of it. */
async function bodyPlan(res: Response, progress: () => void): Promise<unknown> {
  const plan = planReader({ nodes: 'packed', edges: 'packed' });
  if (!res.body) { plan.push(new Uint8Array(await res.arrayBuffer())); return plan.end(); }
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return plan.end();
    progress();
    plan.push(value);
  }
}

/** A Desecration on the Mark of the Abyssal Lord with a Necromancy omen (`actionLabel`, engineMap.ts). */
const SIDED_ON_MARK = new RegExp(`^Desecrate \\((?=[^)]*\\b(?:Sinistral|Dextral)\\b)[^)]*\\b${ON_THE_MARK}\\)`);

/** A Perfect Essence or an Essence of the Abyss, as the solver labels them. */
const MADE_ON_RARE = new RegExp(`^(?:Perfect Essence|${ABYSS_ESSENCE})`);

/**
 * Whether a step's drawn plan holds a move the game refuses: a Necromancy omen on an item with the Mark of the
 * Abyssal Lord, which the solver played until 2026-12-23 (markovAbyss.ts), or an Essence of the Abyss on an item holding a
 * desecrated modifier or a Perfect Essence on one holding a crafted modifier, both played for some hours of 2026-12-31. Such a step is never shown (`withoutRefused`);
 * where it can be the plan's own, the link still carries the craft, which is worked out again (the maintainer's call, 2026-12-23).
 */
function playsRefusedMove(nodes: readonly unknown[], twoCrafted: boolean): boolean {
  return nodes.some((x) => {
    const n = (x ?? {}) as { action?: unknown; lockElse?: unknown; nextBest?: { action?: unknown } | null; desecratedJunk?: unknown; desecratedTarget?: unknown; present?: unknown; obstacles?: unknown };
    const carved = n.desecratedJunk !== undefined || n.desecratedTarget !== undefined;
    // Astrid's Creativity lets an item hold two, so one of them is no bar there.
    const made = !twoCrafted && [n.present, n.obstacles].some((l) => Array.isArray(l) && l.some((m) => (m as { essence?: unknown } | null)?.essence === true));
    return [n.action, n.lockElse, n.nextBest?.action].some((l) => typeof l === 'string' && (SIDED_ON_MARK.test(l) || (carved && l.includes(ABYSS_ESSENCE)) || (made && MADE_ON_RARE.test(l))));
  });
}

/** Why a way of a saved plan was left out (`withoutRefused`): "Which plan is cheaper" leaves it out too, since it can be made, at a cost not known. */
export const LEFT_OUT = 'Its saved steps play a move the game refuses.';

/** How much dearer than the way shown a refused one has to be: the steps' own costs, not carried from one to the next, are within this. */
const CLEARLY_DEARER = 1.25;

/**
 * A plan's steps with every way that plays a refused move (`refused`) marked as one that can't be made, or null where such a way
 * may be the one the plan shows. The library's Energy shield helmet with 5 mods says 43 div, all of it moves the game takes; it
 * was thrown away and worked out again, for minutes, because two ways it does not show played the move (2026-12-30). Played
 * rightly those cost more, so the way shown stays the cheapest.
 */
function withoutRefused(stages: readonly SharedStage[], refused: ReadonlySet<SharedStage>): SharedStage[] | null {
  let [shown, bad] = [Infinity, Infinity];
  const unplayed = new Set<SharedStage>();
  for (const way of waysOf(stages).map((w) => w.map((x) => x.st))) {
    // A step 2 and the one able to start over in its place: the cheaper counts, so the way's cost here is at most what it is.
    const cost = new Map<string, number>();
    way.forEach((st, i) => {
      const req = st.req as { kind: string; rebuyable?: boolean; from?: { item?: unknown }; item?: unknown };
      const item = req.kind === 'item' ? req.item : req.rebuyable ? req.from?.item : undefined;
      const at = item === undefined ? String(i) : JSON.stringify(item);
      const m = st.result.markov;
      cost.set(at, Math.min(cost.get(at) ?? Infinity, m.applicable && m.feasible ? m.expectedCost : Infinity));
    });
    const sum = [...cost.values()].reduce((a, x) => a + x, 0);
    if (way.some((st) => refused.has(st))) { bad = Math.min(bad, sum); way.forEach((st) => unplayed.add(st)); } else shown = Math.min(shown, sum);
  }
  if (!(shown * CLEARLY_DEARER < bad)) return null;
  return stages.map((st) => (unplayed.has(st)
    ? { ...st, result: { ...st.result, markov: withGraph(st.result.markov, { nodes: [], edges: [] }, { feasible: false, expectedCost: Infinity, reason: LEFT_OUT }, ['routes', 'drawnTable', 'replay']) } }
    : st));
}

/** A drawn plan's states or arrows: a list, or one left packed (`bodyPlan`). */
const isList = (x: unknown): boolean => Array.isArray(x) || x instanceof PackedList;

/**
 * A plan read back, checked for the shape the page draws from. Anyone can save a plan, so what comes back is
 * read as untrusted: a step whose answer lacks what the page reads is not a plan.
 */
export function readPlan(x: unknown): SharedPlan | null {
  if (!x || typeof x !== 'object') return null;
  const p = x as Record<string, unknown>;
  if (p.v !== 1 || typeof p.craft !== 'string' || !Array.isArray(p.stages) || p.stages.length === 0 || p.stages.length > MAX_SHARED_STAGES) return null;
  const r = (p.rates ?? {}) as Record<string, unknown>;
  const rate = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
  const chaos = rate(r.chaos);
  const divine = rate(r.divine);
  let stages: SharedStage[] = [];
  const refused = new Set<SharedStage>();
  for (const s of p.stages as unknown[]) {
    const st = (s ?? {}) as { req?: unknown; result?: unknown };
    const req = st.req as { kind?: unknown } | undefined;
    const m = (st.result as { markov?: Record<string, unknown> } | undefined)?.markov;
    if (!req || (req.kind !== 'lab' && req.kind !== 'item') || !m) return null;
    if (typeof m.applicable !== 'boolean' || typeof m.feasible !== 'boolean' || typeof m.expectedCost !== 'number'
      || !['exact', 'lower', 'upper'].includes(String(m.bound)) || !isList(m.nodes) || !isList(m.edges)) return null;
    const result = st.result as SolveResult;
    const markov = openSaved(result.markov);
    // Step 0 of fracture first, as it was priced: kept only when it reads as one (savedFracture.ts).
    const zero = readZero((s as { zero?: unknown }).zero);
    stages.push({ req: st.req as SolveRequest, result: markov === result.markov ? result : { ...result, markov }, ...(zero ? { zero } : {}) });
    if (playsRefusedMove(markov.nodes, JSON.stringify(st.req).includes('astrids-creativity'))) refused.add(stages.at(-1)!);
  }
  if (refused.size > 0) {
    const kept = withoutRefused(stages, refused);
    if (!kept) return null;
    stages = kept;
  }
  return {
    v: 1, craft: p.craft,
    ...(typeof p.asOf === 'string' ? { asOf: p.asOf.slice(0, 40) } : {}),
    rates: { ...(chaos ? { chaos } : {}), ...(divine ? { divine } : {}) },
    stages,
    ...(typeof p.patch === 'string' && p.patch.length > 0 && p.patch.length <= 40 ? { patch: p.patch } : {}),
  };
}

/**
 * A request as the plan's steps are matched to the craft's: without what only paces the solve, and without the quality each new
 * base takes, which a plan saved before 2026-12-30 doesn't name.
 */
export function stageKey(req: SolveRequest): string {
  const { effort: _effort, playOut: _playOut, perBase: _perBase, ...craft } = req;
  return JSON.stringify(craft);
}

/**
 * `req` with the quality each new base takes as the saved step it opens on counted it: its answer holds what its own request
 * said, and nothing where it said nothing (a plan saved before 2026-12-30).
 */
export function asSaved(req: SolveRequest, stages: readonly SharedStage[]): SolveRequest {
  const key = stageKey(req);
  const was = stages.find((st) => stageKey(st.req) === key)?.req.perBase;
  const { perBase: _perBase, ...rest } = req;
  return { ...rest, ...(was ? { perBase: was } : {}) };
}
