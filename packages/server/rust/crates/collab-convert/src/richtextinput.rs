use std::collections::{HashMap, HashSet};

use blok_jsjson::{Object, Str, Value, to_string_lossy};

use crate::export::{DataError, RichTextHtml, has_lone_surrogate};
use crate::fields::RichTextFields;

/// Answers HTML that is its own text, one run holding the same string,
/// without the runtime: it opens no tag and no reference, and holds nothing
/// the parser rewrites. plain-html.json pins it in every language.
pub(crate) fn plain_segments(html: &[u16]) -> Option<Vec<Value>> {
    let rewritten = |unit: &u16| matches!(unit, 0 | 0x0a | 0x0d | 0x26 | 0x3c);
    if html.iter().any(rewritten) || has_lone_surrogate(html) {
        return None;
    }
    let mut run = Object::new();
    run.set(Str::from("text"), Value::String(Str::from(html)));
    Some(vec![Value::Object(run)])
}

/// What the seed and edit paths do with a rich field's HTML (C#
/// RichTextInput.cs). HTML needs the runtime, which the converter never
/// calls, so the caller walks twice: once `collecting` to learn the HTML,
/// then `converting` with the answers. Unanswered HTML is refused, so a path
/// that skipped the conversion fails instead of storing HTML as text.
pub struct RichTextInput<'a> {
    pub fields: &'a RichTextFields,
    converted: Option<HashMap<Str, Vec<Value>>>,
    collect: bool,
    found: Vec<RichTextHtml>,
    seen: HashSet<Str>,
    /// Whether a string read as empty is not empty.
    pub(crate) needs_runtime: bool,
}

impl<'a> RichTextInput<'a> {
    /// Refuses every non-empty HTML string.
    pub fn refusing(fields: &'a RichTextFields) -> RichTextInput<'a> {
        RichTextInput {
            fields,
            converted: None,
            collect: false,
            found: Vec::new(),
            seen: HashSet::new(),
            needs_runtime: false,
        }
    }

    /// Records each HTML string once and reads one that needs the runtime as
    /// empty. While `needs_runtime` is false, what was built from it is what
    /// `converting` would build.
    pub fn collecting(fields: &'a RichTextFields) -> RichTextInput<'a> {
        RichTextInput {
            collect: true,
            ..RichTextInput::refusing(fields)
        }
    }

    /// Answers each HTML string with the segments read from it, keyed by the
    /// exact string.
    pub fn converting(
        fields: &'a RichTextFields,
        converted: HashMap<Str, Vec<Value>>,
    ) -> RichTextInput<'a> {
        RichTextInput {
            converted: Some(converted),
            ..RichTextInput::refusing(fields)
        }
    }

    /// The HTML met so far, each string once, in the order met.
    pub fn found(&self) -> &[RichTextHtml] {
        &self.found
    }

    /// Segments for one HTML string, still to be screened and canonicalised.
    /// An empty string is an empty text and needs no runtime.
    pub fn segments(
        &mut self,
        kind: &[u16],
        field: &[u16],
        html: &[u16],
    ) -> Result<Vec<Value>, DataError> {
        if html.is_empty() {
            return Ok(Vec::new());
        }
        if let Some(segments) = self
            .converted
            .as_ref()
            .and_then(|c| c.get(&Str::from(html)))
        {
            return Ok(segments.clone());
        }
        if self.collect {
            if self.seen.insert(Str::from(html)) {
                self.found.push(RichTextHtml {
                    kind: Str::from(kind),
                    field: Str::from(field),
                    html: Str::from(html),
                });
            }
            if let Some(plain) = plain_segments(html) {
                return Ok(plain);
            }
            self.needs_runtime = true;
            return Ok(Vec::new());
        }
        Err(DataError::new(format!(
            "collab: rich text field \"{}.{}\" holds HTML that was not converted to segments.",
            to_string_lossy(kind),
            to_string_lossy(field)
        )))
    }
}
