package blokmcp

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/blokserver"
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

// writeRight is a host's right to write, which can change at any time.
type writeRight struct{ held atomic.Bool }

func (*writeRight) CanReadDocument(context.Context, blokserver.User, string) (bool, error) {
	return true, nil
}

func (w *writeRight) CanWriteDocument(context.Context, blokserver.User, string) (bool, error) {
	return w.held.Load(), nil
}

// rightFixture is a server on a sync host. right changes the right to write
// and tells the host, which ends want connections.
func rightFixture(t *testing.T) (server *Server, right func(held bool, want int)) {
	t.Helper()
	docs := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodGet {
			_, _ = io.WriteString(w, `{"blocks":[]}`)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	t.Cleanup(docs.Close)
	hook := &writeRight{}
	hook.held.Store(true)
	options := blokserver.DefaultOptions()
	options.CollabEnabled, options.CollabJournal, options.CollabDirectory = true, true, t.TempDir()
	options.Auth, options.Secret = new("ticket"), rejectionSecret
	options.AllowedOrigins = []string{rejectionOrigin}
	options.DocEndpoint = docs.URL + "/docs"
	options.Authorization = hook
	host, err := blokserver.New(options)
	if err != nil {
		t.Fatal(err)
	}
	served := httptest.NewServer(host.Handler(""))
	t.Cleanup(func() {
		served.CloseClientConnections()
		served.Close()
		_ = host.Drain(context.Background())
	})
	server, err = New(Options{Transport: Transport{Kind: "stdio"}, Auth: Auth{Kind: "none"},
		Sync:    &Sync{URL: "ws" + strings.TrimPrefix(served.URL, "http") + "/sync", Origin: new(rejectionOrigin)},
		Tickets: &Tickets{Kind: "secret", Secret: rejectionSecret}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(server.Close)
	return server, func(held bool, want int) {
		t.Helper()
		hook.held.Store(held)
		if ended, err := host.RecheckAccess(context.Background(), "doc"); err != nil || ended != want {
			t.Fatalf("the host ended %d connections, %v; want %d", ended, err, want)
		}
	}
}

func TestTheRightToWriteChangesDuringAReadAheadAndOnAWarmEngine(t *testing.T) {
	server, right := rightFixture(t)
	runtime := &busyRuntime{inner: server.bundle.runtime, free: make(chan struct{})}
	server.bundle.runtime = runtime
	ctx, stop := context.WithTimeout(context.Background(), 30*time.Second)
	defer stop()
	who, err := server.actorFor(ctx, "alice", nil)
	if err != nil {
		t.Fatal(err)
	}
	call := func(name string, arguments map[string]any) map[string]any {
		t.Helper()
		raw, _ := json.Marshal(arguments)
		ran, err := server.dispatch(ctx, &toolCall{name: name, arguments: raw, caller: who})
		if err != nil {
			t.Fatal(err)
		}
		return structured(t, ran.answer)
	}
	open := func() string {
		t.Helper()
		handle, _ := call("blok_open", map[string]any{"documentId": "doc", "write": true})["handle"].(string)
		return handle
	}
	// The error code of a write, or "" when it is saved.
	write := func(handle, id string) string {
		t.Helper()
		answer := call("blok_execute", map[string]any{"handle": handle, "commands": []any{map[string]any{"name": "block.insert",
			"args": map[string]any{"type": "paragraph", "id": id, "data": map[string]any{"text": id}}}}})
		failure, _ := answer["error"].(map[string]any)
		code, _ := failure["code"].(string)
		if (code == "") != (answer["ok"] == true) {
			t.Fatalf("the write answered %v", answer)
		}
		return code
	}
	expect := func(what, got, want string) {
		t.Helper()
		if got != want {
			t.Fatalf("%s answered %q, not %q", what, got, want)
		}
	}
	ids := func(handle string) string {
		t.Helper()
		blocks, _ := call("blok_read", map[string]any{"handle": handle})["blocks"].([]any)
		var found []string
		for _, block := range blocks {
			id, _ := block.(map[string]any)["id"].(string)
			found = append(found, id)
		}
		return strings.Join(found, " ")
	}

	early := open()
	runtime.settles(t, 1, 1)
	right(false, 1)
	runtime.settles(t, 1, 0)
	expect("a write after the right was taken", write(early, "lost"), "FORBIDDEN")
	close(runtime.free)

	right(true, 0)
	warm := open()
	expect("a write after the right came back", write(warm, "first"), "")
	expect("the read", ids(warm), "first")

	right(false, 1)
	expect("a write on a warm engine", write(warm, "lost"), "FORBIDDEN")
	reader := open()
	expect("a write without the right", write(reader, "lost"), "READ_ONLY")

	right(true, 0)
	again := open()
	expect("a write after the right came back", write(again, "second"), "")
	expect("the read", ids(again), "first second")
}
