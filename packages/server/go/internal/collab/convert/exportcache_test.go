package convert

import (
	"fmt"
	"math/rand/v2"
	"slices"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

// scribble makes one random write, valid or not, as any peer could.
func scribble(r *rand.Rand, doc *yjs.Doc, t *yjs.Transaction) {
	blocks, order := doc.GetMap(str("blocks")), doc.GetArray(str("root"))
	ids := []string{"a", "b", "c", "d", "e", "f"}
	id := func() string { return ids[r.IntN(len(ids))] }
	block := func() *yjs.Map {
		v, _ := blocks.Get(str(id()))
		m, _ := v.(*yjs.Map)
		return m
	}
	switch r.IntN(16) {
	case 0, 1:
		at := id()
		kinds := []string{"paragraph", "database-row", "toggle"}
		data := yjs.NewMap(
			yjs.MapEntry{Key: str("text"), Value: str(fmt.Sprintf("<b>%d</b>", r.IntN(9)))},
			yjs.MapEntry{Key: str("items"), Value: yjs.NewArray(1.0, str("x"))},
		)
		blocks.Set(t, str(at), yjs.NewMap(
			yjs.MapEntry{Key: str("id"), Value: str(at)},
			yjs.MapEntry{Key: str("type"), Value: str(kinds[r.IntN(3)])},
			yjs.MapEntry{Key: str("data"), Value: data},
			yjs.MapEntry{Key: str("contentIds"), Value: yjs.NewArray()},
		))
	case 2:
		blocks.Delete(t, str(id()))
	case 3:
		order.Insert(t, r.IntN(order.Len()+1), []any{str(id())})
	case 4:
		if n := order.Len(); n > 0 {
			order.Delete(t, r.IntN(n), 1)
		}
	case 5:
		if m := block(); m != nil {
			m.Set(t, str("parentId"), str(id()))
		}
	case 6:
		if m := block(); m != nil {
			m.Delete(t, str("parentId"))
		}
	case 7, 8:
		if m := block(); m != nil {
			if list, ok := value(m, "contentIds").(*yjs.Array); ok {
				if n := list.Len(); n > 2 {
					list.Delete(t, 0, 1)
				} else {
					list.Insert(t, r.IntN(n+1), []any{str(id()), 7.0}[:1+r.IntN(2)])
				}
			}
		}
	case 9:
		if m := block(); m != nil {
			m.Set(t, str([]string{"type", "id", "data", "contentIds", "tunes"}[r.IntN(5)]), 3.0)
		}
	case 10:
		if m := block(); m != nil {
			m.Set(t, str("lastEditedAt"), float64(r.IntN(1000)))
		}
	case 11:
		blocks.Set(t, str(id()), str("not a block"))
	case 12:
		if m := block(); m != nil {
			nested := &jsjson.Object{}
			inner, document, property := &jsjson.Object{}, &jsjson.Object{}, &jsjson.Object{}
			put(inner, "text", str("<i>n</i>"))
			put(nested, "type", str("paragraph"))
			put(nested, "data", inner)
			put(document, "blocks", []any{nested})
			put(property, "p", document)
			if data, ok := value(m, "data").(*yjs.Map); ok {
				data.Set(t, str("properties"), property)
			}
		}
	default:
		if m := block(); m != nil {
			if data, ok := value(m, "data").(*yjs.Map); ok {
				if list, ok := value(data, "items").(*yjs.Array); ok && r.IntN(2) == 0 {
					list.Insert(t, 0, []any{float64(r.IntN(9))})
				} else {
					data.Set(t, str([]string{"text", "level", "k"}[r.IntN(3)]), str(fmt.Sprint("<u>", r.IntN(9), "</u>")))
				}
			}
		}
	}
}

func slotNames(slots []RichTextHTMLSlot) []string {
	names := []string{}
	for _, slot := range slots {
		names = append(names, fmt.Sprint(slot.HTML.Type, slot.HTML.Field, slot.HTML.HTML.String(), slot.Key.String(), slot.Target != nil))
	}
	return names
}

func TestACachedExportIsTheFullExportAfterEveryChange(t *testing.T) {
	for seed := range uint64(60) {
		r := rand.New(rand.NewPCG(seed, 1))
		var peers []*yjs.Doc
		for i := range 3 {
			client := uint32(10 + i)
			peers = append(peers, yjs.NewDoc(yjs.Options{ClientID: &client}))
		}
		replica, cache := yjs.NewDoc(yjs.Options{}), &ExportCache{}
		fullWarnings, cachedWarnings := []string{}, []string{}
		warn := func(into *[]string) func(string) {
			return func(message string) {
				if !slices.Contains(*into, message) {
					*into = append(*into, message)
				}
			}
		}
		warnFull, warnCached := warn(&fullWarnings), warn(&cachedWarnings)
		var waiting [][]byte
		deliver := func(doc *yjs.Doc, update []byte) {
			if _, err := doc.ApplyUpdate(update); err != nil {
				t.Fatal(err)
			}
		}
		for step := range 250 {
			peer := peers[r.IntN(len(peers))]
			if update := peer.Transact(func(txn *yjs.Transaction) {
				for range 1 + r.IntN(3) {
					scribble(r, peer, txn)
				}
			}); update != nil {
				waiting = append(waiting, update)
			}
			if r.IntN(4) == 0 {
				state, err := peers[r.IntN(len(peers))].EncodeStateAsUpdate(nil)
				if err != nil {
					t.Fatal(err)
				}
				deliver(peers[r.IntN(len(peers))], state)
			}
			if len(waiting) == 0 {
				continue
			}
			// Out of order now and then, so changes park and land later.
			at := 0
			if r.IntN(5) == 0 {
				at = r.IntN(len(waiting))
			}
			deliver(replica, waiting[at])
			waiting = slices.Delete(waiting, at, at+1)

			want, wantSlots, err := Export(replica, BuiltInRichTextFields(), warnFull)
			if err != nil {
				t.Fatal(err)
			}
			got, gotSlots, err := cache.export(replica, BuiltInRichTextFields(), warnCached)
			if err != nil {
				t.Fatal(err)
			}
			if a, b := canonical(t, got), canonical(t, want); a != b {
				t.Fatalf("seed %d step %d:\n%s, want\n%s", seed, step, a, b)
			}
			if a, b := slotNames(gotSlots), slotNames(wantSlots); !slices.Equal(a, b) {
				t.Fatalf("seed %d step %d: slots %v, want %v", seed, step, a, b)
			}
			if !slices.Equal(cachedWarnings, fullWarnings) {
				t.Fatalf("seed %d step %d: warnings %v, want %v", seed, step, cachedWarnings, fullWarnings)
			}
		}
	}
}

func TestACachedExportReadsOnlyTheTouchedBlocks(t *testing.T) {
	var blocks []string
	for i := range 200 {
		blocks = append(blocks, fmt.Sprintf(`{"id":"b%d","type":"paragraph","data":{"text":[{"text":"x"}]}}`, i))
	}
	doc, cache := seeded(t, blocks...), &ExportCache{}
	export := func() []any {
		exported, _, err := cache.export(doc, BuiltInRichTextFields(), nil)
		if err != nil {
			t.Fatal(err)
		}
		return exported
	}
	before := export()
	for step, edit := range []string{
		`{"op":"update","id":"b7","data":{"text":[{"text":"changed"}]}}`,
		`{"op":"insert","id":"new","after":"b9","block":{"type":"paragraph","data":{"text":[]}}}`,
		`{"op":"remove","id":"b20"}`,
	} {
		reads := cache.reads
		if err := ApplyOps(doc, editOps(t, edit), Refusing(BuiltInRichTextFields())); err != nil {
			t.Fatal(err)
		}
		after := export()
		if read := cache.reads - reads; read > 1 {
			t.Errorf("step %d read %d blocks", step, read)
		}
		if after[0] != before[0] {
			t.Errorf("step %d made an untouched block again", step)
		}
	}
}

func pageOf(t *testing.T, blocks int) *yjs.Doc {
	var all []string
	for i := range blocks {
		all = append(all, fmt.Sprintf(`{"id":"b%d","type":"paragraph","data":{"text":[{"text":"x"}]}}`, i))
	}
	return seeded(t, all...)
}

// One update may hold any number of link changes to one block, and each
// reading of the block walks all its children.
func TestManyLinkChangesReadABlockOnce(t *testing.T) {
	const n = 300
	blocks := func(doc *yjs.Doc) *yjs.Map { return doc.GetMap(str(blocksRoot)) }
	for name, change := range map[string]func(txn *yjs.Transaction, doc *yjs.Doc){
		"children": func(txn *yjs.Transaction, doc *yjs.Doc) {
			parent, _ := blockOf(blocks(doc), str("b0"))
			children := value(parent, "contentIds").(*yjs.Array)
			for i := range n {
				children.Insert(txn, 0, []any{str(fmt.Sprintf("b%d", i+1))})
			}
		},
		"parent": func(txn *yjs.Transaction, doc *yjs.Doc) {
			child, _ := blockOf(blocks(doc), str("b0"))
			for i := range n {
				child.Set(txn, str("parentId"), str(fmt.Sprintf("b%d", i+1)))
			}
		},
		"block": func(txn *yjs.Transaction, doc *yjs.Doc) {
			for i := range n {
				blocks(doc).Set(txn, str("b0"), float64(i))
			}
		},
	} {
		doc, cache := pageOf(t, n+1), &ExportCache{}
		if _, _, err := cache.export(doc, BuiltInRichTextFields(), nil); err != nil {
			t.Fatal(err)
		}
		doc.Transact(func(txn *yjs.Transaction) { change(txn, doc) })
		if _, _, err := cache.export(doc, BuiltInRichTextFields(), nil); err != nil {
			t.Fatal(err)
		}
		if cache.linkReads != 1 {
			t.Errorf("%s: %d changes to one block read its links %d times, want 1", name, n, cache.linkReads)
		}
	}
}
