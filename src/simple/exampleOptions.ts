// "Try an example" and a library recipe open with both extra options weighed, the way their plans were worked out
// (SimpleApp `loadCraft`). The player never chose that, so what they had is kept here, across a reload too, and put
// back when they pick the next base (orbOptions.ts says why the options start off).
import { PREFS_PREFIX } from '../lib/currencyPrefs.ts';
import type { OrbOptions } from './orbOptions.ts';
import { readStored, writeStored } from './share.ts';

const KEY = `${PREFS_PREFIX}simple.exampleOptions.v1`;

/** An example is opened over these options. A second example opened after it keeps the first one's note. */
export function keepOwnOptions(o: OrbOptions): void {
  if (!readStored(KEY)) writeStored(KEY, `${o.fracture ? 1 : 0}${o.whittle ? 1 : 0}`);
}

/** The options are the player's own: they set one, or the page opened a craft from a link. */
export function forgetOwnOptions(): void {
  if (readStored(KEY)) writeStored(KEY, '');
}

/** Whether the options on the page are an example's, not the player's own pick. */
export const ownOptionsKept = (): boolean => !!readStored(KEY);

/** The options to go back to after an example, once; undefined when none was opened since. */
export function takeOwnOptions(): OrbOptions | undefined {
  const m = /^([01])([01])$/.exec(readStored(KEY) ?? '');
  forgetOwnOptions();
  return m ? { fracture: m[1] === '1', whittle: m[2] === '1' } : undefined;
}
