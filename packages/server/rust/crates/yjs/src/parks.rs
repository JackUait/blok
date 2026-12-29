use std::collections::HashMap;

use crate::decode::{DecodedUpdate, StructKind};
use crate::deleteset::{DeleteSet, copy_ranges};
use crate::item::{Parent, Runtime};
use crate::store::Store;
use crate::{Doc, Id};

impl Doc {
    /// Whether applying update would leave a part of it waiting for changes
    /// the document does not hold. A part that waits here already does not
    /// count: a peer sends back what it was sent. It changes nothing, and
    /// costs what the update and the waiting parts hold.
    pub fn parks_new(&self, update: &DecodedUpdate) -> bool {
        Reach::new(&self.lock().store, update).parks_new(update)
    }
}

/// One struct of an update: its clocks, and the ids it needs first.
#[derive(Clone, Copy)]
struct Part {
    clock: u64,
    end: u64,
    needs: [Option<Id>; 3],
}

/// All the parts of one client, by clock.
#[derive(Default)]
struct Line {
    parts: Vec<Part>,
    next: usize,
    /// True while the walk stands on it.
    open: bool,
    /// True once it cannot go on.
    stuck: bool,
}

/// How far each client's clock would get. It follows integrate_structs, but
/// writes nothing.
pub(crate) struct Reach<'a> {
    store: &'a Store,
    clocks: HashMap<u64, u64>,
    lines: HashMap<u64, Line>,
    /// What waits in the store. Ends grow with clocks (merge_parked).
    parked: HashMap<u64, Vec<Part>>,
    /// Counts the parts and clocks read.
    pub looked: usize,
}

impl<'a> Reach<'a> {
    pub fn new(store: &'a Store, update: &DecodedUpdate) -> Reach<'a> {
        let mut lines: HashMap<u64, Line> = HashMap::new();
        for group in &update.groups {
            let line = lines.entry(group.client).or_default();
            for s in &group.structs {
                if s.kind != StructKind::Skip {
                    line.parts.push(Part {
                        clock: s.id.clock,
                        end: s.id.clock + s.length as u64,
                        needs: [s.origin, s.right_origin, s.parent_id],
                    });
                }
            }
        }
        // The update may bring what a waiting part needs, and need that part.
        let mut parked: HashMap<u64, Vec<Part>> = HashMap::new();
        for waiting in &store.pending_structs {
            let h = waiting.header();
            let needs = match waiting {
                Runtime::Item(item) => {
                    let parent = match item.parent {
                        Parent::Id(id) => Some(id),
                        _ => None,
                    };
                    [item.origin, item.right_origin, parent]
                }
                Runtime::Gc(_) | Runtime::Skip(_) => [None; 3],
            };
            parked.entry(h.id.client).or_default().push(Part {
                clock: h.id.clock,
                end: h.end(),
                needs,
            });
        }
        for (&client, waiting) in &parked {
            let line = lines.entry(client).or_default();
            line.parts.extend(waiting);
            line.parts.sort_by_key(|part| part.clock);
        }
        Reach {
            store,
            clocks: HashMap::new(),
            lines,
            parked,
            looked: 0,
        }
    }

    pub fn parks_new(&mut self, update: &DecodedUpdate) -> bool {
        for group in &update.groups {
            let from = self.settled(group.client);
            if !self.lines[&group.client].stuck {
                continue;
            }
            for s in &group.structs {
                let (start, end) = (s.id.clock.max(from), s.id.clock + s.length as u64);
                if s.kind != StructKind::Skip
                    && start < end
                    && !self.waits(group.client, start, end)
                {
                    return true;
                }
            }
        }
        let mut waiting = DeleteSet::new();
        if let Some(pending) = &self.store.pending_ds {
            copy_ranges(pending, &mut waiting);
            waiting.sort_and_merge();
        }
        for entry in &update.delete_set.clients {
            let from = self.settled(entry.client);
            let known = waiting.ranges(entry.client);
            for span in &entry.ranges {
                self.looked += 1;
                let (start, end) = (span.clock.max(from), span.clock + span.length);
                let at = known.partition_point(|r| r.clock <= start);
                if start < end && (at == 0 || end > known[at - 1].clock + known[at - 1].length) {
                    return true;
                }
            }
        }
        false
    }

    /// Whether ONE parked struct holds all these clocks. Only then does
    /// merge_parked drop the arriving one: a wider one would take the place
    /// of the words that wait.
    fn waits(&self, client: u64, start: u64, end: u64) -> bool {
        let Some(known) = self.parked.get(&client) else {
            return false;
        };
        let at = known.partition_point(|part| part.clock <= start);
        at > 0 && end <= known[at - 1].end
    }

    fn of(&mut self, client: u64) -> u64 {
        self.looked += 1;
        let store = self.store;
        *self
            .clocks
            .entry(client)
            .or_insert_with(|| store.get_state(client))
    }

    /// The first id part needs that is not there yet.
    fn missing(&mut self, client: u64, part: Part) -> Option<Id> {
        if part.clock > self.of(client) {
            return Some(Id::new(client, part.clock - 1));
        }
        part.needs
            .into_iter()
            .flatten()
            .find(|need| need.clock >= self.of(need.client))
    }

    /// How far client gets with the update in place.
    fn settled(&mut self, client: u64) -> u64 {
        if self.lines.get(&client).is_some_and(|line| !line.stuck) {
            self.walk(client);
        }
        self.of(client)
    }

    /// Takes client's line as far as it goes. It leaves a line for the one it
    /// needs, and comes back as soon as the need is met.
    fn walk(&mut self, client: u64) {
        let mut steps: Vec<(u64, Option<Id>)> = vec![(client, None)];
        self.line(client).open = true;
        while let Some(&(at, until)) = steps.last() {
            let met = until.is_some_and(|need| self.of(need.client) > need.clock);
            let line = self.line(at);
            let Some(&part) = line.parts.get(line.next).filter(|_| !met) else {
                line.open = false;
                steps.pop();
                continue;
            };
            self.looked += 1;
            let Some(need) = self.missing(at, part) else {
                let reached = self.of(at).max(part.end);
                self.clocks.insert(at, reached);
                self.line(at).next += 1;
                continue;
            };
            let carrier = self.lines.get_mut(&need.client);
            match carrier.filter(|c| !c.open && !c.stuck && c.next < c.parts.len()) {
                Some(carrier) => {
                    carrier.open = true;
                    steps.push((need.client, Some(need)));
                }
                None => {
                    // Each line here waits for the next one, so none can go on.
                    for (waiting, _) in steps {
                        let line = self.line(waiting);
                        (line.open, line.stuck) = (false, true);
                    }
                    return;
                }
            }
        }
    }

    fn line(&mut self, client: u64) -> &mut Line {
        self.lines.get_mut(&client).expect("a line of the walk")
    }
}
