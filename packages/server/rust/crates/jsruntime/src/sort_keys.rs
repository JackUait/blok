//! `canonicalJson` (src/shared/agent/revision.ts) over the text
//! `JSON.stringify` wrote.

/// Keeps the recursion off the end of the stack. The bundle sorts a deeper
/// text itself.
const MAX_DEPTH: usize = 500;

/// The same text with each object's keys in the order `Array.prototype.sort`
/// gives them. `None` for a text that is no such JSON.
pub(crate) fn sort_keys(text: &str) -> Option<String> {
    let mut sorter = KeySorter {
        text,
        at: 0,
        out: String::with_capacity(text.len()),
    };
    sorter.value(0)?;
    (sorter.at == text.len()).then_some(sorter.out)
}

struct KeySorter<'a> {
    text: &'a str,
    at: usize,
    out: String,
}

struct Member<'a> {
    key: &'a str,
    from: usize,
    to: usize,
}

impl<'a> KeySorter<'a> {
    fn peek(&self) -> Option<u8> {
        self.text.as_bytes().get(self.at).copied()
    }

    fn take(&mut self, c: u8) -> bool {
        let found = self.peek() == Some(c);
        if found {
            self.at += 1;
            self.out.push(char::from(c));
        }
        found
    }

    fn value(&mut self, depth: usize) -> Option<()> {
        if depth > MAX_DEPTH {
            return None;
        }
        match self.peek()? {
            b'{' => self.object(depth),
            b'[' => self.array(depth),
            b'"' => self.string().map(|_| ()),
            _ => {
                let from = self.at;
                while self
                    .peek()
                    .is_some_and(|c| !matches!(c, b',' | b']' | b'}'))
                {
                    self.at += 1;
                }
                self.out.push_str(&self.text[from..self.at]);
                (self.at > from).then_some(())
            }
        }
    }

    /// Copies a string and answers it without its quotes.
    fn string(&mut self) -> Option<&'a str> {
        let from = self.at;
        self.at += 1;
        loop {
            match self.peek()? {
                b'\\' => self.at += 2,
                b'"' => {
                    self.at += 1;
                    let text = self.text;
                    self.out.push_str(&text[from..self.at]);
                    return Some(&text[from + 1..self.at - 1]);
                }
                _ => self.at += 1,
            }
        }
    }

    fn array(&mut self, depth: usize) -> Option<()> {
        self.take(b'[');
        if self.take(b']') {
            return Some(());
        }
        loop {
            self.value(depth + 1)?;
            if self.take(b']') {
                return Some(());
            }
            if !self.take(b',') {
                return None;
            }
        }
    }

    fn object(&mut self, depth: usize) -> Option<()> {
        self.take(b'{');
        if self.take(b'}') {
            return Some(());
        }
        let start = self.out.len();
        let mut members: Vec<Member<'a>> = Vec::new();
        let mut sorted = true;
        loop {
            let from = self.out.len();
            if self.peek() != Some(b'"') {
                return None;
            }
            let key = self.string()?;
            if !self.take(b':') {
                return None;
            }
            self.value(depth + 1)?;
            sorted = sorted
                && members
                    .last()
                    .is_none_or(|last| compare_keys(last.key, key).is_lt());
            members.push(Member {
                key,
                from: from - start,
                to: self.out.len() - start,
            });
            if self.take(b'}') {
                break;
            }
            if !self.take(b',') {
                return None;
            }
        }
        if sorted {
            return Some(());
        }
        let written = self.out.split_off(start);
        members.sort_by(|a, b| compare_keys(a.key, b.key));
        for (index, member) in members.iter().enumerate() {
            if index > 0 {
                self.out.push(',');
            }
            self.out.push_str(&written[member.from..member.to]);
        }
        self.out.push('}');
        Some(())
    }
}

/// Compares two escaped keys by their UTF-16 units.
fn compare_keys(a: &str, b: &str) -> std::cmp::Ordering {
    let plain = |key: &str| key.bytes().all(|c| c != b'\\' && c.is_ascii());
    if plain(a) && plain(b) {
        return a.cmp(b);
    }
    key_units(a).cmp(&key_units(b))
}

fn key_units(key: &str) -> Vec<u16> {
    let mut units = Vec::with_capacity(key.len());
    let mut chars = key.chars();
    while let Some(c) = chars.next() {
        let c = if c == '\\' {
            match chars.next() {
                Some('u') => {
                    let hex: String = chars.by_ref().take(4).collect();
                    units.push(u16::from_str_radix(&hex, 16).unwrap_or(0));
                    continue;
                }
                Some('b') => '\u{8}',
                Some('f') => '\u{c}',
                Some('n') => '\n',
                Some('r') => '\r',
                Some('t') => '\t',
                Some(other) => other,
                None => break,
            }
        } else {
            c
        };
        units.extend_from_slice(c.encode_utf16(&mut [0; 2]));
    }
    units
}
