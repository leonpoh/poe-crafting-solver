// A/B of move building (packages/optimizer/src/rustSpace.ts): with the shadow on, every move family the Rust port
// has is worked out both ways on whole crafts, and a single outcome, its order or the last bit of its probability
// that differs throws. The move checker (scripts/moves-dump.mts, RUST_SHADOW=1) runs the same over the speed
// bench's crafts.

import { afterEach, describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { setRustMoves, setRustShadow, shadowChecks, shadowFailures } from '../../packages/optimizer/src/rustSpace.ts';
import { setWhittleCheck } from '../../packages/optimizer/src/markovWhittleCheck.ts';
import { planPrint } from '../../scripts/speed-bench-plan.mts';
import { runSolve, type SolveRequest } from './solve.ts';
import { ON_THE_MARK } from './stateWords.ts';
import { CASES } from '../../scripts/speed-bench-cases.mts';

const data = loadShippedPatch('data/patches/0.5.0');
// The frozen sheet prices every currency (Whittling, Fracturing...), so every ported family is reached.
const prices = loadFrozenPrices();
const eng = { data, prices };
const div = prices.currency.divine!;
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };
const amulet = (id: string) => ({ modId: `Amulets/${id}`, tierDisplay: 2 });
const wand = (id: string) => ({ modId: `Wands/${id}`, tierDisplay: 1 });

afterEach(() => { setRustShadow(false); setRustMoves(undefined); setWhittleCheck(undefined); });

describe('the Rust move building works out every ported move as the TypeScript does', () => {
  it('a white Amulet\'s step 1 and a held Wand\'s step 2', () => {
    shadowChecks.clear();
    shadowFailures.length = 0;
    setRustShadow(true);
    // The held Wand's omen pays nowhere, so the skip check (markovWhittleCheck.ts) would leave its moves unbuilt.
    setWhittleCheck(false);
    const step1: SolveRequest = {
      kind: 'lab', from: { baseId: 'Amulets', level: 82 }, targets: [amulet('IncreasedLife')], effort,
      spare: { prefixes: 2, suffixes: 3 }, excluded: ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'], baseCost: div,
    };
    expect(Number.isFinite(runSolve(eng, step1).markov?.expectedCost)).toBe(true);
    const held: SolveRequest = {
      kind: 'item', effort, spare: { prefixes: 2, suffixes: 2 },
      item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [wand('WandMoreSpellDamage')], suffixes: [] },
      targets: [wand('WandMoreSpellDamage'), wand('IncreasedCastSpeed')],
    };
    expect(Number.isFinite(runSolve(eng, held).markov?.expectedCost)).toBe(true);
    // A difference throws, but a solve may catch it and carry on: every one is also recorded.
    expect(shadowFailures).toEqual([]);
    // Every family the port has, reached: a family never asked would pass unchecked.
    for (const family of ['add', 'remove', 'light', 'chaos', 'two adds', 'alchemy', 'whittled chaos', 'bone', 'mark', 'fracture', 'moves']) {
      expect(shadowChecks.get(family) ?? 0, family).toBeGreaterThan(0);
    }
  }, 300_000);

  it('a held item that already bears the Mark of the Abyssal Lord, full and with room, the Fracturing Orb weighed', () => {
    shadowChecks.clear();
    shadowFailures.length = 0;
    const boots = (id: string, tierDisplay: number) => ({ modId: `Boots_dex_int/${id}`, tierDisplay });
    const held = (extra: ReturnType<typeof boots>[], keep = false): SolveRequest => ({
      kind: 'item', effort,
      item: {
        baseId: 'Boots_dex_int', level: 82, rarity: 'rare', prefixes: [boots('MovementVelocity', 1), boots('PerfectEssence_EssenceAbyss', 1), ...extra.slice(0, 1)],
        suffixes: [boots('FireResistance', 1), ...extra.slice(1)],
      },
      targets: [boots('MovementVelocity', 2), boots('FireResistance', 3), boots('IncreasedLife', 4), ...(keep ? [boots('PerfectEssence_EssenceAbyss', 1)] : [])],
    });
    // The last one asks to keep the Mark: a target's position, not an unwanted mod's.
    const crafts = [held([]), held([boots('IncreasedMana', 5), boots('ColdResistance', 3), boots('Intelligence', 6)]), held([], true)];
    const prints = (): string[] => crafts.map((c) => {
      const r = runSolve(eng, c).markov;
      expect(Number.isFinite(r?.expectedCost)).toBe(true);
      return `${r.expectedCost} ${r.bound} ${JSON.stringify(r.routes ? planPrint(r.routes, r.routes.restartIdx) : undefined)}`;
    });
    setRustShadow(true);
    const shadowed = prints();
    expect(shadowFailures).toEqual([]);
    expect(shadowChecks.get('moves') ?? 0).toBeGreaterThan(0);
    // The bone that replaces the Mark is in the plan, so its gate was walked.
    expect(runSolve(eng, crafts[0]!).markov.nodes.some((nd) => nd.action?.includes(ON_THE_MARK) === true)).toBe(true);
    setRustShadow(false);
    setRustMoves(false);
    const ts = prints();
    setRustMoves(true);
    expect(prints()).toEqual(ts);
    expect(shadowed).toEqual(ts);
  }, 300_000);

  it('a boss omen\'s draw beside a mod that already keeps the wanted one off (a Bow\'s Attack Speed with a Companion)', () => {
    shadowChecks.clear();
    shadowFailures.length = 0;
    setRustShadow(true);
    const bow: SolveRequest = {
      kind: 'lab', from: { baseId: 'Bows', level: 82 }, targets: [{ modId: 'Bows/Desecrated_CompanionDamage_2', tierDisplay: 1 }], effort,
      spare: { prefixes: 2, suffixes: 2 }, baseCost: div,
    };
    expect(Number.isFinite(runSolve(eng, bow).markov?.expectedCost)).toBe(true);
    expect(shadowFailures).toEqual([]);
    expect(shadowChecks.get('boss bone') ?? 0).toBeGreaterThan(0);
  }, 300_000);

  it('the speed bench\'s coverage crafts, which between them play every move', () => {
    shadowChecks.clear();
    shadowFailures.length = 0;
    setRustShadow(true);
    // All but the Lock's orbs (a long solve whose moves the other crafts already build).
    for (const c of CASES.filter((x) => x.name !== 'lock-orbs')) {
      expect(Number.isFinite(runSolve({ data, prices: c.prices(prices) }, c.req(div)).markov?.expectedCost), c.name).toBe(true);
    }
    expect(shadowFailures).toEqual([]);
    for (const family of ['essence', 'perfect essence', 'contempt', 'boss bone', 'forgemark', 'forgemarks', 'bloodmark', 'moves']) {
      expect(shadowChecks.get(family) ?? 0, family).toBeGreaterThan(0);
    }
  }, 300_000);

  it('the moves the Rust builds give every coverage craft the same cost, plan and spend per currency, bit for bit', () => {
    const solveAll = (rust: boolean): string[] => {
      setRustMoves(rust);
      // In one go, as the bench runs them: a craft after another reads odds the Rust wrote at a new place.
      return CASES.map((c) => {
        const r = runSolve({ data, prices: c.prices(prices) }, c.req(div)).markov;
        const plan = r.routes ? planPrint(r.routes, r.routes.restartIdx) : undefined;
        return `${c.name} ${r.expectedCost} ${r.bound} ${JSON.stringify(plan)}`;
      });
    };
    const ts = solveAll(false);
    expect(solveAll(true)).toEqual(ts);
  }, 300_000);
});
