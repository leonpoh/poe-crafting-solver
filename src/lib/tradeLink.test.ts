import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadPatch } from '../../packages/engine/src/index.ts';
import { TABLET_CATEGORY } from '../../packages/engine/src/types.ts';
import { FULL_USES, tradeUrl } from './tradeLink';

const query = (url: string): unknown =>
  JSON.parse(decodeURIComponent(new URL(url).search.replace(/^\?q=/, '')));

describe('tradeUrl — a search the player clicks', () => {
  it('names the league and base, asks for an unused tablet with every modifier at once, instant buyout, cheapest first', () => {
    const url = tradeUrl({
      league: 'Forbidden Rites',
      baseName: 'Ritual Tablet',
      require: [FULL_USES],
      stats: [{ ids: ['explicit.stat_1'] }, { ids: ['explicit.stat_2'] }],
    });
    expect(url.startsWith('https://www.pathofexile.com/trade2/search/poe2/Forbidden%20Rites?q=')).toBe(true);
    expect(query(url)).toEqual({
      query: {
        status: { option: 'securable' }, // the trade site's "Instant Buyout"
        type: 'Ritual Tablet',
        stats: [{
          type: 'and', disabled: false,
          filters: [
            { id: 'pseudo.pseudo_number_of_uses_remaining', value: { min: 10 }, disabled: false }, // all 10 uses left
            { id: 'explicit.stat_1', disabled: false }, { id: 'explicit.stat_2', disabled: false },
          ],
        }],
        filters: { misc_filters: { filters: { mirrored: { option: 'false' }, sanctified: { option: 'false' } } } },
      },
      sort: { price: 'asc' },
    });
  });

  it('asks for ANY of a modifier’s ids when the data has more than one', () => {
    const url = tradeUrl({
      league: 'L', baseName: 'Overseer Tablet', require: [FULL_USES],
      stats: [{ ids: ['a'] }, { ids: ['b', 'c'], ambiguous: true }],
    });
    const q = query(url) as { query: { stats: { type: string; filters: unknown[]; value?: unknown }[] } };
    expect(q.query.stats).toHaveLength(2);
    expect(q.query.stats[0]!.type).toBe('and');
    expect(q.query.stats[1]).toEqual({
      type: 'count', value: { min: 1 }, disabled: false,
      filters: [{ id: 'b', disabled: false }, { id: 'c', disabled: false }],
    });
  });

  it('asks for an unused tablet of that base when no modifier is named', () => {
    const q = query(tradeUrl({ league: 'L', baseName: 'Temple Tablet', require: [FULL_USES], stats: [] })) as { query: Record<string, unknown> };
    expect(q.query['stats']).toEqual([{ type: 'and', filters: [FULL_USES], disabled: false }]);
    expect(q.query['type']).toBe('Temple Tablet');
  });

  it('asks for a plain tablet only when told to — Normal, unused, instant buyout', () => {
    const plain = query(tradeUrl({ league: 'L', baseName: 'Ritual Tablet', rarity: 'normal', require: [FULL_USES], stats: [] })) as { query: Record<string, unknown> };
    expect(plain.query['filters']).toEqual({ type_filters: { filters: { rarity: { option: 'normal' } } }, misc_filters: { filters: { mirrored: { option: 'false' }, sanctified: { option: 'false' } } } });
    expect(plain.query['stats']).toEqual([{ type: 'and', filters: [FULL_USES], disabled: false }]);
    expect(plain.query['status']).toEqual({ option: 'securable' });
    const any = query(tradeUrl({ league: 'L', baseName: 'Ritual Tablet', require: [FULL_USES], stats: [] })) as { query: Record<string, unknown> };
    expect(any.query['filters']).not.toHaveProperty('type_filters');
  });

  it('asks for a white base of that class at or above an item level', () => {
    const q = query(tradeUrl({ league: 'L', category: 'armour.boots', rarity: 'normal', minItemLevel: 82, stats: [] })) as { query: Record<string, unknown> };
    expect(q.query['filters']).toEqual({
      type_filters: { filters: { category: { option: 'armour.boots' }, rarity: { option: 'normal' }, ilvl: { min: 82 } } },
      misc_filters: { filters: { mirrored: { option: 'false' }, sanctified: { option: 'false' } } },
    });
  });

  // A Corrupted item takes no currency (pasteItem.ts refuses one), so an item bought to craft on must not be one.
  // A white base is often sold corrupted for its implicit or sockets, and cheapest first lists it at the top.
  it('leaves Corrupted items out of a search for an item to craft on', () => {
    const q = query(tradeUrl({ league: 'L', category: 'armour.boots', rarity: 'normal', minItemLevel: 82, craftable: true, stats: [] })) as { query: Record<string, unknown> };
    expect(q.query['filters']).toEqual({
      type_filters: { filters: { category: { option: 'armour.boots' }, rarity: { option: 'normal' }, ilvl: { min: 82 } } },
      misc_filters: { filters: { corrupted: { option: 'false' }, mirrored: { option: 'false' }, sanctified: { option: 'false' } } },
    });
    const bare = query(tradeUrl({ league: 'L', category: 'weapon.wand', craftable: true, stats: [] })) as { query: Record<string, unknown> };
    expect(bare.query['filters']).toEqual({
      type_filters: { filters: { category: { option: 'weapon.wand' } } },
      misc_filters: { filters: { corrupted: { option: 'false' }, mirrored: { option: 'false' }, sanctified: { option: 'false' } } },
    });
    // The finished item is another matter: a corrupted one is still that item, so its search keeps them.
    const done = query(tradeUrl({ league: 'L', category: 'weapon.wand', rarity: 'nonunique', stats: [] })) as { query: { filters: Record<string, unknown> } };
    // A mirrored or sanctified one is not: it sells for something else.
    expect(done.query.filters['misc_filters']).toEqual({ filters: { mirrored: { option: 'false' }, sanctified: { option: 'false' } } });
  });
});

describe('the shipped trade ids', () => {
  const file = JSON.parse(readFileSync('data/tablets/trade-stats.json', 'utf8')) as {
    readonly stats: Record<string, { readonly ids: string[]; readonly ambiguous?: boolean }>;
    readonly untraded?: readonly string[];
  };
  const data = loadPatch('data/patches/0.5.0');

  it('covers every tablet modifier, and nothing else (a modifier with no known id is listed as untraded)', () => {
    const mods = [...data.bases.values()]
      .filter((b) => b.category === TABLET_CATEGORY)
      .flatMap((b) => [...b.pools.normal.prefixes, ...b.pools.normal.suffixes]);
    expect([...Object.keys(file.stats), ...(file.untraded ?? [])].sort()).toEqual([...new Set(mods)].sort());
    // Only a tablet modifier Exiled Exchange 2 does not list yet may be untraded (one, 2026-12-12).
    expect((file.untraded ?? []).length).toBeLessThanOrEqual(1);
  });

  it('gives each one at least one id, and marks the ones that cover several wordings', () => {
    for (const [id, stat] of Object.entries(file.stats)) {
      expect(stat.ids.length, id).toBeGreaterThan(0);
      for (const trade of stat.ids) expect(trade, id).toMatch(/^explicit\.stat_\d+$/);
      expect(stat.ambiguous ?? false, id).toBe(stat.ids.length > 1);
    }
  });
});
