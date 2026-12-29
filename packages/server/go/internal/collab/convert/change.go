package convert

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"

	"github.com/JackUait/blok/packages/server/go/v3/internal/auth"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

var errChangeDone = errors.New("collab: a change is read only while it is checked")

// DescribeChange tells what update would do to doc, which it leaves as it
// is. It costs what the update holds, not what the document does. An update
// the export could not show for what it is gets an error: one with missing
// parts, a root or a block nothing reads, a block under another block's id,
// and a loop of parents, which the export breaks at a block the update need
// not name. write turns an exported block into JSON. Call done once the
// change was judged: until then doc must not change, and after it the
// change's blocks can no longer be read.
func DescribeChange(doc *yjs.Doc, update *yjs.DecodedUpdate, write func(any) ([]byte, error)) (change *auth.Change, done func(), err error) {
	d := &changeReader{blocks: doc.GetMap(str(blocksRoot)), touched: map[string]*touchedBlock{}, page: map[string]bool{}}
	// Typed before the trial: a root typed during it could not be put back.
	TypeRoots(doc)
	after := map[string]*auth.Block{}
	open := true
	export := func(id string) (json.RawMessage, error) {
		entry, _ := d.blocks.Get(fromUnitKey(id))
		reader := &docReader{fields: BuiltInRichTextFields()}
		exported, err := reader.readBlock(id, readEntry(id, entry.(*yjs.Map)))
		if err != nil {
			return nil, err
		}
		return write(exported)
	}
	type result struct {
		raw json.RawMessage
		err error
	}
	results := map[string]result{}
	// A trial applies the whole update again, so the first question about a
	// type answers them all.
	readAfter := func(id string) (json.RawMessage, error) {
		if !open {
			return nil, errChangeDone
		}
		if _, known := results[id]; !known {
			if err := doc.Try(update, func(*yjs.Transaction) error {
				for other, b := range after {
					if b != nil && b.Type == after[id].Type {
						raw, err := export(other)
						results[other] = result{raw, err}
					}
				}
				return nil
			}); err != nil {
				return nil, err
			}
		}
		return results[id].raw, results[id].err
	}
	err = doc.Try(update, func(t *yjs.Transaction) error {
		if err := t.Touched(d.touch); err != nil {
			return err
		}
		sound := map[string]bool{}
		for _, id := range d.order {
			if after[id] = d.head(id); after[id] != nil {
				after[id].JSON = func() (json.RawMessage, error) { return readAfter(id) }
			}
			if _, live := d.blocks.Get(fromUnitKey(id)); live && after[id] == nil {
				return fmt.Errorf("collab: block %q would not be readable", fromUnitKey(id).String())
			}
			if d.touched[id].fields["parentId"] && d.loops(id, sound) {
				return fmt.Errorf("collab: block %q would be inside itself", fromUnitKey(id).String())
			}
		}
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	now := func(id string) *auth.Block {
		block := d.head(id)
		if block != nil {
			block.JSON = func() (json.RawMessage, error) {
				if !open {
					return nil, errChangeDone
				}
				return export(id)
			}
		}
		return block
	}
	change = &auth.Change{Page: slices.Sorted(maps.Keys(d.page)), Find: func(id string) *auth.Block {
		if !open {
			return nil
		}
		return now(unitKey(str(id)))
	}, Children: func(id string) []string {
		if !open {
			return nil
		}
		if d.children == nil {
			d.readChildren()
		}
		return d.children[id]
	}}
	for _, id := range d.order {
		before := now(id)
		if before == nil && after[id] == nil {
			// A list names a block that is not here.
			continue
		}
		change.Blocks = append(change.Blocks, auth.BlockChange{
			ID: fromUnitKey(id).String(), Before: before, After: after[id],
			Fields: slices.Sorted(maps.Keys(d.touched[id].fields)),
			Moved:  d.touched[id].moved || before != nil && after[id] != nil && before.Parent != after[id].Parent,
		})
	}
	return change, func() { open = false }, nil
}

// TypeRoots gives every root of a document its type. A trial cannot take that
// back, so it comes before one.
func TypeRoots(doc *yjs.Doc) {
	doc.GetMap(str(blocksRoot))
	doc.GetArray(str(orderRoot))
	for _, name := range PageMaps {
		doc.GetMap(str(name))
	}
}

type touchedBlock struct {
	fields map[string]bool
	moved  bool
}

type changeReader struct {
	blocks  *yjs.Map
	order   []string
	touched map[string]*touchedBlock
	page    map[string]bool
	// children is nil until a check asks.
	children map[string][]string
}

func (d *changeReader) at(id jsjson.Str) *touchedBlock {
	key := unitKey(id)
	block := d.touched[key]
	if block == nil {
		block = &touchedBlock{fields: map[string]bool{}}
		d.touched[key] = block
		d.order = append(d.order, key)
	}
	return block
}

// touch files one added or deleted item under its block or page field.
func (d *changeReader) touch(item *yjs.Item, at yjs.Place) error {
	name, key, field := at.Root.String(), at.Keys[0], at.Keys[1]
	switch {
	case name == orderRoot && key == nil:
		d.slots(item)
		return nil
	case slices.Contains(PageMaps, name) && key != nil:
		if name != pageRoot {
			d.page[name+"."+key.String()] = true
		} else {
			d.page[key.String()] = true
		}
		return nil
	case name != blocksRoot || key == nil || hasLoneSurrogate(*key):
		return fmt.Errorf("collab: the update writes to %q, which no document has", name)
	}
	block := d.at(*key)
	if at.Depth == 1 {
		return nil
	}
	if field == nil {
		return fmt.Errorf("collab: block %q would hold a value with no name", key.String())
	}
	path := field.String()
	if path == "data" && at.Keys[2] != nil {
		path += "." + at.Keys[2].String()
	}
	block.fields[path] = true
	if path == "contentIds" && at.Depth == 3 && at.Keys[2] == nil {
		d.slots(item)
	}
	return nil
}

// slots marks the blocks whose place in a list the item is.
func (d *changeReader) slots(item *yjs.Item) {
	switch item.Content().(type) {
	case *yjs.ContentAny, *yjs.ContentJSON:
		for _, value := range item.Content().Values() {
			if id, ok := value.(jsjson.Str); ok {
				d.at(id).moved = true
			}
		}
	}
}

// head is a block the export would show, without its JSON, or nil.
func (d *changeReader) head(id string) *auth.Block {
	entry, _ := d.blocks.Get(fromUnitKey(id))
	m, ok := entry.(*yjs.Map)
	if !ok {
		return nil
	}
	own, named := strValue(m, "id")
	kind, typed := strValue(m, "type")
	if _, hasData := value(m, "data").(*yjs.Map); !hasData || !named || !typed || unitKey(own) != id || hasLoneSurrogate(kind) {
		return nil
	}
	block := &auth.Block{Type: kind.String()}
	if parent := d.parent(id); parent != nil {
		block.Parent = fromUnitKey(*parent).String()
	}
	return block
}

func (d *changeReader) parent(id string) *string {
	entry, _ := d.blocks.Get(fromUnitKey(id))
	if m, ok := entry.(*yjs.Map); ok {
		return readEntry(id, m).rawParent
	}
	return nil
}

func (d *changeReader) readChildren() {
	d.children = map[string][]string{}
	named := map[[2]string]bool{}
	add := func(parent, child jsjson.Str) {
		link := [2]string{parent.String(), child.String()}
		if !named[link] {
			named[link] = true
			d.children[link[0]] = append(d.children[link[0]], link[1])
		}
	}
	keys := d.blocks.Keys()
	entries := make([]*blockEntry, len(keys))
	for i, key := range keys {
		entry, _ := d.blocks.Get(key)
		if m, ok := entry.(*yjs.Map); ok {
			entries[i] = readEntry(unitKey(key), m)
			for _, child := range entries[i].contentIDs {
				if id, ok := child.(jsjson.Str); ok {
					add(key, id)
				}
			}
		}
	}
	for i, entry := range entries {
		if entry != nil && entry.rawParent != nil {
			add(fromUnitKey(*entry.rawParent), keys[i])
		}
	}
}

// loops reports a chain of parents that never ends. sound holds the ids
// known to reach one.
func (d *changeReader) loops(id string, sound map[string]bool) bool {
	seen := map[string]bool{}
	for at := &id; at != nil && !sound[*at]; at = d.parent(*at) {
		if seen[*at] {
			return true
		}
		seen[*at] = true
	}
	maps.Copy(sound, seen)
	return false
}
