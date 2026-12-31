// The sockets a step card draws on its item (MiniCard): the runes the item holds in this step of the craft, and a
// rune a later step sockets (a plan that sockets Serle's Triumph last, runeLast.ts), drawn as a faint socket.
import { RUNES } from '../../packages/engine/src/runes.ts';

export interface CardSocket {
  /** What is in it, or goes in it, as the game names it ("Serle’s Triumph"). */
  readonly name: string;
  /** In: socketed now. Empty: the item has the socket, nothing in it yet. Later: a later step sockets `name`. */
  readonly state: 'in' | 'empty' | 'later';
  /** For `later`: the step that sockets it. */
  readonly step?: number;
}

const nameOf = (id: string): string => RUNES.find((r) => r.id === id)?.name ?? id;

/**
 * A rune's effect as the game prints it on the item, for the effects the planner models from the rune's own stat
 * text (runes.ts): Serle's Triumph's extra suffix, Astrid's Creativity's extra crafted mod. Undefined otherwise: the
 * other runes' wording is not traced, so nothing is said.
 */
export function runeEffectLine(name: string): string | undefined {
  const e = RUNES.find((r) => r.name === name)?.effect;
  if (e?.kind === 'suffix') return `+${e.plus} Suffix Modifier allowed`;
  if (e?.kind === 'crafted') return `Can have ${e.plus} additional Crafted Modifier${e.plus === 1 ? '' : 's'}`;
  return undefined;
}

/**
 * A step's sockets: the runes its item holds (`held`, rune ids), then each rune the finished item has that this
 * step's item does not yet (`goal`), as one a later step sockets: the step `laterStep` names (1 = step 1). A rune no
 * later step sockets is left out.
 */
export function stageSockets(held: readonly string[], goal: readonly string[], laterStep: (id: string) => number | undefined): CardSocket[] {
  const left = [...held];
  const later: CardSocket[] = [];
  for (const id of goal) {
    const i = left.indexOf(id);
    if (i >= 0) left.splice(i, 1);
    else {
      const step = laterStep(id);
      if (step !== undefined) later.push({ name: nameOf(id), state: 'later', step });
    }
  }
  return [...held.map((id): CardSocket => ({ name: nameOf(id), state: 'in' })), ...later];
}
