// A modifier line's SHAPE: its words with every value, and the sign before it, as one `#`. "+(26–30)% to Fire
// Resistance", "+45% to Fire Resistance", "+#% to Fire Resistance" and "+X% to Fire Resistance" all have the shape
// "#% to fire resistance". Shared by the generator (game_i18n.mjs) and the page (src/lib/gameText.ts), so the keys it
// writes are the keys the page looks up.

/** A value as the site writes one: a range "(26–30)" or "(20-30)", a number, `#`, or the mod list's `X`. */
export const VALUE = /[+-]?(?:\(-?\d+(?:\.\d+)?\s*[–-]\s*-?\d+(?:\.\d+)?\)|\d+(?:\.\d+)?|#|\bX\b)/g;

/** The line's shape: values as `#`, spaces squashed, lower case. */
export function modShape(line) {
  return String(line).replace(VALUE, '#').replace(/\s+/g, ' ').trim().toLowerCase();
}
