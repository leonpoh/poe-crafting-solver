import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nProvider } from './I18n.tsx';
import { ReportBug } from './ReportBug.tsx';
import { BUG_REPORT_URL, SITE_DISCORD_URL } from './community.ts';

const show = (craft: () => string) => render(<I18nProvider initial="en" loaders={{}}><ReportBug craft={craft} /></I18nProvider>);

describe('the footer\'s Report a bug button', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens the Discord\'s #bug-reports invite in a new tab, not the server\'s #general one', () => {
    show(() => '');
    const link = screen.getByRole('link', { name: 'Report a bug' });
    expect(link).toHaveAttribute('href', BUG_REPORT_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(BUG_REPORT_URL).toMatch(/^https:\/\/discord\.gg\/\w+$/);
    expect(BUG_REPORT_URL).not.toBe(SITE_DISCORD_URL);
  });

  it('copies the craft as it is at the click, then says so', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    let craft = 'Base: Bladed Shoes';
    show(() => craft);
    expect(screen.getByRole('status')).toHaveTextContent(/craft you have open is copied first/);
    craft = 'Base: Ruby Ring';
    fireEvent.click(screen.getByRole('link', { name: 'Report a bug' }));
    expect(writeText).toHaveBeenCalledWith('Base: Ruby Ring');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your craft is copied'));
  });

  it('still opens the channel when the browser refuses the clipboard', async () => {
    const writeText = vi.fn(() => Promise.reject(new Error('denied')));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    show(() => 'x');
    const link = screen.getByRole('link', { name: 'Report a bug' });
    fireEvent.click(link);
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(screen.getByRole('status')).not.toHaveTextContent('Your craft is copied');
    expect(link).toHaveAttribute('href', BUG_REPORT_URL);
  });
});
