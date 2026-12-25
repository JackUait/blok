use crate::node::{Kind, Node};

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
            && self
                .members
                .iter()
                .zip(&other.members)
                .all(|(member, beside)| {
                    if member.raw == beside.raw {
                        return member.value.same(&beside.value);
                    }
                    let Ok(name) = member.key() else {
                        return false;
                    };
                    let found = other.lookup(&name.to_string());
                    matches!(found, Ok(Some(found)) if member.value.same(found))
                })
    }

    /// About how long the value is as JSON.
    pub fn text_size(&self) -> usize {
        let items: usize = self.items.iter().map(Node::text_size).sum();
        let members = self.members.iter();
        let members: usize = members.map(|m| m.raw.len() + 4 + m.value.text_size()).sum();
        self.raw.len() + 2 + items + members
    }
}
