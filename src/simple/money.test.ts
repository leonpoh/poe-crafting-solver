import { describe, expect, it } from 'vitest';
import { moneyTogether, moneyWords } from './money.ts';

const rates = { divine: 400 };

describe('moneyWords: the simple page picks a cost\'s form from the number it prints', () => {
  it('writes each unit as before away from a boundary', () => {
    expect(moneyWords(3.25, rates, false)).toBe('3.3 ex');
    expect(moneyWords(1234.4, rates, false)).toBe('1,234 ex');
    expect(moneyWords(200, rates, true)).toBe('0.50 div');
    expect(moneyWords(2000, rates, true)).toBe('5.0 div');
    expect(moneyWords(8000, rates, true)).toBe('20 div');
    expect(moneyWords(2, rates, true)).toBe('2.0 ex');
    expect(moneyWords(Infinity, rates, true)).toBe('no limit');
  });

  // A cost a hair under a form's edge rounded up into the next form's number, but kept its own decimals:
  // "10.0 ex" beside "10 ex" for one a hair higher, "1.00 div" beside "1.0 div", "10.0 div" beside "10 div".
  it('writes a cost just under an edge like the cost at it', () => {
    expect(moneyWords(9.96, rates, false)).toBe(moneyWords(10, rates, false));
    expect(moneyWords(9.96, rates, false)).toBe('10 ex');
    expect(moneyWords(0.998 * 400, rates, true)).toBe(moneyWords(400, rates, true));
    expect(moneyWords(0.998 * 400, rates, true)).toBe('1.0 div');
    expect(moneyWords(9.96 * 400, rates, true)).toBe(moneyWords(4000, rates, true));
    expect(moneyWords(9.96 * 400, rates, true)).toBe('10 div');
  });

  it('keeps every form at and just past its edge', () => {
    expect(moneyWords(9.94, rates, false)).toBe('9.9 ex');
    expect(moneyWords(0.994 * 400, rates, true)).toBe('0.99 div');
    expect(moneyWords(9.94 * 400, rates, true)).toBe('9.9 div');
    expect(moneyWords(10.4 * 400, rates, true)).toBe('10 div');
  });
});

describe('moneyTogether: costs read side by side are in one unit', () => {
  it('writes them all in exalts once one is too small for divines, all in divines otherwise', () => {
    // 0.01 div is 4 ex here: apart, these read "3.9 ex" and "0.01 div".
    expect(moneyTogether([3.9, 4.1, 30], rates, true)).toEqual(['3.9 ex', '4.1 ex', '30 ex']);
    expect(moneyTogether([400, 200, 4000], rates, true)).toEqual(['1.0 div', '0.50 div', '10 div']);
    expect(moneyTogether([400, 200], rates, false)).toEqual(['400 ex', '200 ex']);
  });
});
