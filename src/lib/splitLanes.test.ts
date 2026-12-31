import { describe, it, expect } from 'vitest';
import { pieceLanes, startPieceLanes } from './splitLanes.ts';

describe('how many lanes the split solve starts in the browser', () => {
  it('starts none on a page that is not cross-origin isolated', () => {
    expect(pieceLanes({ hardwareConcurrency: 16, deviceMemory: 8 }, false)).toBe(0);
  });
  it('leaves a core for the page and gives each lane 3 GB after 2 GB kept back', () => {
    expect(pieceLanes({ hardwareConcurrency: 16, deviceMemory: 8 }, true)).toBe(2);
    expect(pieceLanes({ hardwareConcurrency: 3, deviceMemory: 8 }, true)).toBe(2);
    expect(pieceLanes({ hardwareConcurrency: 2, deviceMemory: 8 }, true)).toBe(0);
  });
  it('starts none where the memory is small or unknown, since one lane is no faster', () => {
    expect(pieceLanes({ hardwareConcurrency: 16, deviceMemory: 4 }, true)).toBe(0);
    expect(pieceLanes({ hardwareConcurrency: 16 }, true)).toBe(0);
    expect(pieceLanes({ hardwareConcurrency: 8, deviceMemory: 8, userAgent: 'Mozilla/5.0 (Linux; Android 14) Mobile Safari/537.36' }, true)).toBe(0);
  });
  it('falls back to none when a lane cannot be made', async () => {
    const lanes = await startPieceLanes(2, () => { throw new Error('no nested workers here'); }, 50);
    expect(lanes).toBeUndefined();
  });
});
