// Hand-written because `tools/` is plain ESM JavaScript with no build step; src/lib/gameText.ts imports this rule so
// the generator and the page agree on the keys.

/** A value as the site writes one: a range, a number, `#`, or the mod list's `X` (global flag: reset lastIndex). */
export const VALUE: RegExp;
/** The line's shape: values as `#`, spaces squashed, lower case. */
export function modShape(line: string): string;
