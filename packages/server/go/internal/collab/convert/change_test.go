package convert

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/internal/auth"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

func writeJS(value any) ([]byte, error) {
	text, err := jsjson.Stringify(value)
	return []byte(text), err
}

// limitDocs is a room's document and a writer's copy of it.
func limitDocs(t *testing.T) (live, writer *yjs.Doc) {
	t.Helper()
	live, writer = yjs.NewDoc(yjs.Options{}), yjs.NewDoc(yjs.Options{})
	blocks, err := jsjson.ParseNode([]byte(`[
		{"id":"box","type":"toggle","content":["base"],"data":{"text":""}},
		{"id":"base","type":"database","parent":"box","content":["row"],"data":{"title":"Tasks","schema":[{"id":"title"}],"views":[{"id":"v1"}]}},
		{"id":"row","type":"database-row","parent":"base","data":{"properties":{"title":"A"}}},
		{"id":"text","type":"paragraph","data":{"text":""}}]`), jsjson.Options{})
	if err != nil {
		t.Fatal(err)
	}
	if err := Seed(live, blocks.Items, Converting(BuiltInRichTextFields(), map[string][]any{"": {}}), &jsjson.Object{}); err != nil {
		t.Fatal(err)
	}
	state, _ := live.EncodeStateAsUpdate(nil)
	if _, err := writer.ApplyUpdate(state); err != nil {
		t.Fatal(err)
	}
	return live, writer
}

func describe(t *testing.T, live *yjs.Doc, update []byte) (*auth.Change, func(), error) {
	t.Helper()
	decoded, err := yjs.Decode(update)
	if err != nil {
		t.Fatal(err)
	}
	return DescribeChange(live, decoded, writeJS)
}

func told(change *auth.Change) string {
	var lines []string
	for _, b := range change.Blocks {
		side := func(b *auth.Block) string {
			if b == nil {
				return "none"
			}
			return b.Type + "<" + b.Parent
		}
		line := fmt.Sprintf("%s %s -> %s %s", b.ID, side(b.Before), side(b.After), strings.Join(b.Fields, ","))
		if b.Moved {
			line += " moved"
		}
		lines = append(lines, line)
	}
	slices.Sort(lines)
	return strings.Join(append(lines, change.Page...), "\n")
}

func TestAChangeIsToldByItsBlocks(t *testing.T) {
	block := func(doc *yjs.Doc, id string) *yjs.Map {
		v, _ := doc.GetMap(str("blocks")).Get(str(id))
		return v.(*yjs.Map)
	}
	inside := func(m *yjs.Map, key string) any { v, _ := m.Get(str(key)); return v }
	newBlock := func(id, kind string, parent *string) *yjs.Map {
		entries := []yjs.MapEntry{{Key: str("id"), Value: str(id)}, {Key: str("type"), Value: str(kind)}, {Key: str("data"), Value: yjs.NewMap()}, {Key: str("contentIds"), Value: yjs.NewArray()}}
		if parent != nil {
			entries = append(entries, yjs.MapEntry{Key: str("parentId"), Value: str(*parent)})
		}
		return yjs.NewMap(entries...)
	}
	base := "base"
	for name, c := range map[string]struct {
		write func(*yjs.Doc, *yjs.Transaction)
		want  string
	}{
		"typing": {func(d *yjs.Doc, tx *yjs.Transaction) {
			inside(inside(block(d, "text"), "data").(*yjs.Map), "text").(*yjs.XmlText).Insert(tx, 0, str("hi"), nil)
		}, "text paragraph< -> paragraph< data.text"},
		"a row's value": {func(d *yjs.Doc, tx *yjs.Transaction) {
			inside(inside(block(d, "row"), "data").(*yjs.Map), "properties").(*yjs.Map).Set(tx, str("title"), str("B"))
		}, "row database-row<base -> database-row<base data.properties"},
		"a new row": {func(d *yjs.Doc, tx *yjs.Transaction) {
			d.GetMap(str("blocks")).Set(tx, str("row2"), newBlock("row2", "database-row", &base))
			inside(block(d, "base"), "contentIds").(*yjs.Array).Insert(tx, 1, []any{str("row2")})
		}, "base database<box -> database<box contentIds\nrow2 none -> database-row<base contentIds,data,id,parentId,type moved"},
		"a changed schema": {func(d *yjs.Doc, tx *yjs.Transaction) {
			inside(block(d, "base"), "data").(*yjs.Map).Delete(tx, str("schema"))
		}, "base database<box -> database<box data.schema"},
		"a removed holder": {func(d *yjs.Doc, tx *yjs.Transaction) {
			d.GetMap(str("blocks")).Delete(tx, str("box"))
		}, "base database<box -> database<box  moved\nbox toggle< -> none contentIds,data,data.text,id,tunes,type"},
		"a slot taken out": {func(d *yjs.Doc, tx *yjs.Transaction) {
			inside(block(d, "box"), "contentIds").(*yjs.Array).Delete(tx, 0, 1)
		}, "base database<box -> database<box  moved\nbox toggle< -> toggle< contentIds"},
		"a second slot": {func(d *yjs.Doc, tx *yjs.Transaction) {
			d.GetArray(str("root")).Insert(tx, 0, []any{str("base")})
		}, "base database<box -> database<box  moved"},
		"a new parent": {func(d *yjs.Doc, tx *yjs.Transaction) {
			block(d, "base").Set(tx, str("parentId"), str("text"))
		}, "base database<box -> database<text parentId moved"},
		"another type": {func(d *yjs.Doc, tx *yjs.Transaction) {
			block(d, "base").Set(tx, str("type"), str("paragraph"))
		}, "base database<box -> paragraph<box type"},
		"page fields": {func(d *yjs.Doc, tx *yjs.Transaction) {
			d.GetMap(str("page")).Set(tx, str("title"), str("T"))
			d.GetMap(str("values")).Set(tx, str("tag"), str("T"))
		}, "title\nvalues.tag"},
	} {
		t.Run(name, func(t *testing.T) {
			live, writer := limitDocs(t)
			change, done, err := describe(t, live, writer.Transact(func(tx *yjs.Transaction) { c.write(writer, tx) }))
			if err != nil {
				t.Fatal(err)
			}
			defer done()
			if got := told(change); got != c.want {
				t.Fatalf("told\n%s\nwant\n%s", got, c.want)
			}
		})
	}

	for name, write := range map[string]func(*yjs.Doc, *yjs.Transaction){
		// The export writes the block's own id, so this would be a second "base".
		"a block under another block's id": func(d *yjs.Doc, tx *yjs.Transaction) {
			d.GetMap(str("blocks")).Set(tx, str("other"), newBlock("base", "database", nil))
		},
		"a block that is not one":  func(d *yjs.Doc, tx *yjs.Transaction) { d.GetMap(str("blocks")).Set(tx, str("other"), str("x")) },
		"a block without its data": func(d *yjs.Doc, tx *yjs.Transaction) { block(d, "base").Delete(tx, str("data")) },
		"a root nobody reads":      func(d *yjs.Doc, tx *yjs.Transaction) { d.GetMap(str("odd")).Set(tx, str("a"), true) },
		// A loop is broken at its smallest id, which moves blocks the update never names.
		"a loop of parents": func(d *yjs.Doc, tx *yjs.Transaction) { block(d, "box").Set(tx, str("parentId"), str("row")) },
	} {
		t.Run(name, func(t *testing.T) {
			live, writer := limitDocs(t)
			if change, _, err := describe(t, live, writer.Transact(func(tx *yjs.Transaction) { write(writer, tx) })); err == nil {
				t.Fatalf("it was told as\n%s", told(change))
			}
		})
	}
}

func TestAChangeReadsBothSidesUntilItIsDone(t *testing.T) {
	live, writer := limitDocs(t)
	base, _ := writer.GetMap(str("blocks")).Get(str("base"))
	data, _ := base.(*yjs.Map).Get(str("data"))
	update := writer.Transact(func(tx *yjs.Transaction) { data.(*yjs.Map).Set(tx, str("locked"), true) })
	change, done, err := describe(t, live, update)
	if err != nil {
		t.Fatal(err)
	}
	read := func(b *auth.Block) string {
		raw, err := b.JSON()
		if err != nil {
			t.Fatal(err)
		}
		var block struct{ Data map[string]any }
		if err := json.Unmarshal(raw, &block); err != nil {
			t.Fatal(err)
		}
		return fmt.Sprint(block.Data["title"], block.Data["locked"])
	}
	block := change.Blocks[0]
	if before, after := read(block.Before), read(block.After); before != "Tasks<nil>" && before != "Tasks <nil>" || after != "Tasks true" && after != "Taskstrue" {
		t.Fatal(before, after)
	}
	done()
	for _, side := range []*auth.Block{block.Before, block.After} {
		if _, err := side.JSON(); err == nil {
			t.Fatal("a check that kept its block still reads the live document")
		}
	}
}

func TestAChangeWithMissingPartsIsNotTold(t *testing.T) {
	live, writer := limitDocs(t)
	blocks := writer.GetMap(str("blocks"))
	writer.Transact(func(tx *yjs.Transaction) { blocks.Set(tx, str("later"), yjs.NewMap()) })
	later, _ := blocks.Get(str("later"))
	second := writer.Transact(func(tx *yjs.Transaction) { later.(*yjs.Map).Set(tx, str("id"), str("later")) })
	if _, _, err := describe(t, live, second); !errors.Is(err, yjs.ErrIncomplete) {
		t.Fatal(err)
	}
}

func TestAnUpdateThatChangesNothingTellsNothing(t *testing.T) {
	live, _ := limitDocs(t)
	state, _ := live.EncodeStateAsUpdate(nil)
	change, done, err := describe(t, live, state)
	if err != nil || len(change.Blocks)+len(change.Page) != 0 {
		t.Fatal(change, err)
	}
	done()
}

// A check can walk from a touched block to ones the update does not touch.
func TestAChangeFindsTheBlocksItDoesNotTouch(t *testing.T) {
	live, writer := limitDocs(t)
	box, _ := writer.GetMap(str("blocks")).Get(str("box"))
	// In no list, but it names its parent.
	live.Transact(func(tx *yjs.Transaction) {
		live.GetMap(str("blocks")).Set(tx, str("lost"), yjs.NewMap(yjs.MapEntry{Key: str("parentId"), Value: str("base")}))
	})
	change, done, err := describe(t, live, writer.Transact(func(tx *yjs.Transaction) { box.(*yjs.Map).Set(tx, str("type"), str("paragraph")) }))
	if err != nil {
		t.Fatal(err)
	}
	if base := change.Find("base"); base == nil || base.Type != "database" || base.Parent != "box" {
		t.Fatal(base)
	}
	if box := change.Find("box"); box.Type != "toggle" {
		t.Fatalf("found %s, not the block as it is before", box.Type)
	}
	if children := change.Children("base"); !slices.Equal(children, []string{"row", "lost"}) {
		t.Fatal(children)
	}
	if change.Find("nobody") != nil {
		t.Fatal("found a block that is not there")
	}
	done()
	if change.Find("base") != nil || change.Children("base") != nil {
		t.Fatal("a check that kept its change still reads the live document")
	}
}

// Each trial applies the whole update, so one for every new row would make a
// large paste take the square of its size.
func TestReadingManyNewBlocksTriesTheUpdateOnce(t *testing.T) {
	live, writer := limitDocs(t)
	base, _ := writer.GetMap(str("blocks")).Get(str("base"))
	const rows = 50
	update := writer.Transact(func(tx *yjs.Transaction) {
		for i := range rows {
			id := str(fmt.Sprintf("new%d", i))
			writer.GetMap(str("blocks")).Set(tx, id, yjs.NewMap(yjs.MapEntry{Key: str("id"), Value: id},
				yjs.MapEntry{Key: str("type"), Value: str("database-row")}, yjs.MapEntry{Key: str("data"), Value: yjs.NewMap()}))
		}
		list, _ := base.(*yjs.Map).Get(str("contentIds"))
		list.(*yjs.Array).Insert(tx, 0, []any{str("new0")})
	})
	decoded, err := yjs.Decode(update)
	if err != nil {
		t.Fatal(err)
	}
	written := 0
	change, done, err := DescribeChange(live, decoded, func(value any) ([]byte, error) { written++; return writeJS(value) })
	if err != nil {
		t.Fatal(err)
	}
	defer done()
	seen := map[string]bool{}
	for _, b := range change.Blocks {
		if b.After.Type != "database-row" {
			continue
		}
		raw, err := b.After.JSON()
		if err != nil {
			t.Fatal(err)
		}
		seen[string(raw)] = true
		if written != rows {
			t.Fatalf("%d blocks were written after the first question, want the %d rows and not the database", written, rows)
		}
	}
	if len(seen) != rows {
		t.Fatalf("%d different rows", len(seen))
	}
}
