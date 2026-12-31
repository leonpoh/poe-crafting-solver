import { describe, expect, it } from 'vitest';
import { gatedTooBigNote, junkLockNote, whittledAfterFractureNote } from './gatedNote.ts';

describe('gatedTooBigNote', () => {
  it('says whether the plan was searched for, and that a cheaper plan may exist', () => {
    expect(gatedTooBigNote(false)).toContain('uses neither');
    expect(gatedTooBigNote(true, 'us')).toContain('searched for cheaper plans');
    expect(gatedTooBigNote(true, 'us')).not.toContain('uses neither');
    for (const s of [false, true]) expect(gatedTooBigNote(s)).toContain('A cheaper plan may exist.');
  });
  it('says Whittling is used only after the fracture, and that a cheaper plan may exist', () => {
    expect(whittledAfterFractureNote('us')).toContain('only uses it after the fracture');
    expect(whittledAfterFractureNote()).toContain('A cheaper plan may exist.');
  });
  it('says the plan starts over on a locked unwanted mod, and that a cheaper plan may exist', () => {
    expect(junkLockNote()).toContain('starts over');
    expect(junkLockNote()).toContain('A cheaper plan may exist.');
  });
});
