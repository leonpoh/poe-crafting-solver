// A step card behind Hinekora's Lock, its results in two groups: the ones the plan uses the orb on when the Lock shows
// them, and what the other move does when it shows anything else. The two were one list, so a result of the Exalted Orb
// used instead stood under a Chaos Orb that can't give it (a scan of every card, 2026-12-29).
import { inRow, phrase } from '../lib/gameText.ts';
import type { ReactNode } from 'react';
import { ABYSS_ESSENCE, HINEKORA_LOCK, isReforge } from '../lib/stateWords.ts';
import { catalystsOf, moveName } from './cardWords.tsx';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import type { ItemLook } from './StateStrip.tsx';
import { itemsOf, type WalkStep } from './words.ts';

/** The move a result comes from: its label (its pictures, its rules) and its words. */
export interface Move { readonly label: string; readonly use: string }
/** The orb the Lock previews, the move made when it shows anything the plan has no use for. */
export interface LockMoves { readonly orb: Move; readonly other: Move }

/** The two moves of a card behind the Lock; undefined for any other move, or a saved plan without the Lock's rule. */
export function lockMoves(step: Pick<WalkStep, 'label' | 'lock' | 'node'>): LockMoves | undefined {
  const { lock, node } = step;
  if (!lock || lock.keep.length === 0 || !node.lockElse) return undefined;
  return { orb: { label: step.label.slice(0, -` + ${HINEKORA_LOCK}`.length), use: lock.orb }, other: { label: node.lockElse, use: lock.otherwise } };
}

/** What a move does to how many mods the item holds, or the mark it leaves on it; undefined for one not listed. */
function trace(label: string): string | undefined {
  if (/^Annul/i.test(label)) return 'one fewer';
  if (/^Exalt/i.test(label)) return /Greater Exaltation/.test(label) ? 'two more' : 'one more';
  if (/^Chaos/i.test(label) || /^Perfect Essence/i.test(label)) return 'as many';
  if (/^Desecrat/i.test(label)) return 'desecrated';
  if (/^Fractur/i.test(label) || isReforge(label)) return 'fractured';
  if (label.startsWith(ABYSS_ESSENCE)) return 'the Mark';
  return undefined;
}
/** The one side an orb's omen holds it to; undefined for none, or for both sides (Greater Exaltation). */
const sideOnly = (label: string): string | undefined => /^Exalt \((Sinistral|Dextral)/.exec(label)?.[1];

/**
 * Whether both moves could leave the very same item, whose one chance in the plan then counts both. Told by what each
 * leaves: a Chaos Orb keeps the number of mods, an Exalted Orb adds one, a bone's mod is marked desecrated, the Essence of
 * the Abyss leaves its Mark. Two Exalted Orbs each held to its own side by an omen never add the same mod (2026-12-29).
 * `shown` and `rest`: the items each move's results leave. A Perfect Essence, an Alloy or a liquid emotion always adds its
 * own mod, marked as crafted, which no other orb leaves: where it is on every item of the one and on none of the other, they can't meet (2026-12-29).
 */
export function canMeet({ orb, other }: LockMoves, shown: readonly Item[] = [], rest: readonly Item[] = []): boolean {
  const a = trace(orb.label), b = trace(other.label);
  const x = sideOnly(orb.label), y = sideOnly(other.label);
  if (x !== undefined && y !== undefined && x !== y) return false;
  if (OWN_MOD.test(orb.label) !== OWN_MOD.test(other.label)) {
    const [its, others] = OWN_MOD.test(orb.label) ? [shown, rest] : [rest, shown];
    if (its.length > 0 && others.length > 0 && its.every(crafted) && !others.some(crafted)) return false;
  }
  return a === undefined || b === undefined || a === b;
}
const OWN_MOD = /^Perfect Essence|\bLiquid \w/i;
type Item = Pick<EnginePolicyNode, 'present' | 'craftedTarget' | 'craftedJunk'> | undefined;
const crafted = (n: Item): boolean => !!n && (n.present.some((m) => m.essence) || n.craftedTarget !== undefined || !!n.craftedJunk);

/** The headings over the two groups. */
export const lockHeads = ({ orb, other }: LockMoves, look: Pick<ItemLook, 'essence'>): { readonly shown: string; readonly other: string } => {
  const first = catalystsOf(orb.label)?.orb ?? moveName(orb, look).split(' + ')[0]!;
  const then = moveName(other, look);
  return {
    shown: `The Lock shows one of these: use the ${first}`,
    other: /^Desecrat/i.test(then) ? `It shows anything else. Do this instead: ${then}` : `It shows anything else: use the ${then} instead`,
  };
};

/**
 * Omens on for the orb that the other move would use up too, as it spends the same kind of orb: "your next Exalted Orb"
 * is any strength of it (docs/validation.md, the Omen of Greater Exaltation).
 */
export function omensOff({ orb, other }: LockMoves): string[] {
  if (/^\w+/.exec(orb.label)?.[0] !== /^\w+/.exec(other.label)?.[0]) return [];
  const kept = itemsOf(other.label);
  return itemsOf(orb.label).filter((x) => x.startsWith('Omen') && !kept.includes(x));
}

/** One group: its heading, how often it comes up, what to know first, its results. `p` undefined: it can't be told. */
export function LockGroup({ head, icon, p, off, meets = false, note, children }: {
  head: string; icon: ReactNode; p?: string | undefined; off?: readonly string[]; meets?: boolean; note?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="fl-peek">
      <h4 className="fl-peek-h"><span className="sc-icons" aria-hidden="true">{icon}</span><span>{head}</span></h4>
      {off && off.length > 0 && <p className="fl-peek-p">{phrase('Turn off {omens} first.', { omens: inRow(off, ' and ') })}</p>}
      {p !== undefined && <p className="fl-peek-p">{`Chance: ${p} each time you use the Lock here. The results below add up to it.`}</p>}
      {meets && <p className="fl-peek-p">This can also give a result of the first list. The chance there counts both.</p>}
      {note}
      {children}
    </section>
  );
}
