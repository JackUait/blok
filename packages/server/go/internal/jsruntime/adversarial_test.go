package jsruntime

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// A stored document that wraps each image in one more bold run once made the
// conversion quadratic: 2,000 runs ran past the default 10 s or the 1 GiB
// budget. Under the default limits it must convert.
func TestConvertsImagesBetweenNestedWrappersUnderTheDefaultLimits(t *testing.T) {
	p, err := NewPool(Options{})
	if err != nil {
		t.Fatal(err)
	}
	html := "<p>" + strings.Repeat(`<b>x<img src="https://example.com/a.png">`, 2000)
	input, err := json.Marshal(map[string]string{"html": html})
	if err != nil {
		t.Fatal(err)
	}
	out, err := p.Invoke(context.Background(), "htmlToBlocks", string(input), nil)
	if err != nil {
		t.Fatalf("htmlToBlocks: %v", err)
	}
	var result struct {
		Blocks []struct {
			Type string `json:"type"`
		} `json:"blocks"`
	}
	if err := json.Unmarshal([]byte(out), &result); err != nil {
		t.Fatal(err)
	}
	if len(result.Blocks) != 4000 {
		t.Fatalf("got %d blocks, want 4000", len(result.Blocks))
	}
}
