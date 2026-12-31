// A sound when the craft is worked out (2026-12-09, the maintainer's call). Players couldn't tell when a solve had
// finished: a big one takes minutes, they switch to the game, and at the end the progress bar simply went away. The
// maintainer turned down banners, bars, notifications and a "Done" tag for one plain cue: a short chime when a run of
// `LONG_RUN_MS` or more ends with its final plan (not after Stop, not on a failure, not for a saved plan that opens
// at once). On by default; the speaker button by the progress bar turns it off, remembered in this browser.
// The chime is made in the page with Web Audio, so there is no sound file to fetch.
import { readStored, writeStored } from './share.ts';

export const SOUND_KEY = 'poe2htc.simple.doneSound.v1';
/** A run shorter than this (a saved plan, a cached step) ends without a sound. */
export const LONG_RUN_MS = 5000;

/** How long a run took is read off this clock (a test sets it). */
export const clock = { now: (): number => performance.now() };

export const soundOn = (): boolean => readStored(SOUND_KEY) !== '0';
export const setSoundOn = (on: boolean): void => writeStored(SOUND_KEY, on ? '1' : '0');

type Ctx = AudioContext;
let ctx: Ctx | null = null;

function context(): Ctx | null {
  try {
    const Make = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Make) return null;
    // One context for the page, kept from the click that primed it.
    if (!(ctx instanceof Make)) ctx = new Make();
    return ctx;
  } catch {
    return null;
  }
}

/** Called from the click that starts a solve: some browsers (Safari) only let a page play sound it set up in a click. */
export function primeSound(): void {
  if (!soundOn()) return;
  const c = context();
  if (c?.state === 'suspended') void c.resume().catch(() => undefined);
}

/** Two soft rising notes. True when it played (sound on and the browser has audio). */
export function playDone(): boolean {
  if (!soundOn()) return false;
  const c = context();
  if (!c) return false;
  try {
    if (c.state === 'suspended') void c.resume().catch(() => undefined);
    const at = c.currentTime + 0.02;
    [659.25, 987.77].forEach((hz, i) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.value = hz;
      const t = at + i * 0.16;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      osc.connect(gain).connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.75);
    });
    return true;
  } catch {
    return false;
  }
}
