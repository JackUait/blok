use std::collections::{HashMap, VecDeque};
use std::time::Instant;

use crate::waiting::{Patience, Waiter, Work};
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

impl Documents<'_> {
    pub(crate) fn names(&self) -> Vec<String> {
        self.names.iter().map(|name| (*name).to_owned()).collect()
    }

    pub(crate) fn is_brought(&self) -> bool {
        self.brought && !self.names.is_empty()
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

/// The engines of a pool: the free ones, what the busy ones do, and the ones
/// that hold the documents known last.
#[derive(Default)]
pub(crate) struct Idle {
    /// The free ones. The one used last is at the end.
    pub(crate) workers: Vec<Worker>,
    pub(crate) busy: HashMap<usize, Work>,
    pub(crate) holders: HashMap<String, Vec<usize>>,
    /// The length of each document in `holders`, as it was brought.
    pub(crate) sizes: HashMap<String, usize>,
    /// The names in `holders`, oldest first.
    known: VecDeque<String>,
    /// The calls that wait for an engine, oldest first.
    pub(crate) waiters: Vec<Waiter>,
    pub(crate) patience: Patience,
}

/// What a call left in its engine.
pub(crate) enum Left {
    /// The documents it named.
    Documents,
    /// Nothing: the engine said it lacks the document.
    Nothing,
    /// It failed, and so may have the copy it brought. A document the engine
    /// kept before stays.
    Failure,
}

impl Idle {
    pub(crate) fn put(&mut self, worker: Worker) {
        self.busy.remove(&worker.slot);
        self.workers.push(worker);
        self.serve();
    }

    pub(crate) fn ended(&mut self, documents: &[String], slot: usize, left: Left) {
        match left {
            Left::Documents => self.remember(documents, slot),
            Left::Nothing => {}
            Left::Failure => {
                let work = self.busy.get(&slot);
                if let Some(name) = work.and_then(|work| work.brings.clone()) {
                    self.drop_documents(&[name], slot);
                }
            }
        }
    }

    /// The place of a free engine that holds one of the documents.
    pub(crate) fn free_holder(&self, names: &[impl AsRef<str>]) -> Option<usize> {
        names
            .iter()
            .filter_map(|name| self.holders.get(name.as_ref()))
            .flatten()
            .find_map(|slot| self.workers.iter().position(|worker| worker.slot == *slot))
    }

    /// Adds the engine to the holders of the documents, after those it has. A
    /// state after a write is as large as the one before.
    pub(crate) fn remember(&mut self, documents: &[impl AsRef<str>], slot: usize) {
        let sizes = documents
            .iter()
            .filter_map(|name| self.sizes.get(name.as_ref()));
        let size = sizes.copied().max().unwrap_or_default();
        for name in documents.iter().map(AsRef::as_ref) {
            if let Some(holders) = self.holders.get_mut(name) {
                if !holders.contains(&slot) {
                    holders.push(slot);
                }
                continue;
            }
            if self.known.len() == DOCUMENTS_KNOWN
                && let Some(oldest) = self.known.pop_front()
            {
                self.holders.remove(&oldest);
                self.sizes.remove(&oldest);
            }
            self.holders.insert(name.to_owned(), vec![slot]);
            self.sizes.insert(name.to_owned(), size);
            self.known.push_back(name.to_owned());
        }
    }

    /// Notes that the engine holds none of the documents, and says whether one
    /// that does is free, or will be soon. Saying so was no work, so the engine
    /// rests on.
    pub(crate) fn lacks(&mut self, documents: Documents<'_>, slot: usize, since: Instant) -> bool {
        if let Some(at) = self.workers.iter().position(|worker| worker.slot == slot) {
            self.workers[..=at].rotate_right(1);
        }
        self.drop_documents(documents.names, slot);
        self.free_holder(documents.names).is_some()
            || self.worth_waiting(documents.names, false, since)
    }

    fn drop_documents(&mut self, documents: &[impl AsRef<str>], slot: usize) {
        for name in documents {
            if let Some(holders) = self.holders.get_mut(name.as_ref()) {
                holders.retain(|holder| *holder != slot);
            }
        }
    }

    /// Drops the documents of a slot whose engine is thrown away.
    pub(crate) fn forget(&mut self, slot: usize) {
        self.busy.remove(&slot);
        self.holders.retain(|_, holders| {
            holders.retain(|holder| *holder != slot);
            !holders.is_empty()
        });
        self.known.retain(|name| self.holders.contains_key(name));
        self.sizes.retain(|name, _| self.holders.contains_key(name));
    }

    #[cfg(test)]
    pub(crate) fn documents_known(&self) -> usize {
        assert_eq!(self.known.len(), self.holders.len());
        assert_eq!(self.known.len(), self.sizes.len());
        self.known.len()
    }
}
