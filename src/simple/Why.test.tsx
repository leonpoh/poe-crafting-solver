import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Why } from './Why.tsx';

const text = { title: 'What 16% means', lines: ['The chance of this result each time you use this move.'], rows: [] };
const rect = (left: number, right: number): DOMRect => ({ left, right, width: right - left, top: 0, bottom: 0, height: 0, x: left, y: 0, toJSON: () => ({}) });

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the box behind an underlined word', () => {
  // A card cuts off what sticks out of it: on its last result the box lost its right side, with every cost on it (2026-12-30).
  it.each([
    ['is moved in where it would stick out of the card', 940, '-68px'],
    ['stays where it is where there is room', 500, ''],
  ])('%s', (_, left, moved) => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1280);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('lv-one') ? rect(60, 1180) : this.classList.contains('why-pop') ? rect(left, left + 300) : rect(0, 0);
    });
    render(<div className="lv-one"><Why text={text}>16%</Why></div>);
    const word = screen.getByRole('button', { name: '16%' });
    vi.spyOn(word, 'matches').mockReturnValue(true);
    act(() => word.focus());
    const box = screen.getByRole('tooltip');
    expect(box.hidden).toBe(false);
    expect(box.style.marginLeft).toBe(moved);
  });
});
