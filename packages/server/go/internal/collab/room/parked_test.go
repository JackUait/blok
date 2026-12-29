package room

import (
	"bytes"
	"context"
	"fmt"
	"maps"
	"math/rand/v2"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/wire"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

// receiveV1 sends one raw update from a protocol 1 member.
func receiveV1(t *testing.T, manager *Manager, update []byte) {
	t.Helper()
	membership := join(t, manager, testDoc, &fakeMember{source: collab.SourceClientV1, write: true})
	if err := membership.Receive(context.Background(), syncFrame(t, wire.SyncUpdate{Update: update})); err != nil {
		t.Fatal(err)
	}
	membership.Leave()
}

// verdict is the refusal code operationID got, "" when it was acknowledged.
func verdict(t *testing.T, member *fakeMember, operationID string) string {
	t.Helper()
	for _, message := range member.messages(t) {
		switch m := message.(type) {
		case wire.Rejection:
			if m.OperationID == operationID {
				return m.Code
			}
		case wire.Acknowledgement:
			if m.OperationID == operationID {
				return ""
			}
		}
	}
	t.Fatalf("operation %s got no answer", operationID)
	return ""
}

// The client drops its copy on an acknowledgement, so an update the room can
// only park must be refused, and none of it kept.
func TestAnOperationWithoutItsBaseIsRefused(t *testing.T) {
	for name, build := range map[string]func(*yjs.Doc) []byte{
		"words":      func(author *yjs.Doc) []byte { return updateAppending(author, "b") },
		"a deletion": func(author *yjs.Doc) []byte { return updateDeleting(author, 5, 1) },
	} {
		t.Run(name, func(t *testing.T) {
			r, manager, writer, membership, author := checkpointRoom(t, DefaultOptions())
			other := &fakeMember{source: collab.SourceClientV1}
			join(t, manager, testDoc, other)
			first := updateAppending(author, "a")
			second := build(author)
			before, heard := probeStep2(t, manager, testDoc, []byte{0}), len(other.messages(t))

			sendOperation(t, membership, writer, opOne, second)

			if code := verdict(t, writer, opOne); code != "invalid-update" {
				t.Errorf("the answer was %q", code)
			}
			if got := len(r.operations.Committed(testDoc)); got != 0 {
				t.Errorf("%d committed, want none", got)
			}
			// The probe that read the state made the room ask for awareness.
			for _, message := range other.messages(t)[heard:] {
				if _, relayed := message.(wire.SyncUpdate); relayed {
					t.Error("the refused update reached a peer")
				}
			}
			if after := probeStep2(t, manager, testDoc, []byte{0}); !bytes.Equal(after, before) {
				t.Error("the room kept a part of it")
			}

			sendOperation(t, membership, writer, opTwo, first)
			if !checkpoint(t, manager) {
				t.Fatal("no checkpoint after the base arrived")
			}
			replica := newClient()
			if _, err := replica.ApplyUpdate(r.operations.Checkpoint(testDoc).State); err != nil || docText(replica) != "helloa" {
				t.Errorf("the checkpoint reads %q, %v", docText(replica), err)
			}
			sendOperation(t, membership, writer, opThree, second)
			if code := verdict(t, writer, opThree); code != "" {
				t.Errorf("after its base it was refused: %s", code)
			}
			if got, want := exportedText(t, manager, testDoc), docText(author); got != want {
				t.Errorf("the room reads %q, want %q", got, want)
			}
		})
	}
}

// A room sends what it holds parked to everyone who joins, and their closing
// sync sends it back, alone or with new words.
func TestWhatTheRoomAlreadyHoldsParkedDoesNotRefuseAnOperation(t *testing.T) {
	r, manager, writer, membership, author := checkpointRoom(t, DefaultOptions())
	updateAppending(author, "a")
	receiveV1(t, manager, updateAppending(author, "b"))
	// Deletes the "a" the room does not have.
	receiveV1(t, manager, updateDeleting(author, 5, 1))
	joiner := syncedClient(t, manager, testDoc, "hello")
	if !joiner.HasPending() {
		t.Fatal("the joiner got nothing parked")
	}
	vector := joiner.EncodeStateVector()
	back := func() []byte {
		update, err := joiner.EncodeStateAsUpdate(vector)
		if err != nil {
			t.Fatal(err)
		}
		return update
	}

	sendOperation(t, membership, writer, opOne, back())
	if code := verdict(t, writer, opOne); code != "" {
		t.Errorf("the parked part alone was refused: %s", code)
	}
	if got := len(r.operations.Committed(testDoc)); got != 2 {
		t.Errorf("%d committed, want 2: it changed nothing", got)
	}

	updateAppending(joiner, "!")
	sendOperation(t, membership, writer, opTwo, back())
	if code := verdict(t, writer, opTwo); code != "" {
		t.Errorf("new words beside the parked part were refused: %s", code)
	}
	if got := exportedText(t, manager, testDoc); got != "hello!" {
		t.Errorf("the room reads %q", got)
	}

	// The same again with one more part that waits for something new.
	stranger := syncedClient(t, manager, testDoc, "hello!")
	updateAppending(stranger, "c")
	if _, err := joiner.ApplyUpdate(updateAppending(stranger, "d")); err != nil {
		t.Fatal(err)
	}
	held := probeStep2(t, manager, testDoc, []byte{0})
	sendOperation(t, membership, writer, opThree, back())
	if code := verdict(t, writer, opThree); code != "invalid-update" {
		t.Errorf("a newly parked part got %q", code)
	}
	if after := probeStep2(t, manager, testDoc, []byte{0}); !bytes.Equal(after, held) {
		t.Error("the room kept a part of it")
	}
}

// Merging parked parts keeps the wider of two that start together, so one
// that covers several parked ones would replace their words.
func TestWordsThatWaitCannotBeSwapped(t *testing.T) {
	_, manager, writer, membership, author := checkpointRoom(t, DefaultOptions())
	forger := syncedClient(t, manager, testDoc, "hello")
	forger.AdoptClientID(author.ClientID())
	first := updateAppending(author, "a")
	receiveV1(t, manager, updateAppending(author, "b"))
	receiveV1(t, manager, updateAppending(author, "c"))

	updateAppending(forger, "a")
	sendOperation(t, membership, writer, opOne, updateAppending(forger, "XY"))

	if code := verdict(t, writer, opOne); code != "invalid-update" {
		t.Errorf("the answer was %q", code)
	}
	receiveV1(t, manager, first)
	if got := exportedText(t, manager, testDoc); got != "helloabc" {
		t.Errorf("the room reads %q", got)
	}
}

type tick struct {
	client, clock uint64
	deleted       bool
}

// parkedIn lists every clock doc holds parked.
func parkedIn(t *testing.T, doc *yjs.Doc) map[tick]bool {
	t.Helper()
	vector := doc.EncodeStateVector()
	state, err := yjs.DecodeStateVector(vector)
	if err != nil {
		t.Fatal(err)
	}
	update, err := doc.EncodeStateAsUpdate(vector)
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := yjs.Decode(update)
	if err != nil {
		t.Fatal(err)
	}
	parked := map[tick]bool{}
	for _, group := range decoded.Groups {
		for _, part := range group.Structs {
			for at := range uint64(part.Length) {
				if part.Kind != yjs.KindSkip {
					parked[tick{group.Client, part.ID.Clock + at, false}] = true
				}
			}
		}
	}
	for _, client := range decoded.DeleteSet.Clients() {
		for _, span := range decoded.DeleteSet.Ranges(client) {
			for at := span.Clock; at < span.Clock+span.Length; at++ {
				if at >= state.Get(client) {
					parked[tick{client, at, true}] = true
				}
			}
		}
	}
	return parked
}

// Edits of several people arrive in any order, some twice. A copy that
// applies each one tells what it would park.
func TestAnOperationIsRefusedExactlyWhenItParksSomethingNew(t *testing.T) {
	refused, accepted := 0, 0
	for seed := range uint64(30) {
		random := rand.New(rand.NewPCG(seed, 1))
		_, manager, writer, membership, first := checkpointRoom(t, DefaultOptions())
		authors := []*yjs.Doc{first, syncedClient(t, manager, testDoc, "hello"), syncedClient(t, manager, testDoc, "hello")}
		shadow := syncedClient(t, manager, testDoc, "hello")
		var made [][]byte
		for range 40 {
			author := authors[random.IntN(len(authors))]
			size := len(docText(author))
			switch at := random.IntN(5); {
			case at == 0 && size > 0:
				made = append(made, updateDeleting(author, random.IntN(size), 1))
			case at == 1 && len(made) > 0:
				if _, err := author.ApplyUpdate(made[random.IntN(len(made))]); err != nil {
					t.Fatal(err)
				}
			default:
				text, where := author.GetText(contentRoot), random.IntN(size+1)
				made = append(made, author.Transact(func(tx *yjs.Transaction) { text.Insert(tx, where, jsjson.FromString("xy"), nil) }))
			}
		}
		if seed%2 == 1 {
			waiting := made[len(made)-1]
			receiveV1(t, manager, waiting)
			if _, err := shadow.ApplyUpdate(waiting); err != nil {
				t.Fatal(err)
			}
		}
		for step := range 120 {
			// Early ones first more often, so that some have their base.
			update := made[random.IntN(1+min(len(made)-1, step/2))]
			before := parkedIn(t, shadow)
			after := newClient()
			for _, part := range [][]byte{fullState(t, shadow), update} {
				if _, err := after.ApplyUpdate(part); err != nil {
					t.Fatal(err)
				}
			}
			now := parkedIn(t, after)
			maps.DeleteFunc(now, func(at tick, _ bool) bool { return before[at] })
			want := ""
			if len(now) > 0 {
				want = "invalid-update"
			}
			id := fmt.Sprintf("%016x%016x", seed+1, step)
			sendOperation(t, membership, writer, id, update)
			if code := verdict(t, writer, id); code != want {
				t.Fatalf("seed %d step %d: the answer was %q, and it parks %v", seed, step, code, now)
			}
			if want != "" {
				refused++
				continue
			}
			accepted++
			if _, err := shadow.ApplyUpdate(update); err != nil {
				t.Fatal(err)
			}
		}
		if got, want := exportedText(t, manager, testDoc), docText(shadow); got != want {
			t.Fatalf("seed %d: the room reads %q, want %q", seed, got, want)
		}
	}
	if refused == 0 || accepted == 0 {
		t.Fatalf("%d refused and %d accepted, so one side is not covered", refused, accepted)
	}
}

// keypresses is a room of count blocks, and one edit after another of the
// same text in it.
func keypresses(t testing.TB, count, edits int) (*Room, [][]byte) {
	t.Helper()
	room := editRoom(t, manyBlocks(count))
	writer := yjs.NewDoc(yjs.Options{})
	state, err := room.doc.EncodeStateAsUpdate(nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := writer.ApplyUpdate(state); err != nil {
		t.Fatal(err)
	}
	var updates [][]byte
	stop := writer.OnUpdate(func(e yjs.UpdateEvent) { updates = append(updates, e.Update) })
	defer stop()
	for i := range edits {
		ops, err := convert.ParseEditOps(fmt.Appendf(nil, `{"ops":[{"op":"update","id":"a","data":{"text":[{"text":"%d"}]}}]}`, i))
		if err != nil {
			t.Fatal(err)
		}
		if err := room.converter.ApplyOps(context.Background(), writer, ops); err != nil {
			t.Fatal(err)
		}
	}
	if len(updates) != edits {
		t.Fatalf("%d updates from %d edits", len(updates), edits)
	}
	return room, updates
}

func TestAKeypressCostsTheSameOnAPageOf10000Blocks(t *testing.T) {
	const runs = 50
	var counts []float64
	for _, size := range []int{10, 10000} {
		// AllocsPerRun runs once more, to warm up.
		room, updates := keypresses(t, size, runs+1)
		membership, next := &Membership{member: v2Member()}, 0
		counts = append(counts, testing.AllocsPerRun(runs, func() {
			if applied, refusal := room.applyWriteLocked(membership, updates[next]); refusal != "" || !applied.Changed {
				t.Fatal(refusal, applied)
			}
			next++
		}))
	}
	if counts[1] > counts[0]+20 {
		t.Errorf("%v allocations with 10 and 10,000 blocks", counts)
	}
}

func BenchmarkAKeypress(b *testing.B) {
	for _, size := range []int{10, 10000} {
		b.Run(fmt.Sprintf("blocks=%d", size), func(b *testing.B) {
			room, updates := keypresses(b, size, 1)
			membership := &Membership{member: v2Member()}
			b.ReportAllocs()
			for b.Loop() {
				if _, refusal := room.applyWriteLocked(membership, updates[0]); refusal != "" {
					b.Fatal(refusal)
				}
			}
		})
	}
}
