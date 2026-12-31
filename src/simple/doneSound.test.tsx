// The chime when the craft is worked out (doneSound.ts) and its on/off button (SoundToggle.tsx).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SOUND_KEY, playDone, soundOn } from './doneSound.ts';
import { SoundToggle } from './SoundToggle.tsx';
import { fakeAudio } from '../test/fakeAudio.ts';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('the chime when the craft is worked out', () => {
  it('is on by default and plays two notes', () => {
    const heard = fakeAudio();
    expect(soundOn()).toBe(true);
    expect(playDone()).toBe(true);
    expect(heard.notes).toHaveLength(2);
  });

  it('stays quiet once the player turned it off', () => {
    const heard = fakeAudio();
    localStorage.setItem(SOUND_KEY, '0');
    expect(playDone()).toBe(false);
    expect(heard.notes).toHaveLength(0);
  });

  it('the speaker button turns it off and on, and the browser remembers', async () => {
    render(<SoundToggle />);
    const on = screen.getByRole('button', { name: "Sound when it's done: on" });
    expect(on).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(on);
    expect(screen.getByRole('button', { name: "Sound when it's done: off" })).toHaveAttribute('aria-pressed', 'false');
    expect(localStorage.getItem(SOUND_KEY)).toBe('0');
    expect(soundOn()).toBe(false);
  });
});
