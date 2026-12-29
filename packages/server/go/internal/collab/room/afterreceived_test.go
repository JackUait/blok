package room

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/wire"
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

// checkedMember answers its access check with check, once that is set.
type checkedMember struct {
	*fakeMember
	check func(ctx context.Context) (bool, error)
}

func (m *checkedMember) RecheckAccess(ctx context.Context) (bool, error) {
	if m.check == nil {
		return m.fakeMember.RecheckAccess(ctx)
	}
	return m.check(ctx)
}

func writer() *fakeMember { return &fakeMember{source: collab.SourceClientV1, write: true} }

// assertWritesNothing: what the member still sends reaches nobody.
func assertWritesNothing(t *testing.T, manager *Manager, membership collab.Membership) {
	t.Helper()
	later := writer()
	join(t, manager, "doc", later)
	_ = membership.Receive(context.Background(), syncFrame(t, wire.SyncUpdate{Update: clientUpdate(t, 9, "stolen")}))
	manager.Settle()
	for _, message := range later.messages(t) {
		if _, relayed := message.(wire.SyncUpdate); relayed {
			t.Fatal("a member that lost its right wrote")
		}
	}
}

func assertCloses(t *testing.T, member *fakeMember, want ...collab.CloseReason) {
	t.Helper()
	if got := member.closed(); !slices.Equal(got, want) {
		t.Fatalf("closes = %v, want %v", got, want)
	}
}

// One check that does not end in time must not keep the members after it in
// the document unchecked.
func TestAfterReceivedClosesEverybodyItCouldNotCheckInTime(t *testing.T) {
	hanging := map[string]func(gate chan struct{}) func(context.Context) (bool, error){
		"a check that ends with its context": func(chan struct{}) func(context.Context) (bool, error) {
			return func(ctx context.Context) (bool, error) { <-ctx.Done(); return false, ctx.Err() }
		},
		"a check that ignores its context": func(gate chan struct{}) func(context.Context) (bool, error) {
			return func(context.Context) (bool, error) { <-gate; return true, nil }
		},
	}
	for name, hang := range hanging {
		for _, opened := range []bool{false, true} {
			if opened {
				name += ", in a document opened meanwhile"
			}
			t.Run(name, func(t *testing.T) {
				t.Parallel()
				manager, _, _ := newTestManager(t, DefaultOptions(), nil)
				gate := make(chan struct{})
				slow, lost := &checkedMember{fakeMember: writer()}, writer()
				var membership collab.Membership
				enter := func() {
					join(t, manager, "doc", slow)
					membership = join(t, manager, "doc", lost)
				}
				if !opened {
					enter()
				}
				type answer struct {
					closed int
					err    error
				}
				done := make(chan answer, 1)
				go func() {
					closed, err := manager.AfterReceived(context.Background(), "doc", func(context.Context) error {
						if opened {
							enter()
						}
						slow.check = hang(gate)
						lost.revoke(nil)
						return nil
					})
					done <- answer{closed, err}
				}()
				var got answer
				select {
				case got = <-done:
					close(gate)
				case <-time.After(3 * changeLimit):
					close(gate)
					t.Fatal("the time limit did not end the check")
				}
				if got.closed != 2 || !errors.Is(got.err, context.DeadlineExceeded) || errors.Is(got.err, ErrStillReceiving) {
					t.Fatalf("closed %d, err = %v; want 2 and the ended time", got.closed, got.err)
				}
				assertCloses(t, slow.fakeMember, collab.CloseAccessUnknown)
				assertCloses(t, lost, collab.CloseAccessUnknown)
				assertWritesNothing(t, manager, membership)
			})
		}
	}
}

func TestAfterReceivedGoesOnAfterACheckThatFails(t *testing.T) {
	for name, check := range map[string]func(context.Context) (bool, error){
		"an error": func(context.Context) (bool, error) { return false, errors.New("the policy failed") },
		"a panic":  func(context.Context) (bool, error) { panic("the policy failed") },
	} {
		t.Run(name, func(t *testing.T) {
			manager, _, _ := newTestManager(t, DefaultOptions(), nil)
			failing, lost, allowed := &checkedMember{fakeMember: writer()}, writer(), writer()
			join(t, manager, "doc", failing)
			membership := join(t, manager, "doc", lost)
			join(t, manager, "doc", allowed)
			closed, err := manager.AfterReceived(context.Background(), "doc", func(context.Context) error {
				failing.check = check
				lost.revoke(nil)
				return nil
			})
			if closed != 2 || err != nil {
				t.Fatalf("closed %d, err = %v; want 2", closed, err)
			}
			assertCloses(t, failing.fakeMember, collab.CloseAccessUnknown)
			assertCloses(t, lost, collab.CloseForbidden)
			assertCloses(t, allowed)
			assertWritesNothing(t, manager, membership)
		})
	}
}

func TestAfterReceivedClosesNobodyWhoseCheckIsFine(t *testing.T) {
	manager, _, _ := newTestManager(t, DefaultOptions(), nil)
	first, second := writer(), writer()
	join(t, manager, "doc", first)
	join(t, manager, "doc", second)
	closed, err := manager.AfterReceived(context.Background(), "doc", func(context.Context) error { return nil })
	if closed != 0 || err != nil {
		t.Fatalf("closed %d, err = %v; want 0", closed, err)
	}
	assertCloses(t, first)
	assertCloses(t, second)
}

// The time limit is for the checks. A document that is busy for longer must
// not keep its members unchecked.
func TestAfterReceivedWaitsForABusyDocumentOpenedMeanwhile(t *testing.T) {
	t.Parallel()
	manager, _, _ := newTestManager(t, DefaultOptions(), nil)
	entered, gate, joined := make(chan struct{}), make(chan struct{}), make(chan struct{})
	lost, joining := writer(), &checkedMember{fakeMember: writer()}
	joining.check = func(context.Context) (bool, error) { close(entered); <-gate; return true, nil }
	var membership collab.Membership
	closed, err := manager.AfterReceived(context.Background(), "doc", func(context.Context) error {
		membership = join(t, manager, "doc", lost)
		lost.revoke(nil)
		// Its access check holds the document.
		go func() {
			defer close(joined)
			_, _ = manager.Join(context.Background(), "doc", joining)
		}()
		<-entered
		time.AfterFunc(changeLimit+500*time.Millisecond, func() {
			joining.check = nil
			close(gate)
		})
		return nil
	})
	<-joined
	if closed != 1 || err != nil {
		t.Fatalf("closed %d, err = %v; want 1", closed, err)
	}
	assertCloses(t, lost, collab.CloseForbidden)
	assertWritesNothing(t, manager, membership)
}
