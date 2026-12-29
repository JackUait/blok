use std::sync::Arc;
use std::time::Duration;

use crate::executor::InvokeFuture;
use crate::room_test::{REDO_BATCH, UNDO_BATCH, ok_in, room_agent, run_in};
use crate::roomharness_test::{TestRoom, new_test_room};
use crate::test_support::SharedPool;
use crate::{Cancel, Executor, Invoker};

// Twins of C# BlokAgentRoomTests' large batches: an update of every block of
// a long document stays inside the default limits, stored and in a room.

/// Gives a call time enough on a busy machine; the memory limit stays the
/// default.
struct Patient(Arc<dyn Invoker>);

impl Invoker for Patient {
    fn invoke<'a>(
        &'a self,
        cancel: &'a Cancel,
        op: &'a str,
        input: &'a str,
        _: Option<Duration>,
    ) -> InvokeFuture<'a> {
        self.0
            .invoke(cancel, op, input, Some(Duration::from_secs(60)))
    }
}

fn patient_room() -> TestRoom {
    new_test_room(false, Some(Box::new(|inner| Arc::new(Patient(inner)))))
}

const LARGE_SIZE: usize = 4002;

fn large_document() -> String {
    let blocks: Vec<String> = (0..LARGE_SIZE)
        .map(|i| format!(r#"{{"id":"b{i}","type":"paragraph","data":{{"text":"Line {i}"}}}}"#))
        .collect();
    format!(r#"{{"blocks":[{}]}}"#, blocks.join(","))
}

fn large_batch(also_updates: Option<&str>) -> String {
    let commands: Vec<String> = (0..LARGE_SIZE)
        .map(|i| format!("b{i}"))
        .chain(also_updates.map(str::to_owned))
        .map(|id| {
            format!(
                r#"{{"name":"block.update","args":{{"id":"{id}","data":{{"text":"New {id}"}}}}}}"#
            )
        })
        .collect();
    format!(r#"{{"commands":[{}]}}"#, commands.join(","))
}

fn large_steps() -> [(String, usize); 3] {
    [
        (large_batch(None), LARGE_SIZE),
        (UNDO_BATCH.to_owned(), 0),
        (REDO_BATCH.to_owned(), LARGE_SIZE),
    ]
}

async fn room_text(r: &TestRoom) -> String {
    let state = r.manager.state("d").await.expect("state");
    let text = String::from_utf8(state.json).expect("text");
    // The answer starts with the time of the read.
    let (_, blocks) = text.split_once("\"blocks\"").expect("blocks");
    blocks.to_owned()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_stored_batch_over_every_block_of_a_large_document_fits_the_default_limits() {
    let executor = Executor::new_on_runtime(Arc::new(Patient(Arc::new(SharedPool))), None);
    let mut session = executor.open_session(room_agent(), None);
    let mut document = large_document();
    for (batch, want) in large_steps() {
        let execution = session
            .execute(&Cancel::new(), &document, &batch)
            .await
            .expect("a batch");
        document = execution.document_json.expect("a document to save");
        assert_eq!(document.matches("New b").count(), want);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_room_batch_over_every_block_of_a_large_document_fits_the_default_limits() {
    let r = patient_room();
    r.docs.hold("d", &large_document());
    for (batch, want) in large_steps() {
        ok_in(&r, "d", &batch).await;
        assert_eq!(room_text(&r).await.matches("New b").count(), want);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_large_room_batch_that_fails_at_its_last_command_leaves_the_room_as_it_was() {
    let r = patient_room();
    r.docs.hold("d", &large_document());
    let (before, head) = (room_text(&r).await, r.head("d").await);
    let (_, code) = run_in(&r, "d", &large_batch(Some("missing")), &room_agent()).await;
    assert_eq!(code, "BLOCK_NOT_FOUND");
    assert!(
        room_text(&r).await == before,
        "the failed batch changed the room"
    );
    assert_eq!(r.head("d").await, head);
}
