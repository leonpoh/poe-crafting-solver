// The owner's returning-visitors page (VisitorsApp.tsx): asks for the key once, keeps it, shows the report, and
// forgets a wrong key.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { VisitorsApp, dayName, type Report } from './VisitorsApp.tsx';
import { StepsView, lasted, type StepsReport } from './StepsView.tsx';

const REPORT: Report = {
  today: '2026-12-18',
  headline: { month: { share: 0.18, browsers: 1000, from: '2026-11-02', to: '2026-11-09' }, week: null, visitorsLast7Days: 40, returningLast7Days: 10 },
  cohorts: [
    { start: '2026-12-14', browsers: 30, nextDay: null, week: null, month: null },
    { start: '2026-11-09', browsers: 420, nextDay: 0.04, week: 0.1, month: 0.19 },
  ],
  days: [{ day: '2026-12-18', visitors: 12, returning: 3 }],
};

function server(status = 200) {
  return vi.fn((_u: string | URL | Request, init?: RequestInit) => {
    void init;
    return Promise.resolve(new Response(status === 200 ? JSON.stringify(REPORT) : '{}', { status }));
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

describe("the owner's returning-visitors page", () => {
  beforeEach(() => localStorage.clear());

  it('names days the way the table shows them', () => {
    expect(dayName('2026-12-14')).toBe('Mon 14 Dec');
    expect(dayName('2026-12-05', false)).toBe('5 Dec');
  });

  it('asks for the key, sends it with this browser\'s id, then shows the report and keeps the key', async () => {
    const f = server();
    const first = render(<VisitorsApp fetcher={f} />);
    fireEvent.change(screen.getByLabelText(/Owner key/), { target: { value: 'the-owner-key-123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show the numbers' }));
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    const body = JSON.parse(String(f.mock.calls[0]?.[1]?.body));
    expect(body.key).toBe('the-owner-key-123456');
    expect(body.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(screen.getByText('18%')).toBeInTheDocument();
    const row = screen.getByRole('row', { name: /Mon 9 Nov/ });
    expect(within(row).getByText('19%')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Mon 14 Dec/ })).getAllByLabelText('too early to tell')).toHaveLength(3);
    first.unmount();
    render(<VisitorsApp fetcher={server()} />);
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
  });

  it('forgets a wrong key (the server answers 404, as for any unknown address) and says so', async () => {
    localStorage.setItem('poecs.statsKey.v1', 'wrong-key-wrong-key');
    render(<VisitorsApp fetcher={server(404)} />);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('not the one set on the server'));
    expect(localStorage.getItem('poecs.statsKey.v1')).toBeNull();
  });
});

describe("where visitors leave, on the owner's page", () => {
  const STEPS: StepsReport = {
    reached: [100, 64, 43, 36, 29, 17], searches: 40, leftWaiting: 10,
    before: { reached: [50, 30, 20, 15, 10, 5], searches: 10, leftWaiting: 5 },
    leftAfter: [14, 70, null, 100, 35],
    waits: [{ searches: 30, left: 1 }, { searches: 0, left: 0 }, { searches: 5, left: 4 }, { searches: 5, left: 5 }],
    problems: [{ key: 'nomod', visits: 4, left: 3 }],
    back: [{ browsers: 10, back: 1 }, { browsers: 0, back: 0 }, { browsers: 4, back: 1 }, { browsers: 2, back: 1 }],
    sources: [{ key: 'google', visits: 60, plans: 20 }], devices: [{ key: 'computer', visits: 100, plans: 29 }, { key: 'phone', visits: 0, plans: 0 }],
  };

  it('says how many left at each step, marks the worst, and shows no share of nothing', () => {
    render(<StepsView r={STEPS} />);
    expect(screen.getByText('71 of 100 visits · was 80%')).toBeInTheDocument();
    // Ten searches the week before are too few to compare with.
    expect(screen.getByText('10 of 40 searches')).toBeInTheDocument();
    const worst = screen.getByText('Opened the planner').closest('li')!;
    expect(worst).toHaveClass('vz-worst');
    expect(worst).toHaveTextContent('36 left here (36%)typically after 14 s');
    expect(screen.getByText('Added a modifier they want').closest('li')).not.toHaveTextContent('typically');
    expect(within(screen.getByRole('table', { name: 'Waiting' })).getByRole('row', { name: /10 to 60/ })).toHaveTextContent('0–');
    expect(within(screen.getByRole('table', { name: 'Where they came from' })).getByRole('row', { name: /Google/ })).toHaveTextContent('6033%');
  });

  it('says times in words', () => {
    expect([14, 70, 120, 3600, 7500].map(lasted)).toEqual(['14 s', '1 min 10 s', '2 min', '1 h', '2 h 5 min']);
  });
});
