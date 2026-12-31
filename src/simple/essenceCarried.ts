// The mod an essence put on the item in step 1, on step 2's cards. Step 2 is solved holding only the rolled mod, so its
// states read step 1's essence copy as that one (carry.ts `fit`), and a finish drawn "30% increased Movement Speed
// (essence)" opened a card saying "20% increased Movement Speed" (2026-12-29). The plan is the same; only the line is
// drawn as what the player holds, until a result takes it off.
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import type { MiniLine } from './MiniCard.tsx';

/** A line's words with its numbers and its mark left out: an essence's mod and the rolled one read alike. */
const shapeOf = (t: string): string => t.replace(/ \((?:essence|crafted)\)$/, '').replace(/\+?\(?\d[\d.]*(?:[–-]\d[\d.]*)?\)?/g, '#');
/** The mods a line may be: both of "Fire or Lightning", which the solver can't tell apart; an essence's by the solver's own words for it (`stands`). */
const shapes = (l: MiniLine): string[] => { const t = (l.stands ?? l.t).replace(/ \((?:essence|crafted)\)$/, ''); return [t, ...t.split(' or ')].map(shapeOf); };
export const isIt = (l: MiniLine, m: MiniLine): boolean => l.k === 'want' && l.side === m.side && shapes(m).some((x) => shapes(l).includes(x));

/** The finished item's mods that an essence made, but not one with its rolled twin beside it: step 2 holds that one. */
export const essenceMods = (lines: readonly MiniLine[]): MiniLine[] => lines
  .filter((l) => l.k === 'want' && l.tier === 'essence' && !l.removed && !lines.some((x) => x !== l && !x.removed && isIt(x, l)))
  .map(({ added: _a, ...l }) => l);

/** An item's lines with those mods drawn as the essence's. */
export const asMade = (lines: readonly MiniLine[], made: readonly MiniLine[]): MiniLine[] => {
  const left = [...made];
  return lines.map((l) => {
    const i = left.findIndex((x) => isIt(l, x));
    if (i < 0) return l;
    const m = left.splice(i, 1)[0]!;
    return { ...l, t: m.t, id: `made ${m.id ?? m.t}`, tier: 'essence', ...(m.stands ? { stands: m.stands } : {}) };
  });
};

/** The mods among `made` an item no longer holds. */
export const lostOf = (lines: readonly MiniLine[], made: readonly MiniLine[]): MiniLine[] => made.filter((m) => !lines.some((l) => isIt(l, m)));

interface Step { readonly node: EnginePolicyNode; readonly nextNode?: EnginePolicyNode; readonly otherwise: readonly { readonly node?: EnginePolicyNode }[] }
/**
 * The items (by state key) the plan reaches from its start without ever losing `m`: any other one that holds the mod
 * rolled it again after losing the essence's.
 */
export function stillHolding(steps: readonly Step[], m: MiniLine, linesOf: (n: EnginePolicyNode) => readonly MiniLine[]): Set<string> {
  const byKey = new Map(steps.map((s) => [s.node.key, s]));
  const kept = new Set<string>();
  const go = steps.filter((s) => s.node.isStart).map((s) => s.node);
  for (let n = go.pop(); n; n = go.pop()) {
    if (kept.has(n.key) || lostOf(linesOf(n), [m]).length > 0) continue;
    kept.add(n.key);
    const s = byKey.get(n.key);
    for (const x of s ? [s.nextNode, ...s.otherwise.map((o) => o.node)] : []) if (x) go.push(x);
  }
  return kept;
}
