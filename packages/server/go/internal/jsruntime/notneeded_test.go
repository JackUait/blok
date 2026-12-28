package jsruntime

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestACallNobodyNeedsStopsOnlyWhileItWaits(t *testing.T) {
	pool, err := NewPool(Options{PoolSize: new(1)})
	if err != nil {
		t.Fatal(err)
	}
	engine, err := pool.take(context.Background(), "", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	gone := make(chan struct{})
	ctx := UnlessNotNeeded(context.Background(), gone)
	ended := make(chan error, 1)
	call := func() {
		_, err := pool.Invoke(ctx, "blocksToMarkdown", `{"blocks":[]}`, nil)
		ended <- err
	}
	go call()
	close(gone)
	select {
	case err := <-ended:
		if !errors.Is(err, ErrNotNeeded) {
			t.Fatalf("the waiting call ended with %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the call still waits for an engine")
	}
	// The call has the engine now: stopping it would throw the engine away.
	result, reusable, err := engine.guardedInvoke(ctx, "blocksToMarkdown", `{"blocks":[]}`, time.Minute, pool.budget)
	if err != nil || !reusable {
		t.Fatalf("a running call answered %s, %v; the engine can be used again: %v", result, err, reusable)
	}
}
