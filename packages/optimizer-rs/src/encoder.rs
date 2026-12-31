//! How a successor state is spelt (packages/optimizer/src/markovSymmetry.ts `encoderFor`, and the action space's own
//! encoder around it, markovActions.ts `encodeState` inside `createActionSpace`): interchangeable targets packed into
//! one canonical arrangement, then the level buckets and the fracture the state carries. Line for line.

use crate::state::*;

/// `encoderFor`: classes of interchangeable target positions (those of one member are ignored), and the Whittling
/// lines' count when `lo` carries a bucket per blocked position.
pub struct Canonical {
    classes: Vec<Vec<u32>>,
    lines: u32,
}

impl Canonical {
    pub fn new(classes: Vec<Vec<u32>>, lines: u32) -> Self {
        Canonical { classes: classes.into_iter().filter(|c| c.len() > 1).collect(), lines }
    }

    /// The canonical state, `extra` and `rarity` as given (the key's crafted-mark rule applies when it is spelt).
    pub fn encode(&self, present: u32, blocked: u32, jp: u32, js: u32, flagged: u32, rarity: u8, extra: i32, lo: u64) -> State {
        let mut p = present;
        let mut b = blocked;
        let mut f = flagged;
        let mut l = lo;
        if !self.classes.is_empty() {
            let marked = if flagged >= FLAG_TARGET { (flagged - FLAG_TARGET) as i64 } else { -1 };
            let lines = self.lines;
            for cls in &self.classes {
                let mut pres: Vec<u32> = Vec::new();
                let mut blk: Vec<u32> = Vec::new();
                for &i in cls {
                    if present & (1 << i) != 0 {
                        pres.push(i);
                    } else if blocked & (1 << i) != 0 {
                        blk.push(i);
                    }
                }
                if pres.len() + blk.len() == 0 {
                    continue;
                }
                for &i in cls {
                    p &= !(1 << i);
                    b &= !(1 << i);
                }
                // Each blocked member's bucket, read from the state as given (`lo`), as the TypeScript's map does.
                let at = |i: u32| -> i32 { if lines > 0 { blocked_low_of(lo, lines, i) } else { -1 } };
                if lines > 0 {
                    blk.sort_by(|&x, &y| at(x).cmp(&at(y)).then(x.cmp(&y)));
                    for &i in cls {
                        l = with_blocked_low(l, lines, i, -1);
                    }
                }
                let mut slot = 0;
                for &i in &pres {
                    let to = cls[slot];
                    slot += 1;
                    p |= 1 << to;
                    if i as i64 == marked {
                        f = FLAG_TARGET + to;
                    }
                }
                for &i in &blk {
                    let to = cls[slot];
                    slot += 1;
                    b |= 1 << to;
                    if i as i64 == marked {
                        f = FLAG_TARGET + to;
                    }
                    if lines > 0 {
                        l = with_blocked_low(l, lines, to, at(i));
                    }
                }
            }
        }
        State { present: p, blocked: b, jp, js, flagged: f, rarity, extra, lo: l, ..State::default() }
    }
}

/// The action space's encoder (`createActionSpace`'s `encodeState`): the canonical spelling, then the level buckets
/// a successor keeps and the fracture (and its unknown mark) of the state being expanded.
pub struct Encoder {
    pub canonical: Canonical,
    /// `flagK`: the Whittling lines' count, 0 with no Whittling axis.
    pub flag_k: u32,
    /// `blockedK`: the lines' count when blocked positions carry buckets, else 0.
    pub blocked_k: u32,
    pub n: u32,
    /// Whittling only after the fracture (`whittleAfterFracture` with a Whittling axis).
    pub after_fracture: bool,
}

/// The fracture and unknown mark of the state being expanded (`curFrac`, `curUnknown`).
#[derive(Clone, Copy, Default)]
pub struct Cur {
    pub frac: u32,
    pub unknown: bool,
}

impl Encoder {
    pub fn encode(&self, cur: Cur, present: u32, blocked: u32, jp: u32, js: u32, flagged: u32, rarity: u8, extra: i32, lo: u64) -> State {
        let junk_flag = (flagged == FLAG_JUNK_PREFIX || flagged == FLAG_JUNK_SUFFIX) && cur.frac != FRAC_FLAGGED_JUNK;
        let unknown = cur.unknown && holds_untracked(jp, js, blocked, flagged, cur.frac);
        let mut l = if self.after_fracture && (cur.frac == FRAC_NONE || unknown) {
            0
        } else if junk_flag {
            lo
        } else {
            with_flag_low(lo, self.flag_k, -1)
        };
        if self.blocked_k > 0 && l != 0 {
            let locked = locked_targets(cur.frac);
            for i in 0..self.n {
                if blocked & (1 << i) == 0 || locked & (1 << i) != 0 {
                    l = with_blocked_low(l, self.blocked_k, i, -1);
                }
            }
        }
        let mut s = self.canonical.encode(present, blocked, jp, js, flagged, rarity, extra, l);
        // The crafted mark as the key spells it, so two states are equal exactly when their keys are.
        s.extra = State::extra_kept(s.present, s.flagged, s.extra);
        // `withFrac`: the fracture is spelt only when there is one, and the unknown mark only with it.
        s.frac = cur.frac;
        s.unknown = cur.frac != 0 && unknown;
        s
    }
}
