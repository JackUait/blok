use std::collections::{HashMap, VecDeque};

use crate::worker::Worker;

/// Bounds what a pool remembers. Each state of a document has its own name,
/// and an engine keeps only the last few.
pub(crate) const DOCUMENTS_KNOWN: usize = 256;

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
    pub(crate) fn take(&mut self, documents: &[&str]) -> Option<Worker> {
        let at = self.choose(documents)?;
        let worker = self.workers.remove(at);
        self.remember(documents, worker.slot);
        Some(worker)
    }

    /// It only saves work: an engine answers for a name it holds, and asks for
    /// the document otherwise. A document with no free holder goes to the engine
    /// that rests longest: the one used last would drop its others.
    fn choose(&self, documents: &[&str]) -> Option<usize> {
        if documents.is_empty() {
            return self.workers.len().checked_sub(1);
        }
        let holder = documents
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
