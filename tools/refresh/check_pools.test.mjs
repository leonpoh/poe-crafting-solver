import { describe, it, expect } from 'vitest';
import { checkPools, spawnsOn } from './check_pools.mjs';

const sw = (...pairs) => pairs.map(([tag, weight]) => ({ tag, weight }));

describe('check_pools', () => {
  it('reads a spawn list the game way: the first tag the base carries decides', () => {
    const mod = { spawn_weights: sw(['talisman', 0], ['weapon', 1], ['default', 0]) };
    expect(spawnsOn(mod, ['talisman', 'weapon', 'default'])).toBe(false);
    expect(spawnsOn(mod, ['bow', 'weapon', 'default'])).toBe(true);
    expect(spawnsOn(mod, ['ring', 'default'])).toBe(false);
  });

  it('flags a desecrated mod the game rolls on a base and the shipped pool lacks', () => {
    const repoeMods = {
      Life1: { domain: 'item', generation_type: 'prefix', spawn_weights: sw(['weapon', 1]), groups: ['Life'] },
      AbyssA: { domain: 'desecrated', generation_type: 'suffix', spawn_weights: sw(['trap', 1], ['ulaman_mod', 1]), groups: ['A'] },
      AbyssB: { domain: 'desecrated', generation_type: 'prefix', spawn_weights: sw(['weapon', 1], ['kurgal_mod', 1]), groups: ['B'] },
    };
    const repoeBases = { T: { domain: 'item', name: 'Basket Trap', tags: ['trap', 'weapon', 'default'] } };
    const mods = [
      { id: 'Traps/Life', type: 'prefix', family: 'Life', tags: [], tiers: [{}] },
      { id: 'Traps/Desecrated_A', type: 'suffix', family: 'A', tags: ['ulaman_mod'], tiers: [{}] },
    ];
    const base = (desecrated) => [{
      id: 'Traps', category: 'Traps', bases: ['Basket Trap'],
      pools: { normal: { prefixes: ['Traps/Life'], suffixes: [] }, desecrated },
    }];
    const short = checkPools(repoeMods, repoeBases, mods, base({ prefixes: [], suffixes: ['Traps/Desecrated_A'] }));
    expect(short).toHaveLength(1);
    expect(short[0]).toMatch(/Traps: desecrated pool 1 mods, the game data 2; missing AbyssB/);
    mods.push({ id: 'Traps/Desecrated_B', type: 'prefix', family: 'B', tags: ['kurgal_mod'], tiers: [{}] });
    expect(checkPools(repoeMods, repoeBases, mods,
      base({ prefixes: ['Traps/Desecrated_B'], suffixes: ['Traps/Desecrated_A'] }))).toEqual([]);
  });
});
