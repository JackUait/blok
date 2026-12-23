use std::time::{Duration, Instant};

use blok_jsjson::Str;
use blok_yjs::{Doc, Options};

use crate::csharp_apply_test::ops;
use crate::csharp_yrs_compat_test::block_on;
use crate::docconverter_test::{converter, parse};
use crate::editops::EditOp;
use crate::seed_test::reader;

fn page_of(blocks: usize) -> Doc {
    let all: Vec<String> = (0..blocks)
        .map(|i| {
            format!(r#"{{"id":"b{i}","type":"paragraph","data":{{"text":[{{"text":"x"}}]}}}}"#)
        })
        .collect();
    let doc = Doc::new(Options::default());
    let data = parse(&format!(r#"{{"blocks":[{}]}}"#, all.join(",")));
    block_on(converter(reader()).seed(&doc, &data)).unwrap();
    doc
}

fn fastest(doc: &Doc, ops: &[EditOp]) -> Duration {
    let converter = converter(reader());
    (0..50)
        .map(|_| {
            let start = Instant::now();
            block_on(converter.apply_ops(doc, ops)).unwrap();
            start.elapsed()
        })
        .min()
        .unwrap()
}

#[test]
fn an_edit_inside_a_block_costs_the_same_on_any_page() {
    let (small, large) = (page_of(5), page_of(3000));
    let title = EditOp::SetPageField {
        key: Str::from("title"),
        value: Some(parse(r#""New""#)),
    };
    for ops in [
        ops(&[r#"{"op":"update","id":"b3","data":{"text":[{"text":"changed"}]}}"#]),
        vec![title],
    ] {
        // Reading 3000 blocks takes over 100 times as long as the edit.
        let (few, many) = (fastest(&small, &ops), fastest(&large, &ops));
        assert!(
            many < few * 20 + Duration::from_micros(50),
            "{few:?} on 5 blocks, {many:?} on 3000"
        );
    }
}
