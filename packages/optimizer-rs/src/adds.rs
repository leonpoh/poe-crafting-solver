//! What a Chaos Orb, a two-add Exalt, an Alchemy and a Whittled Chaos share: a first outcome, then one more roll on
//! the item it left (`Space::then_add`). A build asks for that roll on the same in-between items again and again (every
//! state one mod away takes a mod off to the same item, under each omen), so each is worked out once and kept, as the
//! TypeScript keeps it (markovAddMemo.ts). The outcomes are named by number while they are summed: finding a repeat is
//! a read of an array, not a comparison of items, and the lattice reads the number too (build.rs `index_of`).
//!
//! Nothing is rounded or reordered: the same rolls, summed in the same order into the same places.

use std::sync::atomic::AtomicUsize;

use crate::encoder::Cur;
use crate::fxhash::FastMap as HashMap;
use crate::space::{Dist, Host, Space, ANY_SIDE};
use crate::state::State;

/// No lattice number asked for yet (`Names::lattice`).
pub const UNASKED: i32 = -2;
/// How many outcomes a space's kept rolls hold before they start over (12 bytes each). Read as a space is made; only a
/// test changes it (lib.rs `space_rolls_room`), to see them start over on a small craft.
pub static ROLLS_ROOM: AtomicUsize = AtomicUsize::new(1 << 20);

/// Every state this space has named, by number, and its lattice number in the build under way.
#[derive(Default)]
pub struct Names {
    ids: HashMap<State, u32>,
    pub states: Vec<State>,
    pub lattice: Vec<i32>,
    /// `then_add`'s scratch: where a state sits in the outcomes being summed, plus 1; 0 between calls.
    place: Vec<u32>,
}

impl Names {
    pub fn id(&mut self, s: &State) -> u32 {
        if let Some(&i) = self.ids.get(s) {
            return i;
        }
        let i = self.states.len() as u32;
        self.ids.insert(*s, i);
        self.states.push(*s);
        self.lattice.push(UNASKED);
        self.place.push(0);
        i
    }

    /// A new build numbers its states afresh.
    pub fn forget_lattice(&mut self) {
        self.lattice.fill(UNASKED);
    }
}

/// The rolls kept, one after the other: `(start, count)` into `ids` and `p`.
#[derive(Default)]
pub struct Rolls {
    at: HashMap<(State, u64), (u32, u32)>,
    ids: Vec<u32>,
    p: Vec<f64>,
}

impl Space {
    /// `addOutcomes(mid, floor)` at `mid`'s own rarity: where it sits in `rolls`, worked out the first time. The key
    /// carries all the roll reads: the item, the floor, and the fracture and unknown mark each successor is stamped with.
    fn roll_on(&mut self, h: &mut dyn Host, cur: Cur, mid: &State, floor: u32) -> (usize, usize) {
        let key = (*mid, (cur.frac as u64) << 32 | (floor as u64) << 1 | u64::from(cur.unknown));
        if let Some(&(from, n)) = self.rolls.at.get(&key) {
            return (from as usize, n as usize);
        }
        let adds = self.add_outcomes(h, cur, mid, floor, ANY_SIDE, mid.rarity);
        if self.rolls.ids.len() + adds.len() > self.rolls_room {
            self.rolls.at.clear();
            self.rolls.ids.clear();
            self.rolls.p.clear();
        }
        let from = self.rolls.ids.len();
        for k in &adds.keys {
            let id = self.names.id(k);
            self.rolls.ids.push(id);
        }
        self.rolls.p.extend_from_slice(&adds.p);
        self.rolls.at.insert(key, (from as u32, adds.len() as u32));
        (from, adds.len())
    }

    /// `addAfter` on each outcome of `first`: one more add at `floor` on the item it left (nothing where no add can
    /// land). The second half of a Chaos Orb, a two-add Exalt, an Alchemy's later adds and a Whittled Chaos.
    pub(crate) fn then_add(&mut self, h: &mut dyn Host, cur: Cur, first: &Dist, floor: u32) -> Dist {
        let mut out = Dist::default();
        for j in 0..first.len() {
            let mid = &first.keys[j];
            let p = first.p[j];
            let (from, n) = self.roll_on(h, cur, mid, floor);
            let names = &mut self.names;
            if n == 0 {
                let id = names.id(mid);
                out.add_named(names, id, p);
                continue;
            }
            for t in from..from + n {
                out.add_named(names, self.rolls.ids[t], p * self.rolls.p[t]);
            }
        }
        for &id in &out.ids {
            self.names.place[id as usize] = 0;
        }
        out
    }
}

impl Dist {
    /// `add`, the state by its number: the same place and the same sum.
    #[inline]
    fn add_named(&mut self, names: &mut Names, id: u32, p: f64) {
        let place = &mut names.place[id as usize];
        if *place > 0 {
            self.p[*place as usize - 1] += p;
            return;
        }
        self.ids.push(id);
        self.keys.push(names.states[id as usize]);
        self.p.push(0.0 + p);
        *place = self.ids.len() as u32;
    }
}
