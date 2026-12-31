import { expect, it } from 'vitest';
import { changedLines } from './lineChanges.ts';
import type { MiniLine } from './MiniCard.tsx';
import { leftover } from './lowRoll.ts';

const line = (id: string | undefined, t: string, k: MiniLine['k'] = 'want'): MiniLine => ({ ...(id ? { id } : {}), t, k, side: 'suffix' });

it('a mod drawn in other words is the same mod, and two that read alike are not', () => {
  const change = (was: MiniLine, now: MiniLine) => [changedLines([was], [now])[0]!.added === true, changedLines([was], [now]).filter((l) => l.removed).length];
  expect(change(line('cold', '+X% to Cold Resistance'), line('cold', '+42% to Cold Resistance'))).toEqual([false, 0]);
  expect(change(line('made cold', '+X% to Cold Resistance'), line('cold', '+X% to Cold Resistance'))).toEqual([true, 1]);
  // A line with no id (one the page writes itself) still goes by its words.
  expect(change(line(undefined, 'Any mod'), line(undefined, 'Any mod'))).toEqual([false, 0]);
});

it('a low roll that counts as plain junk is no mod by name any more', () => {
  expect(leftover(line('cold', 'Junk: low Cold Resistance', 'low'))).toEqual({ t: 'Junk suffix', k: 'junk', side: 'suffix' });
});

it('a mod the item holds twice: only the one that moved is marked, whichever of the two counts', () => {
  const marks = (was: MiniLine[], now: MiniLine[]) => changedLines(was, now).map((l) => `${l.id ?? l.t}${l.added ? ' NEW' : l.removed ? ' REMOVED' : ''}`);
  const [made, rolled, second] = [line('made life', 'Life (essence)'), line('life', 'Life'), line('made life', 'Junk: second Life', 'junk')];
  expect(marks([made], [rolled, second])).toEqual(['life NEW', 'made life']);
  expect(marks([rolled, second], [made])).toEqual(['made life', 'life REMOVED']);
});

it('beside a weaker copy the plan never counted, the good one is the one that landed or came off', () => {
  const marks = (was: MiniLine[], now: MiniLine[]) => changedLines(was, now).map((l) => `${l.t}${l.added ? ' NEW' : l.removed ? ' REMOVED' : ''}`);
  const [good, weak, second] = [line('recoup', 'Recouped as Life'), line('made recoup', 'Junk: Recouped as Life', 'junk'), { ...line('made recoup', 'Junk: second Recouped as Life', 'junk'), spare: 'Recouped as Life' }];
  expect(marks([weak], [good, second])).toEqual(['Recouped as Life NEW', 'Junk: second Recouped as Life']);
  expect(marks([good, second], [weak])).toEqual(['Junk: Recouped as Life', 'Recouped as Life REMOVED']);
  // One as good as asked for did count: a rolled one landing beside it is the second.
  const made = line('made recoup', 'Recouped as Life (essence)');
  expect(marks([made], [good, second])).toEqual(['Recouped as Life', 'Junk: second Recouped as Life NEW']);
  expect(marks([good, second], [made])).toEqual(['Recouped as Life (essence)', 'Junk: second Recouped as Life REMOVED']);
});

it('a bone’s mod and a lock stay on their mod, and a reforge’s locked mod is a new one', () => {
  const twin = (x: Partial<MiniLine> = {}): MiniLine => ({ ...line('one of fire|cold', 'Fire or Cold'), ...x });
  const marks = (was: MiniLine[], now: MiniLine[], reforge = false) => changedLines(was, now, reforge).map((l) => `${l.desecrated ? 'D' : ''}${l.fractured ? 'F' : ''}${l.added ? '+' : l.removed ? '-' : '='}`);
  expect(marks([twin({ desecrated: true }), twin()], [twin()])).toEqual(['=', 'D-']);
  expect(marks([twin(), twin()], [twin(), twin({ fractured: true })])).toEqual(['=', 'F=']);
  expect(marks([twin()], [twin({ fractured: true })], true)).toEqual(['F+', '-']);
});
