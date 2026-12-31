// The plan drawn as a recipe (RecipeLayout.tsx): every card of every part in one list, a step list on the left, a
// Start-to-Finish bar on top and the item at the step you are reading on the right. The step ladders
// (LevelLadder.tsx) tell the layout which cards they drew through this context; without it (the in-game overlay,
// a test) they draw as before.
import { createContext, useContext } from 'react';

/** One line of the item a card stands for, as the small item boxes draw it. */
export interface RecipeLine {
  readonly t: string;
  readonly k: 'want' | 'low' | 'junk';
  readonly side?: 'prefix' | 'suffix' | undefined;
  readonly fractured?: boolean;
  readonly desecrated?: boolean;
}

/** A card of the plan: its number, its move, and the item it starts from. */
export interface RecipeRow {
  /** The card's element id on the page. */
  readonly id: string;
  /** "1.3" */
  readonly num: string;
  /** The move, short: "Regal Orb", "Greater Exalted Orb + Omen of Sinistral Exaltation". */
  readonly move: string;
  /** On the likeliest way through the plan; the rest are cards for when a roll goes wrong. */
  readonly main: boolean;
  readonly item: { readonly rarity: 'normal' | 'magic' | 'rare'; readonly lines: readonly RecipeLine[] };
}

/** One level of one part: "Aims for 35% increased Movement Speed" and its cards. */
export interface RecipeLevel {
  /** Which part of the craft (0 = the first), and which level in it: the order on the page. */
  readonly part: number;
  readonly level: number;
  readonly title: string;
  readonly rows: readonly RecipeRow[];
}

export interface RecipeCtx {
  /** Whether the plan is drawn as a recipe (every card at once) rather than one card at a time. */
  readonly on: boolean;
  /** A ladder's level reports its cards; `null` takes them off (the level is gone). */
  readonly report: (key: string, level: RecipeLevel | null) => void;
  /** Cards ticked off, by `tickKey(row)`. */
  readonly ticked: ReadonlySet<string>;
  readonly tick: (key: string, on: boolean) => void;
  /** The part the player last moved in: only its card says "you are here" (each part keeps a place of its own). */
  readonly here: number | undefined;
  readonly moved: (part: number) => void;
}

const OFF: RecipeCtx = { on: false, report: () => {}, ticked: new Set(), tick: () => {}, here: undefined, moved: () => {} };
export const RecipeContext = createContext<RecipeCtx>(OFF);
export const useRecipe = (): RecipeCtx => useContext(RecipeContext);

/** A card's tick is kept by its part, number and move, so a plan worked out again keeps the ticks that still fit. */
export const tickKey = (part: number, row: Pick<RecipeRow, 'num' | 'move'>): string => `${part}|${row.num}|${row.move}`;
