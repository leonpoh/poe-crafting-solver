import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CURRENCY_FLOOR } from '../../../packages/engine/src/types.ts';

/**
 * The guide (served on the site at /guide/) states each orb strength's minimum modifier level. Those numbers
 * are game rules the engine reads from `CURRENCY_FLOOR`; when the engine's table moved (Greater Transmutation
 * and Augmentation 55 -> 44, 2026-12-18) the guide kept telling players the old floor.
 */
const guide = readFileSync('docs/USER_GUIDE.md', 'utf8');
const strengths = (guide.split('\n\n').find((p) => p.startsWith('**Strengths.**')) ?? '').replace(/\s+/g, ' ');

describe('the guide states the orb floors the engine plays', () => {
  it('has the Strengths paragraph', () => {
    expect(strengths).toContain('minimum modifier level');
  });

  it('Regal and Exalted: Greater and Perfect floors', () => {
    expect(strengths).toContain(
      `${CURRENCY_FLOOR.regal.greater} for a Greater orb and ${CURRENCY_FLOOR.regal.perfect} for a Perfect one`,
    );
    expect(CURRENCY_FLOOR.exalt).toEqual(CURRENCY_FLOOR.regal);
  });

  it('Transmutation and Augmentation: Greater and Perfect floors', () => {
    expect(CURRENCY_FLOOR.augment).toEqual(CURRENCY_FLOOR.transmute);
    expect(strengths).toContain(
      `roll at **${CURRENCY_FLOOR.transmute.greater}** and **${CURRENCY_FLOOR.transmute.perfect}**`,
    );
  });
});
