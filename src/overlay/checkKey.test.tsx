import { describe, it, expect, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { CHECK_KEY_VERSION, hasCheckKey, overlayCheckKey } from './checkKey.ts';
import { OverlayBridge } from './OverlayBridge.tsx';

// THE CHECK KEY. From 0.3.0 the overlay app presses the game's Ctrl+Alt+C for the player on its own key (Alt+S unless
// changed, overlay-app/copy.cjs). The page must name that key only in an app that has it: an older app still needs
// the player to press Ctrl+Alt+C, and telling them "press Alt+S" there would leave the cards still.

type W = Window & { overlayApp?: unknown };
afterEach(() => { delete (window as W).overlayApp; });

describe('overlayCheckKey', () => {
  it('reads the key from an app that has one', () => {
    expect(overlayCheckKey({ overlayApp: { checkKey: () => 'Alt+S' } })).toBe('Alt+S');
    expect(overlayCheckKey({ overlayApp: { checkKey: () => 'Ctrl+Shift+X' } })).toBe('Ctrl+Shift+X');
  });

  it('is null outside the app, on 0.1.0/0.2.0 (no call), with no key library, or on junk', () => {
    expect(overlayCheckKey({})).toBeNull();
    expect(overlayCheckKey({ overlayApp: { version: '0.2.0' } })).toBeNull();
    expect(overlayCheckKey({ overlayApp: { checkKey: () => '' } })).toBeNull();
    expect(overlayCheckKey({ overlayApp: { checkKey: () => '<img src=x>' } })).toBeNull();
    expect(overlayCheckKey({ overlayApp: { checkKey: () => { throw new Error('gone'); } } })).toBeNull();
  });

  it('knows which downloads have the key', () => {
    expect(hasCheckKey(CHECK_KEY_VERSION)).toBe(true);
    expect(hasCheckKey('0.10.0')).toBe(true);
    expect(hasCheckKey('0.2.0')).toBe(false);
    expect(hasCheckKey('0.1.0')).toBe(false);
  });
});

describe('the overlay strip names the right key', () => {
  const data = {} as PatchData;
  const stages = [{ req: { kind: 'item' } as never, plans: [] }];

  it('in a 0.3.0 app: press Alt+S', () => {
    (window as W).overlayApp = { version: '0.3.0', checkKey: () => 'Alt+S' };
    render(<OverlayBridge data={data} stages={stages} base="Acrid Wand" />);
    expect(screen.getByText('Use your orb, then hover your Acrid Wand and press Alt+S.')).toBeInTheDocument();
  });

  it('in a 0.2.0 app: press Ctrl+Alt+C, as before', () => {
    (window as W).overlayApp = { version: '0.2.0' };
    render(<OverlayBridge data={data} stages={stages} base="Acrid Wand" />);
    expect(screen.getByText('Use your orb, then hover your Acrid Wand and press Ctrl+Alt+C.')).toBeInTheDocument();
  });
});
