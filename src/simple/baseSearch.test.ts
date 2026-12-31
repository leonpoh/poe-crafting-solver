import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listBases } from '../lib/engine.ts';
import { searchBases } from './baseSearch.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const families = listBases(data);
const kindOf = (id: string): string => families.find((b) => b.id === id)?.name ?? id;

describe('finding a base by name', () => {
  it('finds a game base by its own name and leads to its family', () => {
    const hits = searchBases(data, families, kindOf, 'bladed sh');
    expect(hits[0]?.name).toBe('Bladed Shoes');
    expect(data.bases.get(hits[0]!.id)?.bases).toContain('Bladed Shoes');
  });
  it('waits for two letters, and caps the list', () => {
    expect(searchBases(data, families, kindOf, 'b')).toEqual([]);
    expect(searchBases(data, families, kindOf, 'ri', 5)).toHaveLength(5);
  });
  it('puts names that start with the words first', () => {
    const hits = searchBases(data, families, kindOf, 'ring');
    expect(hits[0]!.name.toLowerCase().startsWith('ring')).toBe(true);
  });
});
