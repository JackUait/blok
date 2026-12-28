package blokmcp

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsruntime"
)

// busyRuntime has no free engine for a read ahead of the first call until
// free closes. Such a read ends when nobody waits for it any more.
type busyRuntime struct {
	inner invoker
	free  chan struct{}

	mu               sync.Mutex
	asked, now, most int
}

func (b *busyRuntime) Invoke(ctx context.Context, op, input string, timeout *time.Duration) (string, error) {
	if op != "agentKeepDocument" {
		return b.inner.Invoke(ctx, op, input, timeout)
	}
	b.count(1)
	defer b.count(-1)
	select {
	case <-b.free:
		return b.inner.Invoke(ctx, op, input, timeout)
	case <-jsruntime.NotNeeded(ctx):
		return "", errors.New("nobody waits for it")
	}
}

func (b *busyRuntime) count(change int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.asked += max(change, 0)
	b.now += change
	b.most = max(b.most, b.now)
}

// settles waits until so many reads wait, after asked were started.
func (b *busyRuntime) settles(t *testing.T, asked, now int) {
	t.Helper()
	for range 500 {
		b.mu.Lock()
		same := b.asked == asked && b.now == now
		b.mu.Unlock()
		if same {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	t.Fatalf("%d reads were started and %d wait, not %d and %d", b.asked, b.now, asked, now)
}

func newBusyFixture(t *testing.T) (*busyRuntime, func(who string) string, func(who, handle string)) {
	t.Helper()
	server := newHeldFixture(t, twoParagraphs).server
	runtime := &busyRuntime{inner: server.bundle.runtime.(*countingRuntime).inner, free: make(chan struct{})}
	server.bundle.runtime = runtime
	dispatch := func(who, name string, arguments map[string]any) *outcome {
		t.Helper()
		as, err := server.actorFor(context.Background(), who, nil)
		if err != nil {
			t.Fatal(err)
		}
		ran, err := (&callContextWho{server: server, who: as}).dispatch(name, arguments)
		if err != nil {
			t.Fatal(err)
		}
		return ran
	}
	open := func(who string) string {
		t.Helper()
		handle, _ := structured(t, dispatch(who, "blok_open", map[string]any{"documentId": "doc"}).answer)["handle"].(string)
		return handle
	}
	return runtime, open, func(who, handle string) {
		t.Helper()
		dispatch(who, "blok_close", map[string]any{"handle": handle})
	}
}

func TestAPersonHasAtMostTwoReadsAheadOfACall(t *testing.T) {
	runtime, open, _ := newBusyFixture(t)
	for range 5 {
		open("alice")
	}
	runtime.settles(t, 2, 2)
	open("bob")
	runtime.settles(t, 3, 3)
	close(runtime.free)
	runtime.settles(t, 3, 0)
	// Their places are free again.
	open("alice")
	runtime.settles(t, 4, 0)
}

func TestOpeningAndClosingLeavesNoReadsBehind(t *testing.T) {
	runtime, open, shut := newBusyFixture(t)
	for range 100 {
		shut("alice", open("alice"))
	}
	runtime.mu.Lock()
	asked, most := runtime.asked, runtime.most
	runtime.mu.Unlock()
	runtime.settles(t, asked, 0)
	if asked == 0 || most > 2 {
		t.Fatalf("%d reads were started, and %d waited at once", asked, most)
	}
}

func TestARoomThatEndsNeedsNoReadAhead(t *testing.T) {
	live := liveOrphanServer(t, twoParagraphs)
	if _, err := live.writer.dispatch("blok_read", map[string]any{"handle": live.handle}); err != nil {
		t.Fatal(err)
	}
	runtime := &busyRuntime{inner: live.runtime, free: make(chan struct{})}
	server := live.writer.server
	// The open's own read ends first.
	for range 500 {
		server.reads.mu.Lock()
		left := len(server.reads.count)
		server.reads.mu.Unlock()
		if left == 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	server.bundle.runtime = runtime
	room := live.live.room
	for _, end := range []func(){
		func() { room.mu.Lock(); defer room.mu.Unlock(); room.terminate("forbidden") },
		func() { live.live.close() },
	} {
		room.mu.Lock()
		room.held, room.end, room.gone = nil, nil, newGone()
		room.mu.Unlock()
		runtime.mu.Lock()
		asked := runtime.asked
		runtime.mu.Unlock()
		server.readAhead("alice", live.live)
		runtime.settles(t, asked+1, 1)
		end()
		runtime.settles(t, asked+1, 0)
	}
}
