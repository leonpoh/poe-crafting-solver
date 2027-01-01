// An item's text selected on the trade site. It marks nothing: an item's own lines ("+25% to Fire Resistance" on a Ruby Ring) and
// its runes' stand above its modifiers in the same words, and were read as modifiers it does not have (a quarter of made-up
// listings, 2027-01-01). What tells them apart is the order (runes, the base's own lines, modifiers) and the site's labels: a
// modifier has "P1" or "S2" in front, and a rune or a base's own line has none.
import type { ItemBase, PatchData } from '../../packages/engine/src/types.ts';
import { resolveMods } from '../../packages/engine/src/resolveMods.ts';
import { readQualityLine } from '../../packages/engine/src/quality.ts';
import { shapeOfLine } from '../lib/rejoin.ts';
import { baseImplicits } from './art.ts';

/** A label in front of a modifier, on a line of its own or beside it. */
const LABEL = /^([PS]\d{1,2})(?:\s+(?=\S)|$)/;
const LABELLED = /\s[PS]\d{1,2}$/;
const ITEM_LEVEL = /^\s*Item Level:\s*(\d+)\s*$/im;
/** What an item's text says on a line of its own about the whole item. */
const FLAG = /^\s*(Twice Corrupted|Corrupted|Mirrored|Sanctified|Unidentified|Unmodifiable)\s*$/gim;

export interface Listing {
  readonly level: number;
  /** "Quality (Life Modifiers): +20%": the numbers printed are raised by it. */
  readonly quality?: string;
  readonly flags: readonly string[];
}

/** What a listing says of the whole item, or undefined for lines a person wrote or a guide lists: those print no item level. */
export function listingOf(text: string): Listing | undefined {
  const level = ITEM_LEVEL.exec(text);
  if (!level) return undefined;
  const quality = text.split(/\r?\n/).map((l) => l.trim()).find((l) => readQualityLine(l) !== undefined);
  return { level: Number(level[1]), ...(quality === undefined ? {} : { quality }), flags: [...text.matchAll(FLAG)].map((m) => m[1]!) };
}

/** The text's lines with each label put behind its modifier, where the item reader looks for one. */
export function labelsBehind(lines: readonly string[]): string[] {
  const out: string[] = [];
  let label: string | undefined;
  for (const line of lines) {
    const m = LABEL.exec(line.trim());
    if (m) label = m[1]!;
    const rest = m ? line.trim().slice(m[0].length) : line;
    if (rest.trim() === '') continue;
    out.push(label === undefined || LABELLED.test(rest) ? rest : `${rest.trim()} ${label}`);
    label = undefined;
  }
  return out;
}

/** Whether `line` is the base's own `own` ("+(20-30)% to Fire Resistance"), its number in the range. */
function isOwn(own: string, line: string): boolean {
  if (shapeOfLine(own.replace(/[–—]/g, '-')).replace(/\(-?#--?#\)/g, '#') !== shapeOfLine(line)) return false;
  const ranges = [...own.replace(/[–—]/g, '-').matchAll(/\((-?[\d.]+)-(-?[\d.]+)\)|(\d+(?:\.\d+)?)/g)].map((m) => (m[3] === undefined ? [Number(m[1]), Number(m[2])] : [Number(m[3]), Number(m[3])]));
  const rolls = (line.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  return ranges.length === rolls.length && rolls.every((v, i) => v >= Math.min(...ranges[i]!) && v <= Math.max(...ranges[i]!));
}

/** A listing's lines with the item's own and its runes' marked as the game marks them. */
export function withOwnLines(data: PatchData, base: ItemBase | undefined, baseName: string, lines: readonly string[]): string[] {
  const own = baseImplicits(baseName).flatMap((l) => l.split('\n')).map((l) => l.trim());
  const out = [...lines];
  const first = lines.findIndex((l) => LABELLED.test(l));
  // The base's own lines stand together, above every modifier.
  const at = own.length === 0 ? -1 : lines.findIndex((_, i) => own.every((o, k) => lines[i + k] !== undefined && !LABELLED.test(lines[i + k]!) && isOwn(o, lines[i + k]!)));
  const above = first < 0 ? lines.length : first;
  const implicit = at >= 0 && at + own.length <= above ? at : -1;
  if (implicit >= 0) {
    for (let k = 0; k < own.length; k++) out[implicit + k] = `${lines[implicit + k]} (implicit)`;
    for (let i = 0; i < implicit; i++) out[i] = `${lines[i]} (rune)`;
  }
  // Every rolled modifier has a label where any has. One that only a crafting item places may have none, and stays a modifier.
  for (let i = 0; first > 0 && i < first; i++) {
    if (out[i] !== lines[i]) continue;
    const read = base && resolveMods(data, base, [lines[i]!]).resolved[0];
    if (!read || read.modIds.some((id) => data.mods.get(id)?.source === 'normal')) out[i] = `${lines[i]} (rune)`;
  }
  // Serle's Triumph's line, which only a jewel has as a modifier (Potent Liquid Contempt).
  return out.map((l) => (base?.contempt === undefined && /^\+1 Suffix Modifier allowed$/i.test(l) ? `${l} (rune)` : l));
}
