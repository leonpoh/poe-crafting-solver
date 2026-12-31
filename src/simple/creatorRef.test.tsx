// A creator's link (creatorRef.ts, CreatorBanner.tsx): only a listed ref names anyone, and a visit is counted once
// per tab with nothing but the ref and whether a craft came with it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { countVisit, creatorOf, readCreators, CREATORS, VISIBLE_MS, type VisitEnv } from './creatorRef.ts';
import { CreatorBanner } from './CreatorBanner.tsx';
import { EN } from '../lib/i18n.ts';

const list = readCreators({ creators: [{ id: 'some-creator', name: 'Some Creator' }, { id: 'BAD ID', name: 'x' }, { id: 'no-name', name: ' ' }] });

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); });

/** A page on screen (or not), with a fake beacon. */
function page(over: Partial<VisitEnv> = {}) {
  let shown = true;
  const listeners = new Set<() => void>();
  const send = vi.fn((_u: string, _b: string) => true);
  const env: Partial<VisitEnv> = {
    send, automated: false, visible: () => shown, now: () => new Date('2026-12-09T12:00:00Z'),
    onVisibility: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, ...over,
  };
  return { env, send, show(v: boolean) { shown = v; listeners.forEach((f) => f()); }, listeners };
}

describe("a creator's link", () => {
  it('keeps only well-formed entries, and the shipped list reads clean', () => {
    expect(list).toEqual([{ id: 'some-creator', name: 'Some Creator' }]);
    expect(readCreators(null)).toEqual([]);
    expect(CREATORS.every((c) => /^[a-z0-9-]{1,32}$/.test(c.id))).toBe(true);
  });

  it('names a listed creator, and nobody for a ref that is not listed', () => {
    expect(creatorOf('?c=abc&ref=Some-Creator', list)).toEqual({ id: 'some-creator', name: 'Some Creator' });
    expect(creatorOf('?ref=FREE%20DIVINES', list)).toBeNull();
    expect(creatorOf('?c=abc', list)).toBeNull();
  });

  it('counts a visit once per tab, after the page has been on screen a few seconds, sending only the ref, the craft and first', () => {
    vi.useFakeTimers();
    const p = page();
    countVisit(list[0]!, true, p.env);
    expect(p.send).not.toHaveBeenCalled(); // a link preview or a tab closed at once is not a visit
    vi.advanceTimersByTime(VISIBLE_MS);
    countVisit(list[0]!, true, p.env);
    vi.advanceTimersByTime(VISIBLE_MS);
    expect(p.send).toHaveBeenCalledTimes(1);
    expect(p.send).toHaveBeenCalledWith('/api/ref', JSON.stringify({ ref: 'some-creator', craft: true, first: true }));
    expect(p.listeners.size).toBe(0);
  });

  it('is a first visit once a month per browser: a new tab the same month is a visit, not a new visitor', () => {
    vi.useFakeTimers();
    const p = page();
    countVisit(list[0]!, false, p.env);
    vi.advanceTimersByTime(VISIBLE_MS);
    sessionStorage.clear(); // a new tab
    countVisit(list[0]!, false, p.env);
    vi.advanceTimersByTime(VISIBLE_MS);
    sessionStorage.clear();
    countVisit(list[0]!, false, { ...p.env, now: () => new Date('2027-01-02T00:00:00Z') }); // next month
    vi.advanceTimersByTime(VISIBLE_MS);
    expect(p.send.mock.calls.map((c) => (JSON.parse(c[1]) as { first: boolean }).first)).toEqual([true, false, true]);
  });

  it('waits while the tab is in the background, and sends nothing if it closes first or a script drives the browser', () => {
    vi.useFakeTimers();
    const hidden = page();
    hidden.show(false);
    countVisit(list[0]!, false, hidden.env);
    vi.advanceTimersByTime(VISIBLE_MS * 10);
    expect(hidden.send).not.toHaveBeenCalled();
    hidden.show(true);
    vi.advanceTimersByTime(VISIBLE_MS - 1);
    hidden.show(false); // switched away just before: starts over
    hidden.show(true);
    vi.advanceTimersByTime(VISIBLE_MS - 1);
    expect(hidden.send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(hidden.send).toHaveBeenCalledTimes(1);

    sessionStorage.clear();
    const closed = page();
    countVisit(list[0]!, false, closed.env)();
    vi.advanceTimersByTime(VISIBLE_MS);
    expect(closed.send).not.toHaveBeenCalled();

    const robot = page({ automated: true });
    countVisit(list[0]!, false, robot.env);
    vi.advanceTimersByTime(VISIBLE_MS);
    expect(robot.send).not.toHaveBeenCalled();
  });

  it('shows the welcome with the name, the fan-tool line, and hides on Dismiss', () => {
    const onHide = vi.fn();
    render(<CreatorBanner creator={list[0]!} craft onHide={onHide} />);
    expect(screen.getByRole('region', { name: 'Sent here by Some Creator' })).toHaveTextContent(EN['ref.craft']!);
    expect(screen.getByText(EN['ref.fan']!)).toBeInTheDocument();
    screen.getByRole('button', { name: EN['common.dismiss'] }).click();
    expect(onHide).toHaveBeenCalled();
  });
});
