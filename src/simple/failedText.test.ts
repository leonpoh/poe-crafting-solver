import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
// @ts-expect-error -- the server's plain JavaScript has no types
import { failedOf, FIXED as SERVER_FIXED } from '../../server/failedText.mjs';
import { FIXED, failedRecorder, itemsWith, modLike, useFailedText } from './failedText.ts';

const data = loadShippedPatch('data/patches/0.5.0');
afterEach(() => { vi.useRealTimers(); });

describe('sending the words the page could not read', () => {
  it('sends a text once, drops private and long text, and nothing while the visit is not counted', () => {
    const sent: string[] = [];
    const send = (_u: string, b: string): boolean => { sent.push(b); return true; };
    const f = failedRecorder({ send, on: () => true });
    f('line', ['+5 zeal', 'see https://a.b/c', 'me@mail.com', 'call 0123 456 7890', 'x'.repeat(121)]);
    f('line', ['+5  Zeal']);
    expect(sent).toEqual([JSON.stringify({ f: FIXED, t: [['line', '+5 zeal']] })]);
    failedRecorder({ send, on: () => false })('line', ['+6 zeal']);
    expect(sent).toHaveLength(1);
  });
  it('marks its texts as the server does', () => { expect(FIXED).toBe(SERVER_FIXED); });
  it('keeps only the lines that read like a modifier', () => {
    expect(modLike(data, ['+40% to Frost Resistance', 'see you at the pub tonight', '12345', '+3 to arrow skillz'])).toEqual(['+40% to Frost Resistance', '+3 to arrow skillz']);
  });
  it('waits until typing stops, and tells a mod of another item from a word no item has', () => {
    vi.useFakeTimers();
    const got: unknown[] = [];
    const send = (k: string, t: readonly string[], on?: string): void => { got.push([k, ...t, ...(on ? [on] : [])]); };
    const h = renderHook(({ s, l }: { s: string; l: string }) => useFailedText(data, s, l, send), { initialProps: { s: 'movem', l: '' } });
    vi.advanceTimersByTime(1000);
    h.rerender({ s: 'movement speed', l: '' });
    vi.advanceTimersByTime(1600);
    h.rerender({ s: 'qwertyuiop', l: '+9 to Fire Zeal' });
    vi.advanceTimersByTime(1600);
    expect(got).toEqual([['elsewhere', 'movement speed', 'Boots, Jewels'], ['search', 'qwertyuiop'], ['line', '+9 to Fire Zeal']]);
  });
  it('names the items a search fits in words the server takes', () => {
    expect(itemsWith(data, 'movement speed')).toBe('Boots, Jewels');
    expect(itemsWith(data, 'qwertyuiop')).toBeUndefined();
    for (const q of ['life', 'spirit', 'melee', 'block', 'quality', 'crit']) {
      const on = itemsWith(data, q);
      expect(failedOf(JSON.stringify({ f: FIXED, t: [['elsewhere', q, on]] })), String(on)).toEqual([['elsewhere', q, on]]);
    }
  });
});
