package room

import (
	"context"
	"errors"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/auth"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

func waitingCommands(m *Manager) int {
	m.mu.Lock()
	defer m.mu.Unlock()
	line := m.commands[histDoc]
	if line == nil {
		return 0
	}
	return line.users - 1
}

func untilWaiting(t *testing.T, m *Manager, want int) {
	t.Helper()
	for deadline := time.Now().Add(20 * time.Second); waitingCommands(m) != want; {
		if time.Now().After(deadline) {
			t.Fatalf("%d commands wait, want %d", waitingCommands(m), want)
		}
		time.Sleep(time.Millisecond)
	}
}

func runCommand(ctx context.Context, m *Manager, plan func(context.Context) ([]convert.EditOp, error)) (EditResult, error) {
	read := func(context.Context, *yjs.Doc, *Receipt) error { return nil }
	return m.AgentCommand(ctx, histDoc, Command{Read: read, Plan: plan}, histID(), make([]byte, 32), "bot", nil, nil, nil)
}

func TestCommandsOnOneDocRunInArrivalOrder(t *testing.T) {
	b := histNewBench(t)
	manager := b.manager(t, Options{})
	histBlocks(t, manager)

	release := make(chan struct{})
	planning := make(chan struct{})
	var once sync.Once
	order := make(chan string, 8)
	done := make(chan error, 3)
	start := func(name string, first bool) {
		go func() {
			result, err := runCommand(context.Background(), manager, func(context.Context) ([]convert.EditOp, error) {
				order <- name
				if first {
					once.Do(func() { close(planning) })
					<-release
				}
				return []convert.EditOp{histUpdate(t, "a", name)}, nil
			})
			if err == nil && result.Status != EditApplied {
				err = errors.New(result.Status.String())
			}
			done <- err
		}()
	}
	start("one", true)
	<-planning
	start("two", false)
	untilWaiting(t, manager, 1)
	start("three", false)
	untilWaiting(t, manager, 2)
	// A person is not in that line.
	histEditOps(t, manager, []convert.EditOp{histInsert(t, "b", "person", "a")}, "u1")
	if len(order) != 1 {
		t.Fatal("a command was planned before the one ahead of it applied")
	}
	// The person's edit makes "one" plan again.
	close(release)
	for range 3 {
		if err := <-done; err != nil {
			t.Fatal(err)
		}
	}
	close(order)
	var got []string
	for name := range order {
		got = append(got, name)
	}
	if !slices.Equal(got, []string{"one", "one", "two", "three"}) {
		t.Fatalf("plans %v", got)
	}
	manager.mu.Lock()
	defer manager.mu.Unlock()
	if len(manager.commands) != 0 {
		t.Fatalf("%d lines are left", len(manager.commands))
	}
}

func TestACancelledWaiterLeavesTheLine(t *testing.T) {
	b := histNewBench(t)
	manager := b.manager(t, Options{})
	leave, err := manager.QueueCommand(context.Background(), histDoc)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	gone := make(chan error, 1)
	go func() {
		_, err := runCommand(ctx, manager, func(context.Context) ([]convert.EditOp, error) {
			t.Error("a cancelled command was planned")
			return nil, nil
		})
		gone <- err
	}()
	untilWaiting(t, manager, 1)
	cancel()
	if err := <-gone; !errors.Is(err, context.Canceled) {
		t.Fatalf("err %v", err)
	}
	untilWaiting(t, manager, 0)
	leave()
	next, err := manager.QueueCommand(context.Background(), histDoc)
	if err != nil {
		t.Fatal(err)
	}
	next()
}

func TestARefusedPlanAnswersAsAPlanInTheLaneDoes(t *testing.T) {
	b := histNewBench(t)
	manager := b.manager(t, Options{})
	other := errors.New("other")
	for _, row := range []struct {
		err    error
		status EditStatus
	}{
		{&convert.EditError{Message: "no"}, EditInvalid},
		{&convert.TransientError{Message: "later"}, EditOverloaded},
		{other, 0},
	} {
		plan := func(context.Context) ([]convert.EditOp, error) { return nil, row.err }
		free, freeErr := runCommand(context.Background(), manager, plan)
		held, heldErr := manager.AgentEdit(context.Background(), histDoc, func(context.Context, *yjs.Doc) ([]convert.EditOp, error) {
			return nil, row.err
		}, histID(), make([]byte, 32), "bot", nil, nil, nil)
		if free.Status != row.status || held.Status != row.status || !errors.Is(freeErr, heldErr) || (row.err == other) != (freeErr != nil) {
			t.Errorf("%v: free %v %v, held %v %v", row.err, free.Status, freeErr, held.Status, heldErr)
		}
	}
}

// A plan of a big document can outlast the linger of a room nobody has
// joined. A room that unloads meanwhile comes back as another doc, and every
// plan is then thrown away.
func TestARoomStaysLoadedWhileACommandIsPlanned(t *testing.T) {
	b := histNewBench(t)
	manager := b.manager(t, OptionsWith(func(o *Options) { o.EvictionLinger = 20 * time.Millisecond }))
	histBlocks(t, manager)
	plans := 0
	result, err := runCommand(context.Background(), manager, func(context.Context) ([]convert.EditOp, error) {
		plans++
		time.Sleep(200 * time.Millisecond)
		return []convert.EditOp{histUpdate(t, "a", "bot")}, nil
	})
	if err != nil || result.Status != EditApplied {
		t.Fatalf("%v %v after %d plans", result.Status, err, plans)
	}
	if plans != 1 {
		t.Fatalf("%d plans for one command", plans)
	}
	for deadline := time.Now().Add(20 * time.Second); manager.LiveRoomCount() != 0; {
		if time.Now().After(deadline) {
			t.Fatal("the room never unloads after the command")
		}
		time.Sleep(time.Millisecond)
	}
}

// The host takes the agent's right away while its command is planned: the
// room is not unloaded for it, and the plan is judged by the new right.
func TestARightTakenAwayWhileACommandIsPlannedRefusesIt(t *testing.T) {
	b := histNewBench(t)
	manager := b.manager(t, OptionsWith(func(o *Options) { o.EvictionLinger = 20 * time.Millisecond }))
	histBlocks(t, manager)
	var mayWrite atomic.Bool
	mayWrite.Store(true)
	ctx := WithChangeCheck(context.Background(), func(*auth.Change) bool { return mayWrite.Load() })
	takeAway := false
	plans := 0
	run := func(text string) EditResult {
		t.Helper()
		result, err := runCommand(ctx, manager, func(context.Context) ([]convert.EditOp, error) {
			plans++
			if takeAway {
				if _, err := manager.AfterReceived(context.Background(), histDoc, func(context.Context) error {
					mayWrite.Store(false)
					return nil
				}); err != nil {
					t.Error(err)
				}
			}
			time.Sleep(100 * time.Millisecond)
			return []convert.EditOp{histUpdate(t, "a", text)}, nil
		})
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	if result := run("allowed"); result.Status != EditApplied || plans != 1 {
		t.Fatalf("%v after %d plans", result.Status, plans)
	}
	takeAway = true
	if result := run("late"); result.Status != EditForbidden || plans != 2 {
		t.Fatalf("%v after %d plans in all", result.Status, plans)
	}
	mayWrite.Store(true)
	takeAway = false
	if result := run("again"); result.Status != EditApplied || plans != 3 {
		t.Fatalf("%v after %d plans in all", result.Status, plans)
	}
}
