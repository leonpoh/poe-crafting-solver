// Hand-written because `tools/` is plain ESM JavaScript with no build step, and src/simple/SimpleApp.fracture.test.tsx
// prices a plan the page saved with the recipe card's own `cheapestWay`, so the two are held to one rule.

export interface WayCost { readonly cost: number; readonly bound: 'exact' | 'lower' | 'upper' }
/** A step's answer, as far as a cost reads it. */
export interface Answer { readonly markov: { readonly applicable: boolean; readonly feasible: boolean; readonly expectedCost: number; readonly bound: string; readonly nodes?: readonly unknown[] } }
export interface Stage { readonly req: unknown; readonly result?: Answer; readonly zero?: unknown }

export function cheapestWay(stages: readonly Stage[], resultOf?: (st: Stage, i: number) => Answer | null | undefined,
  today?: { readonly sheet: Readonly<Record<string, number | undefined>>; readonly quality?: { readonly want: number; readonly baseLimit: number } | undefined }): WayCost;
export function cheapestShown(stages: readonly Stage[], resultOf?: (st: Stage, i: number) => Answer | null | undefined,
  today?: { readonly sheet: Readonly<Record<string, number | undefined>> }, finishSheet?: Readonly<Record<string, number | undefined>>): WayCost & { readonly shown: readonly Answer[] };
export function waysOf(stages: readonly Stage[]): { st: Stage; i: number }[][];
export function stepZeroCost(m: unknown, baseCost: number, sheet: Readonly<Record<string, number | undefined>>): number | null;
