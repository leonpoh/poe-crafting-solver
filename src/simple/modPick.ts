// How the mod search offers mods and the tier a newly added mod asks for.
//
// A first-time player (2026-12-05 walkthrough) searched "fire resistance", clicked the top result and got the
// desecrated "Fire and Chaos Resistances": ordinary rolled mods come first now, special ones (desecrated, essence,
// alloy) after, each still tagged. And every added mod asked for tier 1, the dearest and slowest craft there is,
// with nothing on screen saying so: a new mod now asks for a middle tier, and its tier box shows which.

/** The tier a newly added mod asks for: tier 4 or better, or the best tier short of "any" on a mod with fewer. */
export const START_TIER = 4;
export function startTier(tierCount: number): number {
  return Math.max(1, Math.min(START_TIER, tierCount - 1));
}

/** Ordinary rolled mods first, in their own order; the special versions after them, in theirs. */
export function plainFirst<M extends { readonly source: string }>(mods: readonly M[]): M[] {
  return [...mods.filter((m) => m.source === 'normal'), ...mods.filter((m) => m.source !== 'normal')];
}
