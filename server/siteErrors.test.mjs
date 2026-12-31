import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { siteErrors, errorOf, whereOf, KEEP_DAYS, PER_ADDRESS } from './siteErrors.mjs';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const body = (m, w = 'solve') => JSON.stringify({ m, w });

describe('the errors visitors hit', () => {
  it('reads a body strictly', () => {
    expect(errorOf(body('RangeError: x', 'plan'))).toEqual({ m: 'RangeError: x', w: 'plan' });
    for (const bad of ['no', '{}', body('ab', 'dancing'), body(5), body('mail me@x.com'), body('a'.repeat(1001))]) expect(errorOf(bad), bad).toBeNull();
  });
  it('names the browser and nothing more of it', () => {
    expect([CHROME, IPHONE, `${CHROME} Edg/131.0`, 'curl'].map(whereOf)).toEqual(['Chrome, computer', 'Safari, phone', 'Edge, computer', 'Other browser, computer']);
  });
  it('makes one row of an error, keeps nothing about who hit it, and lasts a restart', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'errors-')), 'e.json');
    let t = new Date('2026-12-24T10:00:00Z');
    const s = siteErrors({ file, now: () => t });
    s.add(body('RangeError: big'), { address: '1.2.3.4', userAgent: CHROME });
    s.add(body('__proto__'), { address: '1.2.3.4', userAgent: CHROME });
    t = new Date('2026-12-25T11:00:00Z');
    s.add(body('RangeError: big'), { address: '1.2.3.4', userAgent: CHROME });
    s.add(body('RangeError: big', 'plan'), { address: '5.6.7.8', userAgent: IPHONE });
    s.flush();
    expect(readFileSync(file, 'utf8')).not.toMatch(/1\.2\.3|Mozilla/);
    const again = siteErrors({ file, now: () => t });
    expect(again.report()[0]).toEqual({ message: 'RangeError: big', doing: 'solve', where: 'Chrome, computer', first: '2026-12-24', last: t.getTime(), times: 3 });
    expect(again.report()).toHaveLength(2);
    t = new Date(t.getTime() + KEEP_DAYS * 86_400_000);
    expect(again.report()).toEqual([]);
    again.flush();
    expect(JSON.parse(readFileSync(file, 'utf8')).errors).toEqual([]);
  });
  it('leaves out what a browser’s or a dark mode add-on’s own scripts broke, rows already saved too', () => {
    const theirs = "TypeError: undefined is not an object (evaluating 'window.__firefox__.reader')";
    expect(errorOf(body(theirs, 'library'))).toBeNull();
    expect(errorOf(body("ReferenceError: Can't find variable: __firefox__", 'library'))).toBeNull();
    expect(errorOf(body("ReferenceError: Can't find variable: DarkReader", 'form'))).toBeNull();
    const file = join(mkdtempSync(join(tmpdir(), 'errors-')), 'e.json');
    const now = () => new Date('2026-12-26T14:00:00Z');
    const row = { days: { [Math.floor(now().getTime() / 86_400_000)]: 2 }, last: now().getTime(), doing: { library: 2 }, where: { 'Safari, computer': 2 } };
    writeFileSync(file, JSON.stringify({ v: 1, errors: [[theirs, row], ['RangeError: big', row]] }));
    const s = siteErrors({ file, now });
    expect(s.report().map((r) => r.message)).toEqual(['RangeError: big']);
    s.flush();
  });
  it('leaves bots out and caps one address', () => {
    const s = siteErrors();
    expect(s.add(body('ab'), { address: '1', userAgent: 'Googlebot/2.1' })).toBe(false);
    let kept = 0;
    for (let i = 0; i < PER_ADDRESS + 5; i++) if (s.add(body(`e ${i}`), { address: '1', userAgent: CHROME })) kept++;
    expect(kept).toBe(PER_ADDRESS);
    s.flush();
  });
});
