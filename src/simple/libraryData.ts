// What the solve server knows about the craft library (GET /api/library, server/craftIndex.mjs): the crafts players
// worked out from a white base that 2 or more of them opened or solved in 30 days, each priced from answers the
// server proved; every recipe grade's opens; costs day by day for the week's trend; the game patch, and the day the
// library last started over for one. Read field by field: anything malformed is left out, never thrown. And the
// page's report that a craft from a white base was opened or solved (POST /api/library/seen).
import type { Bound } from './recipes.ts';
import type { SolveRequest } from '../lib/solve.ts';

export interface DayCost { readonly date: string; readonly cost: number; readonly divine: number }
export interface PlayerCraft {
  /** The server's id for the craft (craftIndex.mjs `craftId`). */
  readonly id: string;
  /** Its link's craft code (share.ts), which opening it uses. */
  readonly craft: string;
  readonly cost: { readonly cost: number; readonly bound: Bound; readonly pricesOf: string; readonly divine: number };
  /** Different players who opened or solved it in 30 days (close, not exact: craftIndex.mjs). */
  readonly opens: number;
  /** The day it was first seen. */
  readonly first: string;
  readonly history: readonly DayCost[];
}
export interface RecipeStats { readonly opens: number; readonly history: readonly DayCost[] }
export interface LibraryData {
  readonly patch: string | null;
  readonly resetAt: string | null;
  readonly crafts: readonly PlayerCraft[];
  /** "recipe/grade" → its opens and costs. */
  readonly recipes: ReadonlyMap<string, RecipeStats>;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CODE = /^[A-Za-z0-9_-]{1,20000}$/;
const BOUNDS: readonly Bound[] = ['exact', 'lower', 'upper'];
const isObj = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

function historyOf(x: unknown): DayCost[] {
  if (!Array.isArray(x)) return [];
  return x.slice(0, 31).filter(isObj).filter((d) => typeof d.date === 'string' && DATE.test(d.date) && num(d.cost) && d.cost >= 0 && num(d.divine) && d.divine > 0)
    .map((d) => ({ date: d.date as string, cost: d.cost as number, divine: d.divine as number }));
}

/** The server's answer, read strictly. Never throws. */
export function readLibrary(x: unknown): LibraryData {
  const o = isObj(x) ? x : {};
  const crafts: PlayerCraft[] = [];
  for (const c of Array.isArray(o.crafts) ? o.crafts.slice(0, 2000) : []) {
    if (!isObj(c) || typeof c.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(c.id) || typeof c.craft !== 'string' || !CODE.test(c.craft)) continue;
    const k = isObj(c.cost) ? c.cost : null;
    if (!k || !num(k.cost) || k.cost < 0 || !BOUNDS.includes(k.bound as Bound) || typeof k.pricesOf !== 'string' || !DATE.test(k.pricesOf) || !num(k.divine) || !(k.divine > 0)) continue;
    if (!num(c.opens) || c.opens < 0) continue;
    crafts.push({
      id: c.id, craft: c.craft, cost: { cost: k.cost, bound: k.bound as Bound, pricesOf: k.pricesOf, divine: k.divine },
      opens: Math.floor(c.opens), first: typeof c.first === 'string' && DATE.test(c.first) ? c.first : '', history: historyOf(c.history),
    });
  }
  const recipes = new Map<string, RecipeStats>();
  if (isObj(o.recipes)) {
    for (const [g, v] of Object.entries(o.recipes)) {
      if (!isObj(v) || !num(v.opens) || v.opens < 0) continue;
      recipes.set(g, { opens: Math.floor(v.opens), history: historyOf(v.history) });
    }
  }
  return {
    patch: typeof o.patch === 'string' && o.patch.length <= 40 ? o.patch : null,
    resetAt: typeof o.resetAt === 'string' && DATE.test(o.resetAt) ? o.resetAt : null,
    crafts, recipes,
  };
}

/** The server's library, or null when it can't be reached in time or answers anything but 200. */
export async function fetchLibrary(ms = 5_000): Promise<LibraryData | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch('/api/library', { signal: ctl.signal });
    if (!res.ok) return null;
    return readLibrary(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Tell the server a craft from a white base was opened or solved here: its link's craft code and its steps'
 * requests, as the page asked them. Best effort: nothing waits on it, and a failure is no one's concern.
 */
export function reportSeen(craft: string, reqs: readonly SolveRequest[]): void {
  try {
    void fetch('/api/library/seen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ craft, reqs }), keepalive: true })
      .catch(() => undefined);
  } catch { /* no fetch: nothing to tell */ }
}
