// The unit a stat is PRINTED in, from the unit the game files STORE it in.
//
// RePoE hands over a stat's raw range, and a few stats are kept finer than the game prints them: Life
// Regeneration per MINUTE (printed per second), Leech and some chances in PERMYRIAD (hundredths of a
// percent). Read raw, a T1 body armour printed "1986–2160 Life Regeneration per second" where the game says
// 33.1–36 (reported 2026-09-23), and a trade search for it asked for at least 1,986 and found nothing.
//
// Keyed on the stat id's own suffix, which is how the game names the unit — the translation files
// apply "per_minute_to_per_second" and "divide_by_one_hundred" to exactly these. Every range the
// refresh builds from RePoE passes through here; poe2db's (Essence, Desecrated) are already printed.

const UNITS = [
  // [suffix test, divisor, decimals the game prints]
  // Flask charges go by in hundredths: a belt's best tier is 34-37 a minute, printed "0.57-0.62". At one decimal every
  // tier was 0.1 wide or none, and a real belt's 0.58 read as the tier below (2026-12-30).
  [/^generate_x_charges_for_any_flask_per_minute$/, 60, 2],
  [/_per_minute(?:_|$)/, 60, 1],
  [/_permyriad(?:_|$)/, 100, 2],
  // A weapon's own "+#% to Critical Hit Chance" is stored in hundredths of a percent: RePoE gives
  // 441–500 for the top tier the game prints as +4.41–5% (a pasted bow's "+5%" read as no tier,
  // 2026-11-18). Its translation applies "divide_by_one_hundred"; the id carries no unit suffix.
  [/^local_critical_strike_chance$/, 100, 2],
];

/** A stat's `[min, max]` in the unit the game prints it in. */
export function shownRange(statId, [min, max]) {
  const unit = UNITS.find(([test]) => test.test(statId));
  if (!unit) return [min, max];
  const [, by, dp] = unit;
  const f = 10 ** dp;
  return [Math.round((min / by) * f) / f, Math.round((max / by) * f) / f];
}
