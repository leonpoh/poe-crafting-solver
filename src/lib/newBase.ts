// What a new white base costs a craft: the base, and the runes its item is crafted with. A rune is lost with the item it
// sits in, so each new base needs its own (the maintainer's call, 2026-12-30): until then a plan bought each rune once,
// however many bases it threw away, and boots with Uhtred's Sidereus read 39 div over about 900 bases.
//
// The rune's price is never part of a request's `baseCost`: that keys every answer, and a rune's price moves daily. It is
// added here, from the sheet the step is solved at, so a saved plan's own request is priced the same way.
import { runePriceKey } from '../../packages/engine/src/runes.ts';
import type { SolveRequest } from './solve.ts';

/** A white base whose price nobody gave (solve.ts says why it is no harmless default). */
export const WHITE_BASE_COST = 0;

type Sheet = Readonly<Record<string, number | undefined>>;

/** One of each of `runes` at these prices; one with no price adds nothing, as the craft's total does. */
export function runesPrice(runes: readonly string[] | undefined, sheet: Sheet): number {
  return [...new Set(runes ?? [])].reduce((a, id) => a + (sheet[runePriceKey(id)] ?? 0), 0);
}

/**
 * The quality a request says each new base gets before its mods, at these prices. Only a plan solved from 2026-12-30 to 2027-01-02 says any:
 * the finished item alone is raised since (qualityPlan.ts). Its answer holds it, so its saved request is priced with it.
 */
export function perBasePrice(req: Pick<SolveRequest, 'perBase'> | undefined, sheet: Sheet): number {
  const p = req?.perBase;
  return p && typeof p.n === 'number' && p.n > 0 ? p.n * (sheet[p.key] ?? 0) : 0;
}

/**
 * What starting a step over costs, and what a saved request says its quality takes. A white base (from one, or a held item set aside for one: `orFresh`) needs the step's
 * runes; an item that can be had again (`rebuyable`) says its own whole price, runes included (restartStep.ts `redoCost`).
 */
export function startOverCost(req: SolveRequest, sheet: Sheet): number {
  if (req.kind !== 'lab') return 0;
  return (req.baseCost ?? WHITE_BASE_COST) + (req.rebuyable ? 0 : runesPrice(req.runes, sheet)) + perBasePrice(req, sheet);
}
