use std::sync::Arc;
use std::time::Duration;

use blok_blokdocs::{ConversionError, Reason};

use crate::executor::InvokeFuture;
use crate::room_test::room_agent;
use crate::roomharness_test::{TestRoom, new_test_room};
use crate::{Cancel, Error, Invoker};

/// Ends every batch with a runtime limit.
struct Limited {
    inner: Arc<dyn Invoker>,
    reason: Reason,
}

impl Invoker for Limited {
    fn invoke<'a>(
        &'a self,
        cancel: &'a Cancel,
        op: &'a str,
        input: &'a str,
        timeout: Option<Duration>,
    ) -> InvokeFuture<'a> {
        if op != "agentExecute" {
            return self.inner.invoke(cancel, op, input, timeout);
        }
        let reason = self.reason;
        Box::pin(async move {
            Err(Error::Conversion(ConversionError {
                reason,
                source: None,
            }))
        })
    }
}

const SEED: &str = r#"{"blocks":[{"id":"p","type":"paragraph","data":{"text":"Hello"}}]}"#;
const BATCH: &str = r#"{"commands":[{"name":"text.replace","args":{"id":"p","with":"One"}}]}"#;

async fn room_blocks(r: &TestRoom) -> String {
    let state = r.manager.state("d").await.expect("state");
    let text = String::from_utf8(state.json).expect("text");
    // The answer starts with the time of the read.
    let (_, blocks) = text.split_once("\"blocks\"").expect("blocks");
    blocks.to_owned()
}

fn check(err: &Error, reason: Reason, want: &str) {
    assert!(matches!(err, Error::Conversion(inner) if inner.reason == reason));
    assert_eq!(err.to_string(), want);
}

// Twins: C# BlokAgentLimitMessageTests, Go limit_message_test.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_batch_that_hits_a_limit_says_so_and_that_nothing_was_written() {
    for (reason, want) in [
        (
            Reason::DocumentTooLarge,
            "The agent call ran past the runtime's per-call allocation budget. Nothing was written.",
        ),
        (
            Reason::TimedOut,
            "The agent call ran past the runtime's timeout. Nothing was written.",
        ),
    ] {
        let r = new_test_room(
            false,
            Some(Box::new(move |inner| Arc::new(Limited { inner, reason }))),
        );
        r.docs.hold("d", SEED);
        let (before, head) = (room_blocks(&r).await, r.head("d").await);

        let stored = r
            .executor
            .execute(&Cancel::new(), SEED, BATCH, &room_agent(), None)
            .await;
        check(&stored.expect_err("a stopped batch"), reason, want);
        let live = r
            .executor
            .execute_in_room(&Cancel::new(), "d", BATCH, &room_agent(), None)
            .await;
        check(&live.expect_err("a stopped batch"), reason, want);

        assert_eq!(room_blocks(&r).await, before);
        assert_eq!(r.head("d").await, head);
    }
}
