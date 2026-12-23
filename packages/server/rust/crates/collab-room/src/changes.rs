use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::Arc;
use std::time::SystemTime;

use blok_collab_convert::{
    ExportCache, ExportedBlock, RichTextHtmlSlot, SlotStep, longest_kept_order, same_value,
    step_replay,
};
use blok_collab_operation::Record;
use blok_jsjson::{Object, Str, Value, stringify};
use blok_yjs::{Doc, Map, Out};

use crate::error::{Error, is_cancellation, is_transient};
use crate::seams::HistoryConverter;

/// CollabBlockChangeKind.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum BlockChangeKind {
    Added,
    Removed,
    Changed,
    Moved,
}

/// One block a record touched. `before` is None when added, `after` when
/// removed. `kind_type` is the block's type (Go `Type`).
#[derive(Clone, Debug, PartialEq)]
pub struct BlockChange {
    pub id: Str,
    pub kind_type: Option<Str>,
    pub kind: BlockChangeKind,
    pub before: Option<Object>,
    pub after: Option<Object>,
}

/// One journal record's visible edits. `page` lists changed page keys, then
/// values keys as "values.<key>".
#[derive(Clone, Debug, PartialEq)]
pub struct RecordChanges {
    pub sequence: u64,
    pub committed_at: SystemTime,
    pub actor_id: Option<String>,
    pub blocks: Vec<BlockChange>,
    pub page: Vec<String>,
}

/// A change whose blocks are indexes into the two exports it compares.
#[derive(Debug, PartialEq)]
pub(crate) struct IndexedChange {
    id: Str,
    kind_type: Option<Str>,
    kind: BlockChangeKind,
    before: Option<usize>,
    after: Option<usize>,
}

/// A change that shares its blocks with the exports it compares.
struct SharedChange {
    id: Str,
    kind_type: Option<Str>,
    kind: BlockChangeKind,
    before: Option<Arc<ExportedBlock>>,
    after: Option<Arc<ExportedBlock>>,
}

struct StepExport {
    blocks: Vec<Arc<ExportedBlock>>,
    page: Arc<HashMap<Str, String>>,
}

struct Row {
    sequence: u64,
    committed_at: SystemTime,
    actor_id: Option<String>,
    blocks: Vec<SharedChange>,
    page: Vec<String>,
    size: i64,
}

#[derive(Default)]
struct Replay {
    rows: VecDeque<Row>,
    total: i64,
    previous: Option<StepExport>,
    cache: ExportCache,
    warned: HashSet<String>,
}

impl Replay {
    fn export_step(
        &mut self,
        converter: &dyn HistoryConverter,
        doc: &Doc,
    ) -> Result<StepExport, Error> {
        let blocks = match converter.export_blocks(doc, &mut self.warned, &mut self.cache) {
            Ok(exported) => exported,
            Err(err) if is_transient(&err) || is_cancellation(&err) => return Err(err),
            Err(err) => return Err(Error::ChangesExport(Box::new(err))),
        };
        // Outside the export's wrap, as C# reads PageFields outside its catch.
        let page = match (self.cache.take_page_touched(), &self.previous) {
            (false, Some(previous)) => previous.page.clone(),
            _ => Arc::new(page_fields(doc)?),
        };
        Ok(StepExport { blocks, page })
    }

    fn visit(
        &mut self,
        record: Option<&Record>,
        doc: &Doc,
        first_before: u64,
        converter: &dyn HistoryConverter,
        max_bytes: i64,
    ) -> Result<(), Error> {
        let sequence = record.map_or(0, |record| record.sequence);
        if sequence < first_before {
            return Ok(());
        }
        let current = self.export_step(converter, doc)?;
        if let (Some(record), Some(previous)) = (record, &self.previous)
            && record.sequence > first_before
        {
            let blocks = diff_steps(&previous.blocks, &current.blocks);
            let size = blocks
                .iter()
                .flat_map(|change| [&change.before, &change.after])
                .flatten()
                .map(|exported| json_bytes(&exported.block))
                .sum();
            self.rows.push_back(Row {
                sequence: record.sequence,
                committed_at: record.committed_at,
                actor_id: record.actor_id.clone(),
                blocks,
                page: diff_page(&previous.page, &current.page),
                size,
            });
            self.total += size;
            while self.total > max_bytes && self.rows.len() > 1 {
                let Some(dropped) = self.rows.pop_front() else {
                    break;
                };
                self.total -= dropped.size;
            }
        }
        self.previous = Some(current);
        Ok(())
    }
}

fn diff_steps(before: &[Arc<ExportedBlock>], after: &[Arc<ExportedBlock>]) -> Vec<SharedChange> {
    let left: Vec<&Value> = before.iter().map(|exported| &exported.block).collect();
    let right: Vec<&Value> = after.iter().map(|exported| &exported.block).collect();
    diff_in_place(&left, &right)
        .unwrap_or_else(|| diff_indexed(&left, &right))
        .into_iter()
        .map(|change| SharedChange {
            id: change.id,
            kind_type: change.kind_type,
            kind: change.kind,
            before: change.before.map(|at| before[at].clone()),
            after: change.after.map(|at| after[at].clone()),
        })
        .collect()
}

/// Where a change's blocks, before and after, sit in the gathered list.
type Placed = (Option<usize>, Option<usize>);

/// Every block the rows show, once, with its slots: rows share blocks, and a
/// dropped record's HTML is never read.
fn gather(rows: &VecDeque<Row>) -> (Vec<Value>, Vec<RichTextHtmlSlot>, Vec<Vec<Placed>>) {
    let mut positions: HashMap<*const ExportedBlock, usize> = HashMap::new();
    let (mut blocks, mut slots) = (Vec::new(), Vec::new());
    let mut place = |exported: &Option<Arc<ExportedBlock>>| -> Option<usize> {
        let exported = exported.as_ref()?;
        Some(*positions.entry(Arc::as_ptr(exported)).or_insert_with(|| {
            let position = blocks.len();
            blocks.push(exported.block.clone());
            for slot in &exported.slots {
                let mut slot = slot.clone();
                slot.path.insert(0, SlotStep::Index(position));
                slots.push(slot);
            }
            position
        }))
    };
    let placed = rows
        .iter()
        .map(|row| {
            row.blocks
                .iter()
                .map(|change| (place(&change.before), place(&change.after)))
                .collect()
        })
        .collect();
    (blocks, slots, placed)
}

/// CollabVersionChanges.ReplayAsync: one replay from the baseline, each
/// record after `first_before` diffed against the step before it. Past
/// `max_bytes` of block JSON the oldest records are dropped, before any HTML
/// is read; the newest always stays. A block's size is its JSON with any
/// format-1 HTML still raw. `records` is the journal's blocking reader.
pub async fn replay_changes(
    baseline: &[Vec<u8>],
    records: impl IntoIterator<Item = Result<Record, Error>>,
    first_before: u64,
    converter: &dyn HistoryConverter,
    max_bytes: i64,
) -> Result<Vec<RecordChanges>, Error> {
    let mut replay = Replay::default();
    step_replay(
        || Ok(()),
        baseline,
        records,
        |record, doc| replay.visit(record, doc, first_before, converter, max_bytes),
    )?;
    let (mut blocks, slots, placed) = gather(&replay.rows);
    match converter.resolve(&mut blocks, &slots).await {
        Ok(()) => {}
        Err(err) if is_transient(&err) || is_cancellation(&err) => return Err(err),
        Err(err) => return Err(Error::ChangesExport(Box::new(err))),
    }

    let block_at = |position: Option<usize>| match &blocks[position?] {
        Value::Object(block) => Some(block.clone()),
        _ => None,
    };
    Ok(replay
        .rows
        .into_iter()
        .zip(placed)
        .map(|(row, placed)| RecordChanges {
            sequence: row.sequence,
            committed_at: row.committed_at,
            actor_id: row.actor_id,
            blocks: row
                .blocks
                .into_iter()
                .zip(placed)
                .map(|(change, (before, after))| BlockChange {
                    before: block_at(before),
                    after: block_at(after),
                    id: change.id,
                    kind_type: change.kind_type,
                    kind: change.kind,
                })
                .collect(),
            page: row.page,
        })
        .collect())
}

fn json_bytes(block: &Value) -> i64 {
    blok_collab_docendpoint::serialize(block).map_or(0, |encoded| encoded.len() as i64)
}

/// CollabVersionChanges.Blocks: added, changed and moved in after order,
/// then removed in before order. Moved follows the client's
/// src/shared/output-diff.ts.
pub fn diff_blocks(before: &[Value], after: &[Value]) -> Vec<BlockChange> {
    let block = |blocks: &[Value], index: Option<usize>| match blocks.get(index?) {
        Some(Value::Object(block)) => Some(block.clone()),
        _ => None,
    };
    let left: Vec<&Value> = before.iter().collect();
    let right: Vec<&Value> = after.iter().collect();
    diff_indexed(&left, &right)
        .into_iter()
        .map(|change| BlockChange {
            before: block(before, change.before),
            after: block(after, change.after),
            id: change.id,
            kind_type: change.kind_type,
            kind: change.kind,
        })
        .collect()
}

/// Bounds the scans [`diff_in_place`] makes for an earlier block of the same id.
const MAX_IN_PLACE: usize = 8;

/// [`diff_indexed`] for two lists of the same ids and parents in the same
/// places, else None. Steps of one replay share the blocks nothing touched,
/// so this reads only the others.
pub(crate) fn diff_in_place(before: &[&Value], after: &[&Value]) -> Option<Vec<IndexedChange>> {
    if before.len() != after.len() {
        return None;
    }
    let id_of = |value: &Value| match value {
        Value::Object(block) => string_of(block, "id").cloned(),
        _ => None,
    };
    let mut changes = Vec::new();
    let mut others = 0;
    for (index, (&old, &new)) in before.iter().zip(after).enumerate() {
        if std::ptr::eq(old, new) {
            continue;
        }
        let (Value::Object(old), Value::Object(block)) = (old, new) else {
            return None;
        };
        let id = string_of(block, "id")?;
        others += 1;
        // Only the first block of an id counts.
        if others > MAX_IN_PLACE
            || string_of(old, "id") != Some(id)
            || parent_of(old) != parent_of(block)
            || after[..index]
                .iter()
                .any(|earlier| id_of(earlier).as_ref() == Some(id))
        {
            return None;
        }
        if is_block_changed(old, block) {
            changes.push(IndexedChange {
                id: id.clone(),
                kind_type: type_of(block).cloned(),
                kind: BlockChangeKind::Changed,
                before: Some(index),
                after: Some(index),
            });
        }
    }
    Some(changes)
}

pub(crate) fn diff_indexed(before: &[&Value], after: &[&Value]) -> Vec<IndexedChange> {
    let (before_by_id, before_order) = index_by_id(before);
    let (after_by_id, after_order) = index_by_id(after);
    let reordered = reordered_ids(&before_order, &after_order, &before_by_id);
    let mut changes = Vec::new();
    for (id, block) in &after_order {
        let kind = match before_by_id.get(*id) {
            None => BlockChangeKind::Added,
            Some((_, old)) if is_block_changed(old, block.1) => BlockChangeKind::Changed,
            Some((_, old)) if parent_of(old) != parent_of(block.1) || reordered.contains(*id) => {
                BlockChangeKind::Moved
            }
            Some(_) => continue,
        };
        changes.push(IndexedChange {
            id: (*id).clone(),
            kind_type: type_of(block.1).cloned(),
            kind,
            before: before_by_id.get(*id).map(|(index, _)| *index),
            after: Some(block.0),
        });
    }
    for (id, (index, block)) in &before_order {
        if !after_by_id.contains_key(*id) {
            changes.push(IndexedChange {
                id: (*id).clone(),
                kind_type: type_of(block).cloned(),
                kind: BlockChangeKind::Removed,
                before: Some(*index),
                after: None,
            });
        }
    }
    changes
}

type Indexed<'a> = (usize, &'a Object);

/// Matched blocks that keep their parent but leave the longest kept order
/// of its children. Siblings group by parent id with the root as "", as C#
/// and the client's output-diff.ts group them: root blocks and children of
/// a block whose id is "" share one order.
fn reordered_ids<'a>(
    before_order: &[(&'a Str, Indexed<'a>)],
    after_order: &[(&'a Str, Indexed<'a>)],
    before_by_id: &HashMap<&'a Str, Indexed<'a>>,
) -> HashSet<&'a Str> {
    let group = |block: &Object| parent_of(block).cloned().unwrap_or_default();
    let mut position_before: HashMap<&Str, i64> = HashMap::new();
    let mut sibling_counts: HashMap<Str, i64> = HashMap::new();
    for (id, (_, block)) in before_order {
        let count = sibling_counts.entry(group(block)).or_default();
        position_before.insert(id, *count);
        *count += 1;
    }
    let mut parents = Vec::new();
    let mut after_siblings: HashMap<Str, Vec<&'a Str>> = HashMap::new();
    for (id, (_, block)) in after_order {
        let Some((_, old)) = before_by_id.get(*id) else {
            continue;
        };
        if parent_of(old) != parent_of(block) {
            continue;
        }
        let parent = group(block);
        if !after_siblings.contains_key(&parent) {
            parents.push(parent.clone());
        }
        after_siblings.entry(parent).or_default().push(id);
    }
    let mut reordered = HashSet::new();
    for parent in &parents {
        let ids = &after_siblings[parent];
        let positions: Vec<i64> = ids.iter().map(|id| position_before[*id]).collect();
        let kept: HashSet<usize> = longest_kept_order(&positions).into_iter().collect();
        for (index, id) in ids.iter().enumerate() {
            if !kept.contains(&index) {
                reordered.insert(*id);
            }
        }
    }
    reordered
}

/// Keeps the first block per id, in array order.
fn index_by_id<'a>(
    blocks: &[&'a Value],
) -> (HashMap<&'a Str, Indexed<'a>>, Vec<(&'a Str, Indexed<'a>)>) {
    let mut by_id = HashMap::new();
    let mut order = Vec::new();
    for (index, &item) in blocks.iter().enumerate() {
        let Value::Object(block) = item else {
            continue;
        };
        let Some(id) = string_of(block, "id") else {
            continue;
        };
        if by_id.contains_key(id) {
            continue;
        }
        by_id.insert(id, (index, block));
        order.push((id, (index, block)));
    }
    (by_id, order)
}

/// A format-1 rich field is still raw HTML here, so two HTMLs that say the
/// same thing read as changed.
fn is_block_changed(before: &Object, after: &Object) -> bool {
    if std::ptr::eq(before, after) {
        return false;
    }
    type_of(before) != type_of(after)
        || !same_data(data_of(before), data_of(after))
        || !same_data(&tunes_of(before), &tunes_of(after))
}

/// convert's same_value, except that a peer's bigint compares by its
/// digits: it equals itself and the double of the same value, as C#'s
/// JsonNode.DeepEquals and CollabRestorePlanner.Canonical read an exported
/// long. same_value cannot stringify a bigint and reads it as a change, as
/// Go does.
pub(crate) fn same_data(left: &Value, right: &Value) -> bool {
    if !has_bigint(left) && !has_bigint(right) {
        return same_value(left, right);
    }
    let (mut a, mut b) = (String::new(), String::new());
    write_canonical(left, &mut a).is_some() && write_canonical(right, &mut b).is_some() && a == b
}

fn has_bigint(value: &Value) -> bool {
    match value {
        Value::BigInt(_) => true,
        Value::Object(object) => object.members().iter().any(|m| has_bigint(&m.value)),
        Value::Array(items) => items.iter().any(has_bigint),
        _ => false,
    }
}

/// JSON with keys sorted at every level; undefined is skipped as a member
/// and null in an array, as JSON.stringify writes it.
fn write_canonical(value: &Value, out: &mut String) -> Option<()> {
    match value {
        Value::BigInt(n) => out.push_str(&n.to_string()),
        Value::Object(object) => {
            let mut members: Vec<_> = object
                .members()
                .iter()
                .filter(|m| m.value != Value::Undefined)
                .collect();
            members.sort_by(|a, b| a.key.cmp(&b.key));
            out.push('{');
            for (i, member) in members.into_iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&stringify(&Value::String(member.key.clone())).ok()?);
                out.push(':');
                write_canonical(&member.value, out)?;
            }
            out.push('}');
        }
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                match item {
                    Value::Undefined => out.push_str("null"),
                    item => write_canonical(item, out)?,
                }
            }
            out.push(']');
        }
        leaf => out.push_str(&stringify(leaf).ok()?),
    }
    Some(())
}

static NULL: Value = Value::Null;

/// A missing member reads as null, as Go's map miss gives nil.
pub(crate) fn data_of(block: &Object) -> &Value {
    block.get(&Str::from("data")).unwrap_or(&NULL)
}

/// Missing or null tunes read as {}.
pub(crate) fn tunes_of(block: &Object) -> Value {
    match block.get(&Str::from("tunes")) {
        Some(Value::Null) | None => Value::Object(Object::new()),
        Some(tunes) => tunes.clone(),
    }
}

pub(crate) fn type_of(block: &Object) -> Option<&Str> {
    string_of(block, "type")
}

pub(crate) fn parent_of(block: &Object) -> Option<&Str> {
    string_of(block, "parent")
}

pub(crate) fn string_of<'a>(block: &'a Object, key: &str) -> Option<&'a Str> {
    match block.get(&Str::from(key)) {
        Some(Value::String(s)) => Some(s),
        _ => None,
    }
}

const VALUES_PREFIX: &str = "values.";

/// A comparable form of every page and values key: plain JSON by content,
/// anything else by the item that holds it.
pub fn page_fields(doc: &Doc) -> Result<HashMap<Str, String>, Error> {
    let mut fields = HashMap::new();
    read_page_fields(&doc.get_map("page")?, "", &mut fields);
    read_page_fields(&doc.get_map("values")?, VALUES_PREFIX, &mut fields);
    Ok(fields)
}

fn read_page_fields(map: &Map, prefix: &str, fields: &mut HashMap<Str, String>) {
    for key in map.keys() {
        let value = map.get(key.clone());
        let mut name = Str::from(prefix);
        name.extend_from_slice(&key);
        if let Some(fingerprint) = fingerprint_of(value.as_ref()) {
            fields.insert(name, fingerprint);
            continue;
        }
        let (client, clock) = map.head_id(key).map_or((0, 0), |id| (id.client, id.clock));
        fields.insert(name, format!("#{client}:{clock}"));
    }
}

fn fingerprint_of(value: Option<&Out>) -> Option<String> {
    let value = match value {
        None => &NULL,
        Some(Out::Any(Value::Undefined) | Out::Type(_) | Out::Subdoc(_)) => return None,
        Some(Out::Any(value)) => value,
    };
    // "=" keeps a JSON text apart from the "#" item ids.
    stringify(value).ok().map(|text| format!("={text}"))
}

/// Lists the keys whose fingerprint differs: page keys first, then values
/// keys, each in ordinal order.
pub fn diff_page(before: &HashMap<Str, String>, after: &HashMap<Str, String>) -> Vec<String> {
    let prefix = Str::from(VALUES_PREFIX);
    let is_values = |key: &Str| key.starts_with(&prefix);
    let mut keys: Vec<&Str> = before
        .keys()
        .chain(after.keys().filter(|key| !before.contains_key(*key)))
        .filter(|key| before.get(*key) != after.get(*key))
        .collect();
    keys.sort_by(|a, b| is_values(a).cmp(&is_values(b)).then_with(|| a.cmp(b)));
    keys.into_iter().map(Str::to_string).collect()
}
