// The base a family is drawn as, and searched for by name, has to be one players can hold (plainBase.ts).
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { isPlainBase, plainBase } from './plainBase.ts';

const data = loadShippedPatch('data/patches/0.5.0');

describe('the base a family is drawn as', () => {
  it('is never one with no listing on the trade site (each looked up there, 2026-12-30 and 2026-12-31)', () => {
    for (const name of ['Abyssal Signet', 'Ancient Visor', 'Ancient Mail', 'Aberrant Sledge', 'Garment', 'Grand Regalia', 'Bound Boots', 'Sleek Boots', 'Adherent Bow', 'Adherent Leggings'])
      expect([name, isPlainBase(name)]).toEqual([name, false]);
  });

  it('may be one that has some', () => {
    for (const name of ['Cavalry Boots', 'Abyssal Cuirass', 'Adorned Coat', 'Ancestral Mail', 'Corsair Cap', 'Aegis Buckler', 'Archon Crown', 'Bloodletting Dagger', 'Broadsword', 'Chronal Sceptre', 'Grasping Mail', 'Amphora Trap'])
      expect([name, isPlainBase(name)]).toEqual([name, true]);
  });

  it('exists for every family of gear', () => {
    const none = [...data.bases.values()].filter((b) => b.bases?.length && !plainBase(b.bases)).map((b) => b.id);
    expect(none).toEqual([]);
  });
});
