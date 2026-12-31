// A mod's text as a template for a tier's numbers: kept apart (no imports) so the simple page's item cards can use it
// without the engine's mapping module.

/**
 * The text with one `#` per number a tier rolls (`count`). Some shipped texts keep the WORST tier's fixed number
 * beside a `#`, since `templateFixedRoll` (tools/refresh/modText.mjs) rewrites only a text with no `#`: "5% increased
 * Light Radius\n+# to Accuracy Rating" (a helmet's T1 rolls 15% and +(41–60)), "Adds 1 to # Lightning Damage",
 * "Adds # to 3 Fire damage to Attacks". Filled as they stand, every value after the kept number lands one place
 * off ("+15 to Accuracy Rating", 2026-12-11). With values to spare, the text's plain numbers, in reading order, are
 * placeholders too: a tier's values come in its stats' order, which is the text's. A text that has no such number
 * (a line missing from the text) is left as it is.
 */
export function modTemplate(text: string, count: number): string {
  let spare = count - (text.match(/#/g)?.length ?? 0);
  if (spare <= 0) return text;
  return text.replace(/(?<![\w.#])\d+(?:\.\d+)?(?![\w.])/g, (n) => (spare-- > 0 ? '#' : n));
}

/**
 * One sentence the game breaks over two lines, whole again: "Critical Hits with this weapon inflicts Corrupted Blood on\nHit
 * equal to #% of Damage Dealt" is one effect, and the cards, which put a comma between a mod's lines, read "Corrupted Blood
 * on, Hit equal to" (2026-12-30). A line that stops at a small word goes on in the next one. For display only.
 */
export const unwrapped = (text: string): string => text.replace(/\b(on|an|to|can)\n\s*/g, '$1 ');

/**
 * The text a mod is NAMED by, with a `#` for every number its tiers roll: "Adds # to 3 Fire damage to Attacks" names
 * no tier's real numbers. A text with no `#` prints its one value already ("+1 to Level of all Spell Skills") and stays
 * as it is. For display only: the text itself is the key the plans, the trade ids and the translations are found by.
 */
export function namedTemplate(text: string, count: number): string {
  return text.includes('#') ? modTemplate(text, count) : text;
}

/**
 * A tier's numbers in one string, each value once: "25–29 to 37–45" for added damage, "39–42% / 42–49" for a mod
 * of two lines (each with the per cent its place in the words has), and the bare "41–45" for a mod of one number.
 * `pair` says "a to b" in the page's language.
 */
export function tierNumbers(text: string, values: readonly string[], pair: (a: string, b: string) => string = (a, b) => `${a} to ${b}`): string {
  const parts = namedTemplate(text, values.length).split(/#(%?)/);
  // Fewer places than values: the rest stand for nothing the text says ("Upgrades Radius to Medium" stores its radius).
  if (values.length < 2 || (parts.length - 1) / 2 !== values.length) return values[0] ?? '';
  const out: string[] = [];
  values.forEach((v, i) => {
    const between = parts[2 * i]!;
    if (i > 0 && between === ' to ' && !parts[2 * i - 1]) out.push(pair(out.pop()!, v));
    else out.push(`${v}${parts[2 * i + 1]}`);
  });
  return out.join(' / ');
}
