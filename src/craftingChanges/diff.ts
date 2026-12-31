// Every modifier 1.0 changed, per item kind, read from the game data the site ships: the last 0.5.5 export
// (data/patches/frozen-0.5.5, never refreshed) against the shipped one (data/patches/0.5.0, which holds 1.0 since
// 2026-12-12). A modifier is matched by its data id; its best tier (the last in `tiers`) is compared. Nothing here is
// typed by hand, so the "What changed in 1.0" page (public/crafting-changes/1-0/) can't drift from the data.
import { readFileSync } from 'node:fs';

interface RawTier { readonly ranges: readonly (readonly number[])[] }
interface RawMod { readonly id: string; readonly source: string; readonly type: string; readonly text?: string; readonly tiers: readonly RawTier[] }

const OLD_DIR = 'data/patches/frozen-0.5.5';
const NEW_DIR = 'data/patches/0.5.0';

const load = (dir: string): ReadonlyMap<string, RawMod> => {
  const mods = (JSON.parse(readFileSync(`${dir}/mods.json`, 'utf8')) as { mods: RawMod[] }).mods;
  return new Map(mods.filter((m) => m.source === 'normal').map((m) => [m.id, m]));
};

let cache: { old: ReadonlyMap<string, RawMod>; now: ReadonlyMap<string, RawMod> } | undefined;
const both = () => (cache ??= { old: load(OLD_DIR), now: load(NEW_DIR) });

/** One item kind on the picker: its data classes (every attribute split of an armour piece, every element of a wand). */
export interface Kind { readonly slug: string; readonly label: string; readonly group: string; readonly base: string; readonly classes: RegExp }

export const KINDS: readonly Kind[] = [
  { slug: 'amulet', label: 'Amulet', group: 'Jewellery', base: 'Gold Amulet', classes: /^Amulets$/ },
  { slug: 'ring', label: 'Ring', group: 'Jewellery', base: 'Ruby Ring', classes: /^Rings$/ },
  { slug: 'belt', label: 'Belt', group: 'Jewellery', base: 'Heavy Belt', classes: /^Belts$/ },
  { slug: 'body', label: 'Body armour', group: 'Armour', base: 'Full Plate', classes: /^Body_Armours_/ },
  { slug: 'helmet', label: 'Helmet', group: 'Armour', base: 'Elite Greathelm', classes: /^Helmets_/ },
  { slug: 'gloves', label: 'Gloves', group: 'Armour', base: 'Ancient Gauntlets', classes: /^Gloves_/ },
  { slug: 'boots', label: 'Boots', group: 'Armour', base: 'Bronze Greaves', classes: /^Boots_/ },
  { slug: 'shield', label: 'Shield', group: 'Armour', base: 'Aged Tower Shield', classes: /^(Shields_|Bucklers$)/ },
  { slug: 'sword1', label: 'One-hand sword', group: 'Martial weapons', base: 'Broadsword', classes: /^OneHand_Swords$/ },
  { slug: 'sword2', label: 'Two-hand sword', group: 'Martial weapons', base: 'Claymore', classes: /^TwoHand_Swords$/ },
  { slug: 'dagger', label: 'Dagger', group: 'Martial weapons', base: 'Cinquedea', classes: /^Daggers$/ },
  { slug: 'mace1', label: 'One-hand mace', group: 'Martial weapons', base: 'Flanged Mace', classes: /^OneHand_Maces$/ },
  { slug: 'mace2', label: 'Two-hand mace', group: 'Martial weapons', base: 'Giant Maul', classes: /^TwoHand_Maces$/ },
  { slug: 'spear', label: 'Spear', group: 'Martial weapons', base: 'Broad Spear', classes: /^Spears$/ },
  { slug: 'quarterstaff', label: 'Quarterstaff', group: 'Martial weapons', base: 'Aegis Quarterstaff', classes: /^Quarterstaves$/ },
  { slug: 'talisman', label: 'Talisman', group: 'Martial weapons', base: 'Familial Talisman', classes: /^Talismans$/ },
  { slug: 'bow', label: 'Bow', group: 'Ranged', base: 'Composite Bow', classes: /^Bows$/ },
  { slug: 'crossbow', label: 'Crossbow', group: 'Ranged', base: 'Elegant Crossbow', classes: /^Crossbows/ },
  { slug: 'quiver', label: 'Quiver', group: 'Ranged', base: 'Fire Quiver', classes: /^Quivers$/ },
  { slug: 'trap', label: 'Trap', group: 'Ranged', base: 'Clockwork Trap', classes: /^Traps$/ },
  { slug: 'wand', label: 'Wand', group: 'Caster', base: 'Attuned Wand', classes: /^Wands/ },
  { slug: 'staff', label: 'Staff', group: 'Caster', base: 'Chiming Staff', classes: /^Staves/ },
  { slug: 'sceptre', label: 'Sceptre', group: 'Caster', base: 'Chronal Sceptre', classes: /^Sceptres$/ },
  { slug: 'focus', label: 'Focus', group: 'Caster', base: 'Crystal Focus', classes: /^Foci$/ },
  { slug: 'jewel', label: 'Jewel', group: 'Jewels', base: 'Emerald', classes: /^Jewels$/ },
];

export type Side = 'prefix' | 'suffix';
/** One line on an item's list: its words with the best tier's numbers, and for a changed one what it was. */
export interface Line { readonly side: Side; readonly text: string; readonly was?: string }
export interface KindChanges { readonly kind: Kind; readonly higher: readonly Line[]; readonly lower: readonly Line[]; readonly moved: readonly Line[]; readonly added: readonly Line[]; readonly gone: readonly Line[] }

const num = (n: number): string => String(n);
/** A mod's words with its best tier's numbers, as the game prints them: "+(225–250) to maximum Life". */
export function bestRoll(m: RawMod): string {
  const top = m.tiers[m.tiers.length - 1]!;
  let i = 0;
  return (m.text ?? '').replace(/#/g, () => {
    const r = top.ranges[i++];
    if (!r) return '#';
    const lo = Math.min(r[0]!, r[1]!), hi = Math.max(r[0]!, r[1]!);
    return lo === hi ? num(lo) : `(${num(lo)}–${num(hi)})`;
  }).replace(/\n/g, ', ');
}
/** The best tier's highest numbers, for "rolls higher / lower". */
const peak = (m: RawMod): readonly number[] => m.tiers[m.tiers.length - 1]!.ranges.map((r) => Math.max(r[0]!, r[1]!));
const lows = (m: RawMod): readonly number[] => m.tiers[m.tiers.length - 1]!.ranges.map((r) => Math.min(r[0]!, r[1]!));
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + Math.abs(b), 0);
const side = (m: RawMod): Side => (m.type === 'suffix' ? 'suffix' : 'prefix');
const SIDE_WORD: Record<Side, string> = { prefix: 'Prefix', suffix: 'Suffix' };

/** The changes 1.0 made to one item kind. A line several classes share (every armour split) is listed once. */
export function changesFor(kind: Kind): KindChanges {
  const { old, now } = both();
  const inKind = (id: string): boolean => kind.classes.test(id.split('/')[0]!);
  const higher: Line[] = [], lower: Line[] = [], moved: Line[] = [], added: Line[] = [], gone: Line[] = [];
  const seen = new Set<string>();
  const push = (list: Line[], l: Line): void => {
    const key = `${list === higher ? 'h' : list === lower ? 'l' : list === moved ? 'm' : list === added ? 'a' : 'g'}|${l.side}|${l.text}|${l.was ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push(l);
  };
  for (const [id, m] of now) {
    if (!inKind(id)) continue;
    const o = old.get(id);
    if (!o) { push(added, { side: side(m), text: bestRoll(m) }); continue; }
    const before = bestRoll(o), after = bestRoll(m);
    const sideMoved = side(o) !== side(m);
    if (before === after && !sideMoved) continue;
    const was = sideMoved ? `${SIDE_WORD[side(o)]}, ${before}` : before;
    if (before === after) { push(moved, { side: side(m), text: after, was }); continue; }
    const d = sum(peak(m)) - sum(peak(o)) || sum(lows(m)) - sum(lows(o));
    push(d > 0 ? higher : d < 0 ? lower : moved, { side: side(m), text: after, was });
  }
  for (const [id, o] of old) if (inKind(id) && !now.has(id)) push(gone, { side: side(o), text: bestRoll(o) });
  const byText = (a: Line, b: Line): number => a.side.localeCompare(b.side) || a.text.localeCompare(b.text);
  return { kind, higher: higher.sort(byText), lower: lower.sort(byText), moved: moved.sort(byText), added: added.sort(byText), gone: gone.sort(byText) };
}

export const countOf = (c: KindChanges): number => c.higher.length + c.lower.length + c.moved.length + c.added.length + c.gone.length;

/** A mod's best roll in either export, for the before/now table: `[side, highest numbers]`. Throws on an id the data lacks. */
export function top(patch: 'old' | 'now', id: string): { readonly side: Side; readonly peak: readonly number[]; readonly text: string } {
  const m = both()[patch].get(id);
  if (!m) throw new Error(`craftingChanges: no ${patch === 'old' ? '0.5.5' : '1.0'} mod ${id}`);
  return { side: side(m), peak: peak(m), text: m.text ?? '' };
}

/** A 1.0 mod's words at one tier (1 = best), for the example item cards. Throws on an id or tier the data lacks. */
export function rollText(id: string, tier: number): string {
  const m = both().now.get(id);
  const t = m?.tiers[m.tiers.length - tier];
  if (!m || !t) throw new Error(`craftingChanges: no 1.0 mod ${id} T${tier}`);
  return bestRoll({ ...m, tiers: [t] });
}
