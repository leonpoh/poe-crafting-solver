import { expect, it } from 'vitest';
import { markAdded, removedLines, type MiniLine } from './MiniCard.tsx';
import { leftover } from './lowRoll.ts';

const line = (id: string | undefined, t: string, k: MiniLine['k'] = 'want'): MiniLine => ({ ...(id ? { id } : {}), t, k, side: 'suffix' });

it('a mod drawn in other words is the same mod, and two that read alike are not', () => {
  const change = (was: MiniLine, now: MiniLine) => [markAdded([was], [now])[0]!.added === true, removedLines([was], [now]).length];
  expect(change(line('cold', '+X% to Cold Resistance'), line('cold', '+42% to Cold Resistance'))).toEqual([false, 0]);
  expect(change(line('made cold', '+X% to Cold Resistance'), line('cold', '+X% to Cold Resistance'))).toEqual([true, 1]);
  // A line with no id (one the page writes itself) still goes by its words.
  expect(change(line(undefined, 'Any mod'), line(undefined, 'Any mod'))).toEqual([false, 0]);
});

it('a low roll that counts as plain junk is no mod by name any more', () => {
  expect(leftover(line('cold', 'Junk: low Cold Resistance', 'low'))).toEqual({ t: 'Junk suffix', k: 'junk', side: 'suffix' });
});
