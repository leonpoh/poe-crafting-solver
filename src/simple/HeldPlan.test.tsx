import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeldSteps, SearchBar } from './HeldPlan.tsx';
import { clock } from './doneSound.ts';

describe('HeldSteps: the card while a craft is worked out (design C, 2026-12-16)', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('says it is calculating, what it is on, warns not to close the tab, and its clock ticks', () => {
    vi.useFakeTimers();
    let now = 10_000;
    vi.spyOn(clock, 'now').mockImplementation(() => now);
    const stop = vi.fn();
    render(<HeldSteps fraction={0.56} count={{ k: 'run.steps', p: { done: 7, count: 9 } }}
      now={[{ k: 'order.prefixes' }, { k: 'stage.step2.suffixes' }]} since={10_000 - 220_000} usual="run.time.thirty" onStop={stop} sound={false} />);
    expect(screen.getByRole('heading', { name: /Calculating your craft/ })).toBeTruthy();
    expect(screen.getByText('Now: Prefixes first · Part 2 · Then the suffixes')).toBeTruthy();
    expect(screen.getByText("Don't refresh or close this tab")).toBeTruthy();
    expect(screen.getByText(/7 of 9 steps done · running 3:40 · crafts this size usually take around 30 minutes/)).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('56');
    now += 2_000;
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(screen.getByText(/running 3:42/)).toBeTruthy();
    act(() => { screen.getByRole('button', { name: 'Stop and use the best plan so far' }).click(); });
    expect(stop).toHaveBeenCalledOnce();
  });

  it('leaves the usual time out when the page cannot say (a saved plan)', () => {
    render(<HeldSteps fraction={0} count={null} now={[]} since={clock.now()} usual={null} onStop={() => undefined} sound={false} />);
    expect(screen.queryByText(/usually take/)).toBeNull();
    expect(screen.queryByText(/^Now:/)).toBeNull();
  });

  it('the small bar shows its words and the clock, not a percent that stands still', () => {
    render(<SearchBar fraction={0.5} words={[{ k: 'run.steps', p: { done: 1, count: 7 } }]} since={clock.now()} />);
    expect(screen.getByText(/running 0:0\d · 1 of 7 steps done/)).toBeTruthy();
    expect(screen.queryByText(/50%/)).toBeNull();
  });
});
