import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDue, weekOf, weeklyPoster } from './weeklyPost.mjs';

const at = (iso) => Date.parse(iso);

describe('when the weekly Discord post goes out', () => {
  it('names a week by its Monday', () => {
    expect(weekOf(at('2026-12-21T00:00:00Z'))).toBe('2026-12-21');
    expect(weekOf(at('2026-12-27T23:59:00Z'))).toBe('2026-12-21');
    expect(weekOf(at('2026-12-20T23:59:00Z'))).toBe('2026-12-14');
  });

  it('is due from Monday 12:00 UTC, once a week', () => {
    expect(isDue(at('2026-12-21T11:59:00Z'), '2026-12-14')).toBe(false);
    expect(isDue(at('2026-12-21T12:00:00Z'), '2026-12-14')).toBe(true);
    expect(isDue(at('2026-12-21T12:00:00Z'), '2026-12-21')).toBe(false);
    // A server down on Monday posts when it is back that week.
    expect(isDue(at('2026-12-23T03:00:00Z'), '2026-12-14')).toBe(true);
    expect(isDue(at('2026-12-23T03:00:00Z'), null)).toBe(true);
  });

  it('posts a week once, through restarts, and tries a failure again', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'weekly-')), 'weekly.json');
    let now = at('2026-12-21T12:30:00Z');
    const results = ['failed: Discord answered 500', 'posted'];
    let runs = 0;
    const make = () => weeklyPoster({ file, now: () => now, run: async () => { runs++; return results.shift(); } });
    expect(await make().tick()).toBe('failed: Discord answered 500');
    expect(await make().tick()).toBe('posted');
    expect(JSON.parse(readFileSync(file, 'utf8')).week).toBe('2026-12-21');
    // A restart later that week: not again.
    now = at('2026-12-24T12:00:00Z');
    expect(await make().tick()).toBeNull();
    expect(runs).toBe(2);
    // Next week, a week with nothing to post still counts as done.
    now = at('2026-12-28T13:00:00Z');
    const p = weeklyPoster({ file, now: () => now, run: async () => { runs++; return 'nothing'; } });
    expect(await p.tick()).toBe('nothing');
    expect(await p.tick()).toBeNull();
    expect(runs).toBe(3);
  });
});
