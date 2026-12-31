import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { baseNameIndex, findBase } from './baseLookup.ts';
import { FROZEN_PATCH_DIR, loadPatch, loadShippedPatch } from './loadPatch.ts';

const former = (JSON.parse(readFileSync('data/former-base-names.json', 'utf8')) as { names: Record<string, string[]> }).names;

// Players hold items whose base the shipped data no longer names (a Pious Sceptre, a Dart Trap).
describe('base names an earlier patch had', () => {
  const shipped = loadShippedPatch('data/patches/0.5.0');
  const index = baseNameIndex(shipped, former);

  it('all still lead to a row', () => {
    const lost = [...loadPatch(FROZEN_PATCH_DIR).bases.values()].flatMap((b) => b.bases ?? []).filter((name) => findBase(index, name).ids.length === 0);
    expect(lost).toEqual([]);
  });

  it('name rows the shipped data has, and never a name it still uses', () => {
    const now = baseNameIndex(shipped);
    expect(Object.keys(former).filter((id) => !shipped.bases.has(id))).toEqual([]);
    expect(Object.values(former).flat().filter((name) => findBase(now, name).ids.length > 0)).toEqual([]);
  });
});
