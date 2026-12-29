package room

import (
	"bytes"
	"context"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/internal/auth"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

// onACopy is the judge: it makes the edit on a copy of the whole document.
func onACopy(r *Room, check auth.ChangeCheck, ops []convert.EditOp) (bool, error) {
	_, updates, err := applyToCopy(r.lifetime, r.doc, r.converter, ops)
	if err != nil || len(updates) == 0 {
		return true, err
	}
	decoded, err := yjs.Decode(updates[0])
	if err != nil || len(updates) > 1 {
		return false, err
	}
	return r.allowsLocked(check, decoded), nil
}

func editRoom(t testing.TB, blocks []string) *Room {
	t.Helper()
	client := uint32(5)
	r := &Room{docID: "doc", doc: yjs.NewDoc(yjs.Options{ClientID: &client}), converter: replayConverter(), lifetime: context.Background()}
	if err := r.converter.Seed(r.lifetime, r.doc, parsed(t, `{"blocks":[`+strings.Join(blocks, ",")+`]}`)); err != nil {
		t.Fatal(err)
	}
	return r
}

// asked writes down all a check can read.
func asked(t *testing.T, into *strings.Builder, answer bool) auth.ChangeCheck {
	show := func(b *auth.Block) string {
		if b == nil {
			return "nothing"
		}
		raw, err := b.JSON()
		return fmt.Sprintf("%s in %q %s %v", b.Type, b.Parent, raw, err)
	}
	return func(change *auth.Change) bool {
		fmt.Fprintln(into, "page", change.Page)
		for _, b := range change.Blocks {
			fmt.Fprintln(into, b.ID, b.Fields, b.Moved, change.Children(b.ID), "\n  was", show(b.Before), "\n  is", show(b.After))
		}
		return answer
	}
}

func anyOps(t *testing.T, r *rand.Rand, next *int) []convert.EditOp {
	ids := []string{"a", "b", "c", "list", "in1", "in2", "base", "row1", "row2", "gone"}
	id := func() string {
		if *next > 0 && r.IntN(3) == 0 {
			return fmt.Sprint("n", r.IntN(*next))
		}
		return ids[r.IntN(len(ids))]
	}
	maybe := func() *string {
		if r.IntN(2) == 0 {
			return nil
		}
		picked := id()
		return &picked
	}
	words := func() string {
		return fmt.Sprintf(`{"text":[{"text":"one %d "},{"text":"two","marks":{"bold":true}}],"level":%d}`, r.IntN(9), r.IntN(3))
	}
	var ops []convert.EditOp
	for range 1 + r.IntN(4) {
		switch r.IntN(12) {
		case 0, 1:
			made := fmt.Sprint("n", *next)
			*next++
			ops = append(ops, convert.Insert{ID: made, Parent: maybe(), After: maybe(), Block: parsed(t, `{"type":"paragraph","data":`+words()+`}`)})
			if r.IntN(4) == 0 {
				ops = append(ops, convert.Update{ID: made, Data: parsed(t, words())}, convert.Remove{ID: made})
			}
		case 2:
			ops = append(ops, convert.Insert{ID: fmt.Sprint("n", *next), Parent: new("base"), Block: parsed(t, `{"type":"database-row","data":{"properties":{"title":"new"}}}`)})
			*next++
		case 3, 4:
			ops = append(ops, convert.Update{ID: id(), Data: parsed(t, words())})
		case 5:
			ops = append(ops, convert.Remove{ID: id()})
		case 6, 7:
			ops = append(ops, convert.Move{ID: id(), Parent: maybe(), After: maybe()})
		case 8:
			ops = append(ops, convert.Lift{ID: id()})
		case 9:
			ops = append(ops, convert.Retype{ID: id(), Type: "header", Data: parsed(t, words())})
		case 10:
			ops = append(ops, convert.SetMetadata{ID: id(), LastEditedAt: float64(r.IntN(99)), LastEditedBy: "ada"})
		default:
			ops = append(ops, convert.PatchMaps{Patches: []convert.MapPatch{{Map: "page", Key: "icon", Remove: r.IntN(2) == 0, Value: float64(r.IntN(9))}}})
		}
	}
	return ops
}

var editedBlocks = []string{
	`{"id":"a","type":"paragraph","data":{"text":[{"text":"plain "},{"text":"bold","marks":{"bold":true}}]}}`,
	`{"id":"b","type":"header","data":{"text":[{"text":"Title"}],"level":2}}`,
	`{"id":"c","type":"paragraph","data":{"text":[]}}`,
	`{"id":"list","type":"toggle","content":["in1","in2"],"data":{"text":[{"text":"open"}]}}`,
	`{"id":"in1","type":"paragraph","parent":"list","data":{"text":[{"text":"one"}]}}`,
	`{"id":"in2","type":"paragraph","parent":"list","data":{"text":[{"text":"two"}]}}`,
	`{"id":"base","type":"database","content":["row1","row2"],"data":{"title":"Tasks"}}`,
	`{"id":"row1","type":"database-row","parent":"base","data":{"properties":{"title":"A"}}}`,
	`{"id":"row2","type":"database-row","parent":"base","data":{"properties":{"title":"B"}}}`,
}

func encoded(t *testing.T, doc *yjs.Doc) []byte {
	t.Helper()
	whole, err := doc.EncodeStateAsUpdate(nil)
	if err != nil {
		t.Fatal(err)
	}
	return whole
}

func TestAnEditIsJudgedInPlaceAsOnACopy(t *testing.T) {
	judged, broken := 0, 0
	for seed := range uint64(60) {
		r := rand.New(rand.NewPCG(seed, 17))
		room, next, sent := editRoom(t, editedBlocks), 0, 0
		room.doc.OnUpdate(func(yjs.UpdateEvent) { sent++ })
		for step := range 30 {
			ops, answer := anyOps(t, r, &next), r.IntN(2) == 0
			var want, got strings.Builder
			allowed, wantErr := onACopy(room, asked(t, &want, answer), ops)
			before, vector, heard := encoded(t, room.doc), room.doc.EncodeStateVector(), sent
			mayDo, gotErr := room.allowsOpsLocked(asked(t, &got, answer), ops)
			if mayDo != allowed || fmt.Sprint(gotErr) != fmt.Sprint(wantErr) || got.String() != want.String() {
				t.Fatalf("seed %d step %d %+v: %v %v\n%s\non a copy: %v %v\n%s", seed, step, ops, mayDo, gotErr, got.String(), allowed, wantErr, want.String())
			}
			if sent != heard || !bytes.Equal(encoded(t, room.doc), before) || !slices.Equal(room.doc.EncodeStateVector(), vector) {
				t.Fatalf("seed %d step %d: judging changed the document", seed, step)
			}
			if wantErr != nil {
				broken++
				continue
			}
			judged++
			if err := room.converter.ApplyOps(room.lifetime, room.doc, ops); err != nil {
				t.Fatal(err)
			}
		}
	}
	if judged == 0 || broken == 0 {
		t.Fatalf("%d judged, %d impossible: one way is not covered", judged, broken)
	}
}

// halfway writes one block and then breaks.
type halfway struct{ Converter }

func (h halfway) ApplyOps(ctx context.Context, doc *yjs.Doc, ops []convert.EditOp) error {
	if err := h.Converter.ApplyOps(ctx, doc, ops); err != nil {
		return err
	}
	panic("halfway")
}

func TestAnEditThatBreaksWhileItIsJudgedLeavesNothingBehind(t *testing.T) {
	room, sent := editRoom(t, editedBlocks), 0
	room.doc.OnUpdate(func(yjs.UpdateEvent) { sent++ })
	before, vector := encoded(t, room.doc), room.doc.EncodeStateVector()
	whole := room.converter
	ops := []convert.EditOp{convert.Remove{ID: "base"}, convert.Update{ID: "a", Data: parsed(t, `{"text":[{"text":"x"}]}`)}}
	judge := func(check auth.ChangeCheck) (allowed bool) {
		defer func() { _ = recover() }()
		allowed, _ = room.allowsOpsLocked(check, ops)
		return allowed
	}
	for name, run := range map[string]func() bool{
		"the converter breaks": func() bool {
			room.converter = halfway{whole}
			defer func() { room.converter = whole }()
			return judge(func(*auth.Change) bool { return true })
		},
		"the check breaks":  func() bool { return judge(func(*auth.Change) bool { panic("no") }) },
		"the check refuses": func() bool { return judge(func(*auth.Change) bool { return false }) },
	} {
		if run() {
			t.Errorf("%s: allowed", name)
		}
		if sent != 0 || !bytes.Equal(encoded(t, room.doc), before) || !slices.Equal(room.doc.EncodeStateVector(), vector) {
			t.Fatalf("%s: the document changed", name)
		}
	}
	// The next write goes on where the document stood.
	if err := whole.ApplyOps(room.lifetime, room.doc, ops); err != nil {
		t.Fatal(err)
	}
	twin := editRoom(t, editedBlocks)
	if err := whole.ApplyOps(twin.lifetime, twin.doc, ops); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(encoded(t, room.doc), encoded(t, twin.doc)) {
		t.Error("the document went its own way")
	}
}

func manyBlocks(count int) []string {
	blocks := slices.Clone(editedBlocks)
	for i := range count {
		blocks = append(blocks, fmt.Sprintf(`{"id":"p%d","type":"paragraph","data":{"text":[{"text":"Line %d"}]}}`, i, i))
	}
	return blocks
}

var oneEdit = map[string]string{
	"a changed text": `{"ops":[{"op":"update","id":"a","data":{"text":[{"text":"x"}]}}]}`,
	"a new block":    `{"ops":[{"op":"insert","id":"new","after":"a","block":{"type":"paragraph","data":{"text":[{"text":"x"}]}}}]}`,
	"a removed row":  `{"ops":[{"op":"remove","id":"row2"}]}`,
}

// Planning reads each block's parent to place or remove one. The edit itself
// pays that too, so only what judging adds is counted.
func TestJudgingAnEditAddsNothingThatGrowsWithTheDocument(t *testing.T) {
	for name, body := range oneEdit {
		ops, err := convert.ParseEditOps([]byte(body))
		if err != nil {
			t.Fatal(err)
		}
		var counts []float64
		for _, size := range []int{100, 1000, 10000} {
			room := editRoom(t, manyBlocks(size))
			judged := testing.AllocsPerRun(20, func() {
				if allowed, err := room.allowsOpsLocked(func(*auth.Change) bool { return true }, ops); !allowed || err != nil {
					t.Fatal(allowed, err)
				}
			})
			planned := testing.AllocsPerRun(20, func() {
				if _, err := convert.CollectOpsHTML(room.doc, ops, convert.BuiltInRichTextFields()); err != nil {
					t.Fatal(err)
				}
			})
			counts = append(counts, judged-planned)
		}
		if counts[2] > counts[0]+20 {
			t.Errorf("%s: %v allocations more than planning with 100, 1,000 and 10,000 blocks", name, counts)
		}
	}
}

func BenchmarkJudgeAnEdit(b *testing.B) {
	for name, body := range oneEdit {
		for _, size := range []int{100, 1000, 10000} {
			b.Run(fmt.Sprintf("%s/%d", name, size), func(b *testing.B) {
				room := editRoom(b, manyBlocks(size))
				ops, err := convert.ParseEditOps([]byte(body))
				if err != nil {
					b.Fatal(err)
				}
				b.ReportAllocs()
				for b.Loop() {
					if allowed, err := room.allowsOpsLocked(func(*auth.Change) bool { return true }, ops); !allowed || err != nil {
						b.Fatal(allowed, err)
					}
				}
			})
		}
	}
}

func parsed(t testing.TB, json string) *jsjson.Node {
	t.Helper()
	read, err := jsjson.ParseNode([]byte(json), jsjson.Options{MaxDepth: 64})
	if err != nil {
		t.Fatal(err)
	}
	return read
}
