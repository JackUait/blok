package room

import (
	"bytes"
	"context"
	"fmt"
	"iter"
	"math/rand/v2"
	"slices"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/operation"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

// plainReader answers one segment for each HTML text.
type plainReader struct{}

func (plainReader) Read(_ context.Context, fields []convert.RichTextHTML, _ *time.Duration) ([][]any, error) {
	read := make([][]any, len(fields))
	for i, field := range fields {
		segment := &jsjson.Object{}
		segment.Set(jsjson.FromString("text"), jsjson.FromString("read "+field.HTML.String()))
		read[i] = []any{segment}
	}
	return read, nil
}

func replayConverter() *convert.DocConverter {
	return &convert.DocConverter{Now: func() time.Time { return histNow }, HTML: plainReader{}}
}

func newReplays() *replays { return &replays{limit: 64 << 20} }

// pastEdits is a journal in memory.
type pastEdits struct {
	doc      *yjs.Doc
	baseline [][]byte
	records  []operation.Record
}

func newPastEdits(t *testing.T, blocks int) *pastEdits {
	t.Helper()
	client := uint32(7)
	h := &pastEdits{doc: yjs.NewDoc(yjs.Options{ClientID: &client})}
	h.doc.Transact(func(txn *yjs.Transaction) {
		for i := range blocks {
			h.add(txn, fmt.Sprint("b", i), i)
		}
	})
	whole, err := h.doc.EncodeStateAsUpdate(nil)
	if err != nil {
		t.Fatal(err)
	}
	h.baseline = [][]byte{whole}
	h.doc.OnUpdate(func(event yjs.UpdateEvent) {
		h.records = append(h.records, operation.Record{Sequence: uint64(len(h.records) + 1), CommittedAt: histNow, Update: event.Update})
	})
	return h
}

func (h *pastEdits) add(txn *yjs.Transaction, id string, at int) {
	s := jsjson.FromString
	h.doc.GetMap(s("blocks")).Set(txn, s(id), yjs.NewMap(
		yjs.MapEntry{Key: s("id"), Value: s(id)},
		yjs.MapEntry{Key: s("type"), Value: s("paragraph")},
		yjs.MapEntry{Key: s("data"), Value: yjs.NewMap(yjs.MapEntry{Key: s("text"), Value: s("<b>" + id + "</b>")})},
		yjs.MapEntry{Key: s("contentIds"), Value: yjs.NewArray()},
	))
	h.doc.GetArray(s("root")).Insert(txn, at, []any{s(id)})
}

// write sets a field of a block's data, HTML when the field is text.
func (h *pastEdits) write(id, field, value string) {
	s := jsjson.FromString
	h.doc.Transact(func(txn *yjs.Transaction) {
		found, _ := h.doc.GetMap(s("blocks")).Get(s(id))
		if block, ok := found.(*yjs.Map); ok {
			data, _ := block.Get(s("data"))
			data.(*yjs.Map).Set(txn, s(field), s(value))
		}
	})
}

func (h *pastEdits) anyEdit(r *rand.Rand) {
	s := jsjson.FromString
	id, order := fmt.Sprint("b", r.IntN(8)), h.doc.GetArray(s("root"))
	switch r.IntN(8) {
	case 0:
		h.doc.Transact(func(txn *yjs.Transaction) { h.add(txn, id, r.IntN(order.Len()+1)) })
	case 1:
		h.doc.Transact(func(txn *yjs.Transaction) { h.doc.GetMap(s("blocks")).Delete(txn, s(id)) })
	case 2:
		if n := order.Len(); n > 1 {
			h.doc.Transact(func(txn *yjs.Transaction) {
				moved := order.Values()[n-1]
				order.Delete(txn, n-1, 1)
				order.Insert(txn, r.IntN(n), []any{moved})
			})
		}
	case 3:
		h.doc.Transact(func(txn *yjs.Transaction) {
			h.doc.GetMap(s("page")).Set(txn, s("title"), s(fmt.Sprint("title ", r.IntN(3))))
		})
	case 4, 5:
		h.write(id, "text", fmt.Sprint("<i>", r.IntN(3), "</i>"))
	default:
		h.write(id, []string{"level", "align"}[r.IntN(2)], fmt.Sprint(r.IntN(3)))
	}
}

func (h *pastEdits) read(through uint64) iter.Seq2[operation.Record, error] {
	return func(yield func(operation.Record, error) bool) {
		for _, record := range h.records {
			if record.Sequence > through || !yield(record, nil) {
				return
			}
		}
	}
}

func told(t *testing.T, changes []RecordChanges) string {
	t.Helper()
	var out bytes.Buffer
	for _, record := range changes {
		fmt.Fprintln(&out, record.Sequence, record.Page)
		for _, block := range record.Blocks {
			fmt.Fprintln(&out, " ", block.ID.String(), block.Kind, objectText(t, block.Before), objectText(t, block.After))
		}
	}
	return out.String()
}

// same asks for (since, through] with and without the kept replays.
func (h *pastEdits) same(t *testing.T, keep *replays, doc, lineage string, since, through uint64) {
	t.Helper()
	ctx := context.Background()
	// As the manager names it: a record that is there, or the baseline.
	var before uint64
	for _, record := range h.records {
		if record.Sequence <= since {
			before = record.Sequence
		}
	}
	since = before
	want, wantErr := ReplayChanges(ctx, h.baseline, h.read(through), since, replayConverter(), 1<<20)
	got, done, gotErr := keep.changes(ctx, doc, lineage, h.baseline, h.read(through), since, replayConverter(), 1<<20)
	if fmt.Sprint(wantErr) != fmt.Sprint(gotErr) {
		t.Fatalf("(%d, %d]: %v, a full replay says %v", since, through, gotErr, wantErr)
	}
	if a, b := told(t, got), told(t, want); a != b {
		t.Fatalf("(%d, %d]:\n%s\na full replay says\n%s", since, through, a, b)
	}
	if done != nil {
		done()
	}
}

func TestAContinuedReplaySaysWhatAFullOneSays(t *testing.T) {
	for seed := range uint64(80) {
		r := rand.New(rand.NewPCG(seed, 5))
		h, keep := newPastEdits(t, 5), newReplays()
		var at uint64
		for range 25 {
			for range 1 + r.IntN(4) {
				h.anyEdit(r)
			}
			through := uint64(len(h.records))
			if through == at {
				continue
			}
			since := at
			// Now and then a caller goes back, or leaves some out.
			switch r.IntN(6) {
			case 0:
				since = r.Uint64N(through)
			case 1:
				since = through - 1
			}
			h.same(t, keep, "doc", "one", since, through)
			at = through
		}
	}
}

func TestAContinuedReplayAppliesOnlyWhatIsNew(t *testing.T) {
	h, keep := newPastEdits(t, 300), newReplays()
	h.write("b1", "level", "0")
	h.same(t, keep, "doc", "one", 0, 1)
	applied, read := keep.applied, keep.read
	for i := range 40 {
		h.write("b2", "level", fmt.Sprint(i))
		h.write("b3", "text", fmt.Sprint("<b>", i, "</b>"))
		h.same(t, keep, "doc", "one", uint64(2*i+1), uint64(2*i+3))
	}
	if n := keep.applied - applied; n != 80 {
		t.Errorf("80 new edits applied %d updates", n)
	}
	if n := keep.read - read; n != 80 {
		t.Errorf("80 edits of one block each read %d blocks", n)
	}
}

func TestAReplayStartsAgainWhenItsPastIsAnother(t *testing.T) {
	begin := func(t *testing.T) (*pastEdits, *replays) {
		h, keep := newPastEdits(t, 5), newReplays()
		for i := range 4 {
			h.write("b1", "level", fmt.Sprint(i))
		}
		h.same(t, keep, "doc", "one", 3, 4)
		return h, keep
	}
	for name, change := range map[string]func(t *testing.T, h *pastEdits) (lineage string){
		"another server wrote another edit there": func(t *testing.T, h *pastEdits) string {
			other := newPastEdits(t, 5)
			for i := range 6 {
				other.write("b2", "text", fmt.Sprint("<b>other ", i, "</b>"))
			}
			*h = *other
			return "one"
		},
		"the journal was compacted": func(t *testing.T, h *pastEdits) string {
			whole, err := h.doc.EncodeStateAsUpdate(nil)
			if err != nil {
				t.Fatal(err)
			}
			h.write("b3", "level", "9")
			last := h.records[len(h.records)-1]
			h.baseline, h.records = [][]byte{whole}, []operation.Record{last}
			return "one"
		},
		"the document was replaced": func(t *testing.T, h *pastEdits) string {
			other := newPastEdits(t, 3)
			for i := range 6 {
				other.write("b0", "level", fmt.Sprint(i))
			}
			*h = *other
			return "two"
		},
		"the history is shorter now": func(t *testing.T, h *pastEdits) string {
			h.records = h.records[:2]
			return "one"
		},
	} {
		t.Run(name, func(t *testing.T) {
			h, keep := begin(t)
			lineage := change(t, h)
			applied, last := keep.applied, h.records[len(h.records)-1].Sequence
			h.same(t, keep, "doc", lineage, last-1, last)
			if n, all := keep.applied-applied, len(h.baseline)+len(h.records); n != all {
				t.Errorf("%d updates applied, the whole history has %d", n, all)
			}
		})
	}
}

func TestTwoServersOnOneJournalSayTheSame(t *testing.T) {
	h, first, second := newPastEdits(t, 5), newReplays(), newReplays()
	for i := range 10 {
		h.write("b1", "level", fmt.Sprint(i))
		h.write("b2", "text", fmt.Sprint("<b>", i, "</b>"))
		through := uint64(len(h.records))
		h.same(t, []*replays{first, second}[i%2], "doc", "one", through-1, through)
	}
	if n := first.applied + second.applied; n != 2*len(h.baseline)+18+20 {
		t.Errorf("%d updates applied", n)
	}
}

func TestOnlyAFewReplaysAreKept(t *testing.T) {
	keep := newReplays()
	for i := range 3 * maxReplays {
		h := newPastEdits(t, 5)
		h.write("b1", "level", "1")
		h.same(t, keep, fmt.Sprint("doc", i), "one", 0, 1)
	}
	if n := len(keep.kept); n != maxReplays {
		t.Errorf("%d kept", n)
	}
	if name := keep.kept[len(keep.kept)-1].docID; name != fmt.Sprint("doc", 3*maxReplays-1) {
		t.Error("the newest is", name)
	}
}

func TestKeptReplaysStayBelowTheirLimit(t *testing.T) {
	const limit = 64 << 20
	const most = limit / memoryPerByte
	keep := newReplays()
	ask := func(name string, size int) {
		h := newPastEdits(t, 1)
		h.write("b0", "level", string(bytes.Repeat([]byte("x"), size)))
		h.same(t, keep, name, "one", 0, 1)
	}
	expect := func(want ...string) {
		t.Helper()
		var names []string
		var memory int64
		for _, r := range keep.kept {
			names = append(names, r.docID)
			memory += r.memory()
		}
		if !slices.Equal(names, want) || memory > limit {
			t.Errorf("%v kept with %d bytes, want %v", names, memory, want)
		}
	}
	ask("small", 10_000)
	ask("too large", most)
	expect("small")
	ask("half", most/2-1000)
	ask("other half", most/2-1000)
	expect("half", "other half")
	ask("most of it", most*3/4)
	expect("most of it")
}

func TestAReplayWithoutUseIsDropped(t *testing.T) {
	timers := &manualTimers{}
	h, keep := newPastEdits(t, 5), &replays{limit: 64 << 20, timers: timers}
	use := func() {
		h.write("b1", "level", fmt.Sprint(len(h.records)))
		through := uint64(len(h.records))
		h.same(t, keep, "doc", "one", through-1, through)
	}
	use()
	timers.Advance(keepReplayFor - time.Second)
	use()
	timers.Advance(keepReplayFor - time.Second)
	if len(keep.kept) != 1 {
		t.Fatal("dropped while in use")
	}
	timers.Advance(time.Second)
	if len(keep.kept) != 0 {
		t.Error("still kept")
	}
}

func TestAForgottenDocumentIsNotKept(t *testing.T) {
	h, keep := newPastEdits(t, 5), newReplays()
	h.write("b1", "level", "1")
	h.same(t, keep, "doc", "one", 0, 1)
	keep.forget("doc")
	if len(keep.kept) != 0 {
		t.Fatal("it is still there")
	}
	// Purged while its changes are read.
	_, done, err := keep.changes(context.Background(), "doc", "one", h.baseline, h.read(1), 0, replayConverter(), 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	keep.forget("doc")
	done()
	if len(keep.kept) != 0 {
		t.Error("it came back")
	}
}

func TestSignalsReplayOnlyTheirOwnWindow(t *testing.T) {
	observer := &signalObserver{}
	b := newSignalBench(t, observer, 0)
	const windows = 12
	for i := range windows {
		histEdit(t, b.manager, histUpdate(t, "a", fmt.Sprint("text ", i)))
		b.advance(time.Minute)
	}
	signals := observer.gotSignals()
	if len(signals) != windows {
		t.Fatal(len(signals), "signals")
	}
	for i, signal := range signals {
		if ids := func() (ids []string) {
			for _, block := range signal.Blocks {
				ids = append(ids, block.ID+" "+block.Kind)
			}
			return
		}(); signal.ToSequence != uint64(i+1) || !slices.Equal(ids, []string{"a changed"}) {
			t.Errorf("signal %d: %+v", i, signal)
		}
	}
	keep := b.manager.signals.replays
	if keep.applied > windows+2 {
		t.Errorf("%d updates applied for %d edits", keep.applied, windows)
	}
	b.advance(keepReplayFor)
	if len(keep.kept) != 0 {
		t.Error("kept without use")
	}
	histEdit(t, b.manager, histUpdate(t, "a", "last text"))
	b.advance(time.Minute)
	if len(keep.kept) != 1 {
		t.Error("not kept again")
	}
	histPurge(t, b.manager)
	if len(keep.kept) != 0 {
		t.Error("a purged document is kept")
	}
}

func TestTheHostSaysHowMuchMemoryReplaysMayTake(t *testing.T) {
	kept := func(limit int64) int {
		observer := &signalObserver{}
		b := newSignalBench(t, observer, 0, func(o *Options) { o.ReplayMemoryBytes = limit })
		for i := range 3 {
			histEdit(t, b.manager, histUpdate(t, "a", fmt.Sprint("text ", i)))
			b.advance(time.Minute)
		}
		if n := len(observer.gotSignals()); n != 3 {
			t.Errorf("limit %d: %d signals", limit, n)
		}
		keep := b.manager.signals.replays
		if keep == nil {
			histPurge(t, b.manager)
			return 0
		}
		return len(keep.kept)
	}
	for limit, want := range map[int64]int{DefaultOptions().ReplayMemoryBytes: 1, 100: 0, 0: 0} {
		if n := kept(limit); n != want {
			t.Errorf("limit %d: %d kept, want %d", limit, n, want)
		}
	}
	if n := DefaultOptions().ReplayMemoryBytes; n != 64<<20 {
		t.Error("the default is", n)
	}
}
