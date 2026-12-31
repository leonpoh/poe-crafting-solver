// What each state's moves are, written out exactly, for comparing two builds of them (the Rust port of move building
// against the TypeScript, docs/engineering-notes.md "The linear solves in Rust"): every move's action, cost, offer,
// reroll, Lock price, pool, its outcomes in their order with their odds, and a weighted offer's candidate mods, each
// number by its bits. Two builds agree when they write the same text for every state.
//
// A tap is set for the thread (`tapMoves`): markovFromItem.ts hands it each state's moves as it builds them. Off by
// default, and then it costs one check per state.

import type { ActionDef } from './markovActions.ts';
import type { StateKey } from './markovState.ts';

/** `build` when a lattice's moves start being built (a solve can build several: a retry, a restart pass), then each state's. */
export interface Tap {
  readonly build: () => void;
  readonly state: (key: StateKey, defs: readonly ActionDef[]) => void;
}

let tap: Tap | undefined;

/** Hands every state's moves to `t` from here on (undefined: stop). */
export function tapMoves(t: Tap | undefined): void { tap = t; }

/** The tap in use, read by the build. */
export function movesTap(): Tap | undefined { return tap; }

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
/** A double's bits, as 16 hex digits (so −0 and 0, and every last bit, read apart). */
export function bitsOf(x: number): string {
  f64[0] = x;
  return u32[1]!.toString(16).padStart(8, '0') + u32[0]!.toString(16).padStart(8, '0');
}

/** One state's moves as text, a line per move. */
export function describeMoves(key: StateKey, defs: readonly ActionDef[]): string {
  const lines = [`state ${key} ${defs.length}`];
  for (const d of defs) {
    const parts = [JSON.stringify(d.action), `c=${bitsOf(d.cost)}`];
    if (d.offer !== undefined) parts.push(`offer=${d.offer}`);
    if (d.pool !== undefined) parts.push(`pool=${d.pool}`);
    if (d.reroll !== undefined) parts.push(`reroll=${bitsOf(d.reroll.cost)}`);
    if (d.lock !== undefined) parts.push(`lock=${bitsOf(d.lock)}`);
    parts.push(`dist=${[...d.dist].map(([k, p]) => `${k}@${bitsOf(p)}`).join(',')}`);
    if (d.atoms) {
      parts.push(`atoms=${d.atoms.atoms.map((a) => `${bitsOf(a.m)}/${a.side + (a.carved ? 2 : 0)}[${[...a.outs].map(([k, p]) => `${k}@${bitsOf(p)}`).join(',')}]`).join(';')}`);
      parts.push(`scen=${d.atoms.scenarios.map((s) => `${bitsOf(s.p)}/${s.side}/${s.drop.join('.')}`).join(';')}`);
    }
    lines.push(parts.join(' '));
  }
  return lines.join('\n');
}
