//! The calls of a pool that wait for an engine.

use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::sync::oneshot;

use crate::documents::{Documents, Idle};
use crate::pool::Shared;
use crate::worker::Worker;

/// How long a call waits for a busy engine that holds its document. Such a
/// call takes up to 20 ms, and 60 in C#. A copy for another engine takes 160 to
/// 280, and 500 or more in C#, all of it the caller's.
const PATIENCE: Duration = Duration::from_millis(100);

/// How long a call waits for an engine that is getting its document. That copy
/// ends before one that starts now. The slowest one took 2 s, in C#.
const COPY_PATIENCE: Duration = Duration::from_secs(2);

/// How long a call waits for a busy engine, see the constants.
pub(crate) struct Patience {
    pub(crate) holder: Duration,
    pub(crate) copy: Duration,
}

impl Default for Patience {
    fn default() -> Self {
        Patience {
            holder: PATIENCE,
            copy: COPY_PATIENCE,
        }
    }
}

/// A call that waits for an engine.
pub(crate) struct Waiter {
    pub(crate) names: Vec<String>,
    pub(crate) brought: bool,
    pub(crate) since: Instant,
    /// Gets one engine, or None: a free one has the brought document.
    engine: oneshot::Sender<Option<Worker>>,
}

/// What a busy engine does. `brings` is the document it is given.
pub(crate) struct Work {
    pub(crate) since: Instant,
    pub(crate) brings: Option<String>,
}

/// The caller's side of a wait. Dropping it ends the wait, and an engine that
/// came at the same moment goes back.
struct Wait<'a> {
    shared: &'a Arc<Shared>,
    engine: oneshot::Receiver<Option<Worker>>,
}

impl Drop for Wait<'_> {
    fn drop(&mut self) {
        self.engine.close();
        match self.engine.try_recv() {
            Ok(Some(worker)) => self.shared.put(worker),
            _ => self.shared.idle().leave(),
        }
    }
}

impl Shared {
    /// Waits for an engine for a call that began at `since`. None when the call
    /// brings a document that a free engine has.
    pub(crate) async fn take(
        self: &Arc<Self>,
        documents: Documents<'_>,
        since: Instant,
    ) -> Option<Worker> {
        let (sender, engine) = oneshot::channel();
        self.idle().wait(documents, since, sender);
        let mut wait = Wait {
            shared: self,
            engine,
        };
        if let Ok(engine) = wait.engine.try_recv() {
            return engine;
        }
        // No engine tells when its call has become too long to wait for.
        let limits = self.idle().limits(documents);
        for limit in limits {
            tokio::select! {
                biased;
                engine = &mut wait.engine => return engine.expect(OWN_SENDER),
                () = tokio::time::sleep_until((since + limit).into()) => self.idle().serve(),
            }
        }
        (&mut wait.engine).await.expect(OWN_SENDER)
    }
}

const OWN_SENDER: &str = "jsruntime: a pool answers each call that waits";

impl Idle {
    fn wait(
        &mut self,
        documents: Documents<'_>,
        since: Instant,
        engine: oneshot::Sender<Option<Worker>>,
    ) {
        self.waiters.push(Waiter {
            names: documents.names(),
            brought: documents.is_brought(),
            since,
            engine,
        });
        self.serve();
    }

    fn limits(&self, documents: Documents<'_>) -> Vec<Duration> {
        if documents.names().is_empty() {
            return Vec::new();
        }
        vec![self.patience.holder, self.patience.copy]
    }

    /// Drops the waits whose caller is gone.
    fn leave(&mut self) {
        self.waiters.retain(|waiter| !waiter.engine.is_closed());
    }

    /// Gives the free engines to the calls that wait, the first one first. It
    /// runs whenever an engine is free again and when a call has waited long
    /// enough, so no call waits for an engine that is gone.
    pub(crate) fn serve(&mut self) {
        let mut at = 0;
        while at < self.waiters.len() && !self.workers.is_empty() {
            let waiter = &self.waiters[at];
            if waiter.brought && self.free_holder(&waiter.names[..1]).is_some() {
                let _ = self.waiters.remove(at).engine.send(None);
                continue;
            }
            let Some(chosen) = self.choose(waiter) else {
                at += 1;
                continue;
            };
            let waiter = self.waiters.remove(at);
            let worker = self.workers.remove(chosen);
            let slot = worker.slot;
            // A caller that is gone leaves the engine free.
            if let Err(Some(worker)) = waiter.engine.send(Some(worker)) {
                self.workers.insert(chosen, worker);
                continue;
            }
            let brings = waiter.brought.then(|| waiter.names[0].clone());
            if let Some(name) = &brings {
                self.remember(&[name], slot);
            }
            let since = Instant::now();
            self.busy.insert(slot, Work { since, brings });
        }
    }

    /// The place of the engine for a call, or None to wait for a busy one. It
    /// only saves work: an engine answers for a name it holds, and asks for the
    /// document otherwise. A document that no engine holds goes to the one that
    /// rests longest: the one used last would drop its others.
    fn choose(&self, waiter: &Waiter) -> Option<usize> {
        if waiter.names.is_empty() {
            return self.workers.len().checked_sub(1);
        }
        self.free_holder(&waiter.names).or_else(|| {
            (!self.worth_waiting(&waiter.names, waiter.brought, waiter.since)).then_some(0)
        })
    }

    /// Whether a busy engine that holds one of the documents will be free
    /// sooner than another one has a copy.
    pub(crate) fn worth_waiting(
        &self,
        names: &[impl AsRef<str>],
        brought: bool,
        since: Instant,
    ) -> bool {
        names.iter().any(|name| {
            let name = name.as_ref();
            let holders = self.holders.get(name).into_iter().flatten();
            holders.into_iter().any(|holder| {
                self.busy.get(holder).is_some_and(|work| {
                    let copy = work.brings.as_deref() == Some(name);
                    let limit = if copy {
                        self.patience.copy
                    } else {
                        self.patience.holder
                    };
                    (copy || !brought) && work.since.elapsed() < limit && since.elapsed() < limit
                })
            })
        })
    }
}
