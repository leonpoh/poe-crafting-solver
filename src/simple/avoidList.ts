// The list of mods a player doesn't want, as it is kept and shared (avoidMods.ts says what it means for the solver).

/** What the player said about the mods they didn't name. Mod ids throughout; tiers count from 1, the best. */
export interface AvoidList {
  /** Every mod is okay from this tier up, unless `own` says otherwise. 0 = any tier. */
  readonly tier: number;
  /** Crossed out. */
  readonly no: readonly string[];
  /** Desecrated mods ticked as okay (they start as not wanted once their side has something crossed out). */
  readonly also: readonly string[];
  /** The mods with a lowest tier of their own. */
  readonly own: Readonly<Record<string, number>>;
}

export const NEW_AVOID: AvoidList = { tier: 0, no: [], also: [], own: {} };

/** Untrusted input (a link, or this device's storage) as a list, every id checked against `tiersOf`: null when it is none. */
export function readAvoid(x: unknown, tiersOf: (id: string) => number | undefined): AvoidList | null {
  if (!x || typeof x !== 'object') return null;
  const { tier, no, also, own } = x as Record<string, unknown>;
  const whole = (n: unknown, max: number): number | undefined =>
    (typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(0, Math.round(n))) : undefined);
  const ids = (l: unknown): string[] => (Array.isArray(l) ? [...new Set(l.filter((id): id is string => typeof id === 'string'))].filter((id) => tiersOf(id) !== undefined) : []);
  return {
    tier: whole(tier, 30) ?? 0,
    no: ids(no),
    also: ids(also),
    own: Object.fromEntries(Object.entries(own && typeof own === 'object' && !Array.isArray(own) ? own : {}).flatMap(([id, n]) => {
      const max = tiersOf(id);
      const t = whole(n, max ?? 0);
      return max !== undefined && t !== undefined && t >= 1 ? [[id, t] as const] : [];
    })),
  };
}
