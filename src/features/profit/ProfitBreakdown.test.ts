import { describe, it, expect } from 'vitest';
import { count } from './ProfitBreakdown';

describe('count — how often a move is played picks its form from the number it prints', () => {
  // 99.96 read "100.0" beside a 100 that read "100", and 9.996 read "10" beside a 10 that read "10.0".
  it('writes a count a hair under 100 or 10 like the count a hair above it', () => {
    expect(count(100)).toBe('100');
    expect(count(99.96)).toBe('100');
    expect(count(99.94)).toBe('99.9');
    expect(count(10)).toBe('10.0');
    expect(count(9.996)).toBe('10.0');
    expect(count(9.994)).toBe('9.99');
    expect(count(1234.4)).toBe('1,234');
  });

  it('never rounds a move that is played to "0"', () => {
    expect(count(0.004)).toBe('< 0.01');
    expect(count(0.0051)).toBe('0.01');
    expect(count(0.5)).toBe('0.5');
  });
});
