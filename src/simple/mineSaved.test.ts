// A craft worked out in the planner can be saved to My crafts (2026-12-05 review: My crafts said "press Save on a
// craft", but only the library's cards had a Save button).
import { beforeEach, describe, expect, it } from 'vitest';
import { mineKey, readSaved, toggleMine, writeSaved } from './libraryBrowse.ts';

describe('saving a planner craft to My crafts', () => {
  beforeEach(() => localStorage.clear());
  const craft = { craft: 'abc_DEF-123', title: 'Bladed Shoes: Movement Speed', base: 'Bladed Shoes', patch: '0.5.0', today: '2026-12-05' };

  it('keeps it under its own key, with its link code, and a second press forgets it', () => {
    expect(toggleMine(craft)).toEqual({ saved: true, kept: true });
    const [row] = readSaved();
    expect(row).toMatchObject({ key: mineKey(craft.craft), title: craft.title, craft: craft.craft });
    expect(row!.key.startsWith('mine:')).toBe(true);
    expect(toggleMine(craft)).toEqual({ saved: false, kept: true });
    expect(readSaved()).toEqual([]);
  });

  it('keeps the saved plan it was opened from, and drops a malformed one (2026-12-30)', () => {
    const plan = 'AbCdEfGhIjKlMnOpQrStUv';
    toggleMine({ ...craft, plan });
    expect(readSaved()[0]!.plan).toBe(plan);
    writeSaved([{ ...readSaved()[0]!, plan: '../x' }]);
    expect(readSaved()[0]).toMatchObject({ craft: craft.craft });
    expect(readSaved()[0]!.plan).toBeUndefined();
  });
});
