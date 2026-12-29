//! Takes a right away after what was already received.

use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use blok_collab::Member;
use tokio::time::timeout;

use crate::Error;
use crate::cancel::Token;
use crate::manager::{Manager, caller, spawned};
use crate::room::Room;

/// Bounds the host's change, and the recheck after it, because the document
/// serves nobody meanwhile.
const CHANGE_LIMIT: Duration = Duration::from_secs(5);

async fn limited<T>(work: impl Future<Output = Result<T, Error>>) -> Result<T, Error> {
    timeout(CHANGE_LIMIT, work)
        .await
        .unwrap_or(Err(Error::DeadlineExceeded))
}

impl Manager {
    /// Runs change once all that the document's members sent before the call
    /// is worked through, and rechecks every member before the document serves
    /// anything else. It answers how many members the recheck closed. When a
    /// member could not be checked in time, it is closed and the error is
    /// DeadlineExceeded. wait
    /// bounds the wait only; when it is over first, change does not run and
    /// the error is StillReceiving. Dropping the call gives the wait up too,
    /// but not a change that has begun, because it needs its recheck.
    pub async fn after_received<F, Fut>(
        &self,
        doc_id: &str,
        wait: Duration,
        change: F,
    ) -> Result<usize, Error>
    where
        F: FnOnce() -> Fut + Send + 'static,
        Fut: Future<Output = Result<(), Error>> + Send + 'static,
    {
        if doc_id.is_empty() {
            return Err(Error::EmptyDocId);
        }
        let room = self.loaded(doc_id);
        let marks = room
            .as_ref()
            .map(|room| room.received())
            .unwrap_or_default();
        let (token, _gone) = caller();
        let (manager, doc_id) = (self.clone(), doc_id.to_owned());
        spawned(async move {
            let result = match &room {
                Some(room) => room.after_received(marks, wait, &token, change).await,
                None => limited(change()).await.map(|()| 0),
            };
            if matches!(result, Err(Error::StillReceiving)) {
                return result;
            }
            let Some(opened) = manager.loaded(&doc_id) else {
                return result;
            };
            if room.is_some_and(|room| Arc::ptr_eq(&room, &opened)) {
                return result;
            }
            // Opened meanwhile: its members may have been let in before the
            // change.
            let more = opened.recheck_everybody().await;
            Ok(result? + more?)
        })
        .await
    }
}

impl Room {
    async fn after_received<F, Fut>(
        &self,
        marks: Vec<(Arc<dyn Member>, u64)>,
        wait: Duration,
        caller: &Token,
        change: F,
    ) -> Result<usize, Error>
    where
        F: FnOnce() -> Fut + Send,
        Fut: Future<Output = Result<(), Error>> + Send,
    {
        let turn = caller.run(async {
            for (member, mark) in &marks {
                member.worked_through(*mark).await;
            }
            self.enter(caller).await
        });
        let Ok(Ok(_held)) = timeout(wait, turn).await else {
            return Err(Error::StillReceiving);
        };
        let mut st = self.state.lock().await;
        let changed = limited(change()).await;
        // Also after a failure: the change may have been made all the same.
        let expelled = self.recheck_everybody_locked(&mut st, CHANGE_LIMIT).await;
        changed.and(expelled)
    }

    /// Waits for the document without a limit: a member that is not asked
    /// would keep its old right.
    async fn recheck_everybody(&self) -> Result<usize, Error> {
        let _held = self.enter(&Token::new()).await?;
        let mut st = self.state.lock().await;
        self.recheck_everybody_locked(&mut st, CHANGE_LIMIT).await
    }
}
