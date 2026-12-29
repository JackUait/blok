package blokagent

import (
	"context"
	"strings"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/room"
)

const keptSeed = `{"blocks":[{"id":"p","type":"paragraph","data":{"text":"one"}}]}`

func (r *testRoom) inRoom(t *testing.T, batch string, options *Options) Execution {
	t.Helper()
	execution, err := r.executor.ExecuteInRoom(context.Background(), "d", batch, roomAgent, options)
	if err != nil {
		t.Fatal(err)
	}
	return execution
}

// sends lists, call by call, whether the document went along.
func (h *planHook) sends() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := make([]string, len(h.plans))
	for i, input := range h.plans {
		out[i] = "key"
		if strings.Contains(input, `"document":{`) {
			out[i] = "whole"
		}
	}
	return strings.Join(out, " ")
}

func insertText(text string) string {
	return `{"commands":[{"name":"text.insert","args":{"id":"p","at":0,"text":"` + text + `"}}]}`
}

const readBatch = `{"commands":[{"name":"doc.read","args":{}}]}`

func newKeptRoom(t *testing.T) (*testRoom, *planHook) {
	t.Helper()
	r, hook := newHookedRoom(t, false)
	r.docs.hold("d", keptSeed)
	return r, hook
}

func (r *testRoom) firstText(t *testing.T) string {
	t.Helper()
	written, _ := write(lookup(lookup(records(lookup(r.export(t, "d"), "blocks"))[0], "data"), "text"))
	return written
}

// The bundle parses and loads what a call sends, so a document it has
// already goes by its key.
func TestARoomSendsItsDocumentOnce(t *testing.T) {
	r, hook := newKeptRoom(t)
	for _, batch := range []string{readBatch, insertText("two "), readBatch, insertText("three "), readBatch} {
		if execution := r.inRoom(t, batch, nil); !strings.Contains(execution.ResultJSON, `"ok":true`) {
			t.Fatal(execution.ResultJSON)
		}
	}
	if got := hook.sends(); got != "whole key key key key" {
		t.Fatalf("sent %s", got)
	}
	if got := r.firstText(t); !strings.Contains(got, "three two one") {
		t.Fatalf("text %s", got)
	}
}

func TestARoomSendsADocumentAPersonChanged(t *testing.T) {
	r, hook := newKeptRoom(t)
	r.inRoom(t, insertText("two "), nil)
	edit, err := r.manager.Edit(context.Background(), "d", []convert.EditOp{
		convert.Update{ID: "p", Data: mustParse(t, `{"text":"Peer"}`)}}, newGUID(), make([]byte, 32), "human-2", nil)
	if err != nil || edit.Status != room.EditApplied {
		t.Fatalf("peer %v %v", edit.Status, err)
	}
	r.inRoom(t, insertText("three "), nil)
	if got := hook.sends(); got != "whole whole" {
		t.Fatalf("sent %s", got)
	}
	if got := r.firstText(t); !strings.Contains(got, "three Peer") {
		t.Fatalf("text %s", got)
	}
}

// Another tool list loads the same document in another way.
func TestARoomSendsItsDocumentAgainForOtherOptions(t *testing.T) {
	r, hook := newKeptRoom(t)
	r.inRoom(t, readBatch, nil)
	r.inRoom(t, readBatch, &Options{DisableBuiltInComments: true})
	if got := hook.sends(); got != "whole whole" {
		t.Fatalf("sent %s", got)
	}
}

func TestARoomSendsItsDocumentToAnEngineThatDroppedIt(t *testing.T) {
	r, hook := newKeptRoom(t)
	r.inRoom(t, readBatch, nil)
	// The bundle keeps eight documents, whoever sent them.
	for i := range 9 {
		id := string(rune('a' + i))
		input := `{"runtime":"csharp-live","actor":{"kind":"agent","id":"a","name":"A"},"batch":` + readBatch + `,"documentKey":"other-` + id + `","document":` + keptSeed + `}`
		if _, err := hook.inner.Invoke(context.Background(), "agentExecute", input, nil); err != nil {
			t.Fatal(err)
		}
	}
	execution := r.inRoom(t, insertText("two "), nil)
	if got := hook.sends(); got != "whole key whole" {
		t.Fatalf("sent %s", got)
	}
	if !strings.Contains(execution.ResultJSON, `"ok":true`) || !strings.Contains(r.firstText(t), "two one") {
		t.Fatalf("%s %s", execution.ResultJSON, r.firstText(t))
	}
}

// The room holds the undo steps; a kept document brings none along.
func TestAKeptRoomDocumentCarriesNoSteps(t *testing.T) {
	r, _ := newKeptRoom(t)
	r.inRoom(t, insertText("two "), nil)
	execution := r.inRoom(t, `{"commands":[{"name":"history.undo","args":{}},{"name":"text.insert","args":{"id":"p","at":0,"text":"x"}}]}`, nil)
	if code, err := errorCode(mustParse(t, execution.ResultJSON)); err != nil || code == "" {
		t.Fatalf("%s", execution.ResultJSON)
	}
	if got := r.firstText(t); !strings.Contains(got, "two one") {
		t.Fatalf("text %s", got)
	}
}

// Two rooms with equal documents never share a key.
func TestEqualDocumentsInTwoRoomsStayApart(t *testing.T) {
	r, hook := newKeptRoom(t)
	r.docs.hold("e", keptSeed)
	r.inRoom(t, insertText("two "), nil)
	for _, batch := range []string{insertText("two "), readBatch} {
		if _, err := r.executor.ExecuteInRoom(context.Background(), "e", batch, roomAgent, nil); err != nil {
			t.Fatal(err)
		}
	}
	r.inRoom(t, readBatch, nil)
	if got := hook.sends(); got != "whole whole key key" {
		t.Fatalf("sent %s", got)
	}
	keys := make([]string, len(hook.plans))
	for i, input := range hook.plans {
		keys[i], _ = stringOf(lookup(mustParse(t, input), "documentKey"))
	}
	if keys[2] == keys[3] || keys[0] == keys[1] {
		t.Fatalf("keys %v", keys)
	}
}

// Agents share the room's document, but each signs its own write.
func TestASecondAgentWritesUnderItsOwnName(t *testing.T) {
	r, hook := newKeptRoom(t)
	r.inRoom(t, insertText("two "), nil)
	second := Actor{ID: "agent-2", Name: "Second"}
	if _, err := r.executor.ExecuteInRoom(context.Background(), "d", insertText("three "), second, nil); err != nil {
		t.Fatal(err)
	}
	by, _ := stringOf(lookup(records(lookup(r.export(t, "d"), "blocks"))[0], "lastEditedBy"))
	if got := hook.sends(); got != "whole key" || by != "agent-2" {
		t.Fatalf("sent %s, edited by %q", got, by)
	}
}

func TestSameDocumentSkipsTimeAndKeyOrder(t *testing.T) {
	same := func(left, right string) bool { return sameDocument(mustParse(t, left), mustParse(t, right)) }
	if !same(`{"time":1,"blocks":[{"id":"p","data":{"text":"<b>é"}}]}`, `{"blocks":[{"data":{"text":"\u003Cb\u003E\u00e9"},"id":"p"}],"time":2}`) {
		t.Fatal("time, key order or an escape made two documents of one")
	}
	for _, other := range []string{`{"blocks":[{"id":"q"}]}`, `{"blocks":[{"id":"p","type":"x"}]}`, `{"blocks":[{"di":"p"}]}`, `{"blocks":[]}`, `{"blocks":[{"id":"p"}],"title":"t"}`} {
		if same(`{"blocks":[{"id":"p"}]}`, other) {
			t.Fatalf("%s is another document", other)
		}
	}
}

func TestKeepsNoMoreThanAnEngine(t *testing.T) {
	kept := &keptDocuments{}
	for i := range 10 {
		kept.put(keptDocument{docID: string(rune('a' + i)), size: 1})
	}
	if _, ok := kept.take("b", ""); ok || len(kept.list) != 8 {
		t.Fatalf("%d documents", len(kept.list))
	}
	kept.put(keptDocument{docID: "big", size: maxKeptSize + 1})
	if len(kept.list) != 1 {
		t.Fatalf("%d documents beside a big one", len(kept.list))
	}
	kept.forget("big")
	if len(kept.list) != 0 {
		t.Fatal("a replaced document stayed")
	}
}
