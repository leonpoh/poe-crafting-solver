// A pasted item that is already what the player asks for: the page said only "The whole craft: about 0.0 ex on average", with a
// Start crafting button that led nowhere (2026-12-30).
import type { EngineMarkovResult } from '../lib/engineTypes.ts';

/** Whether the item held has every mod asked for: no move left, not even a Flux. `textOf`: a mod's own text, by its id. */
export function heldDone({ nodes, flux }: Pick<EngineMarkovResult, 'nodes' | 'flux'>, textOf: (id: string) => string | undefined | null): boolean {
  const start = nodes.find((n) => n.isStart && n.isGoal);
  const on = (id: string): boolean => !!start?.present.some((x) => x.text === textOf(id));
  return !!start && (!flux || on(flux.wanted) || !flux.members.some(on));
}
