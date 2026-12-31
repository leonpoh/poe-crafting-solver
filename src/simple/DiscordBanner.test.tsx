import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nProvider } from './I18n.tsx';
import { DiscordBanner } from './DiscordBanner.tsx';
import { SITE_DISCORD_URL } from './community.ts';

const show = () => render(<I18nProvider initial="en" loaders={{}}><DiscordBanner /></I18nProvider>);

describe('the Discord banner', () => {
  beforeEach(() => localStorage.clear());

  it('links the site\'s own server in a new tab, under a heading that names it', () => {
    show();
    expect(screen.getByRole('region', { name: 'Join the PoE Crafting Solver Discord' })).toBeInTheDocument();
    const join = screen.getByRole('link', { name: 'Join the Discord' });
    expect(join).toHaveAttribute('href', SITE_DISCORD_URL);
    expect(join).toHaveAttribute('target', '_blank');
    expect(SITE_DISCORD_URL).toMatch(/^https:\/\/discord\.gg\/\w+$/);
  });

  it('hides for good once its × is pressed, in this browser', async () => {
    const first = show();
    fireEvent.click(screen.getByRole('button', { name: 'Hide the Discord banner' }));
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
    first.unmount();
    show();
    expect(screen.queryByRole('region')).toBeNull();
  });
});
