use std::collections::HashMap;

use blok_jsjson::{Object, Str};

use crate::errors::Error;
use crate::roomhistory::{id_of_block, net_string, s};

/// A document's blocks in order, where a block is put in place without a
/// search: a replay puts back every block its step wrote.
pub(crate) struct PlacedBlocks {
    nodes: Vec<Node>,
    head: Option<usize>,
    tail: Option<usize>,
    // The first block in document order with each id, and with each parent.
    by_id: HashMap<Str, usize>,
    by_parent: HashMap<Option<Str>, usize>,
}

struct Node {
    block: Object,
    parent: Option<Str>,
    prev: Option<usize>,
    next: Option<usize>,
}

impl PlacedBlocks {
    pub(crate) fn new(blocks: impl IntoIterator<Item = Object>) -> Result<PlacedBlocks, Error> {
        let mut placed = PlacedBlocks {
            nodes: Vec::new(),
            head: None,
            tail: None,
            by_id: HashMap::new(),
            by_parent: HashMap::new(),
        };
        for block in blocks {
            let parent = net_string(block.get(&s("parent")))?;
            placed.insert(block, parent, placed.tail);
        }
        Ok(placed)
    }

    /// Places the block after the first block named `after`, else before the
    /// first child of its parent, else at the end.
    pub(crate) fn put(&mut self, block: Object, after: Option<&Str>) -> Result<(), Error> {
        let parent = net_string(block.get(&s("parent")))?;
        let prev = if let Some(sibling) = after.and_then(|after| self.by_id.get(after)) {
            Some(*sibling)
        } else if let Some(first) = self.by_parent.get(&parent) {
            self.nodes[*first].prev
        } else {
            self.tail
        };
        self.insert(block, parent, prev);
        Ok(())
    }

    pub(crate) fn into_blocks(self) -> Vec<Object> {
        let mut nodes: Vec<_> = self.nodes.into_iter().map(Some).collect();
        let mut list = Vec::with_capacity(nodes.len());
        let mut at = self.head;
        while let Some(node) = at.and_then(|at| nodes[at].take()) {
            at = node.next;
            list.push(node.block);
        }
        list
    }

    fn insert(&mut self, block: Object, parent: Option<Str>, prev: Option<usize>) {
        let at = self.nodes.len();
        let next = prev.map_or(self.head, |prev| self.nodes[prev].next);
        match prev {
            Some(prev) => self.nodes[prev].next = Some(at),
            None => self.head = Some(at),
        }
        match next {
            Some(next) => self.nodes[next].prev = Some(at),
            None => self.tail = Some(at),
        }
        let id = id_of_block(&block).cloned();
        // After a sibling it is not the first one, so the usual case needs no walk.
        let may_be_first = prev.is_none_or(|prev| self.nodes[prev].parent != parent);
        self.nodes.push(Node {
            block,
            parent: parent.clone(),
            prev,
            next,
        });
        if let Some(id) = id {
            note_first(&self.nodes, &mut self.by_id, id, at);
        }
        if may_be_first {
            note_first(&self.nodes, &mut self.by_parent, parent, at);
        }
    }
}

fn note_first<K: std::hash::Hash + Eq>(
    nodes: &[Node],
    first: &mut HashMap<K, usize>,
    key: K,
    at: usize,
) {
    let known = first.entry(key).or_insert(at);
    if is_before(nodes, at, *known) {
        *known = at;
    }
}

/// Walks, so it is only for a repeated id, or a sibling that someone moved
/// to another parent.
fn is_before(nodes: &[Node], at: usize, other: usize) -> bool {
    if at == other {
        return false;
    }
    let mut next = nodes[at].next;
    while let Some(node) = next {
        if node == other {
            return true;
        }
        next = nodes[node].next;
    }
    false
}
