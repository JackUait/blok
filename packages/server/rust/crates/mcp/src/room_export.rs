//! Exports one live room again and again, reading and writing only the blocks
//! that changed since. The text is the serialized form of a full
//! `DocConverter::export`.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use blok_collab_convert::{
    DocConverter, ExportCache, ExportedBlock, HtmlReader, SlotStep, export_page,
};
use blok_collab_docendpoint::{serialize, serialize_at};
use blok_jsjson::{Object, Str, Value as JsValue};
use blok_yjs::Doc;
use serde_json::value::RawValue;
use serde_json::{Map, Value};

use crate::held_document::HeldDocument;

#[derive(Default)]
pub(crate) struct RoomExport {
    cache: ExportCache,
    /// The last export's blocks, by the address of what the cache answered: it
    /// answers an untouched block with the very same `Arc`, held here so that
    /// the address stays its own.
    written: HashMap<usize, Written>,
    order: Vec<usize>,
    /// The page's own fields, without time.
    page: String,
    /// Each block's text here and in the engine's document, once the two were
    /// found the same.
    agreed: HashMap<usize, (Arc<str>, Box<str>)>,
    /// Blocks written as JSON so far, and blocks read to compare.
    pub(crate) writes: usize,
    pub(crate) compares: usize,
}

#[derive(Clone)]
struct Written {
    _exported: Arc<ExportedBlock>,
    text: Arc<str>,
    block: Arc<Value>,
}

fn text_of(bytes: Vec<u8>) -> String {
    String::from_utf8(bytes).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned())
}

impl RoomExport {
    pub(crate) async fn export<H: HtmlReader + Sync>(
        &mut self,
        converter: &DocConverter<H>,
        doc: &Doc,
    ) -> Result<HeldDocument, String> {
        let mut time = Object::new();
        time.set(Str::from("time"), JsValue::BigInt(converter.unix_milli()));
        let exported = converter
            .export_blocks(doc, &mut HashSet::new(), &mut self.cache)
            .map_err(|e| e.to_string())?;
        // Read with the blocks, before any wait, so both come from one state.
        let page = export_page(doc).map_err(|e| e.to_string())?;
        let address = |block: &Arc<ExportedBlock>| Arc::as_ptr(block) as usize;
        let changed: Vec<&Arc<ExportedBlock>> = exported
            .iter()
            .filter(|block| !self.written.contains_key(&address(block)))
            .collect();
        let mut values: Vec<JsValue> = changed.iter().map(|block| block.block.clone()).collect();
        let slots: Vec<_> = changed
            .iter()
            .enumerate()
            .flat_map(|(index, block)| {
                block.slots.iter().cloned().map(move |mut slot| {
                    slot.path.insert(0, SlotStep::Index(index));
                    slot
                })
            })
            .collect();
        converter
            .resolve(&mut values, &slots)
            .await
            .map_err(|e| e.to_string())?;
        let mut fresh = HashMap::with_capacity(changed.len());
        for (block, value) in changed.into_iter().zip(&values) {
            // A block sits two levels deep in the document.
            let text = text_of(serialize_at(value, 2).map_err(|e| e.to_string())?);
            self.writes += 1;
            fresh.insert(
                address(block),
                Written {
                    _exported: block.clone(),
                    block: Arc::new(serde_json::from_str(&text).unwrap_or(Value::Null)),
                    text: text.into(),
                },
            );
        }
        let mut written = HashMap::with_capacity(exported.len());
        let mut order = Vec::with_capacity(exported.len());
        for block in &exported {
            let at = address(block);
            if let Some(known) = fresh.remove(&at).or_else(|| self.written.remove(&at)) {
                written.insert(at, known);
                order.push(at);
            }
        }
        (self.written, self.order) = (written, order);
        let object = |object: Object| -> Result<String, String> {
            serialize(&JsValue::Object(object))
                .map(text_of)
                .map_err(|e| e.to_string())
        };
        self.page = object(page)?;
        let size: usize = self.written.values().map(|w| w.text.len() + 1).sum();
        let mut document = object(time)?;
        let mut page = document.clone();
        page.pop();
        if self.page.len() > 2 {
            page.push(',');
        }
        page.push_str(&self.page[1..]);
        document.reserve(size + self.page.len() + 16);
        document.pop();
        document.push_str(",\"blocks\":[");
        let mut blocks = Vec::with_capacity(self.order.len());
        let mut texts = Vec::with_capacity(self.order.len());
        for (index, at) in self.order.iter().enumerate() {
            let block = &self.written[at];
            if index > 0 {
                document.push(',');
            }
            document.push_str(&block.text);
            blocks.push(block.block.clone());
            texts.push(block.text.clone());
        }
        document.push(']');
        if self.page.len() > 2 {
            document.push(',');
        }
        document.push_str(&self.page[1..]);
        Ok(HeldDocument::of_room(&document).with_export(blocks, texts, page))
    }

    /// Whether the last export and the engine's `document` are the same but
    /// for time: a room stamps it on every export, and no call reads it. Only
    /// the blocks that changed on either side since the last time are read.
    pub(crate) fn same_as(&mut self, document: &str) -> bool {
        let (Ok(mut theirs), Ok(ours)) = (
            serde_json::from_str::<HashMap<String, &RawValue>>(document),
            serde_json::from_str::<Map<String, Value>>(&self.page),
        ) else {
            return false;
        };
        let Some(Ok(blocks)) = theirs
            .remove("blocks")
            .map(|blocks| serde_json::from_str::<Vec<&RawValue>>(blocks.get()))
        else {
            return false;
        };
        theirs.remove("time");
        let same_page = ours.len() == theirs.len()
            && ours.iter().all(|(key, value)| {
                theirs.get(key).is_some_and(|other| {
                    serde_json::from_str::<Value>(other.get()).is_ok_and(|other| other == *value)
                })
            });
        if !same_page || blocks.len() != self.order.len() {
            return false;
        }
        let mut agreed = HashMap::with_capacity(blocks.len());
        for (at, theirs) in self.order.iter().zip(blocks) {
            let ours = &self.written[at];
            let known = self
                .agreed
                .remove(at)
                .filter(|(one, two)| Arc::ptr_eq(one, &ours.text) && **two == *theirs.get());
            let pair = match known {
                Some(pair) => pair,
                None => {
                    self.compares += 1;
                    if !serde_json::from_str::<Value>(theirs.get())
                        .is_ok_and(|other| other == *ours.block)
                    {
                        self.agreed.clear();
                        return false;
                    }
                    (ours.text.clone(), theirs.get().into())
                }
            };
            agreed.insert(*at, pair);
        }
        self.agreed = agreed;
        true
    }
}
