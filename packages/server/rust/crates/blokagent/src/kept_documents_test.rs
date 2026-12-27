use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use blok_collab_convert::EditOp;
use blok_collab_room::EditStatus;
use blok_jsjson::{Str, new_object};
use blok_jsruntime::{Options as PoolOptions, Pool};

use crate::kept_documents::{KeptDocument, KeptDocuments, MAX_SIZE, same_document};
use crate::normalize_test::records;
use crate::room::new_guid;
use crate::room_test::{ok_in, room_agent, run_in};
use crate::roomharness_test::{TestRoom, new_test_room};
use crate::test_support::{lookup, must_parse, string_of};
use crate::wire::write;
use crate::{Actor, Cancel, InvokeFuture, Invoker, Options};

// Go keptdocument_test.go.

const SEED: &str = r#"{"blocks":[{"id":"p","type":"paragraph","data":{"text":"one"}}]}"#;
const READ: &str = r#"{"commands":[{"name":"doc.read","args":{}}]}"#;

fn insert(text: &str) -> String {
    format!(
        r#"{{"commands":[{{"name":"text.insert","args":{{"id":"p","at":0,"text":"{text}"}}}}]}}"#
    )
}

/// Notes, call by call, whether the document went along. It has its own
/// engine: tests that share one push each other's documents out.
struct Watched {
    pool: Arc<Pool>,
    sent: Arc<Mutex<Vec<&'static str>>>,
}

impl Invoker for Watched {
    fn invoke<'a>(
        &'a self,
        cancel: &'a Cancel,
        op: &'a str,
        input: &'a str,
        timeout: Option<Duration>,
    ) -> InvokeFuture<'a> {
        if op == "agentExecute" {
            let whole = input.contains(r#""document":{"#);
            self.sent
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .push(if whole { "whole" } else { "key" });
        }
        Invoker::invoke(&*self.pool, cancel, op, input, timeout)
    }
}

struct KeptRoom {
    room: TestRoom,
    pool: Arc<Pool>,
    sent: Arc<Mutex<Vec<&'static str>>>,
}

fn kept_room() -> KeptRoom {
    let sent = Arc::new(Mutex::new(Vec::new()));
    let pool = Pool::new(PoolOptions {
        pool_size: Some(1),
        ..PoolOptions::default()
    });
    let pool = Arc::new(pool.expect("pool"));
    let watched = Watched {
        pool: pool.clone(),
        sent: sent.clone(),
    };
    let room = new_test_room(false, Some(Box::new(move |_| Arc::new(watched))));
    room.docs.hold("d", SEED);
    KeptRoom { room, pool, sent }
}

impl KeptRoom {
    fn sent(&self) -> String {
        self.sent
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .join(" ")
    }

    async fn text(&self) -> String {
        let exported = self.room.export("d").await;
        let blocks = records(lookup(Some(&exported), "blocks"));
        write(lookup(lookup(Some(blocks[0]), "data"), "text").expect("text")).expect("json")
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_room_sends_its_document_once() {
    let r = kept_room();
    for batch in [READ, &insert("two "), READ, &insert("three "), READ] {
        ok_in(&r.room, "d", batch).await;
    }
    assert_eq!(r.sent(), "whole key key key key");
    assert!(
        r.text().await.contains("three two one"),
        "{}",
        r.text().await
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_room_sends_a_document_a_person_changed() {
    let r = kept_room();
    ok_in(&r.room, "d", &insert("two ")).await;
    let edit = r
        .room
        .manager
        .edit(
            "d",
            vec![EditOp::Update {
                id: Str::from("p"),
                data: must_parse(r#"{"text":"Peer"}"#),
            }],
            &new_guid(),
            &[0; 32],
            "human-2",
            None,
        )
        .await
        .expect("peer");
    assert_eq!(edit.status, EditStatus::Applied);
    ok_in(&r.room, "d", &insert("three ")).await;
    assert_eq!(r.sent(), "whole whole");
    assert!(r.text().await.contains("three Peer"), "{}", r.text().await);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_room_sends_its_document_again_for_other_options() {
    let r = kept_room();
    ok_in(&r.room, "d", READ).await;
    let options = Options {
        disable_built_in_comments: true,
        ..Options::default()
    };
    r.room
        .executor
        .execute_in_room(&Cancel::new(), "d", READ, &room_agent(), Some(&options))
        .await
        .expect("read");
    assert_eq!(r.sent(), "whole whole");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_room_sends_its_document_to_an_engine_that_dropped_it() {
    let r = kept_room();
    ok_in(&r.room, "d", READ).await;
    // The bundle keeps eight documents, whoever sent them.
    for i in 0..9 {
        let input = format!(
            r#"{{"runtime":"csharp-live","actor":{{"kind":"agent","id":"a","name":"A"}},"batch":{READ},"documentKey":"other-{i}","document":{SEED}}}"#
        );
        Invoker::invoke(&*r.pool, &Cancel::new(), "agentExecute", &input, None)
            .await
            .expect("another room");
    }
    ok_in(&r.room, "d", &insert("two ")).await;
    assert_eq!(r.sent(), "whole key whole");
    assert!(r.text().await.contains("two one"), "{}", r.text().await);
}

// The room holds the undo steps; a kept document brings none along.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_kept_room_document_carries_no_steps() {
    let r = kept_room();
    ok_in(&r.room, "d", &insert("two ")).await;
    let mixed = r#"{"commands":[{"name":"history.undo","args":{}},{"name":"text.insert","args":{"id":"p","at":0,"text":"x"}}]}"#;
    let (execution, code) = run_in(&r.room, "d", mixed, &room_agent()).await;
    assert!(!code.is_empty(), "{}", execution.result_json);
    assert!(r.text().await.contains("two one"), "{}", r.text().await);
}

// Two rooms with equal documents never share a key.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn equal_documents_in_two_rooms_stay_apart() {
    let r = kept_room();
    r.room.docs.hold("e", SEED);
    ok_in(&r.room, "d", READ).await;
    ok_in(&r.room, "e", READ).await;
    let list = r.room.executor.live.as_ref().expect("rooms").kept.lock();
    assert_eq!(r.sent(), "whole whole");
    assert_eq!(list.len(), 2);
    assert_ne!(list[0].key, list[1].key);
}

// Agents share the room's document, but each signs its own write.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_second_agent_writes_under_its_own_name() {
    let r = kept_room();
    ok_in(&r.room, "d", &insert("two ")).await;
    let second = Actor {
        id: "agent-2".to_owned(),
        name: "Second".to_owned(),
        on_behalf_of: None,
    };
    run_in(&r.room, "d", &insert("three "), &second).await;
    let exported = r.room.export("d").await;
    let blocks = records(lookup(Some(&exported), "blocks"));
    let by = string_of(lookup(Some(blocks[0]), "lastEditedBy"));
    assert_eq!(r.sent(), "whole key");
    assert_eq!(by.as_deref(), Some("agent-2"));
}

#[test]
fn same_document_skips_time_and_key_order() {
    let same = |left: &str, right: &str| same_document(&must_parse(left), &must_parse(right));
    assert!(same(
        r#"{"time":1,"blocks":[{"id":"p","data":{"text":"<b>é"}}]}"#,
        r#"{"blocks":[{"data":{"text":"\u003Cb\u003E\u00e9"},"id":"p"}],"time":2}"#
    ));
    for other in [
        r#"{"blocks":[{"id":"q"}]}"#,
        r#"{"blocks":[{"id":"p","type":"x"}]}"#,
        r#"{"blocks":[{"di":"p"}]}"#,
        r#"{"blocks":[]}"#,
        r#"{"blocks":[{"id":"p"}],"title":"t"}"#,
    ] {
        assert!(!same(r#"{"blocks":[{"id":"p"}]}"#, other), "{other}");
    }
    assert!(!same(r#"{"a":1,"a":1,"time":1}"#, r#"{"a":1,"b":2}"#));
}

#[test]
fn keeps_no_more_than_an_engine() {
    let kept = KeptDocuments::default();
    let state = |doc_id: &str, size: usize| KeptDocument {
        doc_id: doc_id.to_owned(),
        options: String::new(),
        key: "k".to_owned(),
        document: Arc::new(new_object(Vec::new())),
        size,
    };
    for i in 0..10 {
        kept.put(state(&format!("d{i}"), 1));
    }
    assert_eq!(kept.lock().len(), 8);
    assert!(kept.take("d1", "").is_none());
    kept.put(state("big", MAX_SIZE + 1));
    assert_eq!(kept.lock().len(), 1);
    kept.forget("big");
    assert!(kept.lock().is_empty());
}
