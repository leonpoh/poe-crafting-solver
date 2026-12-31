// One poe.ninja feed line's price, in exalt-equivalents.
//
// The feed quotes every line in its primary currency (the Divine Orb); the sheet stores exalt-equivalents, so a
// line's `primaryValue` is divided by the Exalted Orb's own. A line can come back with no usable value (0, null,
// absent), and the old inline division wrote that straight onto the sheet: 0 reads as "free on purpose" and a
// NaN is written as JSON null, which `stepCost` also charges as 0 (cost.ts `stepIsPriced` counts both as
// priced), so one empty line would hand every plan a free orb or bone. Such a line gives no price here, and the
// caller treats it as a line the feed did not list.

/** `line`'s price in exalts to four significant figures, or undefined when it states no positive price. */
export function exaltsOf(line, exalt) {
  const v = line?.primaryValue;
  if (typeof v !== 'number' || !Number.isFinite(v) || !(v > 0)) return undefined;
  if (typeof exalt !== 'number' || !Number.isFinite(exalt) || !(exalt > 0)) return undefined;
  return Number((v / exalt).toPrecision(4));
}
