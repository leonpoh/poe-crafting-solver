// The versions a Best item comes in, best first: each is one recipe (data/best/items.json `recipe`, `strong`,
// `starter`) at one of the craft library's grades (data/simple/recipes.json `grades`).
/** The three versions of an item, best first: each one recipe at one of the library's grades. */
export const LADDER = [
  { name: 'Best', count: 6, grade: 't1', says: 'all six at tier 1' },
  { name: 'Strong', count: 5, grade: 't12', says: 'five of them, tier 1 to 2' },
  { name: 'Starter', count: 3, grade: 't14', says: 'three of them, tier 1 to 4' },
] as const;
