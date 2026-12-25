//! Sends a room's document to an engine once, and then only its key.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use blok_jsjson::{Kind, Node};

use crate::cancel::Cancel;
use crate::errors::Error;
use crate::executor::{Invoker, agent_execute_on};
use crate::room::new_guid;
use crate::wire::{is_true, member, str_node, write};

// As KEPT_DOCUMENT_LIMITS in src/view/kept-documents.ts: an engine keeps no
// more, so more would help nobody.
const MAX_DOCUMENTS: usize = 8;
pub(crate) const MAX_SIZE: usize = 8 * 1024 * 1024;

/// A room's document as an engine may keep it under `key`.
pub(crate) struct KeptDocument {
    pub doc_id: String,
    /// The batch's options: they decide how the engine loads the document.
    pub options: String,
    pub key: String,
    pub document: Arc<Node>,
    pub size: usize,
}

/// Holds the last documents, oldest first, so a room's next batch sends the
/// key alone. A key is random and never leaves the host, and only its own
/// room and options find it.
#[derive(Default)]
pub(crate) struct KeptDocuments(Mutex<Vec<KeptDocument>>);

impl KeptDocuments {
    pub(crate) fn lock(&self) -> MutexGuard<'_, Vec<KeptDocument>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Hands the kept document over: a batch that runs meanwhile sends its
    /// own whole.
    pub(crate) fn take(&self, doc_id: &str, options: &str) -> Option<KeptDocument> {
        let mut list = self.lock();
        let at = list
            .iter()
            .position(|kept| kept.doc_id == doc_id && kept.options == options)?;
        Some(list.remove(at))
    }

    pub(crate) fn put(&self, state: KeptDocument) {
        let mut list = self.lock();
        list.retain(|kept| kept.doc_id != state.doc_id || kept.options != state.options);
        list.push(state);
        let mut size: usize = list.iter().map(|kept| kept.size).sum();
        while list.len() > 1 && (list.len() > MAX_DOCUMENTS || size > MAX_SIZE) {
            size -= list.remove(0).size;
        }
    }

    pub(crate) fn forget(&self, doc_id: &str) {
        self.lock().retain(|kept| kept.doc_id != doc_id);
    }
}

/// Compares all but time: a room stamps it on every export, and no batch
/// reads it.
pub(crate) fn same_document(left: &Node, right: &Node) -> bool {
    let content = |node: &Node| node.members.iter().filter(|m| m.raw() != b"time").count();
    left.kind == Kind::Object
        && right.kind == Kind::Object
        && content(left) == content(right)
        && left.members.iter().filter(|m| m.raw() != b"time").all(|m| {
            let Ok(name) = m.key() else {
                return false;
            };
            let found = right.lookup(&name.to_string());
            matches!(found, Ok(Some(found)) if m.value.same(found))
        })
}

/// Runs a room's batch on `document`. The document is sent only when the
/// room's last one was another, or when the engine that runs does not keep
/// it. Also answers the document after the batch.
pub(crate) async fn execute_kept(
    runtime: &dyn Invoker,
    kept: &KeptDocuments,
    doc_id: &str,
    input: &Node,
    document: Node,
) -> Result<(Node, Option<Arc<Node>>), Error> {
    let cancel = Cancel::new();
    let mut call = input.clone();
    call.remove("document");
    let mut options = call.clone();
    options.remove("batch");
    options.remove("actor");
    let options = write(&options)?;
    let known = kept
        .take(doc_id, &options)
        .filter(|state| same_document(&state.document, &document));
    let key = known
        .as_ref()
        .map_or_else(new_guid, |state| state.key.clone());
    let next_key = new_guid();
    call.members.push(member("documentKey", str_node(&key)));
    call.members
        .push(member("nextDocumentKey", str_node(&next_key)));
    let state = |key: String, document: Arc<Node>| KeptDocument {
        doc_id: doc_id.to_owned(),
        options: options.clone(),
        key,
        size: document.text_size(),
        document,
    };
    let mut answered = None;
    if let Some(known) = known {
        let output = agent_execute_on(runtime, &cancel, &call).await?;
        if !is_true(Some(&output), "documentNotKept")? {
            answered = Some((output, known));
        }
    }
    let (mut output, before) = match answered {
        Some(answered) => answered,
        None => {
            call.members.push(member("document", document));
            let output = agent_execute_on(runtime, &cancel, &call).await?;
            let sent = call.members.pop().expect("the document just added");
            (output, state(key, Arc::new(sent.value)))
        }
    };
    if is_true(Some(&output), "unchanged")? {
        let document = before.document.clone();
        kept.put(before);
        return Ok((output, Some(document)));
    }
    let after = take_document(&mut output).map(Arc::new);
    if let Some(after) = &after {
        kept.put(state(next_key, after.clone()));
    }
    Ok((output, after))
}

/// `output["document"] as JsonObject`, moved out.
fn take_document(output: &mut Node) -> Option<Node> {
    let at = output.members.iter().position(|m| m.raw() == b"document")?;
    Some(output.members.swap_remove(at).value).filter(|document| document.kind == Kind::Object)
}
