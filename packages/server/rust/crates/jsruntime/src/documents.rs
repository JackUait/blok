use std::collections::{HashMap, VecDeque};

use crate::worker::Worker;

/// Bounds what a pool remembers. Each state of a document has its own name,
/// and an engine keeps only the last few.
pub(crate) const DOCUMENTS_KNOWN: usize = 256;

/// The bundle's answer from an engine that does not hold the named document
/// (src/view/server-runtime.ts).
pub(crate) const NOT_KEPT: &str = r#"{"documentNotKept":true}"#;

/// Answers a call that brings a document to a pool where a free engine has it
/// by now: the caller asks for it by name.
pub const DOCUMENT_KEPT: &str = r#"{"documentKept":true}"#;

/// The kept documents a call works from, and the one it leaves.
#[derive(Clone, Copy, Debug)]
pub struct Documents<'a> {
    names: &'a [&'a str],
    brought: bool,
}

impl<'a> Documents<'a> {
    /// The call carries the first of them whole. It runs on an engine without
    /// that one, or the next call would lack it again. The answer is
    /// [`DOCUMENT_KEPT`] when a free engine has it.
    pub fn brought(names: &'a [&'a str]) -> Self {
        Documents {
            names,
            brought: true,
        }
    }
}

impl<'a> From<&'a [&'a str]> for Documents<'a> {
    fn from(names: &'a [&'a str]) -> Self {
        Documents {
            names,
            brought: false,
        }
    }
}

impl<'a, const N: usize> From<&'a [&'a str; N]> for Documents<'a> {
    fn from(names: &'a [&'a str; N]) -> Self {
        names.as_slice().into()
    }
}

/// The engines no call uses now, and the engines of each document known last.
#[derive(Default)]
pub(crate) struct Idle {
    /// The one used last is at the end.
    workers: Vec<Worker>,
    holders: HashMap<String, Vec<usize>>,
    /// The names in `holders`, oldest first.
    known: VecDeque<String>,
}

impl Idle {
    pub(crate) fn put(&mut self, worker: Worker) {
        self.workers.push(worker);
    }

    /// The engine for a call on these documents: the one that holds one of
    /// them, if it is free, so that not every engine needs a copy.
    pub(crate) fn take(&mut self, documents: Documents<'_>) -> Option<Worker> {
        let at = self.choose(documents)?;
        let worker = self.workers.remove(at);
        self.remember(documents.names, worker.slot);
        Some(worker)
    }

    /// It only saves work: an engine answers for a name it holds, and asks for
    /// the document otherwise. A document with no free holder goes to the engine
    /// that rests longest: the one used last would drop its others.
    fn choose(&self, Documents { names, brought }: Documents<'_>) -> Option<usize> {
        let Some(first) = names.first() else {
            return self.workers.len().checked_sub(1);
        };
        if brought {
            let holders = self.holders.get(*first);
            let holds = |slot| holders.is_some_and(|holders| holders.contains(&slot));
            let without = self.workers.iter().position(|worker| !holds(worker.slot));
            if without.is_some() {
                return without;
            }
        }
        let holder = names
            .iter()
            .filter_map(|name| self.holders.get(*name))
            .flatten()
            .find_map(|slot| self.workers.iter().position(|worker| worker.slot == *slot));
        holder.or((!self.workers.is_empty()).then_some(0))
    }

    /// Adds the engine to the holders of the documents. One that helped out
    /// while the others were busy comes after them.
    fn remember(&mut self, documents: &[&str], slot: usize) {
        for name in documents {
            if let Some(holders) = self.holders.get_mut(*name) {
                if !holders.contains(&slot) {
                    holders.push(slot);
                }
                continue;
            }
            if self.known.len() == DOCUMENTS_KNOWN
                && let Some(oldest) = self.known.pop_front()
            {
                self.holders.remove(&oldest);
            }
            self.holders.insert((*name).to_owned(), vec![slot]);
            self.known.push_back((*name).to_owned());
        }
    }

    /// Notes that the engine holds none of the documents, and says whether one
    /// that does is free. Saying so was no work, so the engine rests on.
    pub(crate) fn lacks(&mut self, documents: Documents<'_>, slot: usize) -> bool {
        if let Some(at) = self.workers.iter().position(|worker| worker.slot == slot) {
            self.workers[..=at].rotate_right(1);
        }
        for name in documents.names {
            if let Some(holders) = self.holders.get_mut(*name) {
                holders.retain(|holder| *holder != slot);
            }
        }
        self.free_holder(documents.names)
    }

    /// Whether a free engine holds one of the documents.
    fn free_holder(&self, documents: &[&str]) -> bool {
        documents
            .iter()
            .filter_map(|name| self.holders.get(*name))
            .flatten()
            .any(|slot| self.workers.iter().any(|worker| worker.slot == *slot))
    }

    /// Whether the call brings a document that a free engine has.
    pub(crate) fn has_brought(&self, Documents { names, brought }: Documents<'_>) -> bool {
        brought && self.free_holder(&names[..names.len().min(1)])
    }

    /// Drops the documents of a slot whose engine is thrown away.
    pub(crate) fn forget(&mut self, slot: usize) {
        self.holders.retain(|_, holders| {
            holders.retain(|holder| *holder != slot);
            !holders.is_empty()
        });
        self.known.retain(|name| self.holders.contains_key(name));
    }

    #[cfg(test)]
    pub(crate) fn documents_known(&self) -> usize {
        assert_eq!(self.known.len(), self.holders.len());
        self.known.len()
    }
}
