import { describe, expect, it } from 'vitest';
import { FROZEN_PATCH_DIR, loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { optimizeItemMarkov } from './engine.ts';

// A player's held Quarterstaff (2026-11-18), step 2 of the home page's prefixes-first order: a Rare with
// tier 1 fire, cold and lightning, wanting four tier 1 suffixes (Serle's Triumph allows the fourth). Its
// plan's chain has one 53,817-state loop that GMRES(60) stalled on at 4% of its right-hand side, so phase A
// fell back to sweeps capped at 10M: hours, with the bar at 42%. The deflated solve (sparseSolve.ts) settles
// it in ~400 iterations, and phase A finishes exactly.
describe('a craft whose plan has a 53,817-state loop', () => {
  it('solves phase A exactly instead of falling back to sweeps', () => {
    // A player's 0.5 item, solved on 0.5.5's data (FROZEN_PATCH_DIR): the loop is that craft's.
    const data = loadShippedPatch(FROZEN_PATCH_DIR);
    // The shipped sheet, as the player had it: the loop is the plan's. It asserts no cost, so the day the
    // sheet stops making that loop this still passes. No gated moves and no pre-sweeps: this pins the exact
    // phase A of the plain solve, and a fallback to sweeps would run out the clock (bound not exact).
    const prices = loadPrices('data/patches/0.5.0');
    const B = 'Quarterstaves';
    const t1 = (ids: string[]) => ids.map((m) => ({ modId: `${B}/${m}`, tierDisplay: 1 }));
    const pre = t1(['LocalFireDamage', 'LocalColdDamage', 'LocalLightningDamage']);
    const suf = t1(['LocalBaseCriticalStrikeChance', 'LocalCriticalStrikeMultiplier', 'GlobalIncreaseMeleeSkillGemLevelWeapon', 'LocalIncreasedAttackSpeed']);
    const r = optimizeItemMarkov({ data, prices },
      { baseId: B, level: 82, rarity: 'rare', prefixes: pre, suffixes: [], runes: ['serles-triumph'] },
      [...pre, ...suf],
      { whittling: false, fractureOrb: false, sweepsBeforeExact: 0, maxMillis: 240_000, maxIters: 10_000_000 });
    expect(r.bound).toBe('exact');
  }, 300_000);
});
