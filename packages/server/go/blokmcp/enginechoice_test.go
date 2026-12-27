package blokmcp

import (
	"encoding/json"
	"fmt"
	"testing"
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
		document := fmt.Sprintf(`{"blocks":[{"id":"p","type":"paragraph","data":{"text":[{"text":"words %d"}]}}]}`, at)
		held[at] = &heldDocument{key: newDocumentKey(), document: json.RawMessage(document)}
	}
	read := func(at int) {
		t.Helper()
		_, err := fixture.server.bundle.call(t.Context(), "mcpRead", map[string]any{
			"mcp": map[string]any{"mode": "live", "write": true}, "actor": json.RawMessage(`{"id":"agent:c","name":"c","kind":"agent"}`),
			"revision": map[string]any{"now": "l1", "afterWrite": "l2"}, "view": map[string]any{"detail": "outline"}, "document": held[at],
		}, nil)
		if err != nil {
			t.Fatal(err)
		}
	}
	for at := range held {
		read(at)
	}
	fixture.runtime.whole = nil
	for range 2 {
		for at := range held {
			read(at)
		}
	}
	if sent := len(fixture.runtime.whole); sent != 0 {
		t.Fatalf("%d of 24 calls sent the whole document again", sent)
	}
}
