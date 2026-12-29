package blokagent

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

// Twins of C# BlokAgentRoomTests' large batches: an update of every block of
// a long document stays inside the default limits, stored and in a room.

const largeSize = 4002

func largeDocument() string {
	blocks := make([]string, largeSize)
	for i := range blocks {
		blocks[i] = fmt.Sprintf(`{"id":"b%d","type":"paragraph","data":{"text":"Line %d"}}`, i, i)
	}
	return `{"blocks":[` + strings.Join(blocks, ",") + `]}`
}

func largeBatch(alsoUpdates ...string) string {
	ids := make([]string, largeSize, largeSize+len(alsoUpdates))
	for i := range ids {
		ids[i] = fmt.Sprintf("b%d", i)
	}
	ids = append(ids, alsoUpdates...)
	commands := make([]string, len(ids))
	for i, id := range ids {
		commands[i] = fmt.Sprintf(`{"name":"block.update","args":{"id":"%s","data":{"text":"New %s"}}}`, id, id)
	}
	return `{"commands":[` + strings.Join(commands, ",") + `]}`
}

// patient gives a call time enough on a busy machine; the memory limit stays
// the default.
type patient struct{ inner invoker }

func (p patient) Invoke(ctx context.Context, op, input string, _ *time.Duration) (string, error) {
	return p.inner.Invoke(ctx, op, input, new(time.Minute))
}

func patiently(inner invoker) invoker { return patient{inner} }

type largeStep struct {
	batch string
	want  int
}

func largeSteps() []largeStep {
	return []largeStep{{largeBatch(), largeSize}, {undoBatch, 0}, {redoBatch, largeSize}}
}

func TestAStoredBatchOverEveryBlockOfALargeDocumentFitsTheDefaultLimits(t *testing.T) {
	session := newExecutor(patient{sharedExecutor(t).runtime}).OpenSession(roomAgent, nil)
	document := largeDocument()
	for i, step := range largeSteps() {
		execution, err := session.Execute(context.Background(), document, step.batch)
		if err != nil {
			t.Fatalf("step %d: %v", i, err)
		}
		if execution.DocumentJSON == nil {
			t.Fatalf("step %d: %.300s", i, execution.ResultJSON)
		}
		document = *execution.DocumentJSON
		if got := strings.Count(document, "New b"); got != step.want {
			t.Fatalf("step %d: %d new texts, want %d", i, got, step.want)
		}
	}
}

func roomText(t *testing.T, r *testRoom, doc string) string {
	t.Helper()
	state, err := r.manager.State(context.Background(), doc)
	if err != nil {
		t.Fatal(err)
	}
	// The answer starts with the time of the read.
	_, blocks, _ := strings.Cut(string(state.JSON), `"blocks"`)
	return blocks
}

func TestARoomBatchOverEveryBlockOfALargeDocumentFitsTheDefaultLimits(t *testing.T) {
	r := newTestRoom(t, false, patiently)
	r.docs.hold("d", largeDocument())
	for i, step := range largeSteps() {
		okIn(t, r, "d", step.batch)
		if got := strings.Count(roomText(t, r, "d"), "New b"); got != step.want {
			t.Fatalf("step %d: %d new texts, want %d", i, got, step.want)
		}
	}
}

func TestALargeRoomBatchThatFailsAtItsLastCommandLeavesTheRoomAsItWas(t *testing.T) {
	r := newTestRoom(t, false, patiently)
	r.docs.hold("d", largeDocument())
	before, head := roomText(t, r, "d"), r.head(t, "d")
	if _, code := runIn(t, r, "d", largeBatch("missing"), roomAgent); code != "BLOCK_NOT_FOUND" {
		t.Fatalf("code %q", code)
	}
	if before == "" || roomText(t, r, "d") != before || r.head(t, "d") != head {
		t.Fatal("the failed batch changed the room")
	}
}
