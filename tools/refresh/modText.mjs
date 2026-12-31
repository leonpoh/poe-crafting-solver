// One rule, in a module with NO side effects on import.
//
// It lives here rather than in refresh.mjs because that file is a SCRIPT: importing it runs the whole
// pipeline and rewrites data/patches/. Anything that wants to apply this rule — the refresh itself, a
// one-off migration of the shipped data, a test — has to be able to reach it without that.

/**
 * Put back the placeholder `cleanText` had nothing to collapse.
 *
 * The display text comes from `tierIds[0]` — the WORST tier — and `cleanText` only collapses a
 * PARENTHESISED range. A tier whose roll is a single fixed value is rendered by RePoE without
 * parentheses, so the literal survives: 115 shipped mods labelled themselves with their worst roll.
 * `15% reduced Attribute Requirements` really goes to 35%, and `+1 to Level of all Fire Spell Skills`
 * on a Wand really goes to +5 — which is what a player asking for +5 was shown as "+1".
 *
 * Only rewrites what it can prove: the tiers' rolls must actually VARY (a genuinely fixed mod should
 * keep its number), the representative tier's roll must be a single value, and the text must contain
 * exactly ONE number equal to it in magnitude — magnitude because the sign lives in the words, as
 * `15% reduced` does for a stored -15. Anything else is left alone, which is how
 * `Crossbows/AdditionalAmmo` ("Loads an additional bolt", no number at all) survives untouched.
 */
export function templateFixedRoll(text, tiers) {
  if (text == null || text.includes('#')) return text;
  const rolls = tiers.flatMap((t) => (t.ranges || []).flat());
  if (new Set(rolls).size <= 1) return text; // a mod that really is one value keeps it
  const first = (tiers[0]?.ranges || [])[0];
  if (!first || first[0] !== first[1]) return text;
  const nums = text.match(/-?\d+(?:\.\d+)?/g) || [];
  if (nums.length !== 1 || Math.abs(Number(nums[0])) !== Math.abs(first[0])) return text;
  return text.replace(nums[0], '#');
}

/**
 * The stats a RePoE text prints, in the order it prints them.
 *
 * RePoE's text can leave a stat out: `AbyssModJewelPrefixMinionAreaAndLife` rolls Minion Area of Effect (3-6) and
 * maximum Life (4-8), and reads only "Minions have (4-8)% increased maximum Life". A tier's ranges are filled into
 * the text's placeholders in order, so the life line took the area's (3-6) (2026-12-11). Keeping only the stats the
 * text prints lines them up again, and says nothing the text does not.
 *
 * Only rewrites what it can prove: the text prints FEWER numbers than there are stats, every number it prints is a
 * parenthesised range, and each range is the roll of exactly one stat. Anything else comes back as it was given.
 */
export function shownStats(text, stats) {
  if (text == null || !Array.isArray(stats) || stats.length < 2) return stats;
  const slots = String(text).match(/\([^()]*\)|(?<![\w.])\d+(?:\.\d+)?(?![\w.])/g) || [];
  if (slots.length === 0 || slots.length >= stats.length) return stats;
  const shown = [];
  for (const slot of slots) {
    const m = /^\(([-+]?\d+(?:\.\d+)?)-([-+]?\d+(?:\.\d+)?)\)$/.exec(slot);
    if (!m) return stats;
    const [lo, hi] = [Number(m[1]), Number(m[2])];
    const hits = stats.filter((s) => s.min === lo && s.max === hi);
    if (hits.length !== 1 || shown.includes(hits[0])) return stats;
    shown.push(hits[0]);
  }
  return shown;
}
