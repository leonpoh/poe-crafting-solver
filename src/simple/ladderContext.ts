// What the page tells every step card ladder on it (LevelLadder.tsx), without passing it through each step's panel.
import { createContext } from 'react';

/** Opens the plan from a plain white base in place of the owned item's: where that item's start overs lead. */
export const StartWhite = createContext<(() => void) | undefined>(undefined);

/** Whether this step shows its whole plan: kept by the step, as its ladder is drawn afresh for each item step 1 hands over. */
export const WholeKept = createContext<Kept | undefined>(undefined);
export interface Kept { readonly get: () => boolean; readonly set: (v: boolean) => void }
export function keptFlag(): Kept {
  let on = false;
  return { get: () => on, set: (v) => { on = v; } };
}

/**
 * The plan starts from a base bought already fractured: how many Orbs of Annulment clear each one (ClearBought.tsx), 0 on
 * every other plan. A start over then goes back to that card, since the next base needs clearing too.
 */
export const ClearFirst = createContext(0);
