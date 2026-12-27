package blokmcp

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"slices"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/docendpoint"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

func exportConverter() *convert.DocConverter {
	return &convert.DocConverter{Now: func() time.Time { return time.UnixMilli(1700000000000) }}
}

func peerDoc(t *testing.T, client uint32, from *yjs.Doc) *yjs.Doc {
	t.Helper()
	doc := yjs.NewDoc(yjs.Options{ClientID: &client, NoGC: true})
	if from != nil {
		state, err := from.EncodeStateAsUpdate(nil)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := doc.ApplyUpdate(state); err != nil {
			t.Fatal(err)
		}
	}
	return doc
}

func seedRoom(t *testing.T, blocks int) *yjs.Doc {
	t.Helper()
	list := []any{}
	for i := range blocks {
		list = append(list, map[string]any{"id": fmt.Sprintf("b%d", i), "type": "paragraph", "data": map[string]any{"text": []any{map[string]any{"text": fmt.Sprintf("Text \"%d\" é", i)}}}})
	}
	written, _ := json.Marshal(map[string]any{"title": "T", "blocks": list})
	node, err := jsjson.ParseNode(written, jsjson.Options{})
	if err != nil {
		t.Fatal(err)
	}
	doc := peerDoc(t, 1, nil)
	if err := exportConverter().Seed(context.Background(), doc, node); err != nil {
		t.Fatal(err)
	}
	return doc
}

func fullExport(t *testing.T, doc *yjs.Doc) []byte {
	t.Helper()
	exported, err := exportConverter().Export(context.Background(), doc)
	if err != nil {
		t.Fatal(err)
	}
	written, err := docendpoint.Serialize(exported)
	if err != nil {
		t.Fatal(err)
	}
	return written
}

func jsStr(s string) jsjson.Str { return jsjson.FromString(s) }

// typeSomething is one change a person makes: typing, a new block, a block
// taken out or put under another, the title.
func typeSomething(r *rand.Rand, doc *yjs.Doc, txn *yjs.Transaction, fresh func() string) {
	blocks, order := doc.GetMap(jsStr("blocks")), doc.GetArray(jsStr("root"))
	get := func(id string) *yjs.Map {
		value, _ := blocks.Get(jsStr(id))
		block, _ := value.(*yjs.Map)
		return block
	}
	anyID := func() string { return fmt.Sprintf("b%d", r.IntN(24)) }
	switch r.IntN(10) {
	case 0, 1, 2, 3, 4:
		if block := get(anyID()); block != nil {
			value, _ := block.Get(jsStr("data"))
			if data, ok := value.(*yjs.Map); ok {
				text, _ := data.Get(jsStr("text"))
				if typed, ok := text.(*yjs.Text); ok {
					at := r.IntN(8)
					typed.Insert(txn, at, jsStr("x\ny"), nil)
					if r.IntN(3) == 0 {
						typed.Delete(txn, at, 1)
					}
				}
				data.Set(txn, jsStr("level"), float64(r.IntN(3)))
			}
		}
	case 5:
		id := fresh()
		blocks.Set(txn, jsStr(id), yjs.NewMap(
			yjs.MapEntry{Key: jsStr("id"), Value: jsStr(id)}, yjs.MapEntry{Key: jsStr("type"), Value: jsStr("toggle")},
			yjs.MapEntry{Key: jsStr("data"), Value: yjs.NewMap()}, yjs.MapEntry{Key: jsStr("contentIds"), Value: yjs.NewArray()}))
		order.Insert(txn, r.IntN(order.Len()+1), []any{jsStr(id)})
	case 6:
		if n := order.Len(); n > 4 {
			order.Delete(txn, r.IntN(n), 1)
		}
	case 7:
		blocks.Delete(txn, jsStr(anyID()))
	case 8:
		child, parent := anyID(), anyID()
		if block, over := get(child), get(parent); block != nil && over != nil && child != parent {
			block.Set(txn, jsStr("parentId"), jsStr(parent))
			value, _ := over.Get(jsStr("contentIds"))
			if list, ok := value.(*yjs.Array); ok {
				list.Insert(txn, 0, []any{jsStr(child)})
			}
		}
	default:
		doc.GetMap(jsStr("page")).Set(txn, jsStr("title"), jsStr(fmt.Sprint("Title ", r.IntN(5))))
	}
}

func TestARoomExportIsTheFullExportWhileTwoPeopleType(t *testing.T) {
	for seed := range uint64(40) {
		r := rand.New(rand.NewPCG(seed, 3))
		room := seedRoom(t, 20)
		people := []*yjs.Doc{peerDoc(t, 11, room), peerDoc(t, 12, room)}
		waiting := [][][]byte{nil, nil}
		fresh := func() string { return fmt.Sprintf("b%d", r.IntN(24)) }
		var kept roomExport
		var before []byte
		for step := range 120 {
			who := r.IntN(3)
			writer := room
			if who < 2 {
				writer = people[who]
			}
			update := writer.Transact(func(txn *yjs.Transaction) {
				for range 1 + r.IntN(3) {
					typeSomething(r, writer, txn, fresh)
				}
			})
			for to := range people {
				if update == nil || to == who {
					continue
				}
				if _, err := people[to].ApplyUpdate(update); err != nil {
					t.Fatal(err)
				}
			}
			if who < 2 && update != nil {
				waiting[who] = append(waiting[who], update)
			}
			// What the two typed lands later, one person's between the other's.
			for from := range waiting {
				if n := len(waiting[from]); n > 0 && r.IntN(2) == 0 {
					at := r.IntN(n)
					if _, err := room.ApplyUpdate(waiting[from][at]); err != nil {
						t.Fatal(err)
					}
					waiting[from] = slices.Delete(waiting[from], at, at+1)
				}
			}
			held, err := kept.export(context.Background(), exportConverter(), room)
			if err != nil {
				t.Fatal(err)
			}
			want := fullExport(t, room)
			if !bytes.Equal(held.document, want) {
				t.Fatalf("seed %d step %d:\n%s, want\n%s", seed, step, held.document, want)
			}
			read, _ := json.Marshal(held.blocks)
			full, _ := json.Marshal(blocksOf(want))
			if !bytes.Equal(read, full) {
				t.Fatalf("seed %d step %d: the blocks are %s, want %s", seed, step, read, full)
			}
			// The engine's document, now and then an older one or another.
			engine := bytes.Replace(want, []byte(`"time":1700000000000`), []byte(`"time":5`), 1)
			if r.IntN(4) == 0 && before != nil {
				engine = before
			}
			before = want
			if r.IntN(4) == 0 {
				engine = bytes.Replace(engine, []byte("Text"), []byte("Tent"), 1)
			}
			key := held.key
			kept.keptAs(held, "engine", engine)
			if same := sameDocument(want, engine); (held.key == "engine") != same || held.sent.Load() != same || (!same && held.key != key) {
				t.Fatalf("seed %d step %d: kept as %s, the same is %v", seed, step, held.key, same)
			}
		}
	}
}

func TestARoomExportReadsOnlyWhatChanged(t *testing.T) {
	room := seedRoom(t, 300)
	var kept roomExport
	export := func() *heldDocument {
		t.Helper()
		held, err := kept.export(context.Background(), exportConverter(), room)
		if err != nil {
			t.Fatal(err)
		}
		kept.keptAs(held, "engine", fullExport(t, room))
		return held
	}
	export()
	reads, writes, compares := kept.cache.Reads(), kept.writes, kept.compares
	room.Transact(func(txn *yjs.Transaction) {
		value, _ := room.GetMap(jsStr("blocks")).Get(jsStr("b7"))
		data, _ := value.(*yjs.Map).Get(jsStr("data"))
		data.(*yjs.Map).Set(txn, jsStr("level"), 2.0)
	})
	if held := export(); held.key != "engine" {
		t.Fatal("the engine's document was not found the same")
	}
	if r, w, c := kept.cache.Reads()-reads, kept.writes-writes, kept.compares-compares; r != 1 || w != 1 || c != 1 {
		t.Fatalf("one changed block cost %d reads, %d writes and %d compares", r, w, c)
	}
}
