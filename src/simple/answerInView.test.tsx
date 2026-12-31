// The answer comes into view when a search ends (answerInView.ts), once, and never against the player.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { useAnswerInView } from './answerInView.ts';

function Page({ searching, plan }: { searching: boolean; plan: boolean }) {
  const ref = useRef<HTMLElement | null>(null);
  useAnswerInView(searching, plan, ref);
  return <><input aria-label="budget" type="text" />{plan && <section ref={ref}>plan</section>}</>;
}
let top = 2000;
const scroll = vi.fn();
beforeEach(() => {
  top = 2000; scroll.mockClear();
  Element.prototype.scrollIntoView = scroll;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top } as DOMRect));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** A search that starts, shows a first plan if `early`, and ends with one; `meanwhile` is what the player does. */
function search(meanwhile: () => void = () => undefined, early = false): (searching: boolean, plan: boolean) => void {
  const { rerender } = render(<Page searching={false} plan={false} />);
  const to = (searching: boolean, plan: boolean): void => { rerender(<Page searching={searching} plan={plan} />); };
  to(true, false);
  if (early) to(true, true);
  meanwhile();
  expect(scroll).not.toHaveBeenCalled();
  to(false, true);
  return to;
}

describe('the answer in view', () => {
  it('scrolls to an answer drawn by the same render that ends the search, and only once', () => {
    const to = search();
    expect(scroll).toHaveBeenCalledTimes(1);
    to(false, false); to(false, true);
    expect(scroll).toHaveBeenCalledTimes(1);
  });
  it('waits for the end of a search that shows a first plan on the way', () => { search(undefined, true); expect(scroll).toHaveBeenCalledTimes(1); });
  it('stays put when the player scrolled', () => { search(() => fireEvent.wheel(window)); expect(scroll).not.toHaveBeenCalled(); });
  it('stays put when the player scrolled with a key, or is typing', () => {
    search(() => fireEvent.keyDown(window, { key: 'PageDown' }));
    expect(scroll).not.toHaveBeenCalled();
    cleanup();
    search(() => screen.getByLabelText('budget').focus());
    expect(scroll).not.toHaveBeenCalled();
  });
  it('stays put when the answer is already in view, or there is none', () => {
    top = 100; search();
    expect(scroll).not.toHaveBeenCalled();
    cleanup(); top = 2000;
    const { rerender } = render(<Page searching plan={false} />);
    rerender(<Page searching={false} plan={false} />);
    expect(scroll).not.toHaveBeenCalled();
  });
});
