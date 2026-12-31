// Profit crafts, from typed trade prices (the maintainer's call, 2026-12-18; server/profitListings.mjs): crafts players
// worked out in the planner and priced on the trade site, that cost less to make than they sell for. Each comes with
// its saved plan and its cost, read by the server off that plan with the white base the link pays for. Everything the
// server sends is read strictly.
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { Bound } from './recipes.ts';
import { playerEntry, type Entry } from './libraryBrowse.ts';
import { cleanSpec, type SellSpec } from '../lib/sellPrice.ts';

/** One listed craft as the server sends it. */
export interface ListedCraft {
  /** The server's id for it (a hash of its spec). */
  readonly id: string;
  /** The finished item its price is for (sellPrice.ts): the shared price list's key. */
  readonly spec: SellSpec;
  /** The saved plan's id (share.ts), and its link's craft code, which opening it uses. */
  readonly share: string;
  readonly craft: string;
  /** When it was listed. */
  readonly at: number;
  /** What its link pays for the white base, in divine orbs: part of `cost`. */
  readonly baseDiv: number;
  /** The whole craft's cost, white base and finish included, in exalted orbs, at the prices of `pricesOf`. */
  readonly cost: { readonly cost: number; readonly bound: Bound; readonly pricesOf: string; readonly divine: number };
}

const SHARE = /^[A-Za-z0-9_-]{22}$/;
const CODE = /^[A-Za-z0-9_-]{1,20000}$/;
const BOUNDS: readonly Bound[] = ['exact', 'lower', 'upper'];
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** The server's list, read strictly: anything that isn't a listed craft is left out. Never throws. */
export function readListed(x: unknown): ListedCraft[] {
  const o = x as Record<string, unknown> | null;
  if (!o || !Array.isArray(o.crafts)) return [];
  const out: ListedCraft[] = [];
  for (const c of (o.crafts as unknown[]).slice(0, 2000)) {
    const r = c as Record<string, unknown> | null;
    if (!r || typeof r.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(r.id)) continue;
    if (typeof r.share !== 'string' || !SHARE.test(r.share) || typeof r.craft !== 'string' || !CODE.test(r.craft)) continue;
    const spec = cleanSpec(r.spec);
    const k = r.cost as Record<string, unknown> | null;
    if (!spec || !k || !num(k.cost) || k.cost < 0 || !BOUNDS.includes(k.bound as Bound) || !num(k.divine) || !(k.divine > 0)) continue;
    if (typeof k.pricesOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(k.pricesOf) || !num(r.at) || !num(r.baseDiv) || !(r.baseDiv > 0)) continue;
    out.push({
      id: r.id, spec, share: r.share, craft: r.craft, at: r.at, baseDiv: r.baseDiv,
      cost: { cost: k.cost, bound: k.bound as Bound, pricesOf: k.pricesOf, divine: k.divine },
    });
  }
  return out;
}

/** The list from the server; null when it can't be reached. */
export async function fetchListed(): Promise<ListedCraft[] | null> {
  try {
    const res = await fetch('/api/profit', { cache: 'no-store' });
    return res.ok ? readListed(await res.json()) : null;
  } catch { return null; }
}

/** The Profit crafts page's key for a listed craft: its own, apart from the library's crafts. */
export const listedKey = (id: string): string => `listed:${id}`;

/**
 * The listed crafts of this league as library entries (libraryBrowse.ts `playerEntry`), each opening its saved plan;
 * one today's game data no longer reads whole is left out. Its one grade's cost is the server's: the whole craft, white
 * base included, which is what the page's cost card and its "Sell it?" card count (SimpleApp `craftTotal`).
 */
export function listedEntries(data: PatchData, listed: readonly ListedCraft[], league: string | undefined): Entry[] {
  const out: Entry[] = [];
  for (const c of listed) {
    if (league !== undefined && c.spec.league !== league) continue;
    const day = new Date(c.at).toISOString().slice(0, 10);
    const e = playerEntry(data, { id: c.id, craft: c.craft, cost: c.cost, opens: 0, first: day, history: [] });
    if (e) out.push({ ...e, key: listedKey(c.id) });
  }
  return out;
}
