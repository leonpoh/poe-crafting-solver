import { afterEach, describe, expect, it } from 'vitest';
import { pageKernel } from './solverKernel.ts';
import { DEFAULT_KERNEL } from '../../packages/optimizer/src/linearKernel.ts';

describe('pageKernel', () => {
  afterEach(() => { localStorage.clear(); });

  it('is the default with nothing asked', () => {
    expect(pageKernel('')).toBe(DEFAULT_KERNEL);
  });

  it('takes ?solver=ts or ?solver=rust and keeps the pick for the next page', () => {
    expect(pageKernel('?solver=ts')).toBe('ts');
    expect(pageKernel('')).toBe('ts');
    expect(pageKernel('?s=abc&solver=rust')).toBe('rust');
    expect(pageKernel('')).toBe('rust');
  });

  it('ignores anything else in the address or in storage', () => {
    expect(pageKernel('?solver=wasm')).toBe(DEFAULT_KERNEL);
    localStorage.setItem('poe-solver:kernel', 'fortran');
    expect(pageKernel('')).toBe(DEFAULT_KERNEL);
  });
});
