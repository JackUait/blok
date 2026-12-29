use blok_jsjson::Value;

use crate::parks::Reach;
use crate::test_support::doc_with_id;
use crate::{ClientStructs, DecodedUpdate, DeleteSet, Doc, decode};

fn write(doc: &Doc, index: i64) -> Vec<u8> {
    let text = doc.get_text("t").unwrap();
    doc.transact(|txn| text.insert(Some(txn), index, "x", None))
        .unwrap()
        .expect("a write emits")
}

// The parts of two people need each other in turn, so no one client's part
// can go in whole.
#[test]
fn parts_that_need_each_other_in_turn_are_not_parked() {
    let authors = [doc_with_id(1), doc_with_id(2)];
    for index in 0..20 {
        let update = write(&authors[index % 2], index as i64);
        authors[1 - index % 2].apply_update(&update).unwrap();
    }
    let whole = decode(&authors[0].encode_state_as_update(&[]).unwrap()).unwrap();
    let doc = doc_with_id(3);
    assert!(!doc.parks_new(&whole));
    assert!(!doc.apply_decoded(&whole).unwrap().pending_remains);
}

// An update may need a part that waits here, and bring what that part needs.
#[test]
fn an_update_that_frees_what_waits_and_needs_it_is_not_parked() {
    let author = doc_with_id(1);
    let updates: Vec<DecodedUpdate> = (0..3)
        .map(|index| decode(&write(&author, index)).unwrap())
        .collect();
    let doc = doc_with_id(3);
    assert!(doc.apply_decoded(&updates[1]).unwrap().pending_remains);
    assert!(doc.parks_new(&updates[2]));

    let both = DecodedUpdate {
        groups: vec![ClientStructs {
            client: 1,
            structs: vec![
                updates[0].groups[0].structs[0].clone(),
                updates[2].groups[0].structs[0].clone(),
            ],
        }],
        delete_set: DeleteSet::new(),
        max_nesting_depth: 0,
    };
    assert!(!doc.parks_new(&both));
    assert!(!doc.apply_decoded(&both).unwrap().pending_remains);
}

#[test]
fn looking_for_what_would_wait_costs_what_the_update_holds() {
    let looked = |blocks: usize| {
        let doc = doc_with_id(1);
        let map = doc.get_map("blocks").unwrap();
        let text = doc.get_text("t").unwrap();
        doc.transact(|txn| {
            for block in 0..blocks {
                map.set(txn, format!("b{block}"), Value::Bool(true))?;
            }
            text.insert(Some(txn), 0, "word", None)
        })
        .unwrap();
        let writer = doc_with_id(2);
        writer
            .apply_update(&doc.encode_state_as_update(&[]).unwrap())
            .unwrap();
        let letter = decode(&write(&writer, 4)).unwrap();
        let state = doc.lock();
        let mut reach = Reach::new(&state.store, &letter);
        assert!(!reach.parks_new(&letter));
        reach.looked
    };
    let small = looked(10);
    assert_eq!(looked(10_000), small);
    assert!((1..=10).contains(&small), "{small}");
}
