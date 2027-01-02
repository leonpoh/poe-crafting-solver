// What "Which base should you start with?" (StartChoice.tsx) reads off the worked-out plans: each start's two choices, without
// and with a Fracturing Orb, and the cheapest of them all. Pure.
import type { PatchData, SideCounts } from '../../packages/engine/src/types.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import type { ItemModInput } from '../lib/engineTypes.ts';
import type { BaseKind, WantedBase } from './boughtBases.ts';
import type { BaseResult } from './compareBases.ts';

/** `keep`: no Fracturing Orb. `orb`: one, before anything else or wherever it pays. `locked`: bought already fractured. */
export type Choice = 'keep' | 'orb' | 'locked';
export const choicesOf = (kind: BaseKind, canFracture: boolean): readonly Choice[] => (kind === 'fractured' ? ['locked'] : canFracture ? ['keep', 'orb'] : ['keep']);

/** Which of them a worked-out way is. */
export const choiceOf = (r: Pick<BaseResult<unknown>, 'base' | 'shape'>): Choice => (r.base.kind === 'fractured' ? 'locked' : r.shape === 'keep' ? 'keep' : 'orb');

export type Known<P> = BaseResult<P> & { readonly cost: number; readonly plan: P };
const known = <P>(r: BaseResult<P>): r is Known<P> => (r.state === 'done' || r.state === 'soFar') && r.cost !== undefined && r.plan !== undefined;

/** Whether a worked-out way is this choice: `whole` weighs the orb and may play none, and is then no answer to "fracture it". */
const is = <P>(r: BaseResult<P>, c: Choice): boolean => (c === 'locked' ? true : c === 'keep' ? r.shape === 'keep' : r.shape !== 'keep' && r.way !== 'none');

/**
 * What is known of one start's choice: its cheapest plan, or why there is none. `best` may still improve while `busy`. `dearer`: fracturing has no
 * plan of its own because it costs more: one that weighed the orb plays none, or it had spent more than that before it was done.
 */
export interface ChoiceCost<P> { readonly best?: Known<P>; readonly busy: boolean; readonly dearer?: true }
export function costOf<P>(results: readonly BaseResult<P>[], modId: string, kind: BaseKind, c: Choice): ChoiceCost<P> {
  const mine = results.filter((r) => r.base.modId === modId && r.base.kind === kind);
  const best = mine.filter(known).filter((r) => is(r, c)).sort((a, b) => a.cost - b.cost)[0];
  const open = mine.some((r) => (r.state === 'waiting' || r.state === 'soFar') && (c === 'locked' || (r.shape === 'keep') === (c === 'keep')));
  const dearer = c === 'orb' && !best && mine.some((r) => r.shape !== 'keep' && (r.state === 'over' || (r.state === 'done' && r.way === 'none')));
  return { ...(best ? { best } : {}), busy: open, ...(dearer ? { dearer } : {}) };
}

/** The cheapest known plan of all, or undefined where a white base's own (`white`) costs no more. */
export function cheapestStart<P>(results: readonly BaseResult<P>[], white: number): Known<P> | undefined {
  const best = results.filter(known).filter((r) => is(r, choiceOf(r))).sort((a, b) => a.cost - b.cost)[0];
  return best && best.cost < white ? best : undefined;
}

/**
 * Mods to stand for the others on a Rare bought with a wanted one: `count` a side that the player does not want, can't be taken
 * for a wanted one (`familiesOf` apart) and the base can roll. The planner only counts them: which ones they are changes nothing.
 */
export function standIns(data: PatchData, baseId: string, level: number, wanted: readonly string[], count: SideCounts): { readonly prefixes: ItemModInput[]; readonly suffixes: ItemModInput[] } {
  const families = (id: string): readonly string[] => { const m = data.mods.get(id); return m ? familiesOf(m) : []; };
  const taken = new Set(wanted.flatMap(families));
  const pool = data.bases.get(baseId)?.pools.normal;
  const pick = (ids: readonly string[], n: number): ItemModInput[] => {
    const out: ItemModInput[] = [];
    for (const id of ids) {
      if (out.length >= n) break;
      const mod = data.mods.get(id);
      // The engine lists the lowest tier first.
      const tier = mod?.tiers[0];
      const mine = families(id);
      if (!mod || !tier || tier.ilvl > level || wanted.includes(id) || mine.some((f) => taken.has(f))) continue;
      for (const f of mine) taken.add(f);
      out.push({ modId: id, tierDisplay: mod.tiers.length });
    }
    return out;
  };
  return { prefixes: pick(pool?.prefixes ?? [], count.prefixes), suffixes: pick(pool?.suffixes ?? [], count.suffixes) };
}

/** The key a typed price is kept under: another base, tier or item level is another item. */
export const priceKey = (baseId: string, level: number, w: WantedBase, kind: BaseKind, sockets?: number): string => `${baseId}|${level}|${w.modId}|${w.tierDisplay}|${kind}${sockets === undefined ? '' : `|${sockets}`}`;
