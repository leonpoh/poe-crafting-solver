// The ready crafts' costs (Pitch.tsx): taken from the server's library prices when it answers.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { PAGE_TITLE, exampleCost, useExampleCosts } from './Pitch.tsx';
import { EXAMPLES } from './examples.ts';
import { withLive, type LiveCosts } from './recipePrices.ts';

describe('the ready crafts\' costs', () => {
  it("takes the library's costs from the server when it answers", async () => {
    const first = EXAMPLES[0]!;
    const live: LiveCosts = new Map([[`${first.id}/${first.example}`, { cost: 4242, bound: 'exact', pricesOf: '2026-12-01', divine: 100 }]]);
    const load = (): Promise<LiveCosts | null> => Promise.resolve(live);
    function Probe() {
      const list = useExampleCosts(load);
      return <p>{exampleCost(list[0]!)?.pricesOf ?? 'none'}</p>;
    }
    render(<Probe />);
    // The server's cost lands on a grade the shipped file lists. A new game patch clears them all
    // (data/simple/recipes.json) until the library is worked out again, and then nothing is overlaid.
    if (first.grades[first.example]) expect(await screen.findByText('2026-12-01')).toBeInTheDocument();
    const listed = { ...first, grades: { [first.example]: {} } };
    expect(exampleCost(withLive([listed], live)[0] as typeof first)?.pricesOf).toBe('2026-12-01');
  });
});

describe('the page\'s own title', () => {
  it('is the one simple.html writes: a shared link\'s preview title gives way to it once the page opens', () => {
    expect(/<title>([^<]+)<\/title>/.exec(readFileSync('simple.html', 'utf8'))?.[1]).toBe(PAGE_TITLE);
  });
});
