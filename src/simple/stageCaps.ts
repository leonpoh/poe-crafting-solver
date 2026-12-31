// The prefixes and suffixes the item in ONE step of a plan can hold: the base that step works on, with the runes
// socketed in that step. Not the page's runes: a plan that sockets Serle's Triumph last (runeLast.ts) runs its first
// two steps on the base without the rune, three suffixes, and only its last step has the fourth (2026-12-09).
import type { PatchData } from '../../packages/engine/src/types.ts';
import { roomierBy } from '../../packages/engine/src/comesFractured.ts';
import { limitsOf } from '../../packages/engine/src/item.ts';
import { RUNE_BY_ID, withRunes } from '../../packages/engine/src/runes.ts';
import type { SolveRequest } from '../lib/solve.ts';
import type { Caps } from './StateStrip.tsx';

/** The runes a step's item holds: the ones every planner of the step sees (solve.ts), with any its held item carries. */
export function stageRunes(req: SolveRequest): string[] {
  const item = req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : undefined;
  return [...new Set([...(req.runes ?? []), ...(item?.runes ?? [])])];
}

/** The most suffixes a step's item holds without `rune`, which allows more where that step has it socketed. */
export function suffixesWithout(data: PatchData, req: SolveRequest, rune: string): number {
  const effect = RUNE_BY_ID.get(rune)?.effect;
  return stageCaps(data, req).suffixes - (effect?.kind === 'suffix' && stageRunes(req).includes(rune) ? effect.plus : 0);
}

export function stageCaps(data: PatchData, req: SolveRequest): Caps {
  const baseId = req.kind === 'item' ? req.item.baseId : 'item' in req.from ? req.from.item.baseId : req.from.baseId;
  const base = data.bases.get(baseId);
  const runes = stageRunes(req);
  const held = req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : undefined;
  const l = roomierBy(limitsOf(base ? withRunes(base, runes) : undefined), [...(held?.prefixes ?? []), ...(held?.suffixes ?? [])].map((m) => m.modId));
  return { prefixes: l.prefixes, suffixes: l.suffixes, ...(l.magic ? { magic: l.magic } : {}) };
}
