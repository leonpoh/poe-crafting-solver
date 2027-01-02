import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import sockets from '../../data/trade/sockets.json';
import { baseImplicits } from '../simple/art.ts';
import { usualSockets } from './sockets.ts';

// Item classes with no rune sockets: said here so that a class the game adds fails until somebody looks it up.
const NONE = ['Amulets', 'Belts', 'Jewels', 'Quivers', 'Rings', 'Tablets'];

describe('the sockets a base usually has', () => {
  it('are known for every item class, or the class is known to have none', () => {
    const classes = new Set([...loadShippedPatch('data/patches/0.5.0').bases.values()].map((b) => b.category));
    expect([...classes].filter((c) => usualSockets(c) === undefined).sort()).toEqual([...classes].filter((c) => NONE.includes(c)).sort());
    expect(Object.keys(sockets.usual).filter((c) => !classes.has(c))).toEqual([]);
  });

  it('are two on body armour and two-handed weapons, one on the rest', () => {
    expect([usualSockets('TwoHand_Swords'), usualSockets('Body_Armours'), usualSockets('Wands'), usualSockets('Boots')]).toEqual([2, 2, 1, 1]);
    expect([usualSockets('Rings'), usualSockets(undefined), usualSockets('toString')]).toEqual([undefined, undefined, undefined]);
  });

  it('are not said for a base that sets its own sockets', () => {
    expect(usualSockets('OneHand_Swords', baseImplicits('Runic Shortsword'))).toBeUndefined();
    expect(usualSockets('TwoHand_Swords', baseImplicits('Greatsword'))).toBe(2);
  });
});
