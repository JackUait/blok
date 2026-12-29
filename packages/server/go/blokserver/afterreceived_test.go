package blokserver

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/wire"
)

// operation sends one update without waiting for the answer.
func (p *peer) operation(id string, update []byte) {
	p.t.Helper()
	p.send(wire.Operation{Lineage: p.lineage, OperationID: id, Update: update})
}

// busy keeps the document from serving anything until release, or the end of
// the test.
func (a *limitedApp) busy() (release func()) {
	entered, free, left := make(chan struct{}), make(chan struct{}), make(chan struct{})
	go func() {
		defer close(left)
		_, _ = a.server.AfterReceived(context.Background(), "doc", func(context.Context) error { close(entered); <-free; return nil })
	}()
	<-entered
	release = sync.OnceFunc(func() { close(free); <-left })
	a.t.Cleanup(release)
	return release
}

// Words that came before a right was taken away are kept, also those that
// still wait behind a busy document. What comes later is refused.
func TestAfterReceivedKeepsWhatCameBeforeARightWasTakenAway(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	ben := a.join("ben", "blok-sync.v2")
	a.hook.set(func() { a.hook.limited = nil })
	if _, err := a.server.RecheckAccess(context.Background(), "doc"); err != nil {
		t.Fatal(err)
	}
	release := a.busy()
	// ben may change the database now. Each message fills more than one read of the socket.
	big := strings.Repeat("w", 9000)
	send := func(title string) string {
		ben.next++
		id := fmt.Sprintf("%016x%016x", ben.doc.ClientID(), ben.next)
		update := ben.ops(fmt.Sprintf(`[{"op":"update","id":"base","data":{"title":"%s","schema":[],"views":[]}}]`, title+big))
		ben.operation(id, update)
		return id
	}
	want := map[string]string{}
	for i := range 5 {
		want[send(fmt.Sprintf("early%d-", i))] = ""
	}
	time.Sleep(200 * time.Millisecond)
	done := make(chan error, 1)
	go func() {
		_, err := a.server.AfterReceived(context.Background(), "doc", func(context.Context) error {
			want[send("late-")] = "change-not-allowed"
			time.Sleep(200 * time.Millisecond)
			a.hook.set(func() { a.hook.limited = map[string]bool{"ben": true} })
			return nil
		})
		done <- err
	}()
	time.Sleep(200 * time.Millisecond)
	release()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for len(got) < len(want) {
		switch m := ben.read().(type) {
		case wire.Acknowledgement:
			got[m.OperationID] = ""
		case wire.Rejection:
			got[m.OperationID] = m.Code
		}
	}
	for id, code := range want {
		if got[id] != code {
			t.Errorf("message %s was answered %q, want %q", id[16:], got[id], code)
		}
	}
	document, _ := a.state()
	if !strings.Contains(document, "early4-") || strings.Contains(document, "late-") {
		t.Errorf("the document has the wrong title: %.200s", document)
	}
}

func TestAfterReceivedNeedsCollaboration(t *testing.T) {
	s, err := New(DefaultOptions())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.AfterReceived(context.Background(), "doc", func(context.Context) error { return nil }); !errors.Is(err, ErrCollabDisabled) {
		t.Fatalf("err = %v", err)
	}
}

// A client that is gone cannot hold a change up, whatever it left unread.
func TestAfterReceivedDoesNotWaitForAConnectionThatEnded(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	ada := a.join("ada", "blok-sync.v2")
	release := a.busy()
	for i := range 3 {
		ada.operation(fmt.Sprintf("%032x", i+1), ada.ops(fmt.Sprintf(`[{"op":"update","id":"base","data":{"title":"%d%s","schema":[],"views":[]}}]`, i, strings.Repeat("w", 9000))))
	}
	time.Sleep(100 * time.Millisecond)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		_, err := a.server.AfterReceived(ctx, "doc", func(context.Context) error { return nil })
		done <- err
	}()
	time.Sleep(100 * time.Millisecond)
	_ = ada.conn.Close()
	time.Sleep(100 * time.Millisecond)
	release()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}
