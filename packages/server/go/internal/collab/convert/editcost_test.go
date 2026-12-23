package convert

import (
	"context"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

// allocated is what one edit allocates, its own data left out by comparison.
func allocated(t *testing.T, doc *yjs.Doc, ops []EditOp) float64 {
	c := &DocConverter{Now: time.Now, Fields: BuiltInRichTextFields()}
	return testing.AllocsPerRun(5, func() {
		if err := c.ApplyOps(context.Background(), doc, ops); err != nil {
			t.Fatal(err)
		}
	})
}

func TestAnEditInsideABlockCostsTheSameOnAnyPage(t *testing.T) {
	small, large := pageOf(t, 5), pageOf(t, 500)
	for _, ops := range [][]EditOp{
		editOps(t, `{"op":"update","id":"b3","data":{"text":[{"text":"changed"}]}}`),
		{SetPageField{Key: "title", Value: node(t, []byte(`"New"`))}},
		{SetMetadata{ID: "b3", LastEditedAt: 1, LastEditedBy: "u"}},
	} {
		if few, many := allocated(t, small, ops), allocated(t, large, ops); many > few+20 {
			t.Errorf("%T: %v allocations on 5 blocks, %v on 500", ops[0], few, many)
		}
	}
}

func TestAnEditWithoutHTMLIsPlannedOnce(t *testing.T) {
	doc := pageOf(t, 500)
	ops := []EditOp{Move{ID: "b3", After: new("b7")}}
	planned := testing.AllocsPerRun(5, func() {
		if _, err := newPlanner(doc, Collecting(BuiltInRichTextFields())).plan(ops); err != nil {
			t.Fatal(err)
		}
	})
	if whole := allocated(t, doc, ops); whole > 1.5*planned {
		t.Errorf("%v allocations for the edit, %v for one plan", whole, planned)
	}
}

func TestAnEditInsideABlockRefusesAsOneThatReadsTheWholePage(t *testing.T) {
	doc := pageOf(t, 3)
	doc.Transact(func(txn *yjs.Transaction) { doc.GetMap(str(blocksRoot)).Set(txn, str("odd"), str("text")) })
	c := &DocConverter{Now: time.Now, Fields: BuiltInRichTextFields()}
	for _, id := range []string{"gone", "odd", "b\x00"} {
		for _, op := range []EditOp{
			Update{ID: id, Data: node(t, []byte(`{}`))},
			Retype{ID: id, Type: "header", Data: node(t, []byte(`{}`))},
			SetTunes{ID: id, Tunes: node(t, []byte(`{}`))},
			SetMetadata{ID: id, LastEditedAt: 1, LastEditedBy: "u"},
		} {
			alone := c.ApplyOps(context.Background(), doc, []EditOp{op})
			whole := c.ApplyOps(context.Background(), doc, []EditOp{op, Remove{ID: "b1"}})
			if alone == nil || whole == nil || alone.Error() != whole.Error() {
				t.Errorf("%T of %q: %v alone, %v beside a removal", op, id, alone, whole)
			}
		}
	}
}
