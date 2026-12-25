package jsruntime

import (
	"context"
	"strings"
	"testing"
	"time"
)

func TestDepthProbe(t *testing.T) {
	p, err := NewPool(Options{PoolSize: new(1), Timeout: new(2 * time.Minute)})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range [][2]string{{"blocksToHtml", "list"}, {"blocksToHtml", "toggle"}, {"blocksToMarkdown", "list"}} {
		op := c[0]
		good, bad, why := 20, 20000, "none up to 20000"
		for bad-good > 10 {
			middle := (good + bad) / 2
			if _, err := p.Invoke(context.Background(), op, strings.ReplaceAll(nestedOutline(middle), `"type":"list"`, `"type":"`+c[1]+`"`), nil); err != nil {
				bad, why = middle, err.Error()
			} else {
				good = middle
			}
		}
		t.Logf("PROBE go %s %s: %d levels, then %.160s", op, c[1], good, why)
	}
}
