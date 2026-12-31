import { describe, expect, it } from 'vitest';
import { TIPS, TOPICS, findTips, readTips, topicCounts } from './tips.ts';
import { effectOf } from './words.ts';

describe('crafting tips (TIPS-1..4)', () => {
  it('TIPS-1 every shipped tip reads, every topic holds a tip, and there are enough of them', () => {
    expect(TIPS.length).toBeGreaterThanOrEqual(30);
    const counts = topicCounts(TIPS);
    for (const t of TOPICS) expect(counts.get(t.id) ?? 0, t.id).toBeGreaterThan(0);
  });

  it('TIPS-2 a tip for a move says exactly what the step card says for it', () => {
    const moved = TIPS.filter((t) => t.move);
    expect(moved.length).toBeGreaterThan(15);
    for (const t of moved) expect(t.body).toBe(`${effectOf(t.move!)}.`);
    expect(TIPS.find((t) => t.id === 'whittling')!.body).toMatch(/lowest-level mod/);
  });

  it('TIPS-3 search keeps tips holding every word, ignoring case, accents and quotes, within a topic', () => {
    expect(findTips(TIPS, '').length).toBe(TIPS.length);
    expect(findTips(TIPS, 'WHITTLING').map((t) => t.id)).toContain('whittling');
    expect(findTips(TIPS, 'hinekoras lock').map((t) => t.id)).toContain('lock');
    const both = findTips(TIPS, 'desecrated again');
    expect(both.length).toBeGreaterThan(0);
    for (const t of both) expect(`${t.title} ${t.body} ${t.note ?? ''}`.toLowerCase()).toMatch(/desecrated[\s\S]*again|again[\s\S]*desecrated/);
    expect(findTips(TIPS, 'exalt', 'omens').every((t) => t.topic === 'omens')).toBe(true);
    expect(findTips(TIPS, 'zzzz nothing')).toEqual([]);
  });

  it('TIPS-4 a malformed file throws, naming what is wrong', () => {
    const topics = [{ id: 'orbs', label: 'Orbs' }];
    expect(() => readTips({ topics, tips: [{ id: 'a', topic: 'nope', title: 'A', body: 'b' }] })).toThrow(/no topic "nope"/);
    expect(() => readTips({ topics, tips: [{ id: 'a', topic: 'orbs', title: 'A', move: 'Not a move' }] })).toThrow(/no step card words/);
    expect(() => readTips({ topics, tips: [{ id: 'a', topic: 'orbs', title: 'A' }] })).toThrow(/a: body must be text/);
    expect(() => readTips({ topics, tips: [{ id: 'a', topic: 'orbs', title: 'A', body: 'x' }, { id: 'a', topic: 'orbs', title: 'B', body: 'y' }] })).toThrow(/listed twice/);
  });
});
