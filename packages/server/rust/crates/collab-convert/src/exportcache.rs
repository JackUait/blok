use std::collections::HashMap;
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
            for place in doc.take_touched() {
                if place.root.to_string() == ORDER_ROOT {
                    self.links_touched = true;
                } else if PAGE_MAPS.contains(&place.root.to_string().as_str()) {
                    self.page_touched = true;
                } else if place.root.to_string() == BLOCKS_ROOT {
                    self.links_touched |= touch_block(tree, &mut self.blocks, &place);
                }
            }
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
            ..ExportCache::default()
        };
        Ok(())
    }
}

/// Answers whether the block's links may have changed.
fn touch_block(
    tree: &mut BlockTree,
    blocks: &mut HashMap<Str, CachedBlock>,
    place: &Place,
) -> bool {
    let Some(id) = &place.keys[0] else {
        return false;
    };
    if place.depth == 1 {
        blocks.remove(id);
        tree.reread(id);
        return true;
    }
    if let Some(block) = blocks.get_mut(id) {
        block.fresh = false;
    }
    let field = place.keys[1].as_ref().map(Str::to_string);
    let links = matches!(field.as_deref(), Some("parentId" | "contentIds"));
    if links {
        tree.reread(id);
    }
    links
}
