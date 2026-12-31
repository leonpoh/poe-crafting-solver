//! Item states of the true-cost solve (packages/optimizer/src/markovState.ts) as numbers, and their spelling as the
//! TypeScript's state keys, character for character (`encodeState`, `withFrac`, `withMark`), so a state built here
//! is the state the TypeScript builds and the two builds can be compared key by key (scripts/moves-dump.mts).

use std::fmt::Write;

pub const FLAG_NONE: u32 = 0;
pub const FLAG_JUNK_PREFIX: u32 = 1;
pub const FLAG_JUNK_SUFFIX: u32 = 2;
pub const FLAG_TARGET: u32 = 3;

pub const FRAC_NONE: u32 = 0;
pub const FRAC_JUNK_PREFIX: u32 = 1;
pub const FRAC_JUNK_SUFFIX: u32 = 2;
pub const FRAC_FLAGGED_JUNK: u32 = 3;
pub const FRAC_TARGET: u32 = 4;
/// Several Forgemarks reforged at once: `FRAC_MULTI + mask`, every position in `mask` locked (markovState.ts).
pub const FRAC_MULTI: u32 = 1 << 20;
/// Several marks, and at least one made a mod the craft cannot use: given up on.
pub const FRAC_MULTI_DEAD: u32 = FRAC_MULTI;

/// `McRarity` by its code in a key: normal 0, magic 1, rare 2.
pub const NORMAL: u8 = 0;
pub const MAGIC: u8 = 1;
pub const RARE: u8 = 2;

/// `McState`: every field a key spells. `lo` is a `LowCode` (base-8 digits, under 2^53, so exact either way).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct State {
    pub present: u32,
    pub blocked: u32,
    pub jp: u32,
    pub js: u32,
    pub flagged: u32,
    pub rarity: u8,
    /// Contempt's (1, 2), Ferocity's (-1, -2), or an emotion's crafted target plus 3.
    pub extra: i32,
    pub lo: u64,
    pub frac: u32,
    pub unknown: bool,
    pub mark: bool,
    /// Halfway through a bone on a full item (`McState.pend`): 0 none, else the bone's number plus 1. Always with `mark`.
    pub pend: u8,
}

/// Every field, in five words mixed to one, not twelve fed to the hasher one by one: a table of states is asked once per
/// outcome. Each word's top half is folded into its bottom half, which picks the table's slot.
impl std::hash::Hash for State {
    #[inline]
    fn hash<H: std::hash::Hasher>(&self, out: &mut H) {
        let mix = |h: u64, w: u64| {
            let x = (h ^ w).wrapping_mul(0x9e37_79b9_7f4a_7c15);
            x ^ (x >> 32)
        };
        let two = |a: u32, b: u32| (a as u64) | (b as u64) << 32;
        let small = two(self.extra as u32, (self.rarity as u32) | u32::from(self.unknown) << 8 | u32::from(self.mark) << 9 | (self.pend as u32) << 16);
        let h = mix(mix(mix(two(self.present, self.blocked), two(self.jp, self.js)), two(self.flagged, self.frac)), small);
        out.write_u64(mix(h, self.lo));
    }
}

impl State {
    /// `encodeState`'s rule for the crafted-target mark: it lives only while that target is on the item and was not
    /// placed by a bone. Applied where the TypeScript applies it, when a successor is spelt.
    pub fn extra_kept(present: u32, flagged: u32, extra: i32) -> i32 {
        if extra >= 3 && ((present & (1 << (extra - 3))) == 0 || flagged == FLAG_TARGET + (extra - 3) as u32) {
            0
        } else {
            extra
        }
    }

    /// The key: `withMark(withFrac(encodeState(...), frac, unknown))` as the TypeScript spells it.
    pub fn write_key(&self, out: &mut String) {
        if self.mark {
            out.push('!');
            if self.pend > 0 {
                out.push((b'a' + self.pend - 1) as char);
            }
        }
        let x = State::extra_kept(self.present, self.flagged, self.extra);
        let _ = write!(out, "{}:{}:{}:{}:{}:{}", self.present, self.blocked, self.jp, self.js, self.flagged, self.rarity);
        if x != 0 {
            let _ = write!(out, ":{}", x);
        }
        if self.lo != 0 {
            let _ = write!(out, "~{}", self.lo);
        }
        if self.frac != 0 {
            let _ = write!(out, "|{}", self.frac);
            if self.unknown {
                out.push('?');
            }
        }
    }

    pub fn key(&self) -> String {
        let mut s = String::with_capacity(24);
        self.write_key(&mut s);
        s
    }

    /// `decodeState`: a key read back. None for text that is not a key.
    pub fn parse(key: &str) -> Option<State> {
        let mut s = State::default();
        let mut k = key;
        if let Some(rest) = k.strip_prefix('!') {
            s.mark = true;
            k = rest;
            if let Some(&c) = k.as_bytes().first() {
                if c.is_ascii_lowercase() {
                    s.pend = c - b'a' + 1;
                    k = &k[1..];
                }
            }
        }
        let (head, tail) = match k.find('|') {
            Some(bar) => (&k[..bar], Some(&k[bar + 1..])),
            None => (k, None),
        };
        if let Some(t) = tail {
            let (num, unknown) = match t.strip_suffix('?') {
                Some(n) => (n, true),
                None => (t, false),
            };
            s.frac = num.parse().ok()?;
            s.unknown = unknown;
        }
        let (body, lo) = match head.find('~') {
            Some(t) => (&head[..t], Some(&head[t + 1..])),
            None => (head, None),
        };
        if let Some(l) = lo {
            s.lo = l.parse().ok()?;
        }
        let mut f = [0i64; 7];
        let mut n = 0;
        for part in body.split(':') {
            if n == 7 {
                return None;
            }
            f[n] = part.parse().ok()?;
            n += 1;
        }
        if n < 6 || !(0..=2).contains(&f[5]) || f[..5].iter().any(|&x| !(0..=u32::MAX as i64).contains(&x)) {
            return None;
        }
        s.present = f[0] as u32;
        s.blocked = f[1] as u32;
        s.jp = f[2] as u32;
        s.js = f[3] as u32;
        s.flagged = f[4] as u32;
        s.rarity = f[5] as u8;
        s.extra = if n > 6 { f[6] as i32 } else { 0 };
        Some(s)
    }
}

// ── LowCode digits (markovState.ts) ── all integer arithmetic on exact doubles there, on u64 here.

#[inline]
pub fn pow8(n: u32) -> u64 {
    1u64 << (3 * n)
}
/// Side 0 prefix, 1 suffix.
#[inline]
fn low_digit(k: u32, side: u32, b: u32) -> u64 {
    pow8(side * k + b)
}
pub fn low_at(lo: u64, k: u32, side: u32, b: u32) -> u64 {
    (lo / low_digit(k, side, b)) % 8
}
pub fn low_on(lo: u64, k: u32, side: u32) -> u64 {
    let mut t = 0;
    for b in 0..k {
        t += low_at(lo, k, side, b);
    }
    t
}
pub fn bump_low(lo: u64, k: u32, side: u32, b: u32, up: bool) -> u64 {
    if up {
        lo + low_digit(k, side, b)
    } else {
        lo - low_digit(k, side, b)
    }
}
#[inline]
fn digit_at(lo: u64, d: u64) -> u64 {
    (lo / d) % 8
}
/// `setDigit`: `b` in 0..k sets the digit to b + 1; anything else clears it.
fn set_digit(lo: u64, d: u64, b: i32, k: u32) -> u64 {
    lo - digit_at(lo, d) * d + if b >= 0 && (b as u32) < k { (b as u64 + 1) * d } else { 0 }
}
#[inline]
fn flag_digit(k: u32) -> u64 {
    pow8(2 * k)
}
pub fn flag_low_of(lo: u64, k: u32) -> i32 {
    if k > 0 {
        digit_at(lo, flag_digit(k)) as i32 - 1
    } else {
        -1
    }
}
pub fn with_flag_low(lo: u64, k: u32, b: i32) -> u64 {
    if k > 0 {
        set_digit(lo, flag_digit(k), b, k)
    } else {
        lo
    }
}
#[inline]
fn blocked_digit(k: u32, i: u32) -> u64 {
    pow8(2 * k + 1 + i)
}
pub fn tracks_blocked(k: u32, n: u32) -> bool {
    k > 0 && k < 8 && 2 * k + 1 + n <= 17
}
pub fn blocked_low_of(lo: u64, k: u32, i: u32) -> i32 {
    if k > 0 {
        digit_at(lo, blocked_digit(k, i)) as i32 - 1
    } else {
        -1
    }
}
pub fn with_blocked_low(lo: u64, k: u32, i: u32, b: i32) -> u64 {
    if k > 0 {
        set_digit(lo, blocked_digit(k, i), b, k)
    } else {
        lo
    }
}

/// `holdsUntracked`.
pub fn holds_untracked(jp: u32, js: u32, blocked: u32, flagged: u32, frac: u32) -> bool {
    let locked_junk = if frac == FRAC_JUNK_PREFIX
        || frac == FRAC_JUNK_SUFFIX
        || (frac == FRAC_FLAGGED_JUNK && (flagged == FLAG_JUNK_PREFIX || flagged == FLAG_JUNK_SUFFIX))
    {
        1
    } else {
        0
    };
    (jp + js) as i64 - locked_junk > 0 || (blocked & !locked_targets(frac)) != 0
}

/// `lockedTargets`: every locked wanted position, as a mask.
pub fn locked_targets(frac: u32) -> u32 {
    if frac < FRAC_TARGET {
        0
    } else if frac >= FRAC_MULTI {
        frac - FRAC_MULTI
    } else {
        1 << (frac - FRAC_TARGET)
    }
}
