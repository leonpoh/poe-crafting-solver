import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { appOpener } from './inApp.ts';
import { OverlayPrompt } from '../simple/OverlayPrompt.tsx';

// A PLAN OPENED INSIDE THE OVERLAY APP'S WINDOW GOES BACK TO THE OVERLAY VIEW THERE (a player's ask, 2026-12-17): off
// the overlay view (the guide, a new craft, My crafts), the step cards offer "Open this plan in the overlay", and the app
// opens it in the same window instead of the player going through the browser.

describe('the overlay app, seen from the page', () => {
  it('is found by the open call its preload hands the page, and only by that', () => {
    const openPlan = vi.fn();
    const open = appOpener({ overlayApp: { openPlan } });
    expect(open).not.toBeNull();
    open!('https://example.test/simple.html?c=abc');
    expect(openPlan).toHaveBeenCalledWith('https://example.test/simple.html?c=abc');
    expect(appOpener({})).toBeNull();
    expect(appOpener({ overlayApp: { version: '0.2.0' } })).toBeNull();
    expect(appOpener(undefined)).toBeNull();
  });

  it('offers one button in the app window, even with no download in this browser', async () => {
    const onOpen = vi.fn(() => Promise.resolve());
    render(<OverlayPrompt onOpen={onOpen} inApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Open this plan in the overlay' }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: 'Download the overlay' })).toBeNull();
  });
});
