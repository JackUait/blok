package blokagent

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/room"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
)

// A command is planned with the room free. planHook runs its step inside a
// plan, so these tests hold a plan open for as long as they need.

type planHook struct {
	inner invoker
	mu    sync.Mutex
	plans []string
	// step gets the number of the plan, from 1, before the bundle runs.
	step func(plan int, input string)
}

func (h *planHook) Invoke(ctx context.Context, op, input string, timeout *time.Duration) (string, error) {
	if op == "agentExecute" {
		h.mu.Lock()
		h.plans = append(h.plans, input)
		plan, step := len(h.plans), h.step
		h.mu.Unlock()
		if step != nil {
			step(plan, input)
		}
		if err := ctx.Err(); err != nil {
			return "", err
		}
	}
	return h.inner.Invoke(ctx, op, input, timeout)
}

func (h *planHook) count() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.plans)
}

func newHookedRoom(t *testing.T, noJournal bool) (*testRoom, *planHook) {
	t.Helper()
	hook := &planHook{}
	r := newTestRoom(t, noJournal, func(inner invoker) invoker { hook.inner = inner; return hook })
	r.docs.hold("d", historySeed)
	return r, hook
}

// stuck only bounds the failing case: an edit that waits for the plan to end.
const stuck = 30 * time.Second

func peerWrites(t *testing.T, r *testRoom, id, text string) error {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), stuck)
	defer cancel()
	edit, err := r.manager.Edit(ctx, "d", []convert.EditOp{convert.Update{ID: id, Data: mustParse(t, `{"text":"`+text+`"}`)}},
		newGUID(), make([]byte, 32), "human-2", nil)
	if err != nil {
		return err
	}
	if edit.Status != room.EditApplied {
		return errors.New("peer edit " + edit.Status.String())
	}
	return nil
}

func textOf(t *testing.T, r *testRoom, id string) string {
	t.Helper()
	for _, block := range records(lookup(r.export(t, "d"), "blocks")) {
		if found, _ := idOf(block); found == id {
			var out strings.Builder
			for _, segment := range records(lookup(lookup(block, "data"), "text")) {
				value, _ := stringOf(lookup(segment, "text"))
				out.WriteString(value)
			}
			return out.String()
		}
	}
	return "<no block>"
}

func changeOf(t *testing.T, head string) uint64 {
	t.Helper()
	parsed := parseHeadText(head)
	if parsed == nil {
		t.Fatalf("head %q", head)
	}
	return parsed.Sequence
}

func TestAnEditLandsWhileACommandIsPlanned(t *testing.T) {
	for _, noJournal := range []bool{false, true} {
		t.Run(fmt.Sprintf("journal %v", !noJournal), func(t *testing.T) {
			r, hook := newHookedRoom(t, noJournal)
			r.export(t, "d")
			hook.step = func(plan int, _ string) {
				if plan == 1 {
					if err := peerWrites(t, r, "q", "Peer"); err != nil {
						t.Errorf("the edit waited for the plan: %v", err)
					}
				}
			}
			okIn(t, r, "d", insertBatch("a", "Agent"))
			if got := ids(t, r, "d"); got != "p,q,a" {
				t.Errorf("blocks %s", got)
			}
			if textOf(t, r, "q") != "Peer" || textOf(t, r, "a") != "Agent" {
				t.Errorf("q %q, a %q", textOf(t, r, "q"), textOf(t, r, "a"))
			}
			if hook.count() != 2 || !strings.Contains(hook.plans[1], "Peer") {
				t.Errorf("%d plans; the last must read the edit", hook.count())
			}
		})
	}
}

func TestACommandIsPlannedOnceOnAQuietPage(t *testing.T) {
	r, hook := newHookedRoom(t, false)
	before := changeOf(t, r.head(t, "d"))
	execution := okIn(t, r, "d", insertBatch("a", "Agent"))
	if hook.count() != 1 || changeOf(t, execution.Revision) != before+1 {
		t.Fatalf("%d plans, revision %s after sequence %d", hook.count(), execution.Revision, before)
	}
}

// After the last free plan the room is held, so a busy page cannot starve a
// command: the edit made during that plan lands right after it.
func TestABusyPageCannotStarveACommand(t *testing.T) {
	r, hook := newHookedRoom(t, false)
	before := changeOf(t, r.head(t, "d"))
	late := make(chan error, 1)
	hook.step = func(plan int, _ string) {
		text := fmt.Sprintf("Peer %d", plan)
		if plan <= room.MaxFreePlans {
			if err := peerWrites(t, r, "q", text); err != nil {
				t.Errorf("plan %d held the room: %v", plan, err)
			}
			return
		}
		go func() { late <- peerWrites(t, r, "q", text) }()
	}
	execution := okIn(t, r, "d", insertBatch("a", "Agent"))
	if hook.count() != room.MaxFreePlans+1 {
		t.Fatalf("%d plans, want %d", hook.count(), room.MaxFreePlans+1)
	}
	if err := <-late; err != nil {
		t.Fatal(err)
	}
	if got, want := changeOf(t, execution.Revision), before+room.MaxFreePlans+1; got != want {
		t.Fatalf("the command is change %d, want %d", got, want)
	}
	if got, want := changeOf(t, r.head(t, "d")), before+room.MaxFreePlans+2; got != want {
		t.Fatalf("head %d, want %d: each change once", got, want)
	}
	if ids(t, r, "d") != "p,q,a" || textOf(t, r, "q") != fmt.Sprintf("Peer %d", room.MaxFreePlans+1) {
		t.Fatalf("blocks %s, q %q", ids(t, r, "d"), textOf(t, r, "q"))
	}
}

func TestAnExpectedRevisionRefusesABatchThePageMovedPast(t *testing.T) {
	r, hook := newHookedRoom(t, false)
	head := r.head(t, "d")
	hook.step = func(plan int, _ string) {
		if plan == 1 {
			if err := peerWrites(t, r, "q", "Peer"); err != nil {
				t.Errorf("the edit waited for the plan: %v", err)
			}
		}
	}
	batch := `{"expectRevision":"` + head + `","commands":[{"name":"text.replace","args":{"id":"p","with":"Agent"}}]}`
	execution, code := runIn(t, r, "d", batch, roomAgent)
	if code != "STALE" || textOf(t, r, "p") != "Hello" {
		t.Fatalf("code %q, p %q", code, textOf(t, r, "p"))
	}
	if now := r.head(t, "d"); execution.Revision != now || changeOf(t, now) != changeOf(t, head)+1 {
		t.Fatalf("revision %s, head %s, was %s", execution.Revision, now, head)
	}
}

func TestAReadAnswersWithTheRevisionItRead(t *testing.T) {
	r, hook := newHookedRoom(t, false)
	head := r.head(t, "d")
	hook.step = func(int, string) {
		if err := peerWrites(t, r, "q", "Peer"); err != nil {
			t.Errorf("the edit waited for the read: %v", err)
		}
	}
	execution := okIn(t, r, "d", `{"commands":[{"name":"doc.read","args":{}}]}`)
	if execution.Revision != head || strings.Contains(execution.ResultJSON, "Peer") || hook.count() != 1 {
		t.Fatalf("revision %s, want %s, after %d plans: %s", execution.Revision, head, hook.count(), execution.ResultJSON)
	}
}

func TestACancelDuringThePlanWritesNothing(t *testing.T) {
	r, hook := newHookedRoom(t, false)
	head := r.head(t, "d")
	ctx, cancel := context.WithCancel(context.Background())
	hook.step = func(int, string) { cancel() }
	if _, err := r.executor.ExecuteInRoom(ctx, "d", insertBatch("a", "Agent"), roomAgent, nil); !errors.Is(err, context.Canceled) {
		t.Fatalf("err %v", err)
	}
	hook.step = nil
	if now := r.head(t, "d"); now != head {
		t.Fatalf("head %s, was %s", now, head)
	}
	okIn(t, r, "d", insertBatch("b", "Next"))
}

func TestAResetDuringThePlanPlansOnTheNewRoom(t *testing.T) {
	r, hook := newHookedRoom(t, false)
	old := parseHeadText(r.head(t, "d")).Lineage
	hook.step = func(plan int, _ string) {
		if plan == 1 {
			ctx, cancel := context.WithTimeout(context.Background(), stuck)
			defer cancel()
			if _, err := r.manager.Reset(ctx, "d"); err != nil {
				t.Errorf("the reset waited for the plan: %v", err)
			}
		}
	}
	execution := okIn(t, r, "d", insertBatch("a", "Agent"))
	if parseHeadText(execution.Revision).Lineage == old || hook.count() != 2 || ids(t, r, "d") != "p,q,a" {
		t.Fatalf("revision %s, %d plans, blocks %s", execution.Revision, hook.count(), ids(t, r, "d"))
	}
	okIn(t, r, "d", undoBatch)
	if got := ids(t, r, "d"); got != "p,q" {
		t.Fatalf("blocks after undo %s", got)
	}
}

func TestUndoOfAReplannedCommandKeepsTheOtherEdit(t *testing.T) {
	r, hook := newHookedRoom(t, false)
	r.export(t, "d")
	hook.step = func(plan int, _ string) {
		if plan == 1 {
			if err := peerWrites(t, r, "q", "Peer"); err != nil {
				t.Errorf("the edit waited for the plan: %v", err)
			}
		}
	}
	okIn(t, r, "d", `{"commands":[{"name":"text.replace","args":{"id":"p","with":"Agent"}}]}`)
	hook.step = nil
	for _, step := range []struct{ batch, p string }{{undoBatch, "Hello"}, {redoBatch, "Agent"}} {
		okIn(t, r, "d", step.batch)
		if textOf(t, r, "p") != step.p || textOf(t, r, "q") != "Peer" {
			t.Fatalf("p %q, want %q; q %q", textOf(t, r, "p"), step.p, textOf(t, r, "q"))
		}
	}
}

// An undo sent while a command is planned takes that command back, as when
// both waited for the room.
func TestAnUndoWaitsForTheCommandBeforeIt(t *testing.T) {
	r, hook := newHookedRoom(t, false)
	okIn(t, r, "d", insertBatch("a", "First"))
	type answer struct {
		execution Execution
		err       error
	}
	undone := make(chan answer, 1)
	gated := make(chan struct{})
	hook.step = func(_ int, input string) {
		if strings.Contains(input, "history.undo") {
			close(gated)
			return
		}
		if len(undone) > 0 {
			return
		}
		go func() {
			execution, err := r.executor.ExecuteInRoom(context.Background(), "d", undoBatch, roomAgent, nil)
			undone <- answer{execution, err}
		}()
		<-gated
		// An undo that does not wait answers here.
		select {
		case early := <-undone:
			t.Errorf("the undo passed the command: %s", early.execution.ResultJSON)
			undone <- early
		case <-time.After(300 * time.Millisecond):
		}
	}
	okIn(t, r, "d", insertBatch("b", "Second"))
	if got := <-undone; got.err != nil || !strings.Contains(got.execution.ResultJSON, `"ok":true`) {
		t.Fatalf("%v %s", got.err, got.execution.ResultJSON)
	}
	if got := ids(t, r, "d"); got != "p,q,a" {
		t.Fatalf("blocks %s", got)
	}
}

// Run with -race.
func TestCommandsAndEditsAtOnceEachLandOnce(t *testing.T) {
	r, _ := newHookedRoom(t, false)
	before := changeOf(t, r.head(t, "d"))
	const people, edits, commands = 4, 10, 5
	var wg sync.WaitGroup
	for p := range people {
		wg.Go(func() {
			for n := range edits {
				id := fmt.Sprintf("e%d-%d", p, n)
				after := "p"
				block, err := jsjson.ParseNode([]byte(`{"type":"paragraph","data":{"text":"`+id+`"}}`), jsjson.Options{MaxDepth: 64})
				if err != nil {
					t.Error(err)
					return
				}
				edit, err := r.manager.Edit(context.Background(), "d", []convert.EditOp{convert.Insert{ID: id, Block: block, After: &after}},
					newGUID(), make([]byte, 32), "human", nil)
				if err != nil || edit.Status != room.EditApplied {
					t.Errorf("%s: %v %v", id, edit.Status, err)
				}
			}
		})
	}
	for n := range commands {
		wg.Go(func() {
			execution, err := r.executor.ExecuteInRoom(context.Background(), "d", insertBatch(fmt.Sprintf("c%d", n), "Agent"), roomAgent, nil)
			if err != nil || !strings.Contains(execution.ResultJSON, `"ok":true`) {
				t.Errorf("command %d: %v %s", n, err, execution.ResultJSON)
			}
		})
	}
	wg.Wait()
	if got, want := changeOf(t, r.head(t, "d")), before+people*edits+commands; got != want {
		t.Errorf("head %d, want %d", got, want)
	}
	seen := map[string]int{}
	for _, id := range strings.Split(ids(t, r, "d"), ",") {
		seen[id]++
	}
	if len(seen) != 2+people*edits+commands {
		t.Errorf("%d blocks", len(seen))
	}
	for id, n := range seen {
		if n != 1 {
			t.Errorf("%s is there %d times", id, n)
		}
	}
	for range commands {
		okIn(t, r, "d", undoBatch)
	}
	if left := ids(t, r, "d"); strings.Contains(left, "c") || strings.Count(left, "e") != people*edits {
		t.Errorf("after undo %s", left)
	}
}
