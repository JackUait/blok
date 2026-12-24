//! Hands a page to html5ever tag by tag. html5ever compares each attribute of
//! a tag with all before it, so one tag that fills a page took a minute.

use html5ever::tendril::StrTendril;

/// More than any real tag has.
const MAX_ATTRIBUTES: usize = 1000;

/// What `parse` reads, which may stand after `MAX_ATTRIBUTES` others.
const READ: [&str; 6] = ["property", "name", "content", "href", "rel", "type"];

/// Where the tokenizer stands after a piece of the page.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Place {
    /// A `<` and a letter start a tag here.
    Markup,
    /// The same, inside an SVG or MathML element, where CDATA counts too.
    Foreign,
    /// Inside a comment, a script or another run where they do not.
    Other,
}

/// Calls `feed` with the pieces of `text`, in order. It answers where the
/// tokenizer stands after each one.
pub fn feed_by_tag(text: &str, mut feed: impl FnMut(StrTendril) -> Place) {
    let bytes = text.as_bytes();
    let mut place = Place::Markup;
    let mut at = 0;
    while at < bytes.len() {
        let is_tag = place != Place::Other
            && bytes[at] == b'<'
            && bytes.get(at + 1).is_some_and(u8::is_ascii_alphabetic);
        if is_tag {
            let tag = Tag::scan(bytes, at);
            place = feed(StrTendril::from(tag.source(text).as_ref()));
            at = tag.end;
            continue;
        }
        let end = if place == Place::Foreign && text[at..].starts_with("<![CDATA[") {
            text[at..].find("]]>").map(|found| at + found + 3)
        } else {
            // Bytes: the piece may start with a character of several.
            let next = bytes[at + 1..].iter().position(|&byte| byte == b'<');
            next.map(|found| at + 1 + found)
        }
        .unwrap_or(bytes.len());
        place = feed(StrTendril::from(&text[at..end]));
        at = end;
    }
}

struct Tag {
    start: usize,
    name_end: usize,
    attributes: Vec<Attribute>,
    /// The end tag marker: `>`, `/>`, or nothing when the page ends first.
    close: &'static str,
    end: usize,
}

struct Attribute {
    start: usize,
    name_end: usize,
    end: usize,
}

impl Tag {
    /// Reads the tag at `start` the way the HTML tokenizer does.
    fn scan(bytes: &[u8], start: usize) -> Tag {
        let until = |from: usize, stop: &dyn Fn(u8) -> bool| {
            bytes[from..]
                .iter()
                .position(|&byte| stop(byte))
                .map_or(bytes.len(), |found| from + found)
        };
        let name_end = until(start + 1, &|b| is_space(b) || b == b'/' || b == b'>');
        let mut tag = Tag {
            start,
            name_end,
            attributes: Vec::new(),
            close: "",
            end: bytes.len(),
        };
        let mut at = name_end;
        loop {
            at = until(at, &|b| !is_space(b) && b != b'/');
            if at == bytes.len() {
                return tag;
            }
            if bytes[at] == b'>' {
                tag.close = if bytes[at - 1] == b'/' { "/>" } else { ">" };
                tag.end = at + 1;
                return tag;
            }
            let name_start = at;
            // A `=` that comes first is part of the name.
            let name_end = until(at + 1, &|b| is_space(b) || matches!(b, b'/' | b'>' | b'='));
            at = name_end;
            let equals = until(name_end, &|b| !is_space(b));
            if bytes.get(equals) == Some(&b'=') {
                let value = until(equals + 1, &|b| !is_space(b));
                at = match bytes.get(value) {
                    Some(&quote @ (b'"' | b'\'')) => {
                        (until(value + 1, &|b| b == quote) + 1).min(bytes.len())
                    }
                    _ => until(value, &|b| is_space(b) || b == b'>'),
                };
            }
            tag.attributes.push(Attribute {
                start: name_start,
                name_end,
                end: at,
            });
        }
    }

    /// The tag as written, or without the attributes past `MAX_ATTRIBUTES`
    /// that nothing reads.
    fn source<'a>(&self, text: &'a str) -> std::borrow::Cow<'a, str> {
        if self.attributes.len() <= MAX_ATTRIBUTES {
            return text[self.start..self.end].into();
        }
        let mut kept = text[self.start..self.name_end].to_owned();
        for (index, attribute) in self.attributes.iter().enumerate() {
            let name = &text[attribute.start..attribute.name_end];
            if index < MAX_ATTRIBUTES || READ.iter().any(|read| name.eq_ignore_ascii_case(read)) {
                kept.push(' ');
                kept.push_str(&text[attribute.start..attribute.end]);
            }
        }
        // A space, so that `/` is not taken into an unquoted value.
        kept.push(' ');
        kept.push_str(self.close);
        kept.into()
    }
}

fn is_space(byte: u8) -> bool {
    matches!(byte, b'\t' | b'\n' | b'\x0C' | b'\r' | b' ')
}
