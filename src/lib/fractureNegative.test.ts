import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { runSolve } from './solve.ts';

// Found 2026-12-07 on the live site: a fracture-first plan for the top build's finished Absent Amulet showed a total of
// about −6.6e17 ex, and as the cheapest plan it was the one drawn. Its step 2 (from the Rare with Spirit, the Perfect
// Essence defences mod and a fractured +3 Projectile, aiming for the desecrated Quality of all Skills) went wrong only
// at that day's Chaos Orb price (32.3 ex): phase A's exact solve (markovExactPhaseA.ts) returned negative values,
// which no craft can cost (every move costs something). It now falls back to the sweeps, as it does on any chain it
// cannot settle.
// That day's price sheet as the live site served it (kept as a fixture: the shipped one moves daily, and the frozen one
// does not reach the fault).
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('src/lib/__fixtures__/prices-2026-12-07') };
const t = (id: string) => ({ modId: `Amulets/${id}`, tierDisplay: 1 });
const spirit = t('BaseSpirit'), pe = t('PerfectEssence_AllDefences'), proj = t('GlobalIncreaseProjectileSkillGemLevel'), q = t('Desecrated_GlobalSkillGemQuality');
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };

describe('a fracture-first step 2 never costs less than nothing', () => {
  it('prices the Absent Amulet\'s last step at a real, positive cost', () => {
    const item = { baseId: 'Amulets_2p2s', level: 82, rarity: 'rare' as const, prefixes: [spirit, pe], suffixes: [{ ...proj, fractured: true }] };
    const m = runSolve(eng, { kind: 'item', item, targets: [spirit, pe, proj, q], runes: [], effort, spare: { prefixes: 0, suffixes: 0 } }).markov;
    expect(m.feasible).toBe(true);
    expect(m.expectedCost).toBeGreaterThan(0);
    expect(Number.isFinite(m.expectedCost)).toBe(true);
    for (const n of m.nodes) if (n.expectedCost !== undefined) expect(n.expectedCost).toBeGreaterThanOrEqual(0);
  }, 300_000);
});
