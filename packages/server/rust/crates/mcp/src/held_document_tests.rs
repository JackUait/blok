//! A handle's document goes to an engine once; later calls name it.

use std::path::PathBuf;
use std::sync::Arc;

use serde_json::{Value, json};

use crate::bundle::{Bundle, Obj};
use crate::held_document::HeldDocument;
use crate::live_orphans_tests::{ORIGIN, SECRET, call, host};
use crate::server::Mcp;
use crate::server::tests::{execute, stored_write_with};

struct Handle {
    bundle: Arc<Bundle>,
    mcp: Mcp,
    dir: PathBuf,
    id: String,
}

impl Handle {
    async fn new() -> Handle {
        let bundle = Arc::new(Bundle::new(1).unwrap());
        let (mcp, dir, id) = stored_write_with(bundle.clone(), json!({})).await;
        let handle = Handle {
            bundle,
            mcp,
            dir,
            id,
        };
        let paragraph = |id: &str, text: &str| json!({ "name": "block.insert", "args": { "id": id, "type": "paragraph", "data": { "text": text } } });
        let made = handle
            .run(json!([paragraph("a", "one"), paragraph("b", "two")]))
            .await;
        assert!(made.contains("\"ok\":true"), "{made}");
        handle
    }

    async fn run(&self, commands: Value) -> String {
        let args = json!({ "handle": self.id, "commands": commands });
        execute(&self.mcp, "blok_execute", args)
            .await
            .unwrap()
            .structured
    }

    async fn read(&self) -> String {
        let args = json!({ "handle": self.id, "detail": "full" });
        execute(&self.mcp, "blok_read", args)
            .await
            .unwrap()
            .structured
    }

    fn saved(&self) -> String {
        std::fs::read_to_string(self.dir.join("doc.json")).unwrap()
    }

    /// The calls on the document since the last time, and whether each sent it.
    fn calls(&self) -> Vec<(String, bool)> {
        std::mem::take(&mut *self.bundle.held_calls.lock().unwrap())
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn insert(id: &str, text: &str) -> Value {
    json!([{ "name": "text.insert", "args": { "id": id, "at": 0, "text": text } }])
}

fn history(name: &str) -> Value {
    json!([{ "name": format!("history.{name}"), "args": {} }])
}

/// Without what differs between two runs of one batch: its time, and the
/// hashes over it.
fn timeless(text: &str) -> String {
    text.split('"')
        .map(|part| {
            let hash = part.strip_prefix('h').unwrap_or(part);
            let hashed = hash.len() >= 8 && hash.bytes().all(|b| b.is_ascii_hexdigit());
            let time = part.len() > 10 && part.as_bytes()[4] == b'-' && part.contains("T");
            let millis =
                part.starts_with(':') && part.bytes().filter(u8::is_ascii_digit).count() == 13;
            if hashed || time || millis { "-" } else { part }
        })
        .collect::<Vec<_>>()
        .join("\"")
}

fn named(op: &str) -> (String, bool) {
    (op.to_owned(), false)
}

fn whole(op: &str) -> (String, bool) {
    (op.to_owned(), true)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_handle_sends_its_document_to_an_engine_once() {
    let handle = Handle::new().await;
    // An engine reads the document as soon as it is open.
    assert_eq!(
        handle.calls(),
        [whole("agentKeepDocument"), named("agentExecute")]
    );
    let first = handle.read().await;
    assert_eq!(handle.read().await, first);
    for step in [insert("a", "more "), insert("b", "again "), history("undo")] {
        let answer = handle.run(step).await;
        assert!(answer.contains("\"ok\":true"), "{answer}");
    }
    handle.read().await;
    assert_eq!(
        handle.calls(),
        [
            "mcpRead",
            "mcpRead",
            "agentExecute",
            "agentExecute",
            "agentExecute",
            "mcpRead"
        ]
        .map(named)
    );
}

/// Pushes every other document out of the engine, as other handles would.
async fn forget(bundle: &Bundle) {
    for _ in 0..8 {
        let other = crate::held_document::HeldDocument::new(r#"{"blocks":[]}"#, "{}");
        let input = crate::bundle::Obj::new()
            .val("mcp", &json!({ "mode": "stored", "write": false }))
            .val(
                "actor",
                &json!({ "id": "agent:o", "name": "o", "kind": "agent" }),
            )
            .val("view", &json!({}));
        other.call(bundle, "mcpRead", input).await.unwrap();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_kept_handle_saves_and_undoes_as_one_that_sends_everything() {
    let (kept, sent) = (Handle::new().await, Handle::new().await);
    let (undo, redo) = (history("undo"), history("redo"));
    for step in [
        insert("a", "more "),
        insert("b", "again "),
        undo.clone(),
        undo.clone(),
        redo.clone(),
        insert("b", "again "),
        undo.clone(),
        redo,
        insert("gone", "x"),
        undo.clone(),
        undo,
    ] {
        forget(&sent.bundle).await;
        sent.calls();
        let answer = kept.run(step.clone()).await;
        assert_eq!(
            answer.contains("\"ok\":true"),
            step[0]["args"]["id"] != "gone",
            "{answer}"
        );
        assert_eq!(timeless(&answer), timeless(&sent.run(step).await));
        assert_eq!(sent.calls(), [named("agentExecute"), whole("agentExecute")]);
        assert_eq!(timeless(&kept.saved()), timeless(&sent.saved()));
        assert_eq!(timeless(&kept.read().await), timeless(&sent.read().await));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_save_drops_the_kept_work() {
    let handle = Handle::new().await;
    handle.run(insert("a", "more ")).await;
    std::fs::write(
        handle.dir.join("doc.json"),
        r#"{"blocks":[{"id":"b","type":"paragraph","data":{"text":"from outside"}}]}"#,
    )
    .unwrap();
    let refused = handle.run(insert("b", "again ")).await;
    assert!(refused.contains("DOCUMENT_CHANGED"), "{refused}");
    let view = handle.read().await;
    assert!(
        view.contains("from outside") && !view.contains("more one"),
        "{view}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_live_room_sends_its_document_again_only_after_a_change() {
    let address = host("held").await;
    let bundle = Arc::new(Bundle::new(1).unwrap());
    let options = json!({
        "transport": { "kind": "stdio" },
        "auth": { "kind": "none" },
        "sync": { "url": format!("ws://{address}/sync"), "origin": ORIGIN },
        "tickets": { "kind": "secret", "secret": SECRET },
    });
    let mcp = Mcp::new(bundle.clone(), &options, None, None)
        .await
        .unwrap();
    let open = json!({ "documentId": "doc", "mode": "live", "write": true });
    let opened = call(&mcp, "blok_open", open).await.unwrap();
    let handle = &opened["handle"];
    let made = json!({ "handle": handle, "commands": [
        { "name": "block.insert", "args": { "type": "paragraph", "id": "a", "data": { "text": "one" } } },
    ] });
    let made = call(&mcp, "blok_execute", made).await.unwrap();
    assert_eq!(made["ok"], true, "{made}");
    bundle.held_calls.lock().unwrap().clear();

    let read = json!({ "handle": handle, "detail": "full" });
    let first = call(&mcp, "blok_read", read.clone()).await.unwrap();
    assert_eq!(call(&mcp, "blok_read", read.clone()).await.unwrap(), first);
    assert_eq!(
        *bundle.held_calls.lock().unwrap(),
        [named("mcpRead"), named("mcpRead")]
    );
    let written = json!({ "handle": handle, "commands": insert("a", "more ") });
    let written = call(&mcp, "blok_execute", written).await.unwrap();
    assert_eq!(written["ok"], true, "{written}");
    let after = call(&mcp, "blok_read", read).await.unwrap().to_string();
    assert!(after.contains("more one"), "{after}");
    // The engine kept what the write made, which is what the room holds.
    assert_eq!(
        *bundle.held_calls.lock().unwrap(),
        [
            named("mcpRead"),
            named("mcpRead"),
            named("agentExecute"),
            named("mcpRead")
        ]
    );
    // It also keeps what each undo and redo left.
    bundle.held_calls.lock().unwrap().clear();
    for (step, has) in [("history.undo", false), ("history.redo", true)] {
        let step = json!({ "handle": handle, "commands": [{ "name": step, "args": {} }] });
        let replayed = call(&mcp, "blok_execute", step).await.unwrap();
        assert_eq!(replayed["ok"], true, "{replayed}");
        let left = json!({ "handle": handle, "detail": "full" });
        let left = call(&mcp, "blok_read", left).await.unwrap().to_string();
        assert_eq!(left.contains("more one"), has, "{left}");
    }
    assert_eq!(
        *bundle.held_calls.lock().unwrap(),
        [
            named("agentExecute"),
            named("mcpRead"),
            named("agentExecute"),
            named("mcpRead")
        ]
    );
}

#[test]
fn the_blocks_of_a_document_are_read_once() {
    let text = r#"{"time":1,"blocks":[{"id":"a"},{"id":"b"}]}"#;
    let held = HeldDocument::of_room(text);
    let first = held.blocks();
    assert_eq!(*first[0], json!({ "id": "a" }));
    assert_eq!(*first[1], json!({ "id": "b" }));
    assert_eq!(held.blocks().as_ptr(), first.as_ptr());
    // An export hands over the blocks it read, so no step reads them.
    let read = first.to_vec();
    let place = read.as_ptr();
    let after = HeldDocument::of_room(text).with_export(read, Vec::new(), String::new());
    assert_eq!(after.blocks().as_ptr(), place);
    assert!(HeldDocument::of_room("{}").blocks().is_empty());
}

/// More documents than one engine keeps, each called in turn: with two
/// engines that are free, none is sent a second time.
#[tokio::test(flavor = "multi_thread")]
async fn documents_called_in_turn_stay_with_their_engines() {
    let bundle = Bundle::new(2).unwrap();
    let held: Vec<HeldDocument> = (0..12).map(|at| words(&format!("words {at}"))).collect();
    let input = input(true).val("view", &json!({ "detail": "outline" }));
    for round in 0..3 {
        for document in &held {
            document
                .call(&bundle, "mcpRead", input.clone())
                .await
                .unwrap();
        }
        if round == 0 {
            bundle.held_calls.lock().unwrap().clear();
        }
    }
    assert_eq!(
        *bundle.held_calls.lock().unwrap(),
        vec![named("mcpRead"); 24]
    );
}

fn words(text: &str) -> HeldDocument {
    let block = json!({ "id": "p", "type": "paragraph", "data": { "text": [{ "text": text }] } });
    HeldDocument::of_room(&json!({ "blocks": [block] }).to_string())
}

fn input(write: bool) -> Obj {
    Obj::new()
        .val("mcp", &json!({ "mode": "live", "write": write }))
        .val(
            "actor",
            &json!({ "id": "agent:c", "name": "c", "kind": "agent" }),
        )
        .val("revision", &json!({ "now": "l1", "afterWrite": "l2" }))
}

/// An engine asked for a document that another one holds says so, and never
/// answers with its own: the choice only saves work.
#[tokio::test(flavor = "multi_thread")]
async fn a_wrong_engine_never_answers_with_another_document() {
    let bundle = Bundle::new(2).unwrap();
    let rooms = [("one", "of the first"), ("two", "of the second")];
    let read = input(true).val("view", &json!({ "detail": "full" }));
    for (key, text) in rooms {
        let held = words(text).named(key);
        held.call(&bundle, "mcpRead", read.clone()).await.unwrap();
    }
    for (key, text) in rooms {
        let named = read.clone().str("documentKey", key).finish();
        let right = bundle.call_raw_on(&[key], "mcpRead", &named).await.unwrap();
        assert!(right.to_value().to_string().contains(text));
    }
    for (key, other) in [("one", "two"), ("two", "one")] {
        let named = read.clone().str("documentKey", key).finish();
        let wrong = bundle.call_raw_on(&[other], "mcpRead", &named).await;
        assert_eq!(
            wrong.unwrap().to_value(),
            json!({ "documentNotKept": true })
        );
    }
}

/// What a handle may do goes with each call: the engine that holds the
/// document keeps nothing of it.
#[tokio::test(flavor = "multi_thread")]
async fn an_engine_keeps_no_permission() {
    let bundle = Bundle::new(2).unwrap();
    let held = words("kept");
    let batch = json!({ "commands": [{ "name": "text.insert", "args": { "id": "p", "at": 0, "text": "new " } }] });
    for (write, wanted) in [(true, "\"ok\":true"), (false, "READ_ONLY")] {
        let call = input(write).next_document("next").val("batch", &batch);
        let answer = held.call(&bundle, "agentExecute", call).await.unwrap();
        let text = answer.to_value().to_string();
        assert!(text.contains(wanted), "{text}");
        assert_eq!(text.contains("\"ok\":true"), write, "{text}");
    }
}

/// The root of a long page is long too, so an edit that keeps its order leaves
/// it out.
#[tokio::test]
async fn an_edit_names_the_root_only_when_a_block_moved() {
    let block =
        |id: &str, text: &str| json!({ "id": id, "type": "paragraph", "data": { "text": text } });
    let (one, two, new) = (block("a", "one"), block("b", "two"), block("a", "new"));
    let mut inside = two.clone();
    inside["parent"] = json!("a");
    let page = json!({ "title": "T" });
    let base =
        Arc::new(HeldDocument::of_room(&json!({ "blocks": [one, two] }).to_string()).named("base"));
    for (blocks, want) in [
        (
            [&new, &two],
            json!({ "changed": [new], "removed": [], "page": page }),
        ),
        (
            [&two, &one],
            json!({ "changed": [], "removed": [], "root": ["b", "a"], "page": page }),
        ),
        (
            [&one, &inside],
            json!({ "changed": [inside], "removed": [], "root": ["a"], "page": page }),
        ),
    ] {
        let texts = blocks
            .iter()
            .map(|block| block.to_string().into())
            .collect();
        let blocks = blocks.map(|block| Arc::new(block.clone())).to_vec();
        let held = HeldDocument::of_room("{}")
            .with_export(blocks, texts, page.to_string())
            .following(&base);
        let (from, members) = held.change_for_engine().await.unwrap();
        let members: Value = serde_json::from_str(&format!("{{{members}\"end\":0}}")).unwrap();
        assert_eq!((from.as_str(), &members["documentChange"]), ("base", &want));
    }
}
