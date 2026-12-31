import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { OldOverlayNote, isNewer, overlayVersion } from './OldOverlayNote.tsx';

// OVERLAY 0.1.0 HAS NO UPDATER. Every later version updates itself (overlay-app/update.cjs), but a player on 0.1.0
// only learns of a new one from the page the overlay shows. 0.1.0 hands the page `overlayApp` with no version; the
// note shows there, and only once a newer installer is published.

const w = window as unknown as { overlayApp?: { version?: string } };
const published = (version: string): typeof fetch => () =>
  Promise.resolve(new Response(JSON.stringify({ version, file: `/downloads/poe-crafting-overlay-setup-${version}.exe` })));

describe('the note for overlay 0.1.0', () => {
  afterEach(() => { delete w.overlayApp; });

  it('reads the app version, and its absence as 0.1.0', () => {
    expect(overlayVersion({})).toBeNull();
    expect(overlayVersion({ overlayApp: {} })).toBe('0.1.0');
    expect(overlayVersion({ overlayApp: { version: '0.2.0' } })).toBe('0.2.0');
  });

  it('compares versions by number', () => {
    expect(isNewer('0.2.0', '0.1.0')).toBe(true);
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('0.1.0', '0.1.0')).toBe(false);
    expect(isNewer('0.0.9', '0.1.0')).toBe(false);
    expect(isNewer('nope', '0.1.0')).toBe(false);
  });

  it('tells a player on 0.1.0 to download the newer version once, in their browser', async () => {
    w.overlayApp = {};
    render(<OldOverlayNote fetcher={published('0.2.0')} />);
    await waitFor(() => expect(screen.getByText(/new version of the overlay is out \(0\.2\.0\)/)).toBeTruthy());
    const link = screen.getByRole('link', { name: /Get it/ });
    expect(link.getAttribute('href')).toMatch(/\/#tools$/);
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('says nothing while 0.1.0 is still the latest', async () => {
    w.overlayApp = {};
    let asked = false;
    const f = ((...a: Parameters<typeof fetch>) => { asked = true; return published('0.1.0')(...a); }) as typeof fetch;
    const { container } = render(<OldOverlayNote fetcher={f} />);
    await waitFor(() => expect(asked).toBe(true));
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe('');
  });

  it('says nothing to a version that updates itself, or outside the overlay', async () => {
    for (const app of [{ version: '0.2.0' }, undefined]) {
      if (app) w.overlayApp = app; else delete w.overlayApp;
      let asked = false;
      const f = ((...a: Parameters<typeof fetch>) => { asked = true; return published('0.3.0')(...a); }) as typeof fetch;
      const { container, unmount } = render(<OldOverlayNote fetcher={f} />);
      await new Promise((r) => setTimeout(r, 0));
      expect(asked).toBe(false);
      expect(container.textContent).toBe('');
      unmount();
    }
  });
});
