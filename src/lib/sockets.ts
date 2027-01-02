// How many rune sockets a white base usually has at most, and the rarer one with a socket more ("Exceptional" in game). The
// trade site lists both under one name, and the second can cost a hundred times the first (a Greatsword of item level 82 on
// 2027-01-02: 2 divine with two sockets, 97 with three), so a search that doesn't say which reads the wrong price.
import sockets from '../../data/trade/sockets.json';

const USUAL = sockets.usual as unknown as Readonly<Record<string, readonly [number, string]>>;

/**
 * The most sockets a base of this class usually has; undefined where it takes none. `implicits`: the base's own lines. One
 * that sets its sockets itself ("Has 3 Sockets", "+1 to maximum Sockets") follows no usual limit we know, so it has none here.
 */
export function usualSockets(category: string | undefined, implicits: readonly string[] = []): number | undefined {
  if (category === undefined || implicits.some((l) => /\bSockets\b/.test(l))) return undefined;
  return Object.prototype.hasOwnProperty.call(USUAL, category) ? USUAL[category]![0] : undefined;
}
