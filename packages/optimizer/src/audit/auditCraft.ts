// One craft audited end to end against the game emulator (gameEmulator.ts):
//
//  1. COST — the solved plan is played out on real items with the emulator's dice. On an exact solve the
//     mean of those crafts estimates what the plan really costs; it should sit on the solver's V within
//     the dice (and, where the lattice reads something cautiously, ABOVE never below — see `sign`).
//  2. ODDS — every move the plan plays is recorded as (state, next state). For each state visited often
//     enough, the emulator's spread of next states is compared with the odds the solver priced that move
//     at (`RouteTable.outProb`). An outcome the emulator reaches that the solver gave no chance at all is
//     the clearest sign of a modelling bug.
//  3. LEGALITY — a move the game refuses stops the play-out with the emulator's reason.

import type { ItemState, PatchData } from '../../../engine/src/types.ts';
import type { Prices } from '../cost.ts';
import { markovFromItem, type MarkovOptions, type MarkovResult } from '../markovFromItem.ts';
import type { TierTarget } from '../optimize.ts';
import type { McAction } from '../markovActions.ts';
import { foldedOutcomes } from '../markovRoute.ts';
import type { StateKey } from '../markovState.ts';
import { GameEmulator, PROJECT_RULES, type GameRules } from './gameEmulator.ts';

export interface OddsDeviation {
  readonly state: string;
  readonly action: string;
  readonly samples: number;
  /** Total variation distance between the emulator's spread and the solver's odds (0–1). */
  readonly tv: number;
  /** The largest per-outcome z-score. */
  readonly maxZ: number;
  /** Outcomes the emulator reached that the solver gives no chance at, with how often. */
  readonly impossible: readonly { readonly to: string; readonly share: number }[];
  /** The worst outcome: its solver odds against the emulator's share. */
  readonly worst: { readonly to: string; readonly solver: number; readonly emulator: number };
  /** Every outcome, the solver's odds beside the emulator's share. */
  readonly outcomes: readonly { readonly to: string; readonly solver: number; readonly emulator: number }[];
}

export interface CraftAudit {
  readonly result: MarkovResult;
  readonly V: number;
  readonly bound: MarkovResult['bound'];
  readonly runs: number;
  readonly mean: number;
  readonly stdErr: number;
  /** (mean − V) / stdErr. */
  readonly z: number;
  /** Why the play-out stopped, when it did: an illegal move, or a move with no plan. */
  readonly refused?: string;
  /** Per (state, move) odds checks, worst first, for states with at least `minSamples` plays. */
  readonly odds: readonly OddsDeviation[];
  /** How many (state, move) pairs were checked, and how many plays they cover. */
  readonly checked: { readonly pairs: number; readonly plays: number };
  /** Every distinct move the plan played in the play-out (JSON), with its count. */
  readonly moves: ReadonlyMap<string, number>;
}

export interface AuditOptions {
  readonly runs?: number;
  readonly seed?: number;
  readonly minSamples?: number;
  readonly rules?: GameRules;
  readonly solve?: MarkovOptions;
}

const GOAL = '<goal>';

export function auditCraft(
  data: PatchData, prices: Prices, start: ItemState, targets: readonly TierTarget[], opts: AuditOptions = {},
): CraftAudit {
  const emu = new GameEmulator(data, opts.rules ?? PROJECT_RULES);
  // One solve may play out more than once (markovGate.ts solves without the costly moves first): each play-out
  // is a session of its own, and the one the published result carries is picked afterwards by its mean.
  interface Session { readonly counts: Map<string, Map<string, number>>; readonly moves: Map<string, number> }
  const sessions: Session[] = [];
  let at: Session = { counts: new Map(), moves: new Map() };
  const actionAt = new Map<string, string>();
  const onStart = (): void => { at = { counts: new Map(), moves: new Map() }; sessions.push(at); };
  const onMove = (from: StateKey, action: McAction, to: StateKey, goal: boolean): void => {
    const { counts, moves } = at;
    const a = JSON.stringify(action);
    moves.set(a, (moves.get(a) ?? 0) + 1);
    const k = `${from}|${a}`;
    actionAt.set(k, a);
    let m = counts.get(k);
    if (!m) { m = new Map(); counts.set(k, m); }
    const t = goal ? GOAL : to;
    m.set(t, (m.get(t) ?? 0) + 1);
  };
  const result = markovFromItem(data, prices, start, targets, {
    ...opts.solve,
    keepRoutes: true,
    replay: { runs: opts.runs ?? 4000, seed: opts.seed ?? 1, emulator: emu.emulate, onMove, onStart },
  });
  const V = result.expectedCost;
  const rp = result.replay;
  // The published play-out is the one that played the published table's moves. Sessions are told apart by
  // that, not by their move counts: a gated solve's two play-outs can have near-equal counts, and the wrong
  // one compared the other solve's outcomes against this table (a wand's Mark Desecration read 97% off).
  const t0 = result.routes;
  const idx0 = t0 ? new Map<string, number>(t0.keys.map((k, i) => [k, i])) : undefined;
  const followed = (s: Session): number => {
    if (!t0 || !idx0) return 0;
    let on = 0;
    let all = 0;
    for (const [k, seen] of s.counts) {
      const n = [...seen.values()].reduce((a, b) => a + b, 0);
      all += n;
      const i = idx0.get(fromOf(k));
      const a = actionAt.get(k);
      if (i !== undefined && a !== undefined && t0.act[i]! >= 0 && sameMove(JSON.stringify(t0.actions[t0.act[i]!]), a)) on += n;
    }
    return all > 0 ? on / all : 0;
  };
  const final = rp && rp.ok
    ? sessions.reduce<Session | undefined>((best, s) => (best === undefined || followed(s) > followed(best) ? s : best), undefined) ?? at
    : at;
  const { counts, moves } = final;
  const base = { result, V, bound: result.bound, moves };
  if (!rp || !rp.ok) {
    return { ...base, runs: 0, mean: NaN, stdErr: NaN, z: NaN, refused: rp ? rp.reason : `no play-out (bound ${result.bound}, feasible ${result.feasible})`, odds: [], checked: { pairs: 0, plays: 0 } };
  }
  const odds: OddsDeviation[] = [];
  const t = result.routes;
  let pairs = 0;
  let plays = 0;
  if (t) {
    const idx = new Map<string, number>(t.keys.map((k, i) => [k, i]));
    const name = (i: number): string => (t.goal[i] === 1 ? GOAL : t.keys[i]!);
    // A Desecration keeps the best of its offers, and among offers that are worth the same to finish from
    // which one is kept is arbitrary — the solver's order and the play-out's need not agree. So its outcomes
    // are compared by what they are worth, not by name.
    const worthOf = (key: string): string => {
      if (key === GOAL) return GOAL;
      const j = idx.get(key);
      return j === undefined ? `?${key}` : t.goal[j] === 1 ? GOAL : `V=${t.value[j]!.toPrecision(9)}`;
    };
    for (const [k, seenAt] of counts) {
      let seen = seenAt;
      const n = [...seen.values()].reduce((a, b) => a + b, 0);
      if (n < (opts.minSamples ?? 400)) continue;
      const from = fromOf(k);
      const i = idx.get(from);
      if (i === undefined) continue;
      const a = actionAt.get(k)!;
      const solverAct = t.act[i]! >= 0 ? JSON.stringify(t.actions[t.act[i]!]) : undefined;
      // The table's odds are its own move's: compare only where the play-out played that move.
      if (solverAct === undefined || !sameMove(solverAct, a)) continue;
      // …and so is one a Hinekora's Lock falls back to when its preview is turned down.
      const played = JSON.parse(a) as McAction;
      const byWorth = played.currency === 'desecrate' || (played.currency === 'lock' && played.else?.currency === 'desecrate');
      const p = new Map<string, number>();
      const lands = foldedOutcomes(t, i);
      lands.to.forEach((j, e) => {
        const to = byWorth ? worthOf(name(j)) : name(j);
        p.set(to, (p.get(to) ?? 0) + lands.prob[e]!);
      });
      if (byWorth) {
        const regrouped = new Map<string, number>();
        for (const [to, c] of seen) { const w = worthOf(to); regrouped.set(w, (regrouped.get(w) ?? 0) + c); }
        seen = regrouped;
      }
      pairs++;
      plays += n;
      let tv = 0;
      let maxZ = 0;
      let worst = { to: '', solver: 0, emulator: 0 };
      const impossible: { to: string; share: number }[] = [];
      const outcomes: { to: string; solver: number; emulator: number }[] = [];
      for (const to of new Set([...p.keys(), ...seen.keys()])) {
        const ps = p.get(to) ?? 0;
        const pe = (seen.get(to) ?? 0) / n;
        outcomes.push({ to, solver: ps, emulator: pe });
        tv += Math.abs(ps - pe) / 2;
        if (ps <= 1e-12 && pe > 0) impossible.push({ to, share: pe });
        // A floor on the variance keeps a rare outcome from reading as a huge z on one stray hit.
        const sd = Math.sqrt(Math.max(ps * (1 - ps), 1 / n) / n);
        const z = Math.abs(pe - ps) / sd;
        if (z > maxZ) { maxZ = z; worst = { to, solver: ps, emulator: pe }; }
      }
      odds.push({ state: from, action: a, samples: n, tv, maxZ, impossible, worst, outcomes: outcomes.sort((x, y) => y.solver + y.emulator - x.solver - x.emulator) });
    }
  }
  odds.sort((x, y) => y.maxZ - x.maxZ);
  return {
    ...base, runs: rp.runs, mean: rp.meanCost, stdErr: rp.stdErr, z: rp.stdErr > 0 ? (rp.meanCost - V) / rp.stdErr : 0,
    odds, checked: { pairs, plays },
  };
}

/**
 * The state a (state, move) count was kept for. A state key can hold `|` itself (a fractured mod's code,
 * markovState.ts `withFrac`), so it is cut where the move's JSON starts: cut at the first `|`, every state
 * of a craft that can fracture was dropped from the odds check unseen.
 */
export function fromOf(k: string): string {
  return k.slice(0, k.indexOf('|{'));
}

/** The published move can drop an unused Echoes omen (`published`): compare moves without it. */
function sameMove(a: string, b: string): boolean {
  if (a === b) return true;
  const strip = (s: string): string => { const o = JSON.parse(s) as Record<string, unknown>; delete o.echoes; return JSON.stringify(o); };
  return strip(a) === strip(b);
}
