package blokmcp

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsruntime"
)

// More documents than one engine keeps, each called in turn: with two engines
// that are free, none is sent a second time.
func TestDocumentsCalledInTurnStayWithTheirEngines(t *testing.T) {
	fixture := newHeldFixture(t, twoParagraphs)
	pool, err := newPool(2)
	if err != nil {
		t.Fatal(err)
	}
	fixture.runtime.inner = pool
	held := make([]*heldDocument, 12)
	for at := range held {
		held[at] = wordsDocument(fmt.Sprint("words ", at))
	}
	for at := range held {
		readHeld(t, fixture, held[at], true)
	}
	fixture.runtime.whole = nil
	for range 2 {
		for at := range held {
			readHeld(t, fixture, held[at], true)
		}
	}
	if sent := len(fixture.runtime.whole); sent != 0 {
		t.Fatalf("%d of 24 calls sent the whole document again", sent)
	}
}

// Each engine is asked for the document of the other room. It never answers
// with the one it holds: the choice only saves work.
func TestAWrongEngineNeverAnswersWithAnotherDocument(t *testing.T) {
	fixture := newHeldFixture(t, twoParagraphs)
	pool, err := newPool(2)
	if err != nil {
		t.Fatal(err)
	}
	swapped := &swappedNames{real: pool, names: map[string]string{}}
	fixture.runtime.inner = swapped
	rooms := []*heldDocument{wordsDocument("of the first"), wordsDocument("of the second")}
	swapped.names[rooms[0].key], swapped.names[rooms[1].key] = rooms[1].key, rooms[0].key
	for round := range 3 {
		for at, want := range []string{"of the first", "of the second"} {
			if got := readHeld(t, fixture, rooms[at], true); !strings.Contains(got, want) {
				t.Fatalf("round %d: the room %q got %s", round, want, got)
			}
		}
	}
}

// The same room again after it was removed, or after a restart, has new names,
// so nothing an engine kept of the old one can answer.
func TestARoomMadeAgainGetsItsNewDocument(t *testing.T) {
	fixture := newHeldFixture(t, twoParagraphs)
	pool, err := newPool(2)
	if err != nil {
		t.Fatal(err)
	}
	fixture.runtime.inner = pool
	read := func(words string) string {
		t.Helper()
		room := newLiveRoom("", "same-name", nil, nil, exportConverter())
		node, err := jsjson.ParseNode([]byte(`{"blocks":[{"id":"p","type":"paragraph","data":{"text":[{"text":"`+words+`"}]}}]}`), jsjson.Options{})
		if err != nil {
			t.Fatal(err)
		}
		if err := exportConverter().Seed(t.Context(), room.doc, node); err != nil {
			t.Fatal(err)
		}
		held, _, err := (&liveSession{server: fixture.server, room: room, write: true}).exportLocked(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		return readHeld(t, fixture, held, true)
	}
	if got := read("before"); !strings.Contains(got, "before") {
		t.Fatal(got)
	}
	if got := read("after"); !strings.Contains(got, "after") || strings.Contains(got, "before") {
		t.Fatalf("the new room answered with the old document: %s", got)
	}
}

// What a handle may do goes with each call: the engine that holds the document
// keeps nothing of it.
func TestAnEngineKeepsNoPermission(t *testing.T) {
	fixture := newHeldFixture(t, twoParagraphs)
	held := wordsDocument("kept")
	write := func(allowed bool) string {
		t.Helper()
		input := heldInput(held, allowed)
		input["nextDocumentKey"] = newDocumentKey()
		input["batch"] = json.RawMessage(`{"commands":[{"name":"text.insert","args":{"id":"p","at":0,"text":"new "}}]}`)
		answer, err := fixture.server.bundle.call(t.Context(), "agentExecute", input, nil)
		if err != nil {
			t.Fatal(err)
		}
		return string(answer)
	}
	if got := write(true); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("an allowed write: %s", got)
	}
	if got := write(false); !strings.Contains(got, "READ_ONLY") || strings.Contains(got, `"ok":true`) {
		t.Fatalf("a write after the permission ended: %s", got)
	}
	if got := readHeld(t, fixture, held, false); !strings.Contains(got, "kept") || strings.Contains(got, "new ") {
		t.Fatalf("the document after a refused write: %s", got)
	}
}

// A call that runs past its time replaces the engine, and with it all it kept.
func TestADocumentOfAReplacedEngineIsSentAgain(t *testing.T) {
	fixture := newHeldFixture(t, twoParagraphs)
	held := wordsDocument("kept")
	first := readHeld(t, fixture, held, true)
	// Not a deadline of the context: it could end the call before it reached the engine.
	limit := jsruntime.MinimumTimeout
	long := `{"blocks":[` + strings.Repeat(`{"type":"paragraph","data":{"text":"words"}},`, 200_000) + `{"type":"paragraph","data":{"text":"end"}}]}`
	if _, err := fixture.runtime.Invoke(t.Context(), "blocksToMarkdown", long, &limit); err == nil {
		t.Fatal("the long call ended in time")
	}
	fixture.runtime.whole = nil
	if got := readHeld(t, fixture, held, true); got != first {
		t.Fatalf("after the engine was replaced: %s, before: %s", got, first)
	}
	if len(fixture.runtime.whole) != 1 {
		t.Fatalf("the document was sent %d times to the new engine", len(fixture.runtime.whole))
	}
}

func wordsDocument(words string) *heldDocument {
	document := `{"blocks":[{"id":"p","type":"paragraph","data":{"text":[{"text":"` + words + `"}]}}]}`
	return &heldDocument{key: newDocumentKey(), document: json.RawMessage(document)}
}

func heldInput(held *heldDocument, write bool) map[string]any {
	return map[string]any{
		"mcp": map[string]any{"mode": "live", "write": write}, "actor": json.RawMessage(`{"id":"agent:c","name":"c","kind":"agent"}`),
		"revision": map[string]any{"now": "l1", "afterWrite": "l2"}, "view": map[string]any{"detail": "full"}, "document": held,
	}
}

func readHeld(t *testing.T, fixture *heldFixture, held *heldDocument, write bool) string {
	t.Helper()
	answer, err := fixture.server.bundle.call(t.Context(), "mcpRead", heldInput(held, write), nil)
	if err != nil {
		t.Fatal(err)
	}
	return string(answer)
}

// swappedNames sends each call to the engine of another document.
type swappedNames struct {
	real  invoker
	names map[string]string
}

func (s *swappedNames) Invoke(ctx context.Context, op, input string, timeout *time.Duration) (string, error) {
	for name, other := range s.names {
		if strings.Contains(input, `"documentKey":"`+name+`"`) {
			ctx = jsruntime.OnDocuments(ctx, other)
		}
	}
	return s.real.Invoke(ctx, op, input, timeout)
}

// Two calls at once on an unchanged document: the second engine gets it once at
// most, and no engine gets one it has.
func TestCallsAtOnceDoNotSendADocumentAgainAndAgain(t *testing.T) {
	fixture := newHeldFixture(t, twoParagraphs)
	pool, err := newPool(2)
	if err != nil {
		t.Fatal(err)
	}
	sent := &sentWhole{real: pool}
	fixture.runtime.inner = sent
	var blocks []string
	for at := range 3000 {
		blocks = append(blocks, fmt.Sprintf(`{"id":"p%d","type":"paragraph","data":{"text":[{"text":"words"}]}}`, at))
	}
	held := &heldDocument{key: newDocumentKey(), document: json.RawMessage(`{"blocks":[` + strings.Join(blocks, ",") + `]}`)}
	read := func() {
		input := heldInput(held, true)
		input["view"] = map[string]any{"limit": 100}
		if _, err := (bundle{runtime: sent}).call(t.Context(), "mcpRead", input, nil); err != nil {
			t.Error(err)
		}
	}
	read()
	for range 40 {
		var both sync.WaitGroup
		both.Go(read)
		both.Go(read)
		both.Wait()
	}
	if written := sent.written.Load(); written > 2 {
		t.Fatalf("the document was written out %d times for two engines", written)
	}
}

// Eight calls at once on a document no engine has: those that waited for an
// engine find it there, and each engine reads it once at most.
func TestCallsThatWaitedDoNotBringTheDocumentAgain(t *testing.T) {
	fixture := newHeldFixture(t, twoParagraphs)
	pool, err := newPool(2)
	if err != nil {
		t.Fatal(err)
	}
	fixture.runtime.inner = pool
	sent := &sentWhole{real: pool}
	held := wordsDocument("for eight")
	var all sync.WaitGroup
	for range 8 {
		all.Go(func() {
			answer, err := (bundle{runtime: sent}).call(t.Context(), "mcpRead", heldInput(held, true), nil)
			if err != nil || !strings.Contains(string(answer), "for eight") {
				t.Errorf("%s %v", answer, err)
			}
		})
	}
	all.Wait()
	if read := sent.written.Load(); read > 2 {
		t.Fatalf("two engines read the document %d times", read)
	}
}

type sentWhole struct {
	real invoker
	// written counts the whole documents written out for a call.
	written atomic.Int32
}

func (s *sentWhole) Invoke(ctx context.Context, op, input string, timeout *time.Duration) (string, error) {
	if strings.Contains(input, `"document":{`) {
		s.written.Add(1)
	}
	return s.real.Invoke(ctx, op, input, timeout)
}

func (s *sentWhole) InvokeBringing(ctx context.Context, op string, size int, write func() (string, error), timeout *time.Duration) (string, error) {
	return s.real.(bringer).InvokeBringing(ctx, op, size, func() (string, error) {
		s.written.Add(1)
		// As long as a large document takes to write out: the first engine is
		// free again by then.
		time.Sleep(20 * time.Millisecond)
		return write()
	}, timeout)
}
