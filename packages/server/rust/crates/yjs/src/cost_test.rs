use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use blok_jsjson::Value;

use crate::test_support::doc_with_id;
use crate::{Doc, decode};

fn write(doc: &Doc, value: f64) -> Vec<u8> {
    let map = doc.get_map("m").unwrap();
    doc.transact(|txn| map.set(txn, "k", Value::Number(value)))
        .unwrap()
        .expect("a write emits")
}

#[test]
fn a_keypress_costs_the_same_with_many_clients() {
    let fastest = |clients: u32| -> Duration {
        let doc = doc_with_id(1);
        for client in 0..clients {
            doc.apply_update(&write(&doc_with_id(100 + client), 1.0))
                .unwrap();
        }
        let peer = doc_with_id(7);
        peer.apply_update(&doc.encode_state_as_update(&[]).unwrap())
            .unwrap();
        (0..200)
            .map(|n| {
                let update = decode(&write(&peer, f64::from(n))).unwrap();
                let start = Instant::now();
                doc.apply_decoded(&update).unwrap();
                start.elapsed()
            })
            .min()
            .unwrap()
    };
    // Noting 5000 clients takes over 100 times as long as one letter.
    let (few, many) = (fastest(1), fastest(5000));
    assert!(
        many < few * 20 + Duration::from_micros(20),
        "{few:?} with one client, {many:?} with 5000"
    );
}

#[test]
fn a_remote_change_is_not_encoded_for_listeners_of_local_ones() {
    let doc = doc_with_id(1);
    let events = Arc::new(Mutex::new(Vec::new()));
    let seen = events.clone();
    let _subscription = doc.on_local_update(move |event| {
        seen.lock()
            .unwrap()
            .push((event.local, event.update.is_empty()));
    });
    let update = write(&doc_with_id(7), 1.0);
    doc.apply_update(&update).unwrap();
    // The second time it changes nothing.
    doc.apply_update(&update).unwrap();
    assert_eq!(*events.lock().unwrap(), [(false, true)]);
    write(&doc, 2.0);
    assert_eq!(*events.lock().unwrap(), [(false, true), (true, false)]);
}
