// Where a currency's picture is, by its name. The names the plans use are the game data's, and a few are
// spelled differently in the picture list: an apostrophe dropped ("The Runebinders Alloy"), or a corrupted
// essence our data calls "Perfect Essence of Hysteria" that the game calls "Essence of Hysteria".
import baseArt from '../../data/simple/base_art.json';
import socketArt from '../../data/simple/socket_art.json';

const byName = baseArt.currency as Record<string, string>;
const loose = (s: string) => s.replace(/[’']/g, '').toLowerCase();
const byLoose = new Map(Object.entries(byName).map(([k, v]) => [loose(k), v]));

/** The picture's path under `baseArt.host`, or undefined when the list has none. */
export function currencyArtPath(name: string): string | undefined {
  return byName[name] ?? byLoose.get(loose(name)) ?? byLoose.get(loose(name.replace(/^Perfect (Essence of )/, '$1')));
}

/** The picture's full address. */
export const currencyArtUrl = (name: string): string | undefined => {
  const path = currencyArtPath(name);
  return path ? `${baseArt.host}${path}` : undefined;
};

/** A base's picture by its in-game name ("Bladed Shoes"), or undefined when the list has none. */
export const baseArtUrl = (name: string | undefined): string | undefined => {
  const path = name ? (baseArt.art as Record<string, string>)[name] : undefined;
  return path ? `${baseArt.host}${path}` : undefined;
};

/** The item level a base first drops at (RePoE's `drop_level`), or undefined when the list has none. */
export const baseDropLevel = (name: string): number | undefined => (baseArt as { drops?: Record<string, number> }).drops?.[name];

/** A base's implicit lines as the game prints them ("+(7-10)% to all Elemental Resistances"), each line once; empty
 *  when the base has none or the list does not know it. Hidden implicits (no words in game) are not listed. */
export const baseImplicits = (name: string | undefined): readonly string[] =>
  (name ? (baseArt as { implicits?: Record<string, string[]> }).implicits?.[name] : undefined) ?? [];

/** A base's size in inventory cells, [width, height] (RePoE's `inventory_width` / `inventory_height`), or undefined
 *  when the list does not know it. The game lays an item's sockets out on this grid (`socketCells`). */
export const baseSize = (name: string | undefined): readonly [number, number] | undefined => {
  const s = name ? (baseArt as { size?: Record<string, number[]> }).size?.[name] : undefined;
  return s && s.length === 2 && s[0]! > 0 && s[1]! > 0 ? [s[0]!, s[1]!] : undefined;
};

/** Where the game draws `n` sockets on an item `w` cells wide and `h` tall: one per cell, rows as wide as the item,
 *  filled back and forth (left to right, then right to left), the block centred on the item. Each socket's
 *  [column, row] in cells, fractional where the block is centred between cells (a 2x2 helmet's one socket sits at
 *  [0.5, 0.5]). Read from in-game and trade-site pictures, 2026-12-06: a 2x3 body armour's two sockets side by side
 *  mid-height, a 2x4 quarterstaff's three as two then one under the right, five on a 2x3 armour as 2-2-1. */
export function socketCells(n: number, w: number, h: number): Array<readonly [number, number]> {
  if (n <= 0 || w <= 0 || h <= 0) return [];
  const cols = Math.min(n, w);
  const rows = Math.ceil(n / cols);
  const left = (w - cols) / 2;
  const top = Math.max(0, (h - rows) / 2);
  const out: Array<readonly [number, number]> = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols);
    const k = i % cols;
    out.push([left + (r % 2 === 0 ? k : cols - 1 - k), top + r]);
  }
  return out;
}

/** The game's socket pictures (data/simple/socket_art.json, read off the trade site 2026-12-10): a filled socket is
 *  drawn with a picture that depends on what is in it (a Serle's Triumph socket, a soul core's), never with the
 *  socketable's own icon. Served from the site itself, `public/sockets/`. */
const sockByLoose = new Map(Object.entries(socketArt.byName).map(([k, v]) => [loose(k), v]));
const sockStarts = Object.entries(socketArt.byStart).map(([k, v]) => [loose(k), v] as const);
const sockUrl = (file: string) => `/sockets/${file}.png`;

/** The empty rune socket's picture. */
export const EMPTY_SOCKET_URL = sockUrl(socketArt.empty);

/** The picture of a socket holding `name` (a rune, soul core or idol, as the game names it). */
export function socketFillUrl(name: string): string {
  const l = loose(name);
  return sockUrl(sockByLoose.get(l) ?? sockStarts.find(([k]) => l.startsWith(k))?.[1] ?? socketArt.default);
}
