//! One state of a stored handle's document with its undo steps. An engine
//! keeps the states it worked on under their key, so a call sends the key, and
//! the document only to an engine that does not hold it. A state never
//! changes: a write makes another one.

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};

use blok_jsruntime::Documents;
use serde::Deserialize;
use serde_json::Value;
use serde_json::value::RawValue;
use sha2::{Digest, Sha256};
use tokio::sync::{Mutex as AsyncMutex, oneshot};

use crate::bundle::{Bundle, BundleError, Obj, RawObject};
use crate::reads_ahead::Place;
use crate::remote::StepChange;

pub(crate) struct HeldDocument {
    key: String,
    /// Set once an engine got the document. Before that no engine can hold it.
    sent: AtomicBool,
    /// Held while an engine reads the document ahead of the first call.
    preparing: Arc<AsyncMutex<()>>,
    document: Arc<str>,
    /// The document's blocks, read once for a live room's steps.
    blocks: OnceLock<Vec<Arc<Value>>>,
    /// None in a live room, whose steps are its doc's.
    history: Option<HeldHistory>,
    /// A live room's document as its export wrote it.
    export: Option<Exported>,
    /// The state of the room an engine got last, None once it has this one:
    /// such an engine needs only what changed since.
    base: Mutex<Option<Arc<HeldDocument>>>,
}

/// The text of each block, in the order of the blocks, and the other members
/// as one object.
struct Exported {
    texts: Vec<Arc<str>>,
    page: String,
}

/// Undo and redo steps, {past, future, lost?, revision}. `text` is as a call
/// answered or a record holds it, read into steps only when one is added.
struct HeldHistory {
    text: OnceLock<String>,
    steps: OnceLock<Steps>,
}

struct Steps {
    past: Vec<Arc<str>>,
    future: Vec<Arc<str>>,
    lost: bool,
    revision: Option<Box<RawValue>>,
}

/// The bundle's `StepNames` (src/view/kept-documents.ts).
#[derive(Deserialize)]
struct StepNames {
    past: Vec<StepName>,
    future: Vec<StepName>,
    #[serde(default)]
    lost: bool,
    revision: Box<RawValue>,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum StepName {
    Before,
    Other,
    Past(usize),
    Future(usize),
}

const OTHER: &str = "\"other\"";

/// The bundle's answer from an engine that does not hold the named document
/// (src/view/server-runtime.ts).
const NOT_KEPT: &str = "documentNotKept";

/// The pool's answer when a free engine has the brought document by now
/// (`blok_jsruntime::DOCUMENT_KEPT`).
const KEPT: &str = "documentKept";

impl HeldDocument {
    pub(crate) fn new(document: &str, history: &str) -> HeldDocument {
        HeldDocument::with_key(
            new_key(),
            false,
            document.into(),
            Some(HeldHistory::of(history)),
        )
    }

    pub(crate) fn of_room(document: &str) -> HeldDocument {
        HeldDocument::with_key(new_key(), false, document.into(), None)
    }

    /// The same document, under the key an engine keeps it by.
    pub(crate) fn named(mut self, key: &str) -> HeldDocument {
        self.key = key.to_owned();
        self.sent = AtomicBool::new(true);
        self
    }

    fn with_key(
        key: String,
        sent: bool,
        document: Arc<str>,
        history: Option<HeldHistory>,
    ) -> HeldDocument {
        HeldDocument {
            key,
            sent: AtomicBool::new(sent),
            preparing: Arc::default(),
            document,
            blocks: OnceLock::new(),
            history,
            export: None,
            base: Mutex::default(),
        }
    }

    /// The state of a room that comes after `before`.
    pub(crate) fn following(self, before: &Arc<HeldDocument>) -> HeldDocument {
        // Held while an engine still reads it: then it is a base soon.
        let reading = before.preparing.try_lock().is_err();
        let base = if reading || before.sent.load(Ordering::Relaxed) {
            Some(before.clone())
        } else {
            before.base().clone()
        };
        *self.base() = base;
        self
    }

    fn base(&self) -> MutexGuard<'_, Option<Arc<HeldDocument>>> {
        self.base.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn was_sent(&self) {
        self.sent.store(true, Ordering::Relaxed);
        *self.base() = None;
    }

    /// What another person changed since the base, as input members. None when
    /// no engine holds the base, or when most of the document changed.
    pub(crate) async fn change_for_engine(&self) -> Option<(String, String)> {
        let base = self.base().clone()?;
        drop(base.preparing.lock().await);
        if !base.sent.load(Ordering::Relaxed) {
            return None;
        }
        let Exported { texts, .. } = self.export.as_ref()?;
        if let Some(changed) = changed_in_place(base.blocks(), self.blocks(), texts) {
            return self.change_input(&base.key, changed, Vec::new(), None);
        }
        let mut before: HashMap<&str, &Arc<Value>> = HashMap::with_capacity(base.blocks().len());
        for block in base.blocks() {
            before.insert(block.get("id")?.as_str()?, block);
        }
        let (mut changed, mut root) = (Vec::new(), Vec::new());
        for (block, text) in self.blocks().iter().zip(texts) {
            let id = block.get("id")?.as_str()?;
            // An export shares the blocks nobody wrote to with the one before.
            if !before
                .remove(id)
                .is_some_and(|known| Arc::ptr_eq(known, block) || known == block)
            {
                changed.push(serde_json::from_str(text).ok()?);
            }
            if block.get("parent").is_none() {
                root.push(id.to_owned());
            }
        }
        let removed = before.into_keys().map(str::to_owned).collect();
        self.change_input(&base.key, changed, removed, Some(root))
    }

    /// `root` is None when each block kept its place: the engine has the order.
    fn change_input(
        &self,
        base: &str,
        changed: Vec<&RawValue>,
        removed: Vec<String>,
        root: Option<Vec<String>>,
    ) -> Option<(String, String)> {
        let Exported { texts, page } = self.export.as_ref()?;
        if changed.len() > texts.len() / 2 {
            return None;
        }
        let change = StepChange {
            changed,
            removed,
            root,
            page: serde_json::from_str(page).ok()?,
        };
        let change = serde_json::to_string(&change).ok()?;
        let members = format!("\"documentFrom\":\"{base}\",\"documentChange\":{change},");
        Some((base.to_owned(), members))
    }

    pub(crate) fn document(&self) -> &str {
        &self.document
    }

    pub(crate) fn blocks(&self) -> &[Arc<Value>] {
        self.blocks
            .get_or_init(|| crate::remote::blocks_of(&self.document))
    }

    /// The document's blocks, which the caller has read already, their texts and
    /// the other members as one object.
    pub(crate) fn with_export(
        mut self,
        blocks: Vec<Arc<Value>>,
        texts: Vec<Arc<str>>,
        page: String,
    ) -> HeldDocument {
        let _ = self.blocks.set(blocks);
        self.export = Some(Exported { texts, page });
        self
    }

    pub(crate) fn history(&self) -> &str {
        self.history.as_ref().map_or("{}", HeldHistory::text)
    }

    /// Lets an engine read the document before the first call on it, which then
    /// waits for no more than what is left. A failure is that call's to report.
    /// `gone` ends when the handle is dropped.
    pub(crate) fn prepare(
        self: Arc<Self>,
        bundle: Arc<Bundle>,
        flags: Value,
        gone: oneshot::Receiver<()>,
        place: Place,
    ) {
        let Ok(turn) = self.preparing.clone().try_lock_owned() else {
            return;
        };
        if self.sent.load(Ordering::Relaxed) {
            return;
        }
        tokio::spawn(async move {
            let input = Obj::new()
                .val("mcp", &flags)
                .str("documentKey", &self.key)
                .raw("document", &self.document)
                .finish();
            let gone = async {
                let _ = gone.await;
            };
            let read = bundle
                .call_until(
                    gone,
                    Documents::brought(&[&self.key]),
                    "agentKeepDocument",
                    &input,
                )
                .await;
            if let Some(Ok(_)) = read {
                self.was_sent();
            }
            drop(turn);
            drop(place);
        });
    }

    /// Runs `op` on this document. `members` is the rest of the input.
    pub(crate) async fn call(
        &self,
        bundle: &Bundle,
        op: &str,
        mut members: Obj,
    ) -> Result<RawObject, BundleError> {
        // Until then the engine reads the document.
        drop(self.preparing.lock().await);
        let next = members.take_next_document();
        let rest = members.finish();
        let rest = &rest[1..];
        let key = &self.key;
        let from = if self.sent.load(Ordering::Relaxed) {
            Some((String::new(), String::new()))
        } else {
            self.change_for_engine().await
        };
        let base = from.as_ref().map(|(base, _)| base.as_str());
        let documents: Vec<&str> = [Some(key.as_str()), base, next.as_deref()]
            .into_iter()
            .flatten()
            .filter(|name| !name.is_empty())
            .collect();
        let mut change = from.as_ref().map(|(_, change)| change.as_str());
        let mut whole = None;
        loop {
            if let Some(change) = change {
                let named = format!("{{\"documentKey\":\"{key}\",{change}{rest}");
                let answer = bundle.call_raw_on(documents.as_slice(), op, &named).await?;
                if !answer.has(NOT_KEPT) {
                    self.was_sent();
                    return Ok(answer);
                }
            }
            let whole = whole.get_or_insert_with(|| self.whole_input(rest));
            let answer = bundle
                .call_raw_on(Documents::brought(&documents), op, whole)
                .await?;
            if !answer.has(KEPT) {
                self.was_sent();
                return Ok(answer);
            }
            // Another call brought it while this one waited.
            change = Some("");
        }
    }

    fn whole_input(&self, rest: &str) -> String {
        let history = self
            .history
            .as_ref()
            .map(|history| format!("\"history\":{},", history.text()))
            .unwrap_or_default();
        format!(
            "{{\"documentKey\":\"{}\",\"document\":{},{history}{rest}",
            self.key, self.document
        )
    }

    /// The state a batch left, under the key the call gave for it. None when
    /// the batch left this one.
    pub(crate) fn after(
        &self,
        answer: &mut RawObject,
        next_key: String,
    ) -> Result<Option<HeldDocument>, BundleError> {
        let Some(document) = answer.take("document") else {
            return Ok(None);
        };
        let history = match answer.take("historySteps") {
            None => {
                let text = answer.take("history");
                HeldHistory::of(text.as_ref().map_or("{}", |text| text.get()))
            }
            Some(names) => {
                let names: StepNames = serde_json::from_str(names.get())
                    .map_err(|e| BundleError(format!("agentExecute: {e}")))?;
                let held = self
                    .history
                    .as_ref()
                    .ok_or_else(|| BundleError("agentExecute named steps of a room".to_owned()))?;
                held.after(names, &self.document)?
            }
        };
        let document = document.get().into();
        Ok(Some(HeldDocument::with_key(
            next_key,
            true,
            document,
            Some(history),
        )))
    }

    /// The text a save writes, as the bundle's `documentTextOf`: the document is
    /// `JSON.stringify`'s text, so indenting it gives
    /// `JSON.stringify(document, null, 2)`.
    pub(crate) fn text_for(&self, form: &str) -> String {
        if form == "file" {
            let mut text = indented(&self.document);
            text.push('\n');
            text
        } else {
            self.document.to_string()
        }
    }
}

/// The texts of the blocks that changed when each block kept its place, or None.
fn changed_in_place<'a>(
    now: &[Arc<Value>],
    after: &[Arc<Value>],
    texts: &'a [Arc<str>],
) -> Option<Vec<&'a RawValue>> {
    if now.len() != after.len() {
        return None;
    }
    let mut changed = Vec::new();
    for ((before, block), text) in now.iter().zip(after).zip(texts) {
        // An export shares the blocks nobody wrote to with the one before.
        if Arc::ptr_eq(before, block) {
            continue;
        }
        if before.get("id") != block.get("id")
            || before.get("parent").is_none() != block.get("parent").is_none()
        {
            return None;
        }
        if before != block {
            changed.push(serde_json::from_str(text).ok()?);
        }
    }
    Some(changed)
}

pub(crate) fn new_key() -> String {
    let mut random = [0; 16];
    // Only a system without randomness fails, and it could not serve TLS or tickets either.
    ring::rand::SecureRandom::fill(&ring::rand::SystemRandom::new(), &mut random)
        .expect("the system gives random bytes");
    random.iter().map(|byte| format!("{byte:02x}")).collect()
}

impl HeldHistory {
    fn of(text: &str) -> HeldHistory {
        HeldHistory {
            text: OnceLock::from(text.to_owned()),
            steps: OnceLock::new(),
        }
    }

    fn text(&self) -> &str {
        self.text.get_or_init(|| {
            let steps = self.steps();
            let lost = if steps.lost { ",\"lost\":true" } else { "" };
            let revision = steps
                .revision
                .as_ref()
                .map(|revision| format!(",\"revision\":{}", revision.get()))
                .unwrap_or_default();
            format!(
                "{{\"past\":[{}],\"future\":[{}]{lost}{revision}}}",
                steps.past.join(","),
                steps.future.join(",")
            )
        })
    }

    /// A malformed member is no step, as in the bundle.
    fn steps(&self) -> &Steps {
        self.steps.get_or_init(|| {
            let mut members = self
                .text
                .get()
                .and_then(|text| RawObject::parse(text).ok())
                .unwrap_or_default();
            let mut list = |key: &str| -> Vec<Arc<str>> {
                members
                    .take(key)
                    .and_then(|raw| serde_json::from_str::<Vec<Box<RawValue>>>(raw.get()).ok())
                    .unwrap_or_default()
                    .iter()
                    .map(|step| step.get().into())
                    .collect()
            };
            Steps {
                past: list("past"),
                future: list("future"),
                lost: members.text("lost") == Some("true"),
                revision: members.take("revision"),
            }
        })
    }

    fn after(&self, names: StepNames, before: &Arc<str>) -> Result<HeldHistory, BundleError> {
        let held = self.steps();
        let named = |names: Vec<StepName>| -> Result<Vec<Arc<str>>, BundleError> {
            names
                .into_iter()
                .map(|name| match name {
                    StepName::Before => Some(before.clone()),
                    StepName::Other => Some(OTHER.into()),
                    StepName::Past(at) => held.past.get(at).cloned(),
                    StepName::Future(at) => held.future.get(at).cloned(),
                })
                .collect::<Option<_>>()
                .ok_or_else(|| {
                    BundleError(
                        "agentExecute named an undo step this handle does not hold".to_owned(),
                    )
                })
        };
        Ok(HeldHistory {
            text: OnceLock::new(),
            steps: OnceLock::from(Steps {
                past: named(names.past)?,
                future: named(names.future)?,
                lost: names.lost,
                revision: Some(names.revision),
            }),
        })
    }
}

/// `JSON.stringify`'s compact text as `JSON.stringify(value, null, 2)` writes it.
fn indented(compact: &str) -> String {
    let bytes = compact.as_bytes();
    let mut out = String::with_capacity(compact.len() * 2);
    let mut depth = 0;
    let mut at = 0;
    let line = |out: &mut String, depth: usize| {
        out.push('\n');
        out.extend(std::iter::repeat_n("  ", depth));
    };
    while at < bytes.len() {
        match bytes[at] {
            b'"' => {
                let mut end = at + 1;
                while bytes[end] != b'"' {
                    end += if bytes[end] == b'\\' { 2 } else { 1 };
                }
                out.push_str(&compact[at..=end]);
                at = end;
            }
            open @ (b'{' | b'[') => {
                out.push(char::from(open));
                if matches!(bytes[at + 1], b'}' | b']') {
                    at += 1;
                    out.push(char::from(bytes[at]));
                } else {
                    depth += 1;
                    line(&mut out, depth);
                }
            }
            close @ (b'}' | b']') => {
                depth -= 1;
                line(&mut out, depth);
                out.push(char::from(close));
            }
            b',' => {
                out.push(',');
                line(&mut out, depth);
            }
            b':' => out.push_str(": "),
            other => out.push(char::from(other)),
        }
        at += 1;
    }
    out
}

/// Finds the state of a handle that a shared store brings back: the record
/// holds no key, so it is found by its text.
#[derive(Default)]
pub(crate) struct HeldKeys(Mutex<Known>);

#[derive(Default)]
struct Known {
    order: VecDeque<[u8; 32]>,
    keys: HashMap<[u8; 32], String>,
}

const MOST_KEYS: usize = 64;

impl HeldKeys {
    pub(crate) fn remember(&self, held: &HeldDocument) {
        if !held.sent.load(Ordering::Relaxed) {
            return;
        }
        let name = name_of(held.document(), held.history());
        let mut known = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if known.keys.insert(name, held.key.clone()).is_none() {
            known.order.push_back(name);
        }
        if known.order.len() > MOST_KEYS
            && let Some(oldest) = known.order.pop_front()
        {
            known.keys.remove(&oldest);
        }
    }

    pub(crate) fn restore(&self, document: &str, history: &str) -> HeldDocument {
        let name = name_of(document, history);
        let known = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        match known.keys.get(&name) {
            None => HeldDocument::new(document, history),
            Some(key) => HeldDocument::with_key(
                key.clone(),
                true,
                document.into(),
                Some(HeldHistory::of(history)),
            ),
        }
    }
}

fn name_of(document: &str, history: &str) -> [u8; 32] {
    Sha256::new()
        .chain_update(Sha256::digest(document))
        .chain_update(history)
        .finalize()
        .into()
}
