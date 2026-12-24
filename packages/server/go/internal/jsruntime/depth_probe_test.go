package jsruntime

import (
	"context"
	"testing"
	"time"
)

func TestDepthProbe(t *testing.T) {
	p, err := NewPool(Options{PoolSize: new(1), Timeout: new(2 * time.Minute)})
	if err != nil {
		t.Fatal(err)
	}
	for _, op := range []string{"blocksToHtml", "blocksToMarkdown"} {
		good, bad, why := 200, 9000, "none up to 9000"
		for bad-good > 10 {
			middle := (good + bad) / 2
			if _, err := p.Invoke(context.Background(), op, nestedOutline(middle), nil); err != nil {
				bad, why = middle, err.Error()
			} else {
				good = middle
			}
		}
		t.Logf("PROBE go %s: %d levels, then %.160s", op, good, why)
	}
}
