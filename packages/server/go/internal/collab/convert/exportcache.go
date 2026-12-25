package convert

import (
	"slices"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

// ExportCache lets a caller export one doc again and again, reading only the
// blocks its transactions touched since. An untouched block comes back as the
// very same object, so a caller must not change what an export returned.
type ExportCache struct {
	doc    *yjs.Doc
	reader *docReader
	blocks map[string]*cachedBlock
	order  []*cachedBlock
	// links is set when an order, a parent or the set of blocks changed.
	links bool
	page  bool
	// stale holds the blocks whose parent or children changed, until the
	// next export: one update may change one block's links many times.
	stale map[string]jsjson.Str
	slots []RichTextHTMLSlot
	// reads counts blocks read from the doc.
	reads int
	// linkReads counts blocks whose parent and children were read again.
	linkReads int
}

type cachedBlock struct {
	id    string
	fresh bool
	// raw is the block before projection, nil when it is skipped.
	raw       *jsjson.Object
	slots     []RichTextHTMLSlot
	projected *jsjson.Object
	parent    *string
	content   []any
}

// Reads counts the blocks read from the doc so far.
func (c *ExportCache) Reads() int { return c.reads }

// PageTouched reports whether a page or values field may have changed since
// it was last asked.
func (c *ExportCache) PageTouched() bool {
	touched := c.page
	c.page = false
	return touched
}

func (c *ExportCache) attach(doc *yjs.Doc, fields *RichTextFields) {
	c.doc, c.links, c.page = doc, true, true
	c.stale = map[string]jsjson.Str{}
	c.reader = newDocReader(doc.GetMap(str(blocksRoot)), doc.GetArray(str(orderRoot)), fields, nil)
	c.blocks = make(map[string]*cachedBlock, len(c.reader.entries))
	doc.OnTransaction(func(t *yjs.Transaction) {
		// The visitor never fails.
		_ = t.Touched(func(_ *yjs.Item, at yjs.Place) error {
			c.touch(at)
			return nil
		})
	})
}

func (c *ExportCache) touch(at yjs.Place) {
	switch name := at.Root.String(); {
	case name == orderRoot:
		c.links = true
	case slices.Contains(PageMaps, name):
		c.page = true
	case name == blocksRoot && at.Keys[0] != nil:
		id := unitKey(*at.Keys[0])
		if at.Depth == 1 {
			c.links = true
			delete(c.blocks, id)
			c.stale[id] = *at.Keys[0]
			return
		}
		if block := c.blocks[id]; block != nil {
			block.fresh = false
		}
		if field := at.Keys[1]; field != nil && (field.String() == "parentId" || field.String() == "contentIds") {
			c.links = true
			c.stale[id] = *at.Keys[0]
		}
	}
}

// reread takes one key of the blocks map as it is now.
func (r *docReader) reread(key jsjson.Str) {
	id := unitKey(key)
	delete(r.entries, id)
	v, live := r.blockMap.Get(key)
	if !live {
		delete(r.allIDs, id)
		return
	}
	r.allIDs[id] = true
	if block, ok := v.(*yjs.Map); ok {
		r.entries[id] = readEntry(id, block)
	}
}

func (c *ExportCache) export(doc *yjs.Doc, fields *RichTextFields, warn func(string)) ([]any, []RichTextHTMLSlot, error) {
	if c.doc != doc {
		c.attach(doc, fields)
	}
	r := c.reader
	r.warn = warn
	for _, key := range c.stale {
		c.linkReads++
		r.reread(key)
	}
	clear(c.stale)
	var hierarchy map[string]*string
	if c.links {
		hierarchy = r.hierarchyView()
		ordered := r.deriveOrderedIDs(hierarchy)
		c.order = make([]*cachedBlock, len(ordered))
		for i, id := range ordered {
			block := c.blocks[id]
			if block == nil {
				block = &cachedBlock{id: id}
				c.blocks[id] = block
			}
			c.order[i] = block
		}
	}
	exported := make([]any, 0, len(c.order))
	slotsMoved := c.links
	for _, block := range c.order {
		if !block.fresh {
			had := len(block.slots) > 0
			if err := c.read(block); err != nil {
				return nil, nil, err
			}
			slotsMoved = slotsMoved || had || len(block.slots) > 0
		}
		if block.raw == nil {
			continue
		}
		if hierarchy != nil {
			parent, content := hierarchy[block.id], ownedChildren(block.id, block.raw, hierarchy)
			if !sameParent(parent, block.parent) || !sameChildren(content, block.content) {
				block.parent, block.content, block.projected = parent, content, nil
			}
		}
		if block.projected == nil {
			block.projected = withLinks(block.raw, block.parent, block.content)
		}
		exported = append(exported, block.projected)
	}
	if slotsMoved {
		c.slots = nil
		for _, block := range c.order {
			c.slots = append(c.slots, block.slots...)
		}
	}
	c.links = false
	return exported, c.slots, nil
}

func (c *ExportCache) read(block *cachedBlock) error {
	c.reads++
	r := c.reader
	r.slots = nil
	raw, err := r.readBlock(block.id, r.entries[block.id])
	if err != nil {
		return err
	}
	block.raw, block.slots, block.projected, block.fresh = raw, r.slots, nil, true
	return nil
}

func sameChildren(a, b []any) bool {
	return slices.EqualFunc(a, b, func(a, b any) bool {
		left, ok := a.(jsjson.Str)
		if !ok {
			return false
		}
		right, ok := b.(jsjson.Str)
		return ok && slices.Equal(left, right)
	})
}
