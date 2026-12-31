import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { failedText, failedOf, FIXED, KEEP_DAYS, PER_ADDRESS } from './failedText.mjs';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const player = (address = '1.1.1.1') => ({ address, userAgent: CHROME });
const body = (...t) => JSON.stringify({ f: FIXED, t });
const top = (s, kind) => s.report().find((r) => r.kind === kind).top;

describe('the words the planner could not read', () => {
  it('drops a link, an address, a long number and a long text, and refuses any other shape', () => {
    expect(failedOf(body(['line', '  +40%  To\tFire Res '], ['search', 'https://x.y/z'], ['search', 'me@mail.com'], ['line', 'call 0123 456 7890'], ['line', 'a'.repeat(121)])))
      .toEqual([['line', '+40% to fire res']]);
    for (const bad of ['nope', '{}', body(), body(['name', 'x y']), body(['line', 5]), body(...Array(6).fill(['line', 'ab']))]) expect(failedOf(bad), bad).toBeNull();
  });

  it('counts a text by day, writes nothing about who sent it, and lasts a restart', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'failed-')), 'f.json');
    let t = new Date('2026-12-24T10:00:00Z');
    const s = failedText({ file, now: () => t });
    s.add(body(['search', 'Hp']), player('1.2.3.4'));
    s.add(body(['search', 'hp'], ['line', 'zzz']), player('5.6.7.8'));
    expect(top(s, 'search')).toEqual([{ text: 'hp', times: 2 }]);
    s.flush();
    const day = Math.floor(t.getTime() / 86_400_000);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ v: 1, fixed: FIXED, since: '2026-12-24', texts: { 'search hp': { [day]: 2 }, 'line zzz': { [day]: 1 } }, fits: {} });
    const again = failedText({ file, now: () => t });
    expect(top(again, 'line')).toEqual([{ text: 'zzz', times: 1 }]);
    t = new Date(t.getTime() + 8 * 86_400_000);
    expect(top(again, 'line')).toEqual([]);
    t = new Date(t.getTime() + KEEP_DAYS * 86_400_000);
    again.report();
    again.flush();
    expect(JSON.parse(readFileSync(file, 'utf8')).texts).toEqual({});
  });

  it('starts empty after a fix, and takes nothing more from a tab opened before it', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'failed-')), 'f.json');
    const s = failedText({ file, now: () => new Date('2026-12-24T10:00:00Z') });
    s.add(body(['search', 'hp']), player());
    s.flush();
    const later = { file, now: () => new Date('2026-12-26T10:00:00Z') };
    expect(top(failedText(later), 'search')).toHaveLength(1);
    const next = failedText({ ...later, fixed: 'a later fix' });
    expect([top(next, 'search'), next.since()]).toEqual([[], '2026-12-26']);
    expect(next.add(body(['search', 'hp']), player())).toBe(0);
    expect(next.add(JSON.stringify({ f: 'a later fix', t: [['search', 'zeal']] }), player())).toBe(1);
    next.flush();
    expect(failedText({ ...later, now: () => new Date('2026-12-28T10:00:00Z'), fixed: 'a later fix' }).since()).toBe('2026-12-26');
  });

  it('keeps the kinds of item a search fits, and only names of ours', () => {
    const s = failedText();
    s.add(body(['elsewhere', 'movement speed', 'Boots']), player());
    expect(top(s, 'elsewhere')).toEqual([{ text: 'movement speed', times: 1, fits: 'Boots' }]);
    expect(failedOf(body(['elsewhere', 'x y', '<b>me@x</b>']))).toBeNull();
    s.flush();
  });

  it('leaves bots out and caps one address', () => {
    const s = failedText();
    expect(s.add(body(['search', 'hp']), { address: '1', userAgent: 'Googlebot/2.1' })).toBe(0);
    let kept = 0;
    for (let i = 0; i < PER_ADDRESS + 5; i++) kept += s.add(body(['search', `word ${i}`]), player('9'));
    expect(kept).toBe(PER_ADDRESS);
    s.flush();
  });
});
