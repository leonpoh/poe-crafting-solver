import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { EXAMPLES } from './examples.ts';
import { RECIPES, recipeCraft } from './recipes.ts';

// LIB-3: "Try an example" reads the library's list, and every example opens as a whole craft on its base.
const data = loadShippedPatch('data/patches/0.5.0');

describe('example crafts', () => {
  it('are the library recipes that name an example grade, the same objects', () => {
    expect(EXAMPLES.length).toBeGreaterThanOrEqual(4);
    for (const ex of EXAMPLES) expect(RECIPES).toContain(ex);
  });
  for (const ex of EXAMPLES) {
    it(`${ex.title} opens on ${ex.base} with every mod`, () => {
      const c = recipeCraft(data, ex, ex.example);
      expect(data.bases.get(c.baseId)?.bases).toContain(ex.base);
      expect(c.targets.map((t) => t.modId)).toEqual(ex.mods);
    });
  }
});
