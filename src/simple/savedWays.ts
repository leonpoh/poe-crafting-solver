// A saved plan's steps, grouped into the ways it holds: what a card's cost (tools/recipes/fillCore.mjs) and opening it (sharePlan.ts) read.
interface Asked { readonly kind?: unknown; readonly rebuyable?: unknown; readonly from?: unknown }

/** Whether a step starts from a white base. */
export const fromWhite = (req: unknown): boolean => {
  const r = req as Asked | undefined;
  return r?.kind === 'lab' && !!r.from && typeof (r.from as { baseId?: unknown }).baseId === 'string';
};

/**
 * A saved plan's stages, grouped into its ways the way the page saves them (SimpleApp `copyLink`: each way's
 * steps in order, then the step 2s a cheaper one replaced).
 *  - From a white base (any step starts from one): a way starts at every Lab step from the white base — step 1 of
 *    a split, the craft all at once (one side only), and fracture first's step 0 (the roll). Every other step
 *    belongs to the way before it: a step 2 from an item, a step 2 able to start over (restartStep.ts), and
 *    fracture first's step 1 (a Lab step from the fractured Rare, able to start over at step 0's price).
 *  - From a held item (no step starts from a white base): a way starts at every Lab step that cannot start over
 *    (no `rebuyable`): each split's step 1 and the craft all at once, all from the item.
 */
export function waysOf<S extends { readonly req?: unknown } | undefined>(stages: readonly S[]): { st: S; i: number }[][] {
  const white = stages.some((st) => fromWhite(st?.req));
  const starts = (req: unknown): boolean => (white ? fromWhite(req) : (req as Asked | undefined)?.kind === 'lab' && (req as Asked).rebuyable !== true);
  const ways: { st: S; i: number }[][] = [];
  stages.forEach((st, i) => {
    if (ways.length === 0 || starts(st?.req)) ways.push([]);
    ways.at(-1)!.push({ st, i });
  });
  return ways;
}
