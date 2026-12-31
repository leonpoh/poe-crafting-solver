// The recipe library's costs at today's prices, from the solve server (GET /api/recipes, server/recipePrices.mjs).
// The server prices a grade from its checked answers to every step of the grade's saved plan, at its own sheet, or
// gives that saved plan's own cost and date. What it sends is read field by field; anything else is no cost. When it
// can't be reached, every card keeps what data/simple/recipes.json records: a card never goes blank for it.
import type { Bound, GradeRecord, Recipe } from './recipes.ts';

/** One grade's cost as the server sends it. */
export interface LiveCost { readonly cost: number; readonly bound: Bound; readonly pricesOf: string; readonly divine: number }
/** "recipe/grade" → its cost. */
export type LiveCosts = ReadonlyMap<string, LiveCost>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const BOUNDS: readonly Bound[] = ['exact', 'lower', 'upper'];

/** The server's answer, read strictly: only well-formed grades are kept. Never throws. */
export function readLiveCosts(x: unknown): LiveCosts {
  const out = new Map<string, LiveCost>();
  const grades = x !== null && typeof x === 'object' ? (x as { grades?: unknown }).grades : undefined;
  if (grades === null || typeof grades !== 'object' || Array.isArray(grades)) return out;
  for (const [id, v] of Object.entries(grades as Record<string, unknown>)) {
    if (v === null || typeof v !== 'object') continue;
    const { cost, bound, pricesOf, divine } = v as Record<string, unknown>;
    if (typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0) continue;
    if (!BOUNDS.includes(bound as Bound) || typeof pricesOf !== 'string' || !DATE.test(pricesOf)) continue;
    if (typeof divine !== 'number' || !(divine > 0) || !Number.isFinite(divine)) continue;
    out.set(id, { cost, bound: bound as Bound, pricesOf, divine });
  }
  return out;
}

/** How long the library waits for the server's costs before it shows the recorded ones. */
const FETCH_MS = 5_000;

/** The server's costs, or null when it can't be reached in time or answers anything but 200. */
export async function fetchLiveCosts(ms = FETCH_MS): Promise<LiveCosts | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch('/api/recipes', { signal: ctl.signal });
    if (!res.ok) return null;
    return readLiveCosts(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** The recipes with each grade the server priced carrying that cost; the saved plan's link and craft are kept. */
export function withLive(recipes: readonly Recipe[], live: LiveCosts | null): readonly Recipe[] {
  if (!live || live.size === 0) return recipes;
  return recipes.map((r) => {
    let grades: Record<string, GradeRecord> | null = null;
    for (const [g, rec] of Object.entries(r.grades)) {
      const c = live.get(`${r.id}/${g}`);
      if (!c) continue;
      grades ??= { ...r.grades };
      grades[g] = { ...rec, ...c };
    }
    return grades ? { ...r, grades } : r;
  });
}
