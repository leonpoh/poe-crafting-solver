import { describe, it, expect, afterEach, vi } from 'vitest';
import { errorText, installSiteErrors, noteError } from './siteErrors.ts';

let undo: (() => void) | undefined;
afterEach(() => { undo?.(); undo = undefined; sessionStorage.clear(); });
const O = window.location.origin;
function on(): unknown[] {
  const got: unknown[] = [];
  undo = installSiteErrors({ doing: () => 'form', send: (u, b) => { got.push([u, JSON.parse(b)]); return true; } });
  return got;
}
const rejected = (reason: unknown): Event => Object.assign(new Event('unhandledrejection'), { reason });

describe('errors on the page', () => {
  it('takes addresses, modifiers and quoted words out of a message', () => {
    expect(errorText(new TypeError('bad Rings/FireResistance at https://x.y/static/a.js: "my item" 123456789'))).toBe('TypeError: bad (mod) at (file) (text) (number)');
  });
  it('sends one once, with what the visitor was doing', () => {
    const got = on();
    noteError('out of memory', 'solve');
    noteError('out of memory', 'solve');
    noteError(Object.assign(new Error('solve cancelled'), { name: 'SolveCancelled' }));
    expect(got).toEqual([['/api/errors', { m: 'out of memory', w: 'solve' }]]);
  });
  it('hears the page’s own uncaught errors, and not an extension’s or another site’s', () => {
    const got = on();
    window.dispatchEvent(new ErrorEvent('error', { message: 'ours', error: new Error('ours'), filename: `${O}/static/a.js` }));
    window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.', filename: '' }));
    window.dispatchEvent(new ErrorEvent('error', { message: 'theirs', filename: 'chrome-extension://abc/x.js' }));
    window.dispatchEvent(rejected(Object.assign(new Error('late'), { stack: `Error: late\n at ${O}/static/b.js:1:2` })));
    window.dispatchEvent(rejected(Object.assign(new Error('foreign'), { stack: 'Error\n at moz-extension://q/z.js' })));
    expect(got.map((g) => (g as [string, { m: string }])[1].m)).toEqual(['Error: ours', 'Error: late']);
  });
  it('says once that the browser ended the tab, when it loads again after dying in view', () => {
    const said = (got: unknown[]) => got.map((g) => (g as [string, unknown])[1]);
    expect(on()).toEqual([]);
    // Nothing of the page runs when a tab dies: what it noted stays. (jsdom's page stands in for the next load.)
    const left = sessionStorage.getItem('poe2htc.tab-open');
    expect(left).toBe('form');
    undo?.();
    sessionStorage.setItem('poe2htc.tab-open', 'plan');
    expect(said(on())).toEqual([{ m: 'The browser ended this tab while it was in use', w: 'plan' }]);
    // Left, closed or hidden: not a death.
    window.dispatchEvent(new Event('pagehide'));
    expect(sessionStorage.getItem('poe2htc.tab-open')).toBeNull();
    window.dispatchEvent(new Event('pageshow'));
    expect(sessionStorage.getItem('poe2htc.tab-open')).toBe('form');
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(sessionStorage.getItem('poe2htc.tab-open')).toBeNull();
    seen.mockRestore();
  });
  it('does nothing where no page installed it', () => { expect(() => noteError('x y')).not.toThrow(); });
});
