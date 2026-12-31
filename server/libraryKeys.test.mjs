import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { loadPatch } from '../packages/engine/src/loadPatch.ts';
import { contentHash, dataHash, KEPT_AS, libraryKey } from './library.mjs';

// The daggers' weights changed on 2026-12-30, and patch 1.0.1's the rings', amulets' and sceptres': their kept plans start
// over, every other one stays.
describe('the kept plans after the daggers\' published weights and patch 1.0.1', () => {
  const shipped = contentHash(['data/patches/0.5.0/mods.json', 'data/patches/0.5.0/base_items.json']);
  const white = (baseId) => ({ kind: 'lab', from: { baseId, level: 82 }, targets: [] });

  it('keeps the shipped data under the hash the other plans were kept by', () => {
    expect(KEPT_AS[shipped]).toBeDefined();
    expect(dataHash()).toBe(KEPT_AS[shipped]);
  });

  it('starts over every ring, amulet and sceptre row the data has', () => {
    const ids = [...loadPatch('data/patches/0.5.0').bases.keys()].filter((id) => /^(Rings|Amulets|Sceptres)(_|$)/.test(id));
    expect(ids.length).toBeGreaterThan(10);
    const plain = (id) => createHash('sha256').update(JSON.stringify(white(id))).update('d').digest('hex').slice(0, 32);
    for (const id of ids) expect(libraryKey(white(id), 'd'), id).not.toBe(plain(id));
  });

  it("gives a dagger's craft a key of its own, from white, held or bought, and no other craft", () => {
    const old = (req, data) => createHash('sha256').update(JSON.stringify(req)).update(data).digest('hex').slice(0, 32);
    const item = { baseId: 'Daggers', level: 82, rarity: 'rare', prefixes: [], suffixes: [] };
    for (const req of [white('Daggers'), { kind: 'item', item, targets: [] }, { kind: 'lab', from: { item }, targets: [] }]) expect(libraryKey(req, 'd')).not.toBe(old(req, 'd'));
    for (const id of ['Bows', 'toString']) expect(libraryKey(white(id), 'd')).toBe(old(white(id), 'd'));
  });
});
