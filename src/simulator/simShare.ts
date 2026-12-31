// A simulated item as a link (/simulator/?i=…): the base, its level and rarity, and each modifier with its tier, its
// flags and the numbers it rolled. A link is UNTRUSTED input (anyone can paste one): it decodes field by field against
// the game data, and anything that is not an item this base can hold decodes to null. Decoding never throws.
import type { AffixType, PatchData, PlacedMod, Rarity } from '../../packages/engine/src/types.ts';
import { comesFractured } from '../../packages/engine/src/comesFractured.ts';
import { sideCap } from '../../packages/engine/src/item.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import type { SimItem } from './sim.ts';

export const SIM_PARAM = 'i';

type WireMod = [string, string, number, number[]];
interface Wire { v: 1; b: string; n: string; l: number; r: 'n' | 'm' | 'r'; p: WireMod[]; s: WireMod[] }

const toB64 = (s: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string): string => new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

export function encodeSim(sim: SimItem): string {
  const mod = (p: PlacedMod): WireMod => [p.modId, p.tierName, (p.fractured ? 1 : 0) | (p.desecrated ? 2 : 0), [...(sim.rolls[p.modId] ?? [])]];
  const s = sim.state;
  const wire: Wire = { v: 1, b: s.base.id, n: sim.baseName, l: s.level, r: s.rarity === 'normal' ? 'n' : s.rarity === 'magic' ? 'm' : 'r', p: s.prefixes.map(mod), s: s.suffixes.map(mod) };
  return toB64(JSON.stringify(wire));
}

const MAX_LINK = 4000;

export function decodeSim(payload: string, data: PatchData): SimItem | null {
  try {
    if (!payload || payload.length > MAX_LINK) return null;
    const w = JSON.parse(fromB64(payload)) as Partial<Wire>;
    if (w.v !== 1 || typeof w.b !== 'string' || typeof w.n !== 'string') return null;
    const base = data.bases.get(w.b);
    if (!base || !(base.bases ?? []).includes(w.n)) return null;
    const level = typeof w.l === 'number' && Number.isInteger(w.l) && w.l >= 1 && w.l <= 100 ? w.l : null;
    if (level === null) return null;
    const rarity: Rarity | undefined = w.r === 'n' ? 'normal' : w.r === 'm' ? 'magic' : w.r === 'r' ? 'rare' : undefined;
    if (!rarity || !Array.isArray(w.p) || !Array.isArray(w.s)) return null;
    const cap = (side: AffixType): number => sideCap(base, rarity, side);
    const rolls: Record<string, number[]> = {};
    const families = new Set<string>();
    let desecrated = 0, fractured = 0;
    const read = (list: unknown[], side: AffixType): PlacedMod[] | null => {
      if (list.length > cap(side)) return null;
      const out: PlacedMod[] = [];
      for (const raw of list) {
        if (!Array.isArray(raw) || typeof raw[0] !== 'string' || typeof raw[1] !== 'string') return null;
        const [id, tierName, flags, values] = raw as [string, string, unknown, unknown];
        const pools = [base.pools.normal, base.pools.essence, base.pools.desecrated];
        if (!pools.some((p) => (side === 'prefix' ? p.prefixes : p.suffixes).includes(id))) return null;
        const mod = data.mods.get(id);
        const tier = mod?.tiers.find((t) => t.name === tierName);
        if (!mod || !tier || tier.ilvl > level || rolls[id]) return null;
        for (const f of familiesOf(mod)) { if (families.has(f)) return null; families.add(f); }
        const fl = typeof flags === 'number' ? flags : 0;
        // One mod at most is locked by an orb; one that comes fractured (the Breach essence's) can sit beside it.
        const comes = comesFractured(mod);
        if (fl & 1 && !comes) fractured += 1;
        if (fl & 2 || mod.source === 'desecrated') desecrated += 1;
        // Each number inside its tier's range (as magnitudes), else the link is not one this page wrote.
        const nums: unknown[] = Array.isArray(values) ? values : [];
        if (nums.length !== tier.ranges.length) return null;
        rolls[id] = tier.ranges.map((r, i) => {
          const v = nums[i];
          const lo = Math.min(Math.abs(r[0] ?? 0), Math.abs(r[1] ?? r[0] ?? 0)), hi = Math.max(Math.abs(r[0] ?? 0), Math.abs(r[1] ?? r[0] ?? 0));
          if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Error('roll out of range');
          return v;
        });
        out.push({ modId: id, tierName, ...(fl & 1 || comes ? { fractured: true } : {}), ...(fl & 2 || mod.source === 'desecrated' ? { desecrated: true } : {}) });
      }
      return out;
    };
    const prefixes = read(w.p, 'prefix');
    const suffixes = read(w.s, 'suffix');
    if (!prefixes || !suffixes || fractured > 1 || desecrated > 1) return null;
    if (rarity === 'normal' && prefixes.length + suffixes.length > 0) return null;
    return {
      state: { base, level, rarity, prefixes, suffixes, ...(desecrated ? { desecrated: true } : {}) },
      baseName: w.n, rolls,
    };
  } catch {
    return null;
  }
}
