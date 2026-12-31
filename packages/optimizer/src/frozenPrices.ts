// Node-only, test-facing: the frozen price sheet. Beside loadPrices.ts because it is the same kind of
// thing — a loader the bundle never sees.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPrices } from './loadPrices.ts';
import type { Prices } from './cost.ts';

/**

 * The shipped sheet as it stood on 2026-08-22, snapshotted 2026-09-01 and never refreshed.
 *
 * **Use this in any test that asserts an EXACT number derived from prices.** Those tests pin the
 * model's arithmetic — that lattice reduction is cost-invariant to fifteen figures, that the unit
 * ladder picks the unit a player can read, that the budget bracket is tighter than the prices are
 * known — and not one of them is a claim about the market. Reading the live sheet made them fail
 * whenever poe.ninja moved, which since the refresh was automated is potentially every day: the
 * 2026-09-01 refresh moved 18 currency prices and broke 8 assertions across 3 files, none of which
 * described a defect.
 *
 * It is deliberately the sheet those expected numbers were DERIVED from rather than the newest one.
 * Freezing a newer sheet and updating the expectations to match would re-baseline them to whatever
 * came out — which is the very thing a pinned number exists to prevent.
 *
 * **Keep reading the LIVE sheet** where the sheet itself is the subject: `priceResolution.test.ts`
 * and `costConsistency.test.ts` exist to check that what ships resolves and stays consistent, and
 * they are what the refresh workflow runs as its guard. Freezing those would be freezing the guard.
 */
export const FROZEN_PATCH_DIR = join(import.meta.dirname, '__fixtures__', 'frozen-patch');

export const loadFrozenPrices = (): Prices => loadPrices(FROZEN_PATCH_DIR);

/**
 * The frozen sheet as it was until 2026-12-03, before the prices it lacked were added (its `_added_2026_12_03`
 * list): no Fracturing Orb, Omen of Whittling, Erasure or Abyssal Echoes omens, Ancient or Gnawed bones, and
 * fewer essences, runes and emotions. Only for a golden recording made on that sheet (`pre-sibling-markov.json`),
 * whose point is that the code moved nothing since: on the full sheet those crafts weigh moves the recording
 * never saw. Anything new reads `loadFrozenPrices`.
 */
export const loadFrozenPricesAsRecorded = (): Prices => {
  const file = JSON.parse(readFileSync(join(FROZEN_PATCH_DIR, 'prices.json'), 'utf8')) as
    { _added_2026_12_03: { prices?: string[]; omens?: string[]; bones?: string[] } };
  const added = file._added_2026_12_03;
  const p = loadFrozenPrices();
  const drop = (o: Record<string, number>, keys: readonly string[] = []) => {
    const gone = new Set(keys);
    return Object.fromEntries(Object.entries(o).filter(([k]) => !gone.has(k)));
  };
  return { ...p, currency: drop(p.currency, added.prices), omens: drop(p.omens, added.omens), ...(p.bones ? { bones: drop(p.bones, added.bones) } : {}) };
};

/**
 * A sheet without some of its prices: each key leaves the currencies, the omens and the bones alike, and a bone
 * key with a grade suffix (`_ancient`, `_gnawed`, `_altered`) also takes every bone of that grade. For a test
 * whose subject is a move the sheet does not price ("an absent price is not a free move"): the frozen sheet
 * prices every move the solver can play since 2026-12-03, so such a test now says which price it removes.
 */
export const withoutPrices = (p: Prices, ...keys: readonly string[]): Prices => {
  const gone = new Set(keys);
  const grades = keys.flatMap((k) => (/^desecrate_(ancient|gnawed|altered)$/.exec(k)?.[1] ?? []));
  const keep = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).filter(([k]) => !gone.has(k)));
  const keepBone = ([k]: [string, number]) => !gone.has(k) && !grades.some((g) => k.endsWith(`_${g}`));
  return {
    ...p, currency: keep(p.currency), omens: keep(p.omens),
    ...(p.bones ? { bones: Object.fromEntries(Object.entries(p.bones).filter(keepBone)) } : {}),
  };
};
