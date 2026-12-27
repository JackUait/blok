package blokserver_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/blokserver"
	"github.com/JackUait/blok/packages/server/go/v3/blokserver/collabstore"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/journal"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/room"
)

// opening is a host store: the built-in journal behind a recorder, so the
// test sees which store the rooms opened. It keeps no history.
type opening struct {
	mu     sync.Mutex
	opened []string
	inner  room.LocalJournal
}

func (o *opening) Open(ctx context.Context, docID string) (collabstore.OpenOutcome, collabstore.OperationSession, error) {
	o.mu.Lock()
	o.opened = append(o.opened, docID)
	o.mu.Unlock()
	return o.inner.Open(ctx, docID)
}

// keeping adds the history reads, as a host store that keeps history would.
type keeping struct {
	*opening
	room.LocalJournal
}

func (k keeping) Open(ctx context.Context, docID string) (collabstore.OpenOutcome, collabstore.OperationSession, error) {
	return k.opening.Open(ctx, docID)
}

type observed struct {
	mu    sync.Mutex
	calls []string
	at    []time.Time
}

func (o *observed) Record(_ context.Context, docID, actorID string, at time.Time, kind collabstore.ActivityKind) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.calls = append(o.calls, docID+" "+actorID+" "+kind.String())
	o.at = append(o.at, at)
	return nil
}

func (o *observed) seen() []string {
	o.mu.Lock()
	defer o.mu.Unlock()
	return append([]string(nil), o.calls...)
}

var (
	_ collabstore.OperationStore   = (*opening)(nil)
	_ collabstore.HistoryStore     = keeping{}
	_ collabstore.PurgeStore       = keeping{}
	_ collabstore.ActivityObserver = (*observed)(nil)
)

func nullEndpoint(t *testing.T) string {
	t.Helper()
	endpoint := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			_, _ = io.WriteString(w, "null")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	t.Cleanup(endpoint.Close)
	return endpoint.URL + "/docs"
}

func hostServer(t *testing.T, configure func(*blokserver.Options)) *httptest.Server {
	t.Helper()
	options := blokserver.DefaultOptions()
	options.Auth = new("none")
	options.StorageDirectory = ""
	options.CollabEnabled = true
	options.CollabDirectory = t.TempDir()
	options.DocEndpoint = nullEndpoint(t)
	configure(&options)
	server, err := blokserver.New(options)
	if err != nil {
		t.Fatal(err)
	}
	handler := server.Handler("")
	host := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user := blokserver.User{ID: "u1", Authenticated: true, Write: true}
		handler.ServeHTTP(w, r.WithContext(blokserver.WithUser(r.Context(), user)))
	}))
	t.Cleanup(func() {
		host.Close()
		_ = server.Drain(context.Background())
	})
	return host
}

func edit(t *testing.T, base, doc, key string) *http.Response {
	t.Helper()
	request, _ := http.NewRequest(http.MethodPost, base+"/sync/"+doc+"/edit",
		strings.NewReader(`{"ops":[{"op":"insert","id":"`+key+`","block":{"type":"paragraph","data":{"text":"x"}}}]}`))
	request.Header.Set("Blok-Idempotency-Key", key)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.Copy(io.Discard, response.Body)
	response.Body.Close()
	return response
}

func get(t *testing.T, url string) (int, string) {
	t.Helper()
	response, err := http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	return response.StatusCode, string(body)
}

func localJournal(t *testing.T) room.LocalJournal {
	t.Helper()
	store, err := journal.NewStore(t.TempDir(), journal.StoreOptions{})
	if err != nil {
		t.Fatal(err)
	}
	return room.LocalJournal{Store: store}
}

// T1, T7: UseCollabOperationStore<T> turns the journal on with the host's
// store; history needs a store that also keeps it (T2), as C#'s
// "is ICollabOperationHistoryStore".
func TestAHostOperationStoreTurnsTheJournalOn(t *testing.T) {
	store := &opening{inner: localJournal(t)}
	host := hostServer(t, func(o *blokserver.Options) { o.CollabOperationStore = store })

	response := edit(t, host.URL, "doc", "k1")
	if response.StatusCode != http.StatusNoContent || response.Header.Get("Blok-Doc-Sequence") != "1" {
		t.Fatalf("edit: %d, sequence %q", response.StatusCode, response.Header.Get("Blok-Doc-Sequence"))
	}
	store.mu.Lock()
	opened := strings.Join(store.opened, ",")
	store.mu.Unlock()
	if opened != "doc" {
		t.Fatalf("the host store opened %q", opened)
	}
	if status, body := get(t, host.URL+"/sync/doc/history"); status != http.StatusNotImplemented ||
		body != "history needs a journal that keeps it\n" {
		t.Fatalf("history on a store that keeps none: %d %q", status, body)
	}

	inner := localJournal(t)
	kept := keeping{&opening{inner: inner}, inner}
	withHistory := hostServer(t, func(o *blokserver.Options) { o.CollabOperationStore = kept })
	if response := edit(t, withHistory.URL, "doc", "k1"); response.StatusCode != http.StatusNoContent {
		t.Fatalf("edit: %d", response.StatusCode)
	}
	if status, body := get(t, withHistory.URL+"/sync/doc/history"); status != http.StatusOK || !strings.Contains(body, `"sequence":1`) {
		t.Fatalf("history: %d %q", status, body)
	}
}

// T5, T7: UseCollabActivityObserver<T>; an edit is recorded once it is
// journalled, under the caller's id.
func TestAHostActivityObserverHearsAnEdit(t *testing.T) {
	observer := &observed{}
	host := hostServer(t, func(o *blokserver.Options) {
		o.CollabJournal = true
		o.CollabActivityObserver = observer
	})
	if response := edit(t, host.URL, "doc", "k1"); response.StatusCode != http.StatusNoContent {
		t.Fatalf("edit: %d", response.StatusCode)
	}
	deadline := time.Now().Add(5 * time.Second)
	for len(observer.seen()) == 0 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if got := strings.Join(observer.seen(), ","); got != "doc u1 Edited" {
		t.Fatalf("observed %q", got)
	}
}

// C# hands the host's TimeProvider to the room manager, so activity is
// stamped with the host's clock.
func TestActivityIsStampedWithTheHostClock(t *testing.T) {
	observer := &observed{}
	fixed := time.Date(2001, 2, 3, 4, 5, 6, 0, time.UTC)
	host := hostServer(t, func(o *blokserver.Options) {
		o.CollabJournal = true
		o.CollabActivityObserver = observer
		o.Clock = func() time.Time { return fixed }
	})
	if response := edit(t, host.URL, "doc", "k1"); response.StatusCode != http.StatusNoContent {
		t.Fatalf("edit: %d", response.StatusCode)
	}
	deadline := time.Now().Add(5 * time.Second)
	for len(observer.seen()) == 0 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	observer.mu.Lock()
	defer observer.mu.Unlock()
	if len(observer.at) != 1 || !observer.at[0].Equal(fixed) {
		t.Fatalf("stamped %v, want %v", observer.at, fixed)
	}
}

// failingCheckpoints wraps each session so its checkpoint fails with err.
type failingCheckpoints struct {
	inner room.LocalJournal
	err   error
}

func (f failingCheckpoints) Open(ctx context.Context, docID string) (collabstore.OpenOutcome, collabstore.OperationSession, error) {
	outcome, session, err := f.inner.Open(ctx, docID)
	if session == nil {
		return outcome, nil, err
	}
	return outcome, failingSession{session, f.err}, err
}

type failingSession struct {
	collabstore.OperationSession
	err error
}

func (s failingSession) WriteCheckpoint(context.Context, collabstore.Checkpoint) error { return s.err }

// T4: a host store fails a checkpoint with the same error values the
// built-in journal uses. Unreadable data fails the room, so the next edit
// is refused; any other error is retried and edits go on.
func TestAHostStoresCheckpointErrorDecidesBetweenFailAndRetry(t *testing.T) {
	for _, c := range []struct {
		name   string
		err    error
		status int
	}{
		{"invalid data", &collabstore.InvalidDataError{Message: "unreadable"}, http.StatusServiceUnavailable},
		{"out of range", &collabstore.ArgumentError{Message: "sequence", OutOfRange: true}, http.StatusServiceUnavailable},
		{"fence lost", collabstore.ErrFenceLost, http.StatusServiceUnavailable},
		{"other", errors.New("disk busy"), http.StatusNoContent},
	} {
		t.Run(c.name, func(t *testing.T) {
			store := failingCheckpoints{localJournal(t), c.err}
			host := hostServer(t, func(o *blokserver.Options) { o.CollabOperationStore = store })
			// 64 operations since the last checkpoint publish the next one.
			for i := 1; i <= 64; i++ {
				if response := edit(t, host.URL, "doc", "k"+strconv.Itoa(i)); response.StatusCode != http.StatusNoContent {
					t.Fatalf("edit %d: %d", i, response.StatusCode)
				}
			}
			// The checkpoint is queued behind edit 64, so it runs before this one.
			status := edit(t, host.URL, "doc", "after").StatusCode
			if status != c.status {
				t.Fatalf("the edit after the checkpoint answered %d, want %d", status, c.status)
			}
		})
	}
}

// countingTimers records every timer the rooms arm and never fires one.
type countingTimers struct {
	mu    sync.Mutex
	armed []time.Duration
}

func (c *countingTimers) AfterFunc(d time.Duration, _ func()) func() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.armed = append(c.armed, d)
	return func() bool { return true }
}

// The host's Timers reach the rooms, as a C# TimeProvider in DI does.
func TestTheRoomsArmTheirTimersOnTheHostsTimers(t *testing.T) {
	timers := &countingTimers{}
	host := hostServer(t, func(o *blokserver.Options) {
		o.CollabJournal = true
		o.Timers = timers
	})
	if response := edit(t, host.URL, "doc", "k1"); response.StatusCode != http.StatusNoContent {
		t.Fatalf("edit: %d", response.StatusCode)
	}
	timers.mu.Lock()
	defer timers.mu.Unlock()
	if len(timers.armed) == 0 {
		t.Fatal("no room timer was armed on the host's timers")
	}
}

// The built-in journal takes an update the raised message limit lets in.
func TestTheBuiltInJournalFollowsARaisedMessageLimit(t *testing.T) {
	for _, c := range []struct {
		name   string
		limit  int
		status int
	}{
		{"default", 1 << 20, http.StatusRequestEntityTooLarge},
		{"raised", 4 << 20, http.StatusNoContent},
		{"above what a record holds", 64 << 20, http.StatusNoContent},
	} {
		t.Run(c.name, func(t *testing.T) {
			host := hostServer(t, func(o *blokserver.Options) {
				o.CollabJournal = true
				o.CollabMaxMessageBytes = new(c.limit)
			})
			if response := restoreALargeRemoval(t, host.URL); response.StatusCode != c.status {
				t.Fatalf("restoring 1.5 MiB answered %d, want %d", response.StatusCode, c.status)
			}
		})
	}
}

// restoreALargeRemoval removes 48 blocks of 32000 characters and restores
// them in one update.
func restoreALargeRemoval(t *testing.T, base string) *http.Response {
	t.Helper()
	post := func(path, key, body string) *http.Response {
		request, _ := http.NewRequest(http.MethodPost, base+path, strings.NewReader(body))
		request.Header.Set("Blok-Idempotency-Key", key)
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = io.Copy(io.Discard, response.Body)
		response.Body.Close()
		return response
	}
	text, lineage, removes := strings.Repeat("x", 32_000), "", []string{}
	for batch := range 3 {
		inserts := []string{}
		for n := range 16 {
			id := "b" + strconv.Itoa(batch) + "-" + strconv.Itoa(n)
			inserts = append(inserts, `{"op":"insert","id":"`+id+`","block":{"type":"paragraph","data":{"text":"`+text+`"}}}`)
			removes = append(removes, `{"op":"remove","id":"`+id+`"}`)
		}
		response := post("/sync/doc/edit", "i"+strconv.Itoa(batch), `{"ops":[`+strings.Join(inserts, ",")+`]}`)
		if response.StatusCode != http.StatusNoContent {
			t.Fatalf("insert %d: %d", batch, response.StatusCode)
		}
		lineage = response.Header.Get("Blok-Doc-Lineage")
	}
	if response := post("/sync/doc/edit", "removes", `{"ops":[`+strings.Join(removes, ",")+`]}`); response.StatusCode != http.StatusNoContent {
		t.Fatalf("removes: %d", response.StatusCode)
	}
	return post("/sync/doc/history/"+lineage+"/3/restore", "restore", "")
}
