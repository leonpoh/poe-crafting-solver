// How low the bone's junk mod and a low roll of a wanted mod sit against the Whittling level lines, read off a state's key.
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { FRAC_FLAGGED_JUNK, blockedLowOf, decodeState, flagLowOf, has, type StateKey } from '../../packages/optimizer/src/markovState.ts';

/**
 * The level line the bone's junk mod sits under, as an index into `lowJunk.lines` (-1: at or above the top one). `lowJunk`
 * counts every junk mod but that one; the state's key says where it is (`flagLowOf`). Undefined where the plan keeps no
 * level for it: no level lines on this state, no junk mod from a bone, or one a Fracturing Orb locked (it never leaves).
 */
export function boneLine(n: EnginePolicyNode): number | undefined {
  if (!n.lowJunk || !n.desecratedJunk) return undefined;
  const st = decodeState(n.key as StateKey);
  return st.frac === FRAC_FLAGGED_JUNK ? undefined : flagLowOf(st.lo, n.lowJunk.lines.length);
}

/**
 * The line each low roll of a wanted mod (`blocked`) sits under, as `boneLine`. Undefined where the key names none: the roll
 * sits at or above the top line, or the plan was too big to keep these levels (`offTierUntracked`), which the key can't tell apart.
 * `kept`: the plan keeps them (`keepsLowRolls`), so that roll is at or above the top one: -1.
 */
export function lowRollLines(n: EnginePolicyNode, kept = false): (number | undefined)[] {
  const k = n.lowJunk?.lines.length ?? 0;
  if (k === 0 || n.blocked.length === 0) return n.blocked.map(() => undefined);
  const st = decodeState(n.key as StateKey);
  const out: (number | undefined)[] = [];
  // `blocked` lists the positions of the key's mask in order (markovRoute.ts `named`).
  for (let i = 0; i < 31; i++) if (has(st.blocked, i)) { const b = blockedLowOf(st.lo, k, i); out.push(b >= 0 ? b : kept ? -1 : undefined); }
  return out;
}

/** Whether a plan keeps how low the low rolls sit: some item of it has one under a line. */
export const keepsLowRolls = (nodes: Iterable<EnginePolicyNode>): boolean => {
  for (const n of nodes) if (lowRollLines(n).some((b) => b !== undefined)) return true;
  return false;
};

/** Where an item's mods sit against the level lines, as far as a card says it: two items that agree on it read the same. */
export const junkLevelsOf = (n: EnginePolicyNode): string =>
  (n.lowJunk ? `${n.lowJunk.under.map((u) => `${u.level}:${u.prefixes}:${u.suffixes}`).join(',')}|${boneLine(n) ?? ''}|${lowRollLines(n).join()}` : '');
