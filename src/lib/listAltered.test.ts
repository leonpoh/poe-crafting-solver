import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listAltered, listDesecrated } from './engine.ts';

// The simple page's mod search lists the Altered Collarbone's Genesis Tree mods, marked with their bone (the
// solver plans them with it). Tested on the data the browser downloads.
const data = loadShippedPatch('data/patches/0.5.0');

describe('listAltered', () => {
  it('lists each jewellery base’s otherworldly mods, marked as the Altered Collarbone’s', () => {
    expect(listAltered(data, 'Amulets')).toHaveLength(4);
    expect(listAltered(data, 'Rings')).toHaveLength(16);
    expect(listAltered(data, 'Belts')).toHaveLength(16);
    for (const m of listAltered(data, 'Rings')) {
      expect(m.bone).toBe('altered');
      expect(m.tiers).toHaveLength(1);
      expect(m.tiers[0]!.label.startsWith('Altered Collarbone')).toBe(true);
    }
  });

  it('is empty on anything else, and stays out of the ordinary carved list', () => {
    expect(listAltered(data, 'Helmets_int')).toEqual([]);
    const altered = new Set(listAltered(data, 'Amulets').map((m) => m.id));
    expect(listDesecrated(data, 'Amulets').some((m) => altered.has(m.id))).toBe(false);
  });
});
