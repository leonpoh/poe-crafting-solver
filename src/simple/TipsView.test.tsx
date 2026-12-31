import { describe, expect, it } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TipsView } from './TipsView.tsx';
import { TIPS } from './tips.ts';

describe('TipsView (TIPS-5..7)', () => {
  it('TIPS-5 shows every tip, and a search narrows them to the ones that match', async () => {
    const user = userEvent.setup();
    render(<TipsView open />);
    expect(screen.getByRole('heading', { level: 1, name: 'Crafting tips' })).toBeTruthy();
    expect(screen.getAllByRole('article')).toHaveLength(TIPS.length);
    await user.type(screen.getByLabelText('Search tips'), 'whittling');
    await waitFor(() => expect(screen.getAllByRole('article').length).toBeLessThan(TIPS.length));
    const card = screen.getByRole('article', { name: 'Omen of Whittling' });
    expect(within(card).getByText(/lowest-level mod/)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/of \d+ tips/);
  });

  it('TIPS-6 a topic button keeps only its tips; nothing matching offers to clear the search', async () => {
    const user = userEvent.setup();
    render(<TipsView open />);
    await user.click(screen.getByRole('button', { name: /^Omens/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Omens/ }).getAttribute('aria-pressed')).toBe('true'));
    for (const a of screen.getAllByRole('article')) expect(within(a).getByText('Omens')).toBeTruthy();
    await user.type(screen.getByLabelText('Search tips'), 'qqqq');
    await waitFor(() => expect(screen.getByText('No tips match your search.')).toBeTruthy());
    await user.click(screen.getByRole('button', { name: 'Clear the search' }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(TIPS.length));
  });

  it('TIPS-7 a closed page is hidden and holds no tips', () => {
    const { container, rerender } = render(<TipsView open />);
    expect(screen.getAllByRole('article').length).toBe(TIPS.length);
    rerender(<TipsView open={false} />);
    expect(container.querySelector('section')!.hidden).toBe(true);
    expect(screen.queryAllByRole('article')).toHaveLength(0);
  });
});
