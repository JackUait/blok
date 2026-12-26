package blokmcp

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

// countingRuntime records which calls carried a whole document.
type countingRuntime struct {
	inner invoker
	whole []string
	named []string
	// unnamed calls carried a document no engine keeps.
	unnamed []string
	// written is the last batch's answer.
	written string
}

func (c *countingRuntime) Invoke(ctx context.Context, op, input string, timeout *time.Duration) (string, error) {
	if strings.Contains(input, `"documentKey":`) {
		if strings.Contains(input, `"document":{`) {
			c.whole = append(c.whole, op)
		} else {
			c.named = append(c.named, op)
		}
	} else if op != "mcpExecuteAnswer" && strings.Contains(input, `"blocks":[{`) {
		c.unnamed = append(c.unnamed, op)
	}
	answer, err := c.inner.Invoke(ctx, op, input, timeout)
	if op == "agentExecute" {
		c.written = answer
	}
	return answer, err
}

type heldFixture struct {
	t       *testing.T
	server  *Server
	runtime *countingRuntime
	session *storedSession
	call    *callContext
	file    string
}

func newHeldFixture(t *testing.T, document string) *heldFixture {
	t.Helper()
	dir := t.TempDir()
	file := filepath.Join(dir, "doc.json")
	if err := os.WriteFile(file, []byte(document), 0o600); err != nil {
		t.Fatal(err)
	}
	server, err := New(Options{Transport: Transport{Kind: "stdio"}, Auth: Auth{Kind: "none"}, Source: &Source{Kind: "files", Dir: dir}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(server.Close)
	runtime := &countingRuntime{inner: server.bundle.runtime}
	server.bundle.runtime = runtime
	who := &caller{principal: "p", clientName: "c", actor: json.RawMessage(`{"id":"agent:c","name":"c","kind":"agent"}`)}
	session, err := server.openStored(context.Background(), "doc", true, who)
	if err != nil {
		t.Fatal(err)
	}
	return &heldFixture{t: t, server: server, runtime: runtime, session: session, file: file, call: &callContext{who: who, principal: "p", actor: who.actor}}
}

func (f *heldFixture) read() string {
	f.t.Helper()
	answer, err := f.session.read(context.Background(), f.call, json.RawMessage(`{"detail":"full"}`))
	if err != nil {
		f.t.Fatal(err)
	}
	return string(answer)
}

func (f *heldFixture) execute(commands string) string {
	f.t.Helper()
	ran, err := f.session.execute(context.Background(), f.call, json.RawMessage(`{"version":1,"commands":[`+commands+`]}`))
	if err != nil {
		f.t.Fatal(err)
	}
	return string(ran.answer)
}

func (f *heldFixture) saved() string {
	f.t.Helper()
	bytes, err := os.ReadFile(f.file)
	if err != nil {
		f.t.Fatal(err)
	}
	return string(bytes)
}

const twoParagraphs = `{"blocks":[{"id":"a","type":"paragraph","data":{"text":"one"}},{"id":"b","type":"paragraph","data":{"text":"two"}}]}`

const (
	insertA = `{"name":"text.insert","args":{"id":"a","at":0,"text":"more "}}`
	insertB = `{"name":"text.insert","args":{"id":"b","at":0,"text":"again "}}`
	undo    = `{"name":"history.undo","args":{}}`
	redo    = `{"name":"history.redo","args":{}}`
)

func TestAHandleSendsItsDocumentToAnEngineOnce(t *testing.T) {
	f := newHeldFixture(t, twoParagraphs)
	first := f.read()
	if again := f.read(); again != first {
		t.Fatalf("the second read answered %s, not %s", again, first)
	}
	for _, step := range []string{insertA, insertB, undo} {
		if answer := f.execute(step); !strings.Contains(answer, `"ok":true`) {
			t.Fatalf("%s answered %s", step, answer)
		}
	}
	f.read()
	if len(f.runtime.whole) != 1 || len(f.runtime.named) != 5 {
		t.Fatalf("whole documents went with %v, names with %v", f.runtime.whole, f.runtime.named)
	}
}

func TestAnOpenedDocumentIsReadBeforeTheFirstCall(t *testing.T) {
	f := newHeldFixture(t, twoParagraphs)
	f.session.prepare(func() {})
	if view := f.read(); !strings.Contains(view, "one") {
		t.Fatalf("the first read answered %s", view)
	}
	if answer := f.execute(insertA); !strings.Contains(answer, `"ok":true`) {
		t.Fatalf("the first write answered %s", answer)
	}
	if len(f.runtime.whole) != 1 || f.runtime.whole[0] != "agentKeepDocument" || len(f.runtime.named) != 2 {
		t.Fatalf("whole documents went with %v, names with %v", f.runtime.whole, f.runtime.named)
	}
}

func TestAKeptHandleSavesAndUndoesAsOneThatSendsEverything(t *testing.T) {
	kept, sent := newHeldFixture(t, twoParagraphs), newHeldFixture(t, twoParagraphs)
	for _, step := range []string{insertA, insertB, undo, undo, redo, insertB, undo, redo, `{"name":"text.insert","args":{"id":"gone","at":0,"text":"x"}}`, undo, undo} {
		// A new key per call is a document no engine holds.
		sent.session.held = holdDocument(sent.session.held.document, sent.session.held.history.json())
		left, right := kept.execute(step), sent.execute(step)
		if ok := strings.Contains(left, `"ok":true`); ok != !strings.Contains(step, "gone") {
			t.Fatalf("%s answered %s", step, left)
		}
		if canonical(t, left) != canonical(t, right) {
			t.Fatalf("%s answered\n%s\nnot\n%s", step, left, right)
		}
		if timeless(kept.saved()) != timeless(sent.saved()) {
			t.Fatalf("%s saved\n%s\nnot\n%s", step, kept.saved(), sent.saved())
		}
		if timeless(string(kept.session.held.document)) != timeless(string(sent.session.held.document)) {
			t.Fatalf("%s left\n%s\nnot\n%s", step, kept.session.held.document, sent.session.held.document)
		}
		left, right = string(kept.session.held.history.json()), string(sent.session.held.history.json())
		if canonical(t, left) != canonical(t, right) {
			t.Fatalf("%s left the steps\n%s\nnot\n%s", step, left, right)
		}
	}
}

// timed is what differs between two runs of one batch: its time, and the hashes over it.
var timed = regexp.MustCompile(`"(\d{4}-\d\d-\d\dT[^"]+|h?[0-9a-f]{8,64})"|\b\d{13}\b`)

func timeless(text string) string { return timed.ReplaceAllString(text, `"-"`) }

func canonical(t *testing.T, text string) string {
	t.Helper()
	text = timeless(text)
	var value any
	if err := json.Unmarshal([]byte(text), &value); err != nil {
		t.Fatal(err)
	}
	written, _ := json.Marshal(value)
	return string(written)
}

func TestAnEngineThatLostTheDocumentGetsItAgain(t *testing.T) {
	f := newHeldFixture(t, twoParagraphs)
	f.execute(insertA)
	fresh, err := newPool(1)
	if err != nil {
		t.Fatal(err)
	}
	f.runtime.inner = fresh
	if answer := f.execute(undo); !strings.Contains(answer, `"ok":true`) {
		t.Fatalf("undo on a new engine answered %s", answer)
	}
	if strings.Contains(f.saved(), "more one") {
		t.Fatalf("undo saved %s", f.saved())
	}
}

func TestARefusedSaveDropsTheKeptWork(t *testing.T) {
	f := newHeldFixture(t, twoParagraphs)
	f.execute(insertA)
	outside := strings.Replace(twoParagraphs, "two", "from outside", 1)
	if err := os.WriteFile(f.file, []byte(outside), 0o600); err != nil {
		t.Fatal(err)
	}
	if answer := f.execute(insertB); !strings.Contains(answer, "DOCUMENT_CHANGED") {
		t.Fatalf("a write over an outside edit answered %s", answer)
	}
	if view := f.read(); !strings.Contains(view, "from outside") || strings.Contains(view, "more one") {
		t.Fatalf("the reloaded handle reads %s", view)
	}
}

func TestSameDocumentComparesValues(t *testing.T) {
	document := `{"title":"T","blocks":[{"id":"a","type":"paragraph","data":{"text":"\u00e9","level":1}}]}`
	for other, same := range map[string]bool{
		`{"blocks":[{"type":"paragraph","id":"a","data":{"level":1.0,"text":"é"}}],"title":"T"}`:            true,
		`{"title":"T","blocks":[{"id":"a","type":"paragraph","data":{"text":"e","level":1}}]}`:              false,
		`{"title":"T","blocks":[{"id":"a","type":"paragraph","data":{"text":"é","level":1},"parent":"b"}]}`: false,
		`{"blocks":[{"id":"a","type":"paragraph","data":{"text":"é","level":1}}]}`:                          false,
		`{"title":"T","time":7,"blocks":[{"id":"a","type":"paragraph","data":{"text":"é","level":1}}]}`:     true,
		`{"title":"T","blocks":[]}`: false,
		`{"title":"T"}`:             false,
	} {
		if sameDocument(json.RawMessage(document), json.RawMessage(other)) != same {
			t.Fatalf("%s is the same: %v", other, !same)
		}
	}
}

func TestALiveRoomSendsItsDocumentAgainOnlyAfterAChange(t *testing.T) {
	live := liveOrphanServer(t, twoParagraphs)
	if _, err := live.writer.dispatch("blok_read", map[string]any{"handle": live.handle}); err != nil {
		t.Fatal(err)
	}
	runtime := &countingRuntime{inner: live.runtime}
	live.writer.server.bundle.runtime = runtime
	read := func() string {
		t.Helper()
		ran, err := live.writer.dispatch("blok_read", map[string]any{"handle": live.handle, "detail": "full"})
		if err != nil {
			t.Fatal(err)
		}
		return string(ran.answer)
	}
	first := read()
	if again := read(); again != first {
		t.Fatalf("the second read answered %s, not %s", again, first)
	}
	if len(runtime.whole) != 0 || len(runtime.named) != 2 {
		t.Fatalf("whole documents went with %v, names with %v", runtime.whole, runtime.named)
	}
	written := live.execute(t, map[string]any{"name": "text.insert", "args": map[string]any{"id": "a", "at": 0, "text": "more "}})
	if written["ok"] != true {
		t.Fatalf("the write answered %v", written)
	}
	if after := read(); !strings.Contains(after, "more one") {
		t.Fatalf("a read after a write answered %s", after)
	}
	// The engine kept what the write made, which is what the room holds.
	if len(runtime.whole) != 0 || runtime.named[len(runtime.named)-1] != "mcpRead" {
		t.Fatalf("after a write whole documents went with %v, names with %v; the room holds %s, the batch answered %s",
			runtime.whole, runtime.named, live.live.room.held.document, runtime.written)
	}
	if undone := live.execute(t, map[string]any{"name": "history.undo", "args": map[string]any{}}); undone["ok"] != true {
		t.Fatalf("the undo answered %v", undone)
	}
	if len(runtime.whole)+len(runtime.unnamed) != 0 {
		t.Fatalf("an undo sent whole documents with %v and %v", runtime.whole, runtime.unnamed)
	}
	if undone := read(); strings.Contains(undone, "more one") {
		t.Fatalf("a read after an undo answered %s", undone)
	}
	if redone := live.execute(t, map[string]any{"name": "history.redo", "args": map[string]any{}}); redone["ok"] != true {
		t.Fatalf("the redo answered %v", redone)
	}
	if again := read(); !strings.Contains(again, "more one") {
		t.Fatalf("a read after a redo answered %s", again)
	}
	// The engine kept what each step left.
	if len(runtime.whole)+len(runtime.unnamed) != 0 {
		t.Fatalf("after an undo and a redo whole documents went with %v and %v", runtime.whole, runtime.unnamed)
	}
	room := live.live.room
	room.mu.Lock()
	room.doc.Transact(func(tr *yjs.Transaction) {
		room.doc.GetMap(jsjson.FromString("page")).Set(tr, jsjson.FromString("title"), jsjson.FromString("From a person"))
	})
	room.mu.Unlock()
	if after := read(); !strings.Contains(after, "From a person") {
		t.Fatalf("a read after a person's change answered %s", after)
	}
	if len(runtime.whole) != 1 {
		t.Fatalf("after a person's change whole documents went with %v", runtime.whole)
	}
}

func TestALiveWriteReadsTheBlocksOfADocumentOnce(t *testing.T) {
	live := liveOrphanServer(t, twoParagraphs)
	live.execute(t, map[string]any{"name": "text.insert", "args": map[string]any{"id": "a", "at": 0, "text": "more "}})
	held := live.live.room.held
	if held == nil || held.blocks == nil {
		t.Fatal("the write did not leave the blocks it read for the next one")
	}
	left := &held.blocks[0]
	live.execute(t, map[string]any{"name": "text.insert", "args": map[string]any{"id": "b", "at": 0, "text": "more "}})
	if &held.exportedBlocks()[0] != left {
		t.Fatal("the next write read the same document again")
	}
}
