//! The reads of opened documents that an engine makes before a first call.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

/// Reads ahead that one principal may have at once. Closing a handle frees its
/// place among the open handles, so that limit does not bound them.
const MOST: usize = 2;

#[derive(Default)]
pub(crate) struct ReadsAhead(Arc<Mutex<HashMap<String, usize>>>);

/// One read's place, given back when dropped.
pub(crate) struct Place {
    counts: Arc<Mutex<HashMap<String, usize>>>,
    principal: String,
}

impl ReadsAhead {
    /// The places taken now, by everyone.
    #[cfg(test)]
    pub(crate) fn taken(&self) -> usize {
        self.0.lock().unwrap().values().sum()
    }

    /// None when the principal has no place left: the first call then reads
    /// the document.
    pub(crate) fn start(&self, principal: &str) -> Option<Place> {
        let mut counts = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let count = counts.entry(principal.to_owned()).or_default();
        if *count >= MOST {
            return None;
        }
        *count += 1;
        Some(Place {
            counts: self.0.clone(),
            principal: principal.to_owned(),
        })
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        let mut counts = self.counts.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(count) = counts.get_mut(&self.principal) {
            *count -= 1;
            if *count == 0 {
                counts.remove(&self.principal);
            }
        }
    }
}
