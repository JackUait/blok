use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use blok_jsjson::Str;
use blok_yjs::{Doc, EngineError, Place};

use crate::error::Error;
use crate::export::{
    BLOCKS_ROOT, BlockTree, DocReader, ExportedBlock, Hierarchy, ORDER_ROOT, PAGE_MAPS, Warn,
    parent_of,
};
use crate::fields::RichTextFields;

/// Lets a caller export one doc again and again, reading only the blocks its
/// transactions touched since. An untouched block comes back as the very
/// same `Arc`.
#[derive(Default)]
pub struct ExportCache {
    source: Option<(Doc, BlockTree)>,
    hierarchy: Hierarchy,
    blocks: HashMap<Str, CachedBlock>,
    order: Vec<Str>,
    /// An order, a parent or the set of blocks changed.
    links_touched: bool,
    page_touched: bool,
    /// Blocks read from the doc so far.
    pub(crate) reads: usize,
    /// Blocks whose parent and children were read again.
    pub(crate) link_reads: usize,
}

#[derive(Default)]
struct CachedBlock {
    fresh: bool,
    /// None when the export skips the block.
    exported: Option<Arc<ExportedBlock>>,
    parent: Option<Str>,
    children: Vec<Str>,
}

impl ExportCache {
    /// Whether a page or values field may have changed since this was last
    /// asked.
    pub fn take_page_touched(&mut self) -> bool {
        std::mem::take(&mut self.page_touched)
    }

    /// The doc's blocks as [`crate::export`] writes them.
    pub fn export(
        &mut self,
        doc: &Doc,
        fields: &RichTextFields,
        warn: Warn<'_>,
    ) -> Result<Vec<Arc<ExportedBlock>>, Error> {
        self.follow(doc)?;
        let ExportCache {
            source: Some((_, tree)),
            hierarchy,
            blocks,
            order,
            links_touched,
            reads,
            ..
        } = self
        else {
            unreachable!("follow set the source");
        };
        if *links_touched {
            *hierarchy = tree.hierarchy_view();
            *order = tree.derive_ordered_ids(hierarchy);
            for id in order.iter() {
                let block = blocks.entry(id.clone()).or_default();
                if block.fresh {
                    block.fresh = block.parent.as_ref() == parent_of(hierarchy, id)
                        && block.children == tree.owned_children(id, hierarchy);
                }
            }
        }
        let mut reader = DocReader::new(tree, fields, warn);
        let mut exported = Vec::with_capacity(order.len());
        for id in order.iter() {
            let block = blocks.get_mut(id).expect("every ordered id has a block");
            if !block.fresh {
                *reads += 1;
                *block = CachedBlock {
                    fresh: true,
                    exported: reader.read_exported(id, hierarchy)?.map(Arc::new),
                    parent: parent_of(hierarchy, id).cloned(),
                    children: tree.owned_children(id, hierarchy),
                };
            }
            exported.extend(block.exported.clone());
        }
        *links_touched = false;
        Ok(exported)
    }

    fn follow(&mut self, doc: &Doc) -> Result<(), EngineError> {
        if let Some((known, tree)) = &mut self.source
            && known == doc
        {
            // Read once at the end: one update may change one block's links
            // many times.
            let mut stale = HashSet::new();
            for place in doc.take_touched() {
                if place.root.to_string() == ORDER_ROOT {
                    self.links_touched = true;
                } else if PAGE_MAPS.contains(&place.root.to_string().as_str()) {
                    self.page_touched = true;
                } else if place.root.to_string() == BLOCKS_ROOT {
                    stale.extend(touch_block(&mut self.blocks, place));
                }
            }
            self.links_touched |= !stale.is_empty();
            self.link_reads += stale.len();
            tree.reread(&stale);
            return Ok(());
        }
        doc.watch_touched();
        doc.take_touched();
        let tree = BlockTree::new(doc.get_map(BLOCKS_ROOT)?, doc.get_array(ORDER_ROOT)?);
        *self = ExportCache {
            source: Some((doc.clone(), tree)),
            links_touched: true,
            page_touched: true,
            reads: self.reads,
            link_reads: self.link_reads,
            ..ExportCache::default()
        };
        Ok(())
    }
}

/// Answers the block when its links may have changed.
fn touch_block(blocks: &mut HashMap<Str, CachedBlock>, place: Place) -> Option<Str> {
    let [Some(id), field] = place.keys else {
        return None;
    };
    if place.depth == 1 {
        blocks.remove(&id);
        return Some(id);
    }
    if let Some(block) = blocks.get_mut(&id) {
        block.fresh = false;
    }
    let field = field.map(|field| field.to_string());
    matches!(field.as_deref(), Some("parentId" | "contentIds")).then_some(id)
}
