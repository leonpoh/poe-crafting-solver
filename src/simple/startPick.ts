// The item a craft starts from, picked by its mods instead of pasted (the maintainer, 2027-01-02: "I want to be able to add mods
// for the item to start with").
//
// A picked item is written out as the game's advanced copy (Ctrl+Alt+C) prints one, and that text goes where a pasted item's
// goes: the page plans, keeps and shares it as it does a paste, and the reader has one way in. The text needs a number for
// each mod, which nobody picked: it is the middle of the tier's range, and no card shows it (`pickLines` draws the range).
import type { ItemLimits, PatchData } from '../../packages/engine/src/types.ts';
import { limitsOf, magicLimits } from '../../packages/engine/src/item.ts';
import { plainRow } from '../../packages/engine/src/baseLookup.ts';
import { comesFractured, roomierBy } from '../../packages/engine/src/comesFractured.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import { withRunes } from '../../packages/engine/src/runes.ts';
import { itemWords } from '../../packages/engine/src/resolveMods.ts';
import type { EngineMod } from '../lib/engineTypes.ts';
import type { PasteReading } from '../lib/pasteItem.ts';
import { fillValues } from './ItemCard.tsx';

/** One mod on the picked item, at the very tier it has. */
export interface PickedMod { readonly modId: string; readonly tierDisplay: number; readonly fractured?: true }
export interface StartPick {
  readonly mods: readonly PickedMod[];
  /** Said to be a Rare though a Magic item could hold its mods. */
  readonly rare: boolean;
}
export const NO_PICK: StartPick = { mods: [], rare: false };

type Side = 'prefix' | 'suffix';
const sideOf = (data: PatchData, id: string): Side | undefined => data.mods.get(id)?.type;
const countOn = (data: PatchData, mods: readonly PickedMod[], side: Side): number => mods.filter((m) => sideOf(data, m.modId) === side).length;

/** The base a picked item is on. Nothing on an item says the Genesis Tree grew it, so its row is the plain one of that name. */
export const pickBase = (baseId: string): string => plainRow(baseId);

/** How many mods the item holds on each side, its runes and a mod that makes room counted. */
export function pickLimits(data: PatchData, baseId: string, runes: readonly string[], mods: readonly PickedMod[]): ItemLimits {
  return roomierBy(limitsOf(withRunes(data.bases.get(baseId)!, runes)), mods.map((m) => m.modId));
}

/** Whether a Magic item can be this one: a mod a side at most, and none fractured. */
export function canBeMagic(data: PatchData, baseId: string, mods: readonly PickedMod[]): boolean {
  const most = magicLimits(limitsOf(data.bases.get(baseId)));
  return !mods.some((m) => m.fractured) && countOn(data, mods, 'prefix') <= most.prefixes && countOn(data, mods, 'suffix') <= most.suffixes;
}

export const rarityOf = (data: PatchData, baseId: string, p: StartPick): 'magic' | 'rare' => (p.rare || !canBeMagic(data, baseId, p.mods) ? 'rare' : 'magic');

/** Why the item can't hold this mod too: its side is full, or a mod on it is of the same kind. */
export type NoRoom = { readonly k: 'full'; readonly side: Side; readonly most: number } | { readonly k: 'kind'; readonly other: string };
export function noRoom(data: PatchData, baseId: string, runes: readonly string[], mods: readonly PickedMod[], id: string): NoRoom | undefined {
  const mod = data.mods.get(id);
  if (!mod) return undefined;
  const mine = familiesOf(mod);
  const other = mods.find((m) => { const o = data.mods.get(m.modId); return o !== undefined && familiesOf(o).some((f) => mine.includes(f)); });
  if (other) return { k: 'kind', other: other.modId };
  const limits = pickLimits(data, baseId, runes, [...mods, { modId: id, tierDisplay: 1 }]);
  const most = mod.type === 'prefix' ? limits.prefixes : limits.suffixes;
  return countOn(data, mods, mod.type) >= most ? { k: 'full', side: mod.type, most } : undefined;
}

/** The tiers an item of this level can have, best first; the one it has stays in the list whatever the level. */
export const tiersAt = (mod: EngineMod, level: number, has?: number): EngineMod['tiers'] => mod.tiers.filter((t) => t.ilvl <= level || t.display === has);

/** Whether the mod is fractured on every item that has it: a Bloodvial's suffix, the Essence of the Breach's prefix. */
export function alwaysFractured(data: PatchData, id: string): boolean {
  const mod = data.mods.get(id);
  return mod !== undefined && (mod.source === 'bloodforged' || comesFractured(mod));
}

/** Fractured on one mod: an item has one at most, so it leaves the other. */
export const fracturedOn = (mods: readonly PickedMod[], id: string, on: boolean): PickedMod[] =>
  mods.map(({ modId, tierDisplay }) => ({ modId, tierDisplay, ...(on && modId === id ? { fractured: true as const } : {}) }));

/** The item with one mod more, at this tier. */
export const withMod = (data: PatchData, mods: readonly PickedMod[], id: string, tierDisplay: number): PickedMod[] => {
  const all = [...mods, { modId: id, tierDisplay }];
  return alwaysFractured(data, id) ? fracturedOn(all, id, true) : all;
};

const decimals = (x: number): number => (Number.isInteger(x) ? 0 : String(x).split('.')[1]?.length ?? 0);
/** A range's middle, as fine as its ends are written. A "reduced" mod stores negative numbers and prints them without the sign. */
function middle(range: readonly number[]): string {
  const a = Math.abs(range[0] ?? 0), b = Math.abs(range[1] ?? range[0] ?? 0);
  return Number(((a + b) / 2).toFixed(Math.max(decimals(a), decimals(b)))).toString();
}

/** A mod's lines with its tier's ranges in them, as the picked item's card shows it. */
export function pickLines(data: PatchData, m: PickedMod): string[] {
  const mod = data.mods.get(m.modId);
  const tier = mod?.tiers[mod.tiers.length - m.tierDisplay];
  if (!mod || !tier) return [];
  return fillValues(itemWords(mod), tier.ranges.map((r) => {
    const a = Math.abs(r[0] ?? 0), b = Math.abs(r[1] ?? r[0] ?? 0);
    return a === b ? `${a}` : `${Math.min(a, b)}–${Math.max(a, b)}`;
  }));
}

/** The name line a Rare needs. The page shows its own words for it. */
const RARE_NAME = 'Your Item';

/** The picked item as the game's advanced copy; "" for one with no mods, which is no item to start from yet. */
export function pickText(data: PatchData, baseId: string, baseName: string, level: number, p: StartPick): string {
  const base = data.bases.get(baseId);
  if (!base || p.mods.length === 0) return '';
  const rare = rarityOf(data, baseId, p) === 'rare';
  const lines = (['prefix', 'suffix'] as const).flatMap((side) => p.mods.filter((m) => sideOf(data, m.modId) === side).flatMap((m) => {
    const mod = data.mods.get(m.modId)!;
    const tier = mod.tiers[mod.tiers.length - m.tierDisplay];
    if (!tier) return [];
    const flags = `${m.fractured ? 'Fractured ' : ''}${mod.source === 'desecrated' ? 'Desecrated ' : ''}`;
    return [`{ ${flags}${side === 'prefix' ? 'Prefix' : 'Suffix'} Modifier "${tier.name}" (Tier: ${m.tierDisplay}) }`, ...fillValues(itemWords(mod), tier.ranges.map(middle))];
  }));
  return [[`Item Class: ${base.category.replace(/_/g, ' ')}`, `Rarity: ${rare ? 'Rare' : 'Magic'}`, ...(rare ? [RARE_NAME] : []), baseName].join('\n'),
    `Item Level: ${level}`, lines.join('\n')].join('\n--------\n');
}

/**
 * The picks a kept or shared craft's text was written from; undefined for an item copied from anywhere else. Told by writing them
 * out again: only the picker's own text comes back letter for letter.
 */
export function pickOf(data: PatchData, baseId: string, level: number, text: string, read: PasteReading | null): StartPick | undefined {
  if (!read || read.baseId === undefined || read.unresolved.length > 0 || read.rows.some((r) => !r.assumed)) return undefined;
  const mods = read.rows.map((r): PickedMod => ({ modId: r.assumed!.modId, tierDisplay: r.assumed!.tierDisplay, ...(r.fractured ? { fractured: true } : {}) }));
  const p: StartPick = { mods, rare: read.rarity === 'rare' };
  return pickText(data, pickBase(baseId), read.baseName, read.level ?? level, p) === text ? p : undefined;
}
