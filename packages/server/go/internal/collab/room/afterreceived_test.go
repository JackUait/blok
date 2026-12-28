package room

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab"
)

// readingMember has received something that is worked through once gate closes.
type readingMember struct {
	*fakeMember
	gate chan struct{}
}

func (m *readingMember) Received() int64 { return 1 }
func (m *readingMember) WorkedThrough(ctx context.Context, _ int64) error {
	select {
	case <-m.gate:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func reading() *readingMember {
	return &readingMember{fakeMember: &fakeMember{source: collab.SourceClientV2, write: true}, gate: make(chan struct{})}
}

func TestAfterReceivedWaitsThenChangesAndRechecksInOneTurn(t *testing.T) {
	manager, _, _ := newTestManager(t, DefaultOptions(), nil)
	member := reading()
	join(t, manager, "doc", member)
	changed, done := make(chan struct{}), make(chan int, 1)
	go func() {
		closed, err := manager.AfterReceived(context.Background(), "doc", func(context.Context) error {
			member.revoke(nil)
			close(changed)
			return nil
		})
		if err != nil {
			t.Error(err)
		}
		done <- closed
	}()
	select {
	case <-changed:
		t.Fatal("the change ran before what was received")
	case <-time.After(50 * time.Millisecond):
	}
	close(member.gate)
	if closed := <-done; closed != 1 {
		t.Fatalf("%d members were closed, want the one that lost its access", closed)
	}
}

func TestAfterReceivedChangesNothingWhenTheTimeIsOver(t *testing.T) {
	manager, _, _ := newTestManager(t, DefaultOptions(), nil)
	join(t, manager, "doc", reading())
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	_, err := manager.AfterReceived(ctx, "doc", func(context.Context) error {
		t.Error("the change ran")
		return nil
	})
	if !errors.Is(err, ErrStillReceiving) || !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v", err)
	}
}

func TestAfterReceivedChangesNothingWhenTheDocumentStaysBusy(t *testing.T) {
	manager, _, _ := newTestManager(t, DefaultOptions(), nil)
	join(t, manager, "doc", &fakeMember{source: collab.SourceClientV2, write: true})
	busy, free := make(chan struct{}), make(chan struct{})
	first := make(chan struct{})
	defer func() { close(free); <-first }()
	go func() {
		defer close(first)
		_, _ = manager.AfterReceived(context.Background(), "doc", func(context.Context) error { close(busy); <-free; return nil })
	}()
	<-busy
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	_, err := manager.AfterReceived(ctx, "doc", func(context.Context) error { t.Error("the change ran"); return nil })
	if !errors.Is(err, ErrStillReceiving) {
		t.Fatalf("err = %v", err)
	}
}

// A change that failed may still have been made, so the rights are asked again.
func TestAfterReceivedRechecksAfterAFailedChange(t *testing.T) {
	manager, _, _ := newTestManager(t, DefaultOptions(), nil)
	member := &fakeMember{source: collab.SourceClientV2, write: true}
	join(t, manager, "doc", member)
	broken := errors.New("the commit was not answered")
	closed, err := manager.AfterReceived(context.Background(), "doc", func(context.Context) error { member.revoke(nil); return broken })
	if closed != 1 || !errors.Is(err, broken) || errors.Is(err, ErrStillReceiving) {
		t.Fatalf("closed %d, err = %v", closed, err)
	}
}

// The caller may be gone by then, and the change is made.
func TestAfterReceivedRechecksForACallerThatLeft(t *testing.T) {
	manager, _, _ := newTestManager(t, DefaultOptions(), nil)
	member := &fakeMember{source: collab.SourceClientV2, write: true}
	join(t, manager, "doc", member)
	ctx, cancel := context.WithCancel(context.Background())
	closed, err := manager.AfterReceived(ctx, "doc", func(inner context.Context) error {
		cancel()
		member.revoke(nil)
		if _, limited := inner.Deadline(); !limited {
			t.Error("the change has no time limit")
		}
		return inner.Err()
	})
	if closed != 1 || err != nil {
		t.Fatalf("closed %d, err = %v", closed, err)
	}
}

func TestAfterReceivedChangesADocumentThatNobodyHasOpen(t *testing.T) {
	manager, _, _ := newTestManager(t, DefaultOptions(), nil)
	member := &fakeMember{source: collab.SourceClientV2, write: true}
	ran := 0
	closed, err := manager.AfterReceived(context.Background(), "doc", func(context.Context) error {
		ran++
		// Somebody opens it just before the change is made.
		join(t, manager, "doc", member)
		member.revoke(nil)
		return nil
	})
	if ran != 1 || closed != 1 || err != nil {
		t.Fatalf("ran %d times, closed %d, err = %v", ran, closed, err)
	}
	if _, err := manager.AfterReceived(context.Background(), "", func(context.Context) error { return nil }); !errors.Is(err, ErrEmptyDocID) {
		t.Fatalf("an empty id: %v", err)
	}
}
