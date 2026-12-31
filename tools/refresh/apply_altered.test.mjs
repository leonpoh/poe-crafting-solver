import { describe, it, expect } from 'vitest';
import { ALTERED_ASSUMED_WEIGHT, ALTERED_TAG, alteredFor, build } from './apply_altered.mjs';

// The Altered Collarbone builder on a hand-made RePoE: which otherworldly mods a base takes.
const mod = (spawn, extra = {}) => ({
  domain: 'desecrated', generation_type: 'suffix', type: 'X', groups: ['X'], name: 'of Esh', required_level: 1,
  stats: [{ id: 's', min: 1, max: 2 }], text: '+(1-2) to Thing', implicit_tags: [], spawn_weights: spawn, ...extra,
});
const ringOnly = mod([{ tag: 'amulet', weight: 0 }, { tag: 'belt', weight: 0 }, { tag: ALTERED_TAG, weight: 1 }, { tag: 'default', weight: 0 }]);
const ordinary = mod([{ tag: 'ring', weight: 1 }, { tag: 'default', weight: 0 }]);

describe('an otherworldly modifier', () => {
  it('is one that spawns only once the bone\'s tag is added, read first-tag-wins', () => {
    const repoe = { ringOnly, ordinary, normalDomain: { ...ringOnly, domain: 'item' } };
    const onRing = alteredFor(repoe, new Set(['ring', 'default'])).map(([rid]) => rid);
    expect(onRing).toEqual(['ringOnly']); // not the ordinary carved mod, not an item-domain one
    expect(alteredFor(repoe, new Set(['amulet', 'default']))).toEqual([]); // the amulet entry says no
  });

  it('goes into the base\'s altered pool as a desecrated mod that nothing draws by', () => {
    const { mods, pools } = build({ GenesisTreeRingOnly: ringOnly }, { r: { name: 'Gold Ring', tags: ['ring', 'default'] } },
      [{ id: 'Rings', category: 'Rings', bases: ['Gold Ring'] }, { id: 'Helmets_int', category: 'Helmets', bases: ['Gold Ring'] }]);
    expect(pools.get('Rings')).toEqual({ prefixes: [], suffixes: ['Rings/Altered_RingOnly'] });
    expect(pools.has('Helmets_int')).toBe(false); // an Altered Collarbone desecrates jewellery only
    expect(mods[0]).toMatchObject({ source: 'desecrated', bone: 'altered', tiers: [{ weight: ALTERED_ASSUMED_WEIGHT, ilvl: 1 }] });
  });
});
