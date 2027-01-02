// The words while a big craft still weighs its costly moves name only what the craft weighs. Since 2026-12-16 the
// Fracturing Orb and the Omen of Whittling are options, off for a new craft, but the bar and the note under the plan
// still said "still weighing the Fracturing Orb, the Omen of Whittling and Hinekora's Lock" whatever they said.
import { describe, expect, it } from 'vitest';
import { EN } from '../lib/i18n.ts';
import { gatedKey, optionsOf, weighingKey, withOrbOptions, type OrbOptions } from './orbOptions.ts';
import type { SolveRequest } from '../lib/solve.ts';

const ALL: OrbOptions[] = [
  { fracture: true, whittle: true }, { fracture: true, whittle: false },
  { fracture: false, whittle: true }, { fracture: false, whittle: false },
];
const req: SolveRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [] };
const said = (key: string): string => {
  const s = EN[key];
  if (s === undefined) throw new Error(`no English words for ${key}`);
  return s;
};

describe('optionsOf', () => {
  it('reads back the options a request was built with', () => {
    for (const o of ALL) expect(optionsOf(withOrbOptions(req, o))).toEqual(o);
  });
  it('tells a white base\'s step, which leaves only the orb out, and its words name the Forgemarks', () => {
    const o = { fracture: true, whittle: false, orb: false } as const;
    expect(optionsOf(withOrbOptions(req, o))).toEqual({ fracture: false, whittle: false, orb: false });
    for (const k of [weighingKey('res.preview', optionsOf(withOrbOptions(req, o))), gatedKey(false, optionsOf(withOrbOptions(req, o)))]) {
      expect(said(k)).toContain('Forgemarks');
      expect(said(k)).not.toContain('Fracturing Orb');
    }
  });
  it('a request without exclusions weighs both (a craft saved before the options)', () => {
    expect(optionsOf(req)).toEqual({ fracture: true, whittle: true });
  });
});

describe('the words name only the orbs the craft weighs', () => {
  for (const o of ALL) {
    const name = `fracture ${o.fracture ? 'on' : 'off'}, whittling ${o.whittle ? 'on' : 'off'}`;
    it(`while weighing and under the plan shown meanwhile (${name})`, () => {
      for (const key of ['run.weighing', 'res.preview'] as const) {
        const s = said(weighingKey(key, o));
        expect(s.includes('Fracturing Orb')).toBe(o.fracture);
        expect(s.includes('Whittling')).toBe(o.whittle);
        expect(s).toContain("Hinekora's Lock");
      }
    });
    it(`when the craft is too big to weigh them in full (${name})`, () => {
      for (const search of [true, false]) {
        const s = said(gatedKey(search, o));
        // With both off only the Lock is weighed, which adds nothing to a craft's size: the both-orbs words stand.
        if (o.fracture || o.whittle) {
          expect(s.includes('Fracturing Orb')).toBe(o.fracture);
          expect(s.includes('Whittling')).toBe(o.whittle);
        }
      }
    });
  }
});
