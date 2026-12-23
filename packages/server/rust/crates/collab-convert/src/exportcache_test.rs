use std::sync::Arc;

use blok_jsjson::{Object, Str, Value};
use blok_yjs::{Array, Doc, In, Map, MapEntry, Options, Transaction};

use crate::export::{SlotStep, export};
use crate::exportcache::ExportCache;
use crate::fields::RichTextFields;

const IDS: [&str; 6] = ["a", "b", "c", "d", "e", "f"];

/// Xorshift: the same edits on every run.
struct Random(u64);

impl Random {
    fn below(&mut self, limit: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % limit as u64) as usize
    }

    fn id(&mut self) -> &'static str {
        IDS[self.below(IDS.len())]
    }
}

fn text(value: &str) -> In {
    In::Any(Value::String(Str::from(value)))
}

fn add_block(doc: &Doc, txn: &Transaction<'_>, id: &str, kind: &str, html: &str) {
    let block = Map::new(vec![
        MapEntry::new("id", text(id)),
        MapEntry::new("type", text(kind)),
        MapEntry::new("data", Map::new(vec![MapEntry::new("text", text(html))])),
        MapEntry::new("contentIds", Array::new(Vec::new())),
    ]);
    let blocks = doc.get_map("blocks").unwrap();
    blocks.set(txn, id, block).unwrap();
}

fn block(doc: &Doc, id: &str) -> Option<Map> {
    doc.get_map("blocks").unwrap().get(id)?.as_map()
}

/// One random write, valid or not, as any peer could make it.
fn scribble(random: &mut Random, doc: &Doc, txn: &Transaction<'_>) {
    let blocks = doc.get_map("blocks").unwrap();
    let order = doc.get_array("root").unwrap();
    let (id, other) = (random.id(), random.id());
    let known = block(doc, id);
    match (random.below(16), known) {
        (0 | 1, _) => {
            let kind = ["paragraph", "database-row", "toggle"][random.below(3)];
            let html = format!("<b>{}</b>", random.below(9));
            add_block(doc, txn, id, kind, &html);
        }
        (2, _) => {
            blocks.delete(txn, id).unwrap();
        }
        (3, _) => {
            let at = random.below(order.values().len() + 1) as i64;
            order.insert(txn, at, vec![text(id)]).unwrap();
        }
        (4, _) if !order.values().is_empty() => {
            let at = random.below(order.values().len()) as i64;
            order.delete(txn, at, 1).unwrap();
        }
        (5, Some(block)) => block.set(txn, "parentId", text(other)).unwrap(),
        (6, Some(block)) => {
            block.delete(txn, "parentId").unwrap();
        }
        (7 | 8, Some(block)) => {
            let Some(children) = block.get("contentIds").and_then(|held| held.as_array()) else {
                return;
            };
            let length = children.values().len();
            if length > 2 {
                children.delete(txn, 0, 1).unwrap();
            } else {
                let mut added = vec![text(other), In::Any(Value::Number(7.0))];
                added.truncate(1 + random.below(2));
                children
                    .insert(txn, random.below(length + 1) as i64, added)
                    .unwrap();
            }
        }
        (9, Some(block)) => {
            let key = ["type", "id", "data", "contentIds", "tunes"][random.below(5)];
            block.set(txn, key, In::Any(Value::Number(3.0))).unwrap();
        }
        (10, Some(block)) => {
            let at = random.below(1000) as f64;
            block
                .set(txn, "lastEditedAt", In::Any(Value::Number(at)))
                .unwrap();
        }
        (11, _) => blocks.set(txn, id, text("not a block")).unwrap(),
        (_, Some(block)) => {
            if let Some(data) = block.get("data").and_then(|held| held.as_map()) {
                let key = ["text", "level", "k"][random.below(3)];
                let html = format!("<u>{}</u>", random.below(9));
                data.set(txn, key, text(&html)).unwrap();
            }
        }
        _ => {}
    }
}

#[test]
fn a_cached_export_is_the_full_export_after_every_change() {
    for seed in 1..=60 {
        fuzz(seed);
    }
}

fn fuzz(seed: u64) {
    let mut random = Random(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15));
    let new_doc = |client_id| {
        Doc::new(Options {
            client_id,
            ..Options::default()
        })
    };
    let peers = [10, 11, 12].map(|client| new_doc(Some(client)));
    let (replica, mut cache) = (new_doc(None), ExportCache::default());
    let (mut full_warnings, mut cached_warnings) = (Vec::new(), Vec::new());
    let mut waiting: Vec<Vec<u8>> = Vec::new();
    for step in 0..200 {
        let peer = &peers[random.below(3)];
        let writes = 1 + random.below(3);
        let update = peer
            .transact(|txn| {
                (0..writes).for_each(|_| scribble(&mut random, peer, txn));
                Ok(())
            })
            .unwrap();
        waiting.extend(update);
        if random.below(4) == 0 {
            let state = peers[random.below(3)].encode_state_as_update(&[]).unwrap();
            peers[random.below(3)].apply_update(&state).unwrap();
        }
        if waiting.is_empty() {
            continue;
        }
        // Out of order now and then, so changes park and land later.
        let at = if random.below(5) == 0 {
            random.below(waiting.len())
        } else {
            0
        };
        replica.apply_update(&waiting.remove(at)).unwrap();

        let fields = RichTextFields::built_in();
        let mut warn = |message: &str| note(&mut full_warnings, message);
        let (blocks, slots) = export(&replica, &fields, Some(&mut warn)).unwrap();
        let mut warn = |message: &str| note(&mut cached_warnings, message);
        let cached = cache.export(&replica, &fields, Some(&mut warn)).unwrap();
        let mut cached_slots = Vec::new();
        for (index, exported) in cached.iter().enumerate() {
            for slot in &exported.slots {
                let mut slot = slot.clone();
                slot.path.insert(0, SlotStep::Index(index));
                cached_slots.push(slot);
            }
        }
        let cached: Vec<Value> = cached
            .iter()
            .map(|exported| exported.block.clone())
            .collect();
        assert_eq!(cached, blocks, "seed {seed} step {step}");
        assert_eq!(cached_slots, slots, "seed {seed} step {step}");
        assert_eq!(cached_warnings, full_warnings, "seed {seed} step {step}");
    }
}

fn note(warnings: &mut Vec<String>, message: &str) {
    if !warnings.iter().any(|known| known == message) {
        warnings.push(message.to_owned());
    }
}

#[test]
fn a_cached_export_reads_only_the_touched_blocks() {
    let doc = Doc::new(Options::default());
    doc.transact(|txn| {
        for index in 0..200 {
            let id = format!("b{index}");
            add_block(&doc, txn, &id, "paragraph", "x");
            doc.get_array("root")?.insert(txn, index, vec![text(&id)])?;
        }
        Ok(())
    })
    .unwrap();
    let fields = RichTextFields::built_in();
    let mut cache = ExportCache::default();
    let before = cache.export(&doc, &fields, None).unwrap();
    let reads = cache.reads;

    doc.transact(|txn| {
        let data = block(&doc, "b7").unwrap().get("data").unwrap();
        data.as_map().unwrap().set(txn, "text", text("changed"))
    })
    .unwrap();
    let edited = cache.export(&doc, &fields, None).unwrap();
    assert_eq!(cache.reads, reads + 1);
    assert!(Arc::ptr_eq(&before[0], &edited[0]) && !Arc::ptr_eq(&before[7], &edited[7]));

    doc.transact(|txn| {
        add_block(&doc, txn, "new", "paragraph", "x");
        doc.get_array("root")?.insert(txn, 3, vec![text("new")])
    })
    .unwrap();
    let inserted = cache.export(&doc, &fields, None).unwrap();
    assert_eq!(cache.reads, reads + 2);
    assert!(inserted.len() == 201 && Arc::ptr_eq(&before[199], &inserted[200]));
}

#[test]
fn a_page_field_change_is_reported_once() {
    let doc = Doc::new(Options::default());
    let fields = RichTextFields::built_in();
    let mut cache = ExportCache::default();
    cache.export(&doc, &fields, None).unwrap();
    assert!(cache.take_page_touched() && !cache.take_page_touched());
    doc.transact(|txn| {
        doc.get_map("page")?
            .set(txn, "title", Value::Object(Object::new()))
    })
    .unwrap();
    cache.export(&doc, &fields, None).unwrap();
    assert!(cache.take_page_touched() && !cache.take_page_touched());
}

/// One update may hold any number of link changes to one block, and each
/// reading of the block walks all its children.
#[test]
fn many_link_changes_read_a_block_once() {
    const CHANGES: usize = 300;
    for change in ["children", "parent", "nested", "block"] {
        let doc = Doc::new(Options::default());
        doc.transact(|txn| {
            for at in 0..=CHANGES {
                add_block(&doc, txn, &format!("b{at}"), "paragraph", "x");
            }
            Ok(())
        })
        .unwrap();
        let fields = RichTextFields::built_in();
        let mut cache = ExportCache::default();
        cache.export(&doc, &fields, None).unwrap();
        doc.transact(|txn| {
            let parent = block(&doc, "b0").unwrap();
            let children = parent.get("contentIds").unwrap().as_array().unwrap();
            let mut inner = children.clone();
            for at in 1..=CHANGES {
                let id = text(&format!("b{at}"));
                match change {
                    "children" => children.insert(txn, 0, vec![id])?,
                    "parent" => parent.set(txn, "parentId", id)?,
                    "nested" => {
                        inner.insert(txn, 0, vec![Array::new(Vec::new()).into()])?;
                        inner = inner.get(0).unwrap().as_array().unwrap();
                    }
                    _ => doc.get_map("blocks")?.set(txn, "b0", id)?,
                }
            }
            Ok(())
        })
        .unwrap();
        cache.export(&doc, &fields, None).unwrap();
        assert_eq!(cache.link_reads, 1, "{change}");
    }
}
