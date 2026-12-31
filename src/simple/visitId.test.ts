// Returning visitors (visitId.ts): a random id, sent once a day after the page has been on screen, never by a script.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { countReturn, visitId, newId, isLiveSite } from './visitId.ts';
import { VISIBLE_MS, type VisitEnv } from './creatorRef.ts';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); });

function page(at = '2026-12-18T12:00:00Z', over: Partial<VisitEnv> = {}) {
  let now = new Date(at);
  const send = vi.fn((_u: string, _b: string) => true);
  const env: Partial<VisitEnv> = {
    send, automated: false, visible: () => true, now: () => now,
    onVisibility: () => () => {}, ...over,
  };
  return { env, send, go(iso: string) { now = new Date(iso); } };
}

describe('returning visitors: the browser side', () => {
  it('makes one random id and keeps it', () => {
    const a = visitId();
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(visitId()).toBe(a);
    expect(newId()).not.toBe(a);
  });

  it('sends only the id, once a day, after the page has been on screen', () => {
    vi.useFakeTimers();
    const p = page();
    countReturn(p.env);
    vi.advanceTimersByTime(VISIBLE_MS - 1);
    expect(p.send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(p.send).toHaveBeenCalledTimes(1);
    expect(p.send.mock.calls[0]?.[0]).toBe('/api/seen');
    expect(JSON.parse(p.send.mock.calls[0]?.[1] ?? '')).toEqual({ id: visitId() });
    countReturn(p.env);
    vi.advanceTimersByTime(VISIBLE_MS);
    expect(p.send).toHaveBeenCalledTimes(1);
    p.go('2026-12-19T00:01:00Z');
    countReturn(p.env);
    vi.advanceTimersByTime(VISIBLE_MS);
    expect(p.send).toHaveBeenCalledTimes(2);
  });

  it('sends nothing from a scripted browser', () => {
    vi.useFakeTimers();
    const bot = page('2026-12-18T12:00:00Z', { automated: true });
    countReturn(bot.env);
    vi.advanceTimersByTime(VISIBLE_MS * 2);
    expect(bot.send).not.toHaveBeenCalled();
  });

  it('sends nothing for a page closed before it counted', () => {
    vi.useFakeTimers();
    const p = page();
    const cancel = countReturn(p.env);
    cancel();
    vi.advanceTimersByTime(VISIBLE_MS * 2);
    expect(p.send).not.toHaveBeenCalled();
  });

  it('counts only on the real site', () => {
    expect(isLiveSite('poecraftingsolver.com')).toBe(true);
    expect(isLiveSite('www.poecraftingsolver.com')).toBe(true);
    expect(isLiveSite('localhost')).toBe(false);
    expect(isLiveSite('poecraftingsolver.com.evil.io')).toBe(false);
  });
});
