// How far a visit gets (visitSteps.ts): what is sent, when, and that a search's end is told apart from leaving during it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { STEP, sourceOf, useVisitSteps, visitRecorder } from './visitSteps.ts';
// @ts-expect-error -- plain JavaScript, no declarations: the server's own reader, so the two halves can't drift
import { stepsOf } from '../../server/visitSteps.mjs';

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); });

function page(over: Parameters<typeof visitRecorder>[0] = {}) {
  let t = 1_000_000;
  let visible = true;
  const send = vi.fn((_u: string, _b: string) => true);
  const make = () => visitRecorder({
    send, automated: false, visible: () => visible, now: () => t, referrer: () => 'https://www.google.com/', phone: () => false,
    id: () => 'aaaaaaaaaaaaaaaaaaaaaa', ...over,
  });
  const rec = make();
  return {
    rec, send, make, wait: (s: number) => { t += s * 1000; },
    hide() { visible = false; rec.change(); }, show() { visible = true; rec.change(); },
    last: () => { const b = send.mock.lastCall?.[1] ?? ''; expect(stepsOf(b), b).not.toBeNull(); return JSON.parse(b) as Record<string, unknown>; },
  };
}

describe('how far a visit gets: the browser side', () => {
  it('sends the furthest step and the time on screen since, not counting time hidden', () => {
    const p = page();
    p.rec.start('planner');
    p.wait(10);
    p.rec.reach(STEP.form);
    p.wait(5);
    p.hide();
    expect(p.send.mock.lastCall?.[0]).toBe('/api/steps');
    expect(p.last()).toMatchObject({ k: 'planner', s: 1, t: 5, r: 'google', d: 'computer', w: [], p: [] });
    p.wait(600);
    p.show();
    p.wait(2);
    p.hide();
    expect(p.last()).toMatchObject({ s: 1, t: 7, q: 2 });
  });

  it('never goes back a step, and a step card without a plan is not a craft followed', () => {
    const p = page();
    p.rec.start('planner');
    p.rec.reach(STEP.followed);
    p.rec.reach(STEP.modifier);
    p.rec.reach(STEP.form);
    p.wait(4);
    p.hide();
    expect(p.last()['s']).toBe(2);
    p.rec.reach(STEP.plan);
    p.rec.reach(STEP.followed);
    p.rec.change(true);
    expect(p.last()['s']).toBe(5);
  });

  it('leaves a search open when the page closes during it, and says at once when it ends in a hidden tab', () => {
    const p = page();
    p.rec.start('planner');
    p.rec.searchStarted();
    p.wait(20);
    p.hide();
    expect(p.last()).toMatchObject({ s: 3, w: [[20, 'open']] });
    p.wait(70);
    p.rec.reach(STEP.plan);
    p.rec.searchEnded('plan');
    expect(p.last()).toMatchObject({ s: 4, w: [[90, 'plan']] });
  });

  it('a second search closes the first as stopped, and a failed one is a problem once', () => {
    const p = page();
    p.rec.start('planner');
    p.rec.searchStarted();
    p.wait(3);
    p.rec.searchStarted();
    p.wait(1);
    p.rec.searchEnded('failed');
    p.rec.problem('failed');
    p.hide();
    expect(p.last()).toMatchObject({ w: [[3, 'stopped'], [1, 'failed']], p: ['failed'] });
  });

  it('sends nothing before 3 seconds on screen, from a scripted browser, or when never started', () => {
    const quick = page();
    quick.rec.start('planner');
    quick.wait(2);
    quick.hide();
    expect(quick.send).not.toHaveBeenCalled();
    const bot = page({ automated: true });
    bot.rec.start('planner');
    bot.wait(60);
    bot.hide();
    expect(bot.send).not.toHaveBeenCalled();
    const off = page();
    off.rec.reach(STEP.plan);
    off.rec.searchStarted();
    off.rec.searchEnded('plan');
    off.wait(60);
    off.hide();
    expect(off.send).not.toHaveBeenCalled();
  });

  it('a reload carries the visit on; a tab opened again much later starts another', () => {
    const p = page();
    p.rec.start('planner');
    p.wait(5);
    p.rec.reach(STEP.modifier);
    p.rec.change(true);
    const v = p.last()['v'];
    const again = p.make();
    again.start('link');
    again.change(true);
    expect(p.last()).toMatchObject({ v, k: 'planner', s: 2 });
    p.wait(31 * 60);
    const later = p.make();
    later.start('link');
    p.wait(4);
    later.change(true);
    expect(p.last()).toMatchObject({ k: 'link', s: 0 });
    expect(p.last()['v']).not.toBe(v);
  });

  it('names where a visit came from, never its address', () => {
    expect(sourceOf('')).toBe('direct');
    expect(sourceOf('https://www.google.co.uk/')).toBe('google');
    expect(sourceOf('https://old.reddit.com/r/x')).toBe('reddit');
    expect(sourceOf('https://poecraftingsolver.com/guides/')).toBe('own');
    expect(sourceOf('https://notreddit.com/')).toBe('other');
    expect(sourceOf('https://google.evil.example/')).toBe('other');
  });

  it('reads the form: nothing for the craft it opened on, then the first change, the modifier, and a search left empty', () => {
    vi.useFakeTimers();
    const p = page();
    const form = { on: true, landing: 'planner' as const, craft: 'a', modifiers: 2, typed: false, noModifier: false, unread: false };
    const h = renderHook((x: typeof form) => useVisitSteps(x, p.rec), { initialProps: form });
    p.wait(4);
    p.rec.change(true);
    expect(p.last()['s']).toBe(0);
    h.rerender({ ...form, typed: true, noModifier: true });
    vi.advanceTimersByTime(1000);
    p.rec.change(true);
    expect(p.last()).toMatchObject({ s: 1, p: [] });
    vi.advanceTimersByTime(600);
    h.rerender({ ...form, craft: 'b' });
    p.rec.change(true);
    expect(p.last()).toMatchObject({ s: 2, p: ['nomod'] });
  });
});
