import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FailedView, seenAt, whatBroke } from './FailedView.tsx';

describe('what broke and what was not read, on the owner’s page', () => {
  it('draws the errors and each list of words, and says where there is none', () => {
    render(<FailedView errors={[{ message: 'RangeError: Array buffer allocation failed', doing: 'solve', where: 'Chrome, computer', first: '2026-12-22', last: Date.now(), times: 12 }]}
      words={[{ kind: 'search', top: [{ text: 'zeal', times: 4 }] }, { kind: 'elsewhere', top: [{ text: 'movement speed', times: 2, fits: 'Boots' }] }, { kind: 'line', top: [] }]} since="2026-12-25" />);
    expect(screen.getByRole('table', { name: 'Errors visitors hit' })).toHaveTextContent(/Out of memoryRangeError.*Working out a craftChrome, computer22 DecToday, \d\d:\d\d12/);
    expect(screen.getByRole('table', { name: 'Searches that found nothing' })).toHaveTextContent('zeal4');
    expect(screen.getByRole('table', { name: /picked item/ })).toHaveTextContent('movement speedBoots2');
    expect(screen.getByText(/^New since 25 Dec, when the last fix went live/)).toBeInTheDocument();
    expect(screen.getByText('None in the last 7 days.')).toBeInTheDocument();
  });
  it('says an error and a time in plain words', () => {
    expect([whatBroke('SolverError: the site was updated since this tab was opened', 'solve'), whatBroke('TypeError: Failed to fetch dynamically imported module: (file)', 'other'), whatBroke('x is undefined', 'solve'), whatBroke('x is undefined', 'plan')])
      .toEqual(['The site was updated under an open tab', 'A file would not load', 'The search crashed', 'The page crashed']);
    const now = new Date(2026, 11, 24, 9, 0);
    expect([new Date(2026, 11, 24, 8, 5), new Date(2026, 11, 23, 21, 5), new Date(2026, 11, 20, 8, 0)].map((d) => seenAt(d.getTime(), now))).toEqual(['Today, 08:05', 'Yesterday, 21:05', '20 Dec, 08:00']);
  });
});
