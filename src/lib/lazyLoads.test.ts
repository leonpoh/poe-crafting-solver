// The two lazy loads of the gear tabs: the Streamer gear file (`loadStreamers`) and the gear trade ids
// (`loadGearTrade`). Each is fetched once and shared, and a FAILED load must not be kept: a dropped request,
// or the plain-text 404 a stale tab gets after the daily redeploy, used to stay the answer for the life of
// the page (the same defect `loadEngine` was fixed for), so the tab could only fail again without asking.
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('../../data/trade/gear-stats.json');
  vi.resetModules();
});

const FILE = { patch: '0.5.0', updated: '2026-11-23', source: 'poe.ninja', characters: [] };

describe('the Streamer gear file', () => {
  it('is tried again after a failed request, and kept once it loads', async () => {
    const fetch = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(new Response(JSON.stringify(FILE), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const { loadStreamers } = await import('./streamerGear.ts');
    await expect(loadStreamers()).rejects.toThrow('Failed to fetch');
    await expect(loadStreamers()).resolves.toEqual(FILE);
    await expect(loadStreamers()).resolves.toEqual(FILE);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('refuses an error page, rather than reading it as gear, and tries again next time', async () => {
    // What a stale tab is served for an asset the new build renamed.
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response('The page could not be found', { status: 404, statusText: 'Not Found' }))
      .mockResolvedValue(new Response(JSON.stringify(FILE), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const { loadStreamers } = await import('./streamerGear.ts');
    await expect(loadStreamers()).rejects.toThrow(/HTTP 404/);
    await expect(loadStreamers()).resolves.toEqual(FILE);
  });
});

describe('the gear trade ids', () => {
  it('are tried again after the chunk failed to load', async () => {
    let calls = 0;
    vi.doMock('../../data/trade/gear-stats.json', () => {
      calls++;
      if (calls === 1) throw new Error('Failed to fetch dynamically imported module');
      return { default: { rows: [], mods: {} } };
    });
    const { loadGearTrade } = await import('./gearTrade.ts');
    await expect(loadGearTrade()).rejects.toThrow();
    await expect(loadGearTrade()).resolves.toEqual({ rows: [], mods: {} });
  });
});
