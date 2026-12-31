// An emulator of the game's waystone crafting rules, written apart from the Waystones guide
// (src/simple/waystones.ts) — the guide's referee, as gameEmulator.ts is the solver's.
//
// It reads ONLY the waystone data (data/waystones/waystones.json: each tier's modifiers, their side, family and
// the one loot kind each adds) and states each rule once, from the game's own currency texts (RePoE 0.5.5.10):
//   • Orb of Alchemy: a white waystone becomes Rare with `alchemyMods` random modifiers;
//   • Exalted Orb: "Augments a Rare item with a new random modifier" (up to 3 prefixes and 3 suffixes);
//   • Chaos Orb: "Removes a random modifier and augments a Rare item with a new random modifier";
//   • Chaos Orb under a Chaotic omen: "replace all Modifiers on a Waystone with Modifiers that do not grant
//     <its bonus>".
// Where the game files are silent the rule is a named switch in `WaystoneRules`, so a test can say what the
// guide rests on:
//   • `omensStack`: whether several Chaotic omens all apply to one Chaos Orb (the PoE2 wiki says different
//     omen effects stack; players' 0.5.5 guides use three at once — not in the game files);
//   • `chaoticKeepsCount`: whether that reroll gives back as many modifiers as it removed (untraced).
// No waystone modifier has a published spawn weight, so every draw is uniform over what may land.

import type { AffixType } from '../../../engine/src/types.ts';

export type LootKind = 'rarity' | 'pack' | 'monsters' | 'effectiveness';

export interface WaystoneModData {
  readonly id: string;
  readonly side: AffixType;
  readonly family: string;
  readonly loot: { readonly kind: LootKind; readonly value: number; readonly waystones: number };
}

export interface WaystoneRules {
  readonly alchemyMods: number;
  readonly omensStack: boolean;
  readonly chaoticKeepsCount: boolean;
}

/** The readings the guide is built on. */
export const GUIDE_RULES: WaystoneRules = { alchemyMods: 4, omensStack: true, chaoticKeepsCount: true };

export interface Waystone {
  readonly rarity: 'normal' | 'magic' | 'rare';
  readonly mods: readonly WaystoneModData[];
}

export type WaystoneMove =
  | { readonly kind: 'alchemy' }
  | { readonly kind: 'exalt' }
  | { readonly kind: 'chaos'; readonly omens: readonly LootKind[] };

/** The outcome of one move: the new waystone, or why the game would refuse it. */
export type Played = { readonly ok: true; readonly w: Waystone } | { readonly ok: false; readonly why: string };

const CAP = 3;

export class WaystoneEmulator {
  constructor(private readonly pool: readonly WaystoneModData[], private readonly rules: WaystoneRules = GUIDE_RULES) {}

  /** The modifiers that may land on `mods` now, keeping `blocked` kinds off. */
  private eligible(mods: readonly WaystoneModData[], blocked: ReadonlySet<LootKind>): WaystoneModData[] {
    const fams = new Set(mods.map((m) => m.family));
    const count = (s: AffixType) => mods.filter((m) => m.side === s).length;
    return this.pool.filter((m) => !fams.has(m.family) && count(m.side) < CAP && !blocked.has(m.loot.kind));
  }

  private draw(mods: WaystoneModData[], rnd: () => number, blocked: ReadonlySet<LootKind> = new Set()): boolean {
    const opts = this.eligible(mods, blocked);
    if (opts.length === 0) return false;
    mods.push(opts[Math.floor(rnd() * opts.length)]!);
    return true;
  }

  play(w: Waystone, move: WaystoneMove, rnd: () => number): Played {
    const mods = [...w.mods];
    switch (move.kind) {
      case 'alchemy': {
        if (w.rarity !== 'normal') return { ok: false, why: 'an Orb of Alchemy needs a white waystone' };
        for (let i = 0; i < this.rules.alchemyMods; i++) this.draw(mods, rnd);
        return { ok: true, w: { rarity: 'rare', mods } };
      }
      case 'exalt': {
        if (w.rarity !== 'rare') return { ok: false, why: 'an Exalted Orb needs a rare waystone' };
        if (!this.draw(mods, rnd)) return { ok: false, why: 'no room for another modifier' };
        return { ok: true, w: { rarity: 'rare', mods } };
      }
      case 'chaos': {
        if (w.rarity !== 'rare' || mods.length === 0) return { ok: false, why: 'a Chaos Orb needs a rare waystone with modifiers' };
        if (move.omens.length === 0) {
          mods.splice(Math.floor(rnd() * mods.length), 1);
          this.draw(mods, rnd);
          return { ok: true, w: { rarity: 'rare', mods } };
        }
        // With omens active: every modifier goes, and the new ones avoid the omens' bonuses. Without
        // `omensStack` only the first omen counts.
        const blocked = new Set(this.rules.omensStack ? move.omens : move.omens.slice(0, 1));
        const n = this.rules.chaoticKeepsCount ? w.mods.length : this.rules.alchemyMods;
        const out: WaystoneModData[] = [];
        for (let i = 0; i < n; i++) if (!this.draw(out, rnd, blocked)) break;
        return { ok: true, w: { rarity: 'rare', mods: out } };
      }
    }
  }
}

/** A seeded random source (mulberry32), so a failing run can be replayed. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
