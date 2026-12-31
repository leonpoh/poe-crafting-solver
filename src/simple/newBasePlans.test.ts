import { describe, expect, it } from 'vitest';
import { asideOf, isAside, mayBeDearer, shapeOf } from './newBasePlans.ts';

const plan = { freshFallback: true as const, routes: { value: Float64Array.of(120, 90), restartIdx: 0 } };

describe('whether a white base’s plan could beat a pasted item’s', () => {
  it('only where the bases it throws away cost more than one base does', () => {
    // 120 to craft from a new base, and at least 10 for that base and its quality.
    expect(mayBeDearer(1250, plan, 10)).toBe(true);
    expect(mayBeDearer(131, plan, 10)).toBe(false);
    expect(mayBeDearer(100, plan, 10)).toBe(false);
  });
  it('never for an item worked on to the end, or a plan with no cost', () => {
    expect(mayBeDearer(1250, { routes: plan.routes }, 10)).toBe(false);
    expect(mayBeDearer(1250, undefined, 10)).toBe(false);
    expect(mayBeDearer(Infinity, plan, 10)).toBe(false);
  });
  it('names a plan apart from the item’s own, and knows its way of splitting', () => {
    expect(isAside(asideOf('prefixes'))).toBe(true);
    expect(isAside('prefixes')).toBe(false);
    expect([shapeOf(asideOf('suffixes')), shapeOf('lock:2'), shapeOf('whole')]).toEqual(['suffixes', 'fracture', 'whole']);
  });
});
