import { describe, it, expect } from 'vitest';
import { fromOf } from './auditCraft.ts';

describe('auditCraft reads the state a move was played in', () => {
  it('keeps a fractured state key whole', () => {
    // A craft with a Fracturing Orb spells its states with a `|` (markovState.ts `withFrac`): cut at the
    // first `|`, the state was not found and its moves were never odds-checked.
    expect(fromOf('2:0:1:0:0:2|5|{"currency":"chaos"}')).toBe('2:0:1:0:0:2|5');
    expect(fromOf('!2:0:0:0:0:2|{"currency":"desecrate","mark":true}')).toBe('!2:0:0:0:0:2');
  });
});
