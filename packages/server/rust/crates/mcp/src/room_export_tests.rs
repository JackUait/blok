use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, UNIX_EPOCH};

use blok_collab_convert::{DocConverter, Error, HtmlReader, RichTextHtml};
use blok_jsjson::{Str, Value as JsValue};
use blok_jsruntime::{Options as PoolOptions, Pool};
use blok_yjs::{Array, Doc, In, Map, MapEntry, Options, Transaction};
use serde_json::{Value, json};

use crate::bundle::{Bundle, Obj};
use crate::held_document::{HeldDocument, new_key};
use crate::remote::blocks_of;
use crate::room_export::RoomExport;

/// Reads legacy HTML as one segment.
struct Reader;

impl HtmlReader for Reader {
    async fn read(
        &self,
        fields: &[RichTextHtml],
        _: Option<Duration>,
    ) -> Result<Vec<Vec<JsValue>>, Error> {
        Ok(fields
            .iter()
            .map(|field| vec![JsValue::String(field.html.clone())])
            .collect())
    }
}

fn converter() -> DocConverter<Reader> {
    DocConverter {
        now: Box::new(|| UNIX_EPOCH + Duration::from_millis(1_700_000_000_000)),
        html: Reader,
        fields: None,
        log: None,
    }
}

/// Xorshift: the same edits on every run.
struct Random(u64);

impl Random {
    fn below(&mut self, limit: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % limit as u64) as usize
    }

    fn id(&mut self) -> String {
        format!("b{}", self.below(24))
    }
}

fn text(value: &str) -> In {
    In::Any(JsValue::String(Str::from(value)))
}

fn add_block(doc: &Doc, txn: &Transaction<'_>, id: &str, at: i64) {
    let block = Map::new(vec![
        MapEntry::new("id", text(id)),
        MapEntry::new("type", text("paragraph")),
        MapEntry::new(
            "data",
            Map::new(vec![MapEntry::new("text", text(&format!("<b>{id}</b>")))]),
        ),
        MapEntry::new("contentIds", Array::new(Vec::new())),
    ]);
    doc.get_map("blocks").unwrap().set(txn, id, block).unwrap();
    let order = doc.get_array("root").unwrap();
    order.insert(txn, at, vec![text(id)]).unwrap();
}

fn room(blocks: usize) -> Doc {
    let doc = Doc::new(Options::default());
    doc.transact(|txn| {
        (0..blocks).for_each(|at| add_block(&doc, txn, &format!("b{at}"), at as i64));
        Ok(())
    })
    .unwrap();
    doc
}

fn data_of(doc: &Doc, id: &str) -> Option<Map> {
    let block = doc.get_map("blocks").unwrap().get(id)?.as_map()?;
    block.get("data")?.as_map()
}

/// One change a person makes: typing, a new block, a block taken out or put
/// under another, the title.
fn type_something(random: &mut Random, doc: &Doc, txn: &Transaction<'_>) {
    let blocks = doc.get_map("blocks").unwrap();
    let order = doc.get_array("root").unwrap();
    let (id, other) = (random.id(), random.id());
    let length = order.values().len();
    match random.below(10) {
        0..=3 => {
            if let Some(data) = data_of(doc, &id) {
                let typed = format!("<i>{}</i> \"é\"\n", random.below(9));
                data.set(txn, "text", text(&typed)).unwrap();
            }
        }
        4 => {
            if let Some(data) = data_of(doc, &id) {
                let level = JsValue::Number(random.below(3) as f64);
                data.set(txn, "level", In::Any(level)).unwrap();
            }
        }
        5 => add_block(doc, txn, &id, random.below(length + 1) as i64),
        6 if length > 4 => {
            order.delete(txn, random.below(length) as i64, 1).unwrap();
        }
        7 => {
            blocks.delete(txn, id.as_str()).unwrap();
        }
        8 if id != other => {
            let block = |id: &str| blocks.get(id).and_then(|held| held.as_map());
            if let (Some(child), Some(parent)) = (block(&id), block(&other))
                && let Some(list) = parent.get("contentIds").and_then(|held| held.as_array())
            {
                child.set(txn, "parentId", text(&other)).unwrap();
                list.insert(txn, 0, vec![text(&id)]).unwrap();
            }
        }
        _ => {
            let title = format!("Title {}", random.below(5));
            let page = doc.get_map("page").unwrap();
            page.set(txn, "title", text(&title)).unwrap();
        }
    }
}

async fn full_export(doc: &Doc) -> String {
    let exported = converter().export(doc).await.unwrap();
    let bytes = blok_collab_docendpoint::serialize(&JsValue::Object(exported)).unwrap();
    String::from_utf8(bytes).unwrap()
}

/// The comparison as it was, over the whole documents.
fn same_document(left: &str, right: &str) -> bool {
    let read = |text: &str| {
        let mut document: serde_json::Map<String, Value> = serde_json::from_str(text).unwrap();
        document.remove("time");
        document
    };
    read(left) == read(right)
}

#[tokio::test]
async fn a_room_export_is_the_full_export_while_two_people_type() {
    for seed in 1..=40u64 {
        let mut random = Random(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15));
        let room = room(20);
        let state = room.encode_state_as_update(&[]).unwrap();
        let people = [(); 2].map(|()| {
            let doc = Doc::new(Options::default());
            doc.apply_update(&state).unwrap();
            doc
        });
        let mut waiting: [Vec<Vec<u8>>; 2] = Default::default();
        let mut kept = RoomExport::default();
        let mut before: Option<String> = None;
        for step in 0..120 {
            let who = random.below(3);
            let writer = people.get(who).unwrap_or(&room);
            let writes = 1 + random.below(3);
            let update = writer
                .transact(|txn| {
                    (0..writes).for_each(|_| type_something(&mut random, writer, txn));
                    Ok(())
                })
                .unwrap();
            if let Some(update) = update {
                for (to, person) in people.iter().enumerate() {
                    if to != who {
                        person.apply_update(&update).unwrap();
                    }
                }
                if let Some(waiting) = waiting.get_mut(who) {
                    waiting.push(update);
                }
            }
            // What the two typed lands later, one's between the other's.
            for waiting in &mut waiting {
                if !waiting.is_empty() && random.below(2) == 0 {
                    let at = random.below(waiting.len());
                    room.apply_update(&waiting.remove(at)).unwrap();
                }
            }
            let held = kept.export(&converter(), &room).await.unwrap();
            let want = full_export(&room).await;
            assert_eq!(held.document(), want, "seed {seed} step {step}");
            assert_eq!(held.blocks(), blocks_of(&want), "seed {seed} step {step}");
            // The engine's document, now and then an older one or another.
            let mut engine = want.replacen("\"time\":1700000000000", "\"time\":5", 1);
            if let Some(before) = before.take()
                && random.below(4) == 0
            {
                engine = before;
            }
            if random.below(4) == 0 {
                engine = engine.replacen("paragraph", "header", 1);
            }
            let same = same_document(&want, &engine);
            assert_eq!(kept.same_as(&engine), same, "seed {seed} step {step}");
            before = Some(want);
        }
    }
}

#[tokio::test]
async fn a_room_export_reads_only_what_changed() {
    let room = room(300);
    let mut kept = RoomExport::default();
    let first = kept.export(&converter(), &room).await.unwrap();
    assert!(kept.same_as(first.document()));
    let (writes, compares) = (kept.writes, kept.compares);
    room.transact(|txn| {
        let data = data_of(&room, "b7").unwrap();
        data.set(txn, "text", text("changed")).unwrap();
        Ok(())
    })
    .unwrap();
    let second = kept.export(&converter(), &room).await.unwrap();
    assert!(kept.same_as(second.document()));
    assert_eq!((kept.writes - writes, kept.compares - compares), (1, 1));
    assert!(Arc::ptr_eq(&first.blocks()[0], &second.blocks()[0]));
    assert_eq!(
        second.blocks()[7]["data"],
        json!({ "text": [{ "text": "changed" }] })
    );
}

fn members(op: &str, now: usize) -> Obj {
    let mcp = json!({ "mode": "live", "write": true });
    let actor = json!({ "id": "agent:c", "name": "c", "kind": "agent" });
    let revision = json!({ "now": format!("l{now}"), "afterWrite": format!("l{}", now + 1) });
    let input = Obj::new()
        .val("mcp", &mcp)
        .val("actor", &actor)
        .val("revision", &revision);
    if op == "mcpRead" {
        return input.val("view", &json!({ "detail": "full" }));
    }
    let batch = json!({ "commands": [{ "name": "markdown.export", "args": {} }] });
    input
        .str("nextDocumentKey", &new_key())
        .val("batch", &batch)
}

#[tokio::test]
async fn a_room_that_sends_only_changes_answers_as_one_that_sends_everything() {
    let bundle = Bundle::new(1).unwrap();
    for seed in 1..=12u64 {
        let mut random = Random(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15));
        let room = room(20);
        let person = Doc::new(Options::default());
        person
            .apply_update(&room.encode_state_as_update(&[]).unwrap())
            .unwrap();
        let mut waiting = Vec::new();
        let mut kept = RoomExport::default();
        let mut before: Option<Arc<HeldDocument>> = None;
        for step in 0..40 {
            if random.below(4) > 0 {
                let own = random.below(2) == 0;
                let writer = if own { &room } else { &person };
                let writes = 1 + random.below(2);
                let update = writer
                    .transact(|txn| {
                        (0..writes).for_each(|_| type_something(&mut random, writer, txn));
                        Ok(())
                    })
                    .unwrap();
                match update {
                    Some(update) if own => {
                        person.apply_update(&update).unwrap();
                    }
                    Some(update) => waiting.push(update),
                    None => {}
                }
            }
            while !waiting.is_empty() && random.below(2) == 0 {
                room.apply_update(&waiting.remove(0)).unwrap();
            }
            let mut held = kept.export(&converter(), &room).await.unwrap();
            if let Some(before) = &before {
                held = held.following(before);
            }
            let held = Arc::new(held);
            before = Some(held.clone());
            // Now and then a state goes by with no call on it.
            if random.below(4) == 0 {
                continue;
            }
            let op = ["mcpRead", "mcpRead", "agentExecute"][random.below(3)];
            let got = held.call(&bundle, op, members(op, step)).await;
            let fresh = HeldDocument::of_room(&full_export(&room).await);
            let want = fresh.call(&bundle, op, members(op, step)).await;
            let text = |answer: Result<crate::bundle::RawObject, _>| match answer {
                Ok(answer) => format!("{answer:?}"),
                Err(crate::bundle::BundleError(error)) => error,
            };
            assert_eq!(text(got), text(want), "seed {seed} step {step} {op}");
        }
    }
    let changes = bundle
        .change_calls
        .load(std::sync::atomic::Ordering::Relaxed);
    assert!(changes > 100, "only {changes} calls sent changes");
}

#[tokio::test]
async fn a_room_lets_go_of_the_states_an_engine_no_longer_needs() {
    let bundle = Bundle::new(1).unwrap();
    let room = room(3);
    let mut kept = RoomExport::default();
    let next = async |kept: &mut RoomExport, before: Option<&Arc<HeldDocument>>| {
        let held = kept.export(&converter(), &room).await.unwrap();
        Arc::new(match before {
            Some(before) => held.following(before),
            None => held,
        })
    };
    let read = async |held: &HeldDocument| {
        held.call(&bundle, "mcpRead", members("mcpRead", 0))
            .await
            .unwrap();
    };
    let first = next(&mut kept, None).await;
    read(&first).await;
    // No engine gets this one, so the one after it goes on from the first.
    let unread = next(&mut kept, Some(&first)).await;
    let last = next(&mut kept, Some(&unread)).await;
    assert_eq!(
        (Arc::strong_count(&first), Arc::strong_count(&unread)),
        (3, 1)
    );
    read(&unread).await;
    read(&last).await;
    assert_eq!(
        (Arc::strong_count(&first), Arc::strong_count(&unread)),
        (1, 1)
    );
}

async fn read(bundle: &Bundle, held: &HeldDocument) -> String {
    let input = Obj::new()
        .val("mcp", &json!({ "mode": "live", "write": true }))
        .val(
            "actor",
            &json!({ "id": "agent:c", "name": "c", "kind": "agent" }),
        )
        .val("revision", &json!({ "now": "l1", "afterWrite": "l2" }))
        .val("view", &json!({ "detail": "full" }));
    let answer = held.call(bundle, "mcpRead", input).await.unwrap();
    answer.to_value().to_string()
}

/// The same room again after it was removed, or after a restart, has new names,
/// so nothing an engine kept of the old one can answer.
#[tokio::test]
async fn a_room_made_again_gets_its_new_document() {
    let bundle = Bundle::new(2).unwrap();
    for (words, others) in [("before", "after"), ("after", "before")] {
        let doc = room(1);
        doc.transact(|txn| {
            data_of(&doc, "b0")
                .unwrap()
                .set(txn, "text", text(words))
                .unwrap();
            Ok(())
        })
        .unwrap();
        let held = RoomExport::default()
            .export(&converter(), &doc)
            .await
            .unwrap();
        // Twice: the second one is answered from what an engine kept.
        for _ in 0..2 {
            let answer = read(&bundle, &held).await;
            assert!(
                answer.contains(words) && !answer.contains(others),
                "{answer}"
            );
        }
    }
}

/// A call stopped while it runs replaces the engine, and with it all it kept.
#[tokio::test]
async fn a_document_of_a_replaced_engine_is_sent_again() {
    let pool = Pool::new(PoolOptions {
        pool_size: Some(1),
        ..PoolOptions::default()
    });
    let pool = Arc::new(pool.unwrap());
    let bundle = Bundle::on_pool(pool.clone());
    let doc = room(3);
    let held = RoomExport::default()
        .export(&converter(), &doc)
        .await
        .unwrap();
    let first = read(&bundle, &held).await;
    assert_eq!(read(&bundle, &held).await, first);
    let block = r#"{"type":"paragraph","data":{"text":"words"}}"#;
    let long = format!(r#"{{"blocks":[{}]}}"#, vec![block; 20_000].join(","));
    // By its memory limit: a time limit could end it before it reached the engine.
    let limit = Some(16 << 20);
    let stopped = pool
        .invoke_with("blocksToMarkdown", &long, None, limit, None)
        .await;
    assert!(stopped.is_err(), "the long call ended");
    bundle.held_calls.lock().unwrap().clear();
    assert_eq!(read(&bundle, &held).await, first);
    // Asked for by name first, then sent whole.
    let sent: Vec<bool> = bundle
        .held_calls
        .lock()
        .unwrap()
        .iter()
        .map(|call| call.1)
        .collect();
    assert_eq!(sent, [false, true]);
}

/// Two calls at once on an unchanged document: the second engine gets it once
/// at most, and no engine gets one it has.
#[tokio::test]
async fn calls_at_once_do_not_send_a_document_again_and_again() {
    let bundle = Bundle::new(2).unwrap();
    let doc = room(3000);
    let held = RoomExport::default()
        .export(&converter(), &doc)
        .await
        .unwrap();
    read(&bundle, &held).await;
    bundle.held_calls.lock().unwrap().clear();
    // The first engine is free again before a large document is written out.
    *bundle.slow_whole.lock().unwrap() = Some(Duration::from_millis(20));
    for _ in 0..40 {
        tokio::join!(read(&bundle, &held), read(&bundle, &held));
    }
    let calls = bundle.held_calls.lock().unwrap();
    let written = calls.iter().filter(|call| call.1).count();
    assert!(written <= 2, "written out {written} times for two engines");
}

/// The whole documents that engines read.
fn copies_read(bundle: &Bundle) -> usize {
    let calls = bundle.held_calls.lock().unwrap();
    let kept = bundle.kept_answers.load(Ordering::Relaxed);
    calls.iter().filter(|call| call.1).count() - kept
}

/// Eight calls at once on a document no engine has: those that waited for an
/// engine find it there, and each engine reads it once at most.
#[tokio::test]
async fn calls_that_waited_do_not_bring_the_document_again() {
    let bundle = Arc::new(Bundle::new(2).unwrap());
    let doc = room(3);
    let held = RoomExport::default()
        .export(&converter(), &doc)
        .await
        .unwrap();
    let held = Arc::new(held);
    let mut calls = tokio::task::JoinSet::new();
    for _ in 0..8 {
        let (bundle, held) = (bundle.clone(), held.clone());
        calls.spawn(async move { read(&bundle, &held).await });
    }
    let answers = calls.join_all().await;
    assert!(answers.iter().all(|answer| *answer == answers[0]));
    let copies = copies_read(&bundle);
    assert!(copies <= 2, "read {copies} times by two engines");
}
