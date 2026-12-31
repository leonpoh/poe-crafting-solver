import { vi } from 'vitest';

/** A stand-in AudioContext that counts the notes started. */
export function fakeAudio(): { notes: number[] } {
  const heard = { notes: [] as number[] };
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  class Ctx {
    state = 'running';
    currentTime = 0;
    destination = {};
    resume = () => Promise.resolve();
    createGain() { return { gain: param(), connect: (x: unknown) => x }; }
    createOscillator() {
      const o = { type: '', frequency: param(), connect: (x: unknown) => x, start: () => { heard.notes.push(o.frequency.value); }, stop: vi.fn() };
      return o;
    }
  }
  vi.stubGlobal('AudioContext', Ctx);
  return heard;
}
