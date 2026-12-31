import { describe, expect, it } from 'vitest';
import { perUnit } from './PriceBox.tsx';
import { inDivine, keptField, typedField, typedParts } from './priceField.ts';

const per = perUnit({ orbs: { divine: 200, chaos: 10 } });

describe('a price box of the form', () => {
  it('keeps a divine price as written, and turns another currency into divine for links and answers', () => {
    expect(typedField({ text: '0,5', unit: 'divine' }, per).div).toBe('0,5');
    expect(typedField({ text: '20', unit: 'exalt' }, per).div).toBe('0.1');
    expect(typedField({ text: '40', unit: 'chaos' }, per).div).toBe('2');
  });

  it('what is not a price has none, and the text stays for the player to mend', () => {
    expect(typedField({ text: 'twenty', unit: 'divine' }, per)).toEqual({ text: 'twenty', unit: 'divine', div: '' });
    expect(typedField({ text: '', unit: 'exalt' }, per).div).toBe('');
  });

  it('only a price in another currency is kept as typed, and reads back so', () => {
    const base = typedField({ text: '20', unit: 'exalt' }, per);
    expect(typedParts(base, inDivine('5'))).toEqual({ baseTyped: { text: '20', unit: 'exalt' } });
    expect(keptField(base.div, { text: '20', unit: 'exalt' })).toEqual(base);
    expect(keptField('1', undefined)).toEqual(inDivine('1'));
  });
});
