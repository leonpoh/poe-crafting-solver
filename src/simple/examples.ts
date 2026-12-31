// The crafts "Try an example" and "Popular crafts" offer: the library's recipes that name an example grade
// (data/simple/recipes.json, recipes.ts). One list, so an example and its library card are the same craft.
import { RECIPES, type Recipe } from './recipes.ts';

export type Example = Recipe & { readonly example: string };

export const EXAMPLES: readonly Example[] = RECIPES.filter((r): r is Example => r.example !== undefined);
