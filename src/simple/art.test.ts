import { describe, expect, it } from 'vitest';
import { baseImplicits, baseSize, socketCells } from './art.ts';

describe('baseImplicits', () => {
  it('reads a base\'s implicit lines as the game prints them, one per line', () => {
    expect(baseImplicits('Prismatic Ring')).toEqual(['+(7-10)% to all Elemental Resistances']);
    expect(baseImplicits('Absent Amulet')).toEqual(['-1 Prefix Modifier allowed', '-1 Suffix Modifier allowed']);
  });
  it('writes a range low to high, and leaves out a hidden implicit', () => {
    expect(baseImplicits('Ornate Belt')).toEqual(['(10-15)% reduced Charm Charges used']);
    expect(baseImplicits('Crackling Quarterstaff')).toEqual([]);
  });
  it('is empty for a base with none or an unknown name', () => {
    expect(baseImplicits('Bladed Shoes')).toEqual([]);
    expect(baseImplicits(undefined)).toEqual([]);
  });
});

// Where the game draws sockets, from in-game screenshots (2026-12-06): one per inventory cell, rows filled back and
// forth, the block centred on the item.
describe('socketCells', () => {
  it('puts two sockets side by side, mid-height, on a 2 x 3 body armour', () => {
    expect(socketCells(2, 2, 3)).toEqual([[0, 1], [1, 1]]);
  });
  it('fills a 2 x 4 staff left, right, then the right of the next row', () => {
    expect(socketCells(3, 2, 4)).toEqual([[0, 1], [1, 1], [1, 2]]);
  });
  it('ends five sockets on a 2 x 3 armour on the left (rows 2-2-1)', () => {
    expect(socketCells(5, 2, 3)).toEqual([[0, 0], [1, 0], [1, 1], [0, 1], [0, 2]]);
  });
  it('centres one socket on a 2 x 2 helmet', () => {
    expect(socketCells(1, 2, 2)).toEqual([[0.5, 0.5]]);
  });
  it('draws nothing for no sockets', () => {
    expect(socketCells(0, 2, 3)).toEqual([]);
  });
});

describe('baseSize', () => {
  it('reads a base\'s inventory cells from the game data', () => {
    expect(baseSize('Gothic Quarterstaff')).toEqual([2, 4]);
    expect(baseSize('no such base')).toBeUndefined();
  });
});
