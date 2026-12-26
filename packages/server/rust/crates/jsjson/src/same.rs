use std::borrow::Borrow;
use std::collections::HashMap;

use crate::node::{Kind, Node, NodeMember};

impl Node {
    /// Compares two values, whatever the order of their keys. It never calls
    /// them the same when they may differ: two spellings of one number are
    /// different.
    pub fn same(&self, other: &Node) -> bool {
        if self.kind != other.kind
            || self.items.len() != other.items.len()
            || self.members.len() != other.members.len()
        {
            return false;
        }
        match self.kind {
            Kind::Number => return self.raw == other.raw,
            Kind::String => {
                return self.raw == other.raw
                    || matches!((self.text(), other.text()), (Ok(one), Ok(two)) if one == two);
            }
            _ => {}
        }
        self.items.iter().zip(&other.items).all(|(a, b)| a.same(b))
            && same_members(&self.members, &other.members)
    }

    /// About how long the value is as JSON.
    pub fn text_size(&self) -> usize {
        let items: usize = self.items.iter().map(Node::text_size).sum();
        let members = self.members.iter();
        let members: usize = members.map(|m| m.raw.len() + 4 + m.value.text_size()).sum();
        self.raw.len() + 2 + items + members
    }
}

/// Compares the members of two objects, whatever their order. It reads each
/// key once: a document's writers choose its keys, so a search per key would
/// let them make it cost n x n. A repeated key out of place is never the same,
/// and an entry is used up, so two keys cannot share one partner.
pub fn same_members<M: Borrow<NodeMember>>(left: &[M], right: &[M]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let pairs = || members(left).zip(members(right));
    let in_place = pairs().take_while(|(a, b)| a.raw == b.raw).count();
    if !pairs().take(in_place).all(|(a, b)| a.value.same(&b.value)) {
        return false;
    }
    let mut rest = HashMap::with_capacity(right.len() - in_place);
    for member in members(&right[in_place..]) {
        let Ok(name) = member.key() else {
            return false;
        };
        if rest.insert(name.into_units(), &member.value).is_some() {
            return false;
        }
    }
    members(&left[in_place..]).all(|member| {
        let found = member.key().ok().and_then(|name| rest.remove(name.units()));
        found.is_some_and(|value| member.value.same(value))
    })
}

fn members<M: Borrow<NodeMember>>(list: &[M]) -> impl Iterator<Item = &NodeMember> {
    list.iter().map(|member| member.borrow())
}

#[cfg(test)]
mod tests {
    use crate::node::{KEYS_READ, Node, Options, parse_node};

    fn node(text: &str) -> Node {
        parse_node(text.as_bytes(), Options::default()).expect(text)
    }

    #[test]
    fn gives_every_key_its_own_partner() {
        for (left, right) in [
            (r#"{"a":1,"a":1}"#, r#"{"a":1,"b":2}"#),
            (r#"{"b":2,"a":1,"a":1}"#, r#"{"a":1,"b":2,"c":3}"#),
            (r#"{"c":3,"a":1,"b":2}"#, r#"{"a":1,"b":2,"b":2}"#),
            (r#"{"a":1,"b":2}"#, r#"{"b":2,"a":2}"#),
            (r#"{"\ud800":1,"a":1}"#, r#"{"a":1,"\ufffd":1}"#),
        ] {
            assert!(!node(left).same(&node(right)), "{left} {right}");
            assert!(!node(right).same(&node(left)), "{right} {left}");
        }
        assert!(
            node(r#"{"x":0,"a":1,"b":{"c":1,"d":2}}"#)
                .same(&node(r#"{"x":0,"b":{"d":2,"\u0063":1},"a":1}"#))
        );
    }

    #[test]
    fn reads_reversed_keys_once() {
        const KEYS: usize = 20_000;
        let mut members: Vec<String> = (0..KEYS).map(|i| format!(r#""key{i}":{i}"#)).collect();
        let left = node(&format!("{{{}}}", members.join(",")));
        members.reverse();
        let right = node(&format!("{{{}}}", members.join(",")));
        KEYS_READ.set(0);
        assert!(left.same(&right));
        assert_eq!(KEYS_READ.get(), 2 * KEYS);
    }
}
