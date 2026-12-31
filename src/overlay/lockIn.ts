// Fracture first's Part 0 as the overlay follows it, once its one mod is rolled: top the item up to four mods, a Fracturing
// Orb, then Annulments (LockIn.tsx draws those cards).
//
// The plan's own states end where the roll does, and the next part's are of the item with the mod already locked. An item in
// between was read as either: "Done" with no card at all for Part 0, or a card of the next part, orb and all, before the
// mod was fractured (2026-12-29). This reads such an item apart, from what the copy says is fractured.
import type { PatchData } from '../../packages/engine/src/types.ts';
import { NO_CHOICES, readPastedItem } from '../lib/pasteItem.ts';
import { readsRunes, type MatchStage } from './matchItem.ts';
import type { LockPlace } from './overlayEvents.ts';

/** An item against Part 0's mod. */
export interface LockRead {
  /** Rare, with the mod at its tier. */
  readonly rolled: boolean;
  /** Which mod is fractured: the wanted one, another, or none yet. */
  readonly locked: 'wanted' | 'other' | undefined;
  /** Its other mods, by name (or the line, where the mod isn't known), and how many sit on each side. */
  readonly others: readonly string[];
  readonly jp: number;
  readonly js: number;
}

/** The item a copy shows, against the mod the first stage rolls to lock in. Undefined for what isn't an item. */
export function lockRead(shipped: PatchData, stage: MatchStage, text: string): LockRead | undefined {
  const data = readsRunes(shipped, [stage]);
  const item = readPastedItem(data, text, NO_CHOICES);
  if (!item) return undefined;
  const tierOf = new Map(stage.req.targets.map((t) => [t.modId, t.tierDisplay]));
  let wanted = false;
  let locked: LockRead['locked'];
  const others: string[] = [];
  let jp = 0, js = 0;
  for (const r of item.rows) {
    const id = r.modId ?? r.modIds.find((x) => tierOf.has(x)) ?? r.assumed?.modId;
    const tier = r.tierDisplay ?? r.assumed?.tierDisplay;
    const asked = id === undefined ? undefined : tierOf.get(id);
    if (!wanted && asked !== undefined && (tier === undefined || tier <= asked)) {
      wanted = true;
      if (r.fractured) locked = 'wanted';
      continue;
    }
    if (r.fractured) locked ??= 'other';
    others.push(id ?? r.lines.join('\n'));
    if ((r.side ?? (id ? data.mods.get(id)?.type : undefined)) === 'prefix') jp++; else js++;
  }
  return { rolled: wanted && item.rarity === 'rare', locked, others, jp, js };
}

/** The lock-in card of an item: before the orb, or with the mod locked and other mods still to annul. */
export const lockPlace = (r: LockRead): LockPlace => ({ jp: r.jp, js: r.js, locked: r.locked === 'wanted' });
