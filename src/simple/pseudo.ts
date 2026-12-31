// Pseudo resistances: "at least 30% Fire Resistance", from whichever one mod gives it. On a base the fire
// resistance a player sees can come from the plain mod, from "+#% to all Elemental Resistances" (rings,
// amulets) or from a desecrated hybrid ("+#% to Fire and Chaos Resistances"). A pseudo target asks for any
// one of those, each at the tiers whose low end reaches the number, as one slot of alternatives; the
// essence versions join through essenceTwins.ts when solving. It does not add two mods together: 12% from
// one and 20% from another is not 32% here (the planner counts mods, not totals), and the page says so.
import type { EngineMod } from '../lib/engineTypes.ts';
import { floorOf } from './essenceTwins.ts';

export const ELEMENTS = ['Fire', 'Cold', 'Lightning', 'Chaos'] as const;
export type Element = (typeof ELEMENTS)[number];

/** Does this mod's line give some of that element's resistance? */
export function gives(mod: EngineMod, el: Element): boolean {
  const t = mod.text;
  if (new RegExp(`^\\+#% to ${el} Resistance$`).test(t)) return true;
  if (el !== 'Chaos' && /^\+#% to all Elemental Resistances$/.test(t)) return true;
  const pair = /^\+#% to (\w+) and (\w+) Resistances$/.exec(t);
  return !!pair && (pair[1] === el || pair[2] === el);
}

/** The mods (rolled or desecrated; essence twins join later) that give the element, on one side. */
export function membersOf(mods: readonly EngineMod[], el: Element): EngineMod[] {
  return mods.filter((m) => (m.source === 'normal' || m.source === 'desecrated') && m.type === 'suffix' && gives(m, el));
}

/** The worst tier of a mod whose low end reaches `min` ("or better" covers the rest); undefined if none. */
export function tierReaching(mod: EngineMod, min: number): number | undefined {
  const ok = mod.tiers.filter((t) => floorOf(t.range) >= min);
  return ok.length ? Math.max(...ok.map((t) => t.display)) : undefined;
}

/** The most one mod on this base can give: the best tier's low end, over every member. */
export function maxOf(members: readonly EngineMod[]): number {
  return Math.max(0, ...members.map((m) => floorOf(m.tiers[0]?.range ?? '')).filter(Number.isFinite));
}

/** Each member that can reach `min`, with the tier to ask for. */
export function pseudoTargets(members: readonly EngineMod[], min: number): { modId: string; tierDisplay: number }[] {
  return members.flatMap((m) => {
    const tier = tierReaching(m, min);
    return tier === undefined ? [] : [{ modId: m.id, tierDisplay: tier }];
  });
}
