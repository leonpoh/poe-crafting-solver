// The numbers a ring's or an amulet's mods read once its catalyst quality is on, as the game prints them: each roll
// raised by the quality and its fraction dropped (120 at 40% reads 168), read off real gear (raisedRoll.ts). Pure.
import type { Mod } from '../../packages/engine/src/types.ts';

/** The type of mods a quality raises, and by how many percent. */
export interface Raise { readonly tag: string; readonly type: string; readonly quality: number }

/**
 * Whether the quality raises this mod: by its tags where they say. A crafted or desecrated mod's record often lacks the
 * game's type tags, so one without the tag is unknown (undefined), and so is a mod that adds skill levels.
 */
export function raisedBy(mod: Pick<Mod, 'tags' | 'source' | 'text'>, by: Raise): boolean | undefined {
  if (/ to Level of /.test(mod.text ?? '')) return undefined;
  if (mod.tags.includes(by.tag)) return true;
  return mod.source === 'normal' ? false : undefined;
}

/** A printed number or range ("120–139", "13.1–18") with the quality on. */
export const raiseRange = (range: string, quality: number): string => {
  const places = range.includes('.') ? 10 : 1;
  return range.replace(/\d+(?:\.\d+)?/g, (n) => String(Math.floor((Math.round(Number(n) * 100) * (100 + quality)) / (10_000 / places)) / places));
};

const low = (range: string): number | undefined => { const m = /\d+(?:\.\d+)?/.exec(range); return m ? Number(m[0]) : undefined; };

/**
 * The best tier this one matches once its quality is on: its lowest raised roll is at least that tier's lowest plain
 * one. `tiers` best first (display 1 = best). Undefined when it reaches no better tier.
 */
export function reachesTier(tiers: readonly { readonly display: number; readonly range: string }[], display: number, quality: number): number | undefined {
  const mine = tiers.find((t) => t.display === display);
  const from = mine && low(raiseRange(mine.range, quality));
  if (from === undefined) return undefined;
  return [...tiers].sort((a, b) => a.display - b.display).find((t) => t.display < display && (low(t.range) ?? Infinity) <= from)?.display;
}
