use blok_jsjson::{Object, Str, Value};

use crate::placed_blocks::PlacedBlocks;
use crate::roomhistory::{id_of_block, s};

fn block(id: &str, parent: Option<&str>, mark: usize) -> Object {
    let mut block = Object::new();
    block.set(s("id"), Value::String(s(id)));
    if let Some(parent) = parent {
        block.set(s("parent"), Value::String(s(parent)));
    }
    // Tells blocks with one id apart.
    block.set(s("mark"), Value::String(s(&mark.to_string())));
    block
}

/// The rule in its plainest form.
fn search(target: &mut Vec<Object>, block: Object, after: Option<&Str>) {
    let sibling = after.and_then(|after| target.iter().position(|b| id_of_block(b) == Some(after)));
    let at = match sibling {
        Some(at) => at + 1,
        None => target
            .iter()
            .position(|other| other.get(&s("parent")) == block.get(&s("parent")))
            .unwrap_or(target.len()),
    };
    target.insert(at, block);
}

// Few ids and parents, so repeated ids and siblings under another parent come up often.
#[test]
fn puts_each_block_where_a_search_would() {
    let mut seed: u64 = 1;
    let mut next = |limit: u64| {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 33) % limit
    };
    let parents = [None, None, Some("x"), Some("y"), Some("z")];
    for round in 0..2000 {
        let mut expected = Vec::new();
        for mark in 0..next(8) as usize {
            expected.push(block(
                &format!("b{}", next(12)),
                parents[next(5) as usize],
                mark,
            ));
        }
        let mut placed = PlacedBlocks::new(expected.clone()).expect("blocks");
        for mark in 100..100 + next(12) as usize {
            let added = block(&format!("b{}", next(12)), parents[next(5) as usize], mark);
            let after = (next(3) > 0).then(|| s(&format!("b{}", next(12))));
            placed.put(added.clone(), after.as_ref()).expect("placed");
            search(&mut expected, added, after.as_ref());
        }
        assert!(placed.into_blocks() == expected, "round {round}");
    }
}
