// Mods that count as one on Profit crafts (the maintainer's call, 2026-12-07): a single fire, cold or lightning
// resistance. Players cap those with whatever rolls, so an item with fire + cold and one with cold + lightning are the
// same item to them. Popular items were grouped by how many of these they hold (the
// player-read list, removed 2026-12-18); the page works such an item out as "any N of the three" (one slot of alternatives
// with a need, packages/optimizer/src/slots.ts) and searches the trade site the same way (a count group).
//
// Chaos resistance stays a mod of its own (scarcer, and priced apart on trade), and so do "+#% to all Elemental
// Resistances" and the two-element desecrated ones. Rolled mods only: an essence's twin is joined by the planner.
//
// Pure, no JSON imports: the solve server imports it as TypeScript.

/** The line a pooled mod has. */
export const POOLED_LINE = /^\+#% to (Fire|Cold|Lightning) Resistance$/;

/** Is this mod one of the pool? */
export const isPooled = (mod: { readonly source?: string; readonly type?: string; readonly text?: string | null } | undefined): boolean =>
  mod?.source === 'normal' && mod.type === 'suffix' && POOLED_LINE.test(mod.text ?? '');

/** The pool's mods among `ids` (a base's offered mods), Fire, Cold, Lightning in that order. */
export function pooledAmong(
  ids: Iterable<string>, modOf: (id: string) => { readonly source?: string; readonly type?: string; readonly text?: string | null } | undefined,
): string[] {
  const order = (id: string): number => ['Fire', 'Cold', 'Lightning'].indexOf(POOLED_LINE.exec(modOf(id)?.text ?? '')?.[1] ?? '');
  return [...ids].filter((id) => isPooled(modOf(id))).sort((a, b) => order(a) - order(b) || (a < b ? -1 : a > b ? 1 : 0));
}

/** One line for the pool's members ("+#% to Fire, Cold or Lightning Resistance"), from their own lines; the first
 *  member's line when they aren't all the pool's. */
export function pooledLine(texts: readonly string[]): string {
  const els = texts.map((t) => POOLED_LINE.exec(t)?.[1]);
  if (els.length === 0 || els.some((e) => !e)) return texts[0] ?? '';
  const names = els as string[];
  const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]!}`;
  return `+#% to ${list} Resistance`;
}
