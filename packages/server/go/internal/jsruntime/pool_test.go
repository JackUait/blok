package jsruntime

import (
	"context"
	"errors"
	"fmt"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/dop251/goja"
)

// Each engine counts its own calls, so a test can tell reuse from a rebuild.
const countingScript = `
let calls = 0;
let open = 0;
globalThis.blokServerInvoke = async function (operation, input) {
  calls += 1;
  switch (operation) {
    case 'count': return String(calls);
    case 'spin': for (;;) {}
    case 'spinFor': { const until = Date.now() + Number(input); while (Date.now() < until) {} return 'ok'; }
    case 'throwError': throw new Error('the bundle itself broke');
    case 'throwTypeError': throw new TypeError('not a document');
    case 'throwSyntaxError': JSON.parse('not json');
    case 'throwRangeError': throw new RangeError('out of range');
    case 'throwString': throw 'bare';
    case 'pending': return new Promise(() => {});
    case 'awaitThenSpin': await null; for (;;) {}
    case 'recurse': { const r = (d) => d === 0 ? 0 : r(d - 1) + 1; return String(r(1000000)); }
    case 'catchRecursion': { try { const r = (d) => d === 0 ? 0 : r(d - 1) + 1; return String(r(1000000)); } catch (e) { return 'caught ' + e.name; } }
    case 'guardedRecurse': { const r = (d) => { open += 1; try { return d === 0 ? 0 : r(d - 1) + 1; } finally { open -= 1; } }; return String(r(1000000)); }
    case 'open': return String(open);
    case 'grow': { const kept = []; for (;;) { kept.push({ a: [1, 2, 3, 4, 5, 6, 7, 8] }); } }
    default: return 'ok';
  }
};`

func newCountingPool(t *testing.T, size int, timeout time.Duration, budget int64) *Pool {
	t.Helper()
	p, err := newPoolFromSource(countingScript, size, timeout, budget)
	if err != nil {
		t.Fatalf("newPoolFromSource: %v", err)
	}
	return p
}

func invoke(t *testing.T, p *Pool, op, input string) (string, error) {
	t.Helper()
	return p.Invoke(context.Background(), op, input, nil)
}

func wantKind(t *testing.T, err error, kind Kind) {
	t.Helper()
	var failure *Failure
	if !errors.As(err, &failure) {
		t.Fatalf("err = %v (%T), want a *Failure of kind %d", err, err, kind)
	}
	if failure.Kind != kind {
		t.Fatalf("kind = %d, want %d (err %v)", failure.Kind, kind, err)
	}
}

func wantCount(t *testing.T, p *Pool, want string) {
	t.Helper()
	got, err := invoke(t, p, "count", "")
	if err != nil {
		t.Fatalf("count: %v", err)
	}
	if got != want {
		t.Fatalf("count = %s, want %s", got, want)
	}
}

func TestTimesOutInsteadOfHanging(t *testing.T) {
	p := newCountingPool(t, 1, 200*time.Millisecond, 0)
	start := time.Now()
	_, err := invoke(t, p, "spin", "")
	wantKind(t, err, KindTimedOut)
	if elapsed := time.Since(start); elapsed > 2*time.Second {
		t.Fatalf("took %v", elapsed)
	}
}

func TestTimesOutInsideTheJobQueue(t *testing.T) {
	p := newCountingPool(t, 1, 200*time.Millisecond, 0)
	_, err := invoke(t, p, "awaitThenSpin", "")
	wantKind(t, err, KindTimedOut)
}

// The pool is fixed size: a slot that is not refilled leaves later callers waiting forever.
func TestKeepsServingAfterATimeoutAndReplacesTheEngine(t *testing.T) {
	p := newCountingPool(t, 1, 200*time.Millisecond, 0)
	for range 3 {
		_, err := invoke(t, p, "spin", "")
		wantKind(t, err, KindTimedOut)
		// A fresh engine: its count starts again.
		wantCount(t, p, "1")
	}
}

func TestAPerCallTimeoutReplacesTheDefaultForThatCallOnly(t *testing.T) {
	p := newCountingPool(t, 1, 200*time.Millisecond, 0)
	got, err := p.Invoke(context.Background(), "spinFor", "600", new(30*time.Second))
	if err != nil || got != "ok" {
		t.Fatalf("long call = %q, %v", got, err)
	}
	_, err = invoke(t, p, "spinFor", "600")
	wantKind(t, err, KindTimedOut)
}

func TestAPerCallTimeoutCanBeShorterThanTheDefault(t *testing.T) {
	p := newCountingPool(t, 1, 0, 0)
	_, err := p.Invoke(context.Background(), "spinFor", "600", new(200*time.Millisecond))
	wantKind(t, err, KindTimedOut)
}

func TestRefusesAPerCallTimeoutBelowTheFloor(t *testing.T) {
	p := newCountingPool(t, 1, 0, 0)
	for _, timeout := range []time.Duration{time.Millisecond, -time.Second, 0} {
		_, err := p.Invoke(context.Background(), "count", "", &timeout)
		var constraint *ConstraintError
		if !errors.As(err, &constraint) || constraint.Param != "timeout" {
			t.Fatalf("timeout %v: err = %v, want a timeout ConstraintError", timeout, err)
		}
	}
	// Refused before an engine was taken.
	wantCount(t, p, "1")
}

// A deadline that fires just as a call ends must not stop the next call on
// the same engine.
func TestALateDeadlineNeverStopsTheNextCall(t *testing.T) {
	p := newCountingPool(t, 1, MinimumTimeout, 0)
	for attempt := range 40 {
		spin := fmt.Sprint(90 + attempt%20)
		if _, err := invoke(t, p, "spinFor", spin); err != nil {
			wantKind(t, err, KindTimedOut)
		}
		if _, err := invoke(t, p, "count", ""); err != nil {
			t.Fatalf("attempt %d: the next call failed: %v", attempt, err)
		}
	}
}

func TestClassifiesJavaScriptErrorsAndKeepsTheEngine(t *testing.T) {
	cases := []struct {
		op   string
		kind Kind
	}{
		{"throwError", KindUnknown},
		{"throwTypeError", KindInvalidDocument},
		{"throwSyntaxError", KindInvalidDocument},
		{"throwRangeError", KindUnknown},
		{"throwString", KindUnknown},
		{"noSuchOp", -1},
	}
	p := newCountingPool(t, 1, 0, 0)
	for _, c := range cases {
		if c.kind < 0 {
			continue
		}
		_, err := invoke(t, p, c.op, "")
		wantKind(t, err, c.kind)
	}
	// Five failed calls, then this one: the same engine served them all.
	wantCount(t, p, "6")
}

func TestClassifiesTheBundlesOwnErrorsByName(t *testing.T) {
	p, err := NewPool(Options{PoolSize: new(1)})
	if err != nil {
		t.Fatal(err)
	}
	_, err = invoke(t, p, "noSuchOperation", "{}")
	wantKind(t, err, KindInvalidDocument)
	_, err = invoke(t, p, "blocksToHtml", "not json")
	wantKind(t, err, KindInvalidDocument)
	_, err = invoke(t, p, "blocksToMarkdown", `{"nope":1}`)
	wantKind(t, err, KindInvalidDocument)
}

// Unlike Jint's catchable RangeError, goja's overflow cannot be caught in
// JS, and it skips every finally on the way out, so the engine's own state
// is left mid-call. The engine is replaced, where C# keeps its own.
func TestSurvivesRunawayRecursionAndReplacesTheEngine(t *testing.T) {
	p := newCountingPool(t, 1, 0, 0)
	_, err := invoke(t, p, "recurse", "")
	wantKind(t, err, KindUnknown)
	_, err = invoke(t, p, "catchRecursion", "")
	wantKind(t, err, KindUnknown)
	wantCount(t, p, "1")
}

// The bundle's state left by an overflow shrank how deep the next document
// could nest: 20 overflows took HTML from 1248 to 1244 levels (measured).
func TestAnOverflowLeavesNoStateForTheNextCall(t *testing.T) {
	p := newCountingPool(t, 1, 0, 0)
	_, err := invoke(t, p, "guardedRecurse", "")
	wantKind(t, err, KindUnknown)
	open, err := invoke(t, p, "open", "")
	if err != nil || open != "0" {
		t.Fatalf("open = %s, %v", open, err)
	}
}

// A promise that never settles: the caller's cancel ends the wait, as in C#
// (JintBlokRuntimeTests.WaitsOnAPendingPromiseUntilTheCallerCancels), and the
// engine is replaced.
func TestWaitsOnAPendingPromiseUntilTheCallerCancels(t *testing.T) {
	p := newCountingPool(t, 1, 5*time.Second, 0)
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	start := time.Now()
	_, err := p.Invoke(ctx, "pending", "", nil)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want the caller's context.DeadlineExceeded", err)
	}
	if elapsed := time.Since(start); elapsed < 250*time.Millisecond || elapsed > 4*time.Second {
		t.Fatalf("returned after %v, want the caller's 300ms", elapsed)
	}
	wantCount(t, p, "1")
}

// C# JintBlokRuntimeTests.EndsAPendingPromiseAtTheCallTimeout: with no
// cancel the wait ends at the call timeout, and the engine is replaced, so
// one request cannot hold an engine for good.
func TestEndsAPendingPromiseAtTheCallTimeout(t *testing.T) {
	p := newCountingPool(t, 1, 200*time.Millisecond, 0)
	start := time.Now()
	_, err := invoke(t, p, "pending", "")
	wantKind(t, err, KindTimedOut)
	if elapsed := time.Since(start); elapsed < 150*time.Millisecond || elapsed > 3*time.Second {
		t.Fatalf("returned after %v, want the 200ms call timeout", elapsed)
	}
	wantCount(t, p, "1")
}

func TestStopsACallThatOutgrowsItsMemoryBudget(t *testing.T) {
	p := newCountingPool(t, 1, 30*time.Second, 64<<20)
	_, err := invoke(t, p, "grow", "")
	wantKind(t, err, KindDocumentTooLarge)
	wantCount(t, p, "1")
}

func TestReturnsTheCallersCancellationUnwrapped(t *testing.T) {
	p := newCountingPool(t, 1, 30*time.Second, 0)
	ctx, cancel := context.WithTimeout(context.Background(), 150*time.Millisecond)
	defer cancel()
	_, err := p.Invoke(ctx, "spin", "", nil)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want context.DeadlineExceeded", err)
	}
	var failure *Failure
	if errors.As(err, &failure) {
		t.Fatalf("err = %v, a cancellation must not be a Failure", err)
	}
	// The engine was stopped mid-run, so it was replaced.
	wantCount(t, p, "1")
}

func TestCancellationEndsTheWaitForAnEngine(t *testing.T) {
	p := newCountingPool(t, 1, 30*time.Second, 0)
	busy := make(chan error, 1)
	go func() {
		_, err := p.Invoke(context.Background(), "spinFor", "500", nil)
		busy <- err
	}()
	time.Sleep(50 * time.Millisecond)

	ctx, cancel := context.WithCancel(context.Background())
	go func() { time.Sleep(50 * time.Millisecond); cancel() }()
	start := time.Now()
	_, err := p.Invoke(ctx, "count", "", nil)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context.Canceled", err)
	}
	if elapsed := time.Since(start); elapsed > 300*time.Millisecond {
		t.Fatalf("waited %v", elapsed)
	}
	if err := <-busy; err != nil {
		t.Fatalf("the busy call: %v", err)
	}
}

func TestRefusesAnAlreadyCancelledContext(t *testing.T) {
	p := newCountingPool(t, 1, 0, 0)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := p.Invoke(ctx, "count", "", nil); !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context.Canceled", err)
	}
	wantCount(t, p, "1")
}

func TestKeepsTheSlotWhenARebuildFails(t *testing.T) {
	p := newCountingPool(t, 1, 200*time.Millisecond, 0)
	p.load = func() (*Runtime, error) { return nil, errors.New("no rebuild") }
	_, err := invoke(t, p, "spin", "")
	wantKind(t, err, KindTimedOut)
	// The spent engine went back, so the call is served, not stuck.
	got, err := invoke(t, p, "count", "")
	if err != nil || got != "2" {
		t.Fatalf("count = %q, %v; want the spent engine's 2", got, err)
	}
}

func TestHandlesConcurrentCallsWithoutSharingAnEngine(t *testing.T) {
	p, err := NewPool(Options{PoolSize: new(4)})
	if err != nil {
		t.Fatal(err)
	}
	const calls = 64
	var wg sync.WaitGroup
	errs := make(chan error, calls)
	for i := range calls {
		wg.Go(func() {
			text := fmt.Sprintf("paragraph number %d", i)
			input := fmt.Sprintf(`{"blocks":[{"id":"p","type":"paragraph","data":{"text":%q}}]}`, text)
			got, err := p.Invoke(context.Background(), "blocksToPlainText", input, nil)
			if err != nil || got != text {
				errs <- fmt.Errorf("call %d = %q, %v", i, got, err)
			}
		})
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Error(err)
	}
}

// An engine keeps what the bundle built for the last call, so the next call
// must get that engine, not a cold one.
func TestACallTakesTheEngineUsedLast(t *testing.T) {
	p := newCountingPool(t, 3, 0, 0)
	for _, want := range []string{"1", "2", "3", "4"} {
		wantCount(t, p, want)
	}
}

func TestCallersWaitWhenEveryEngineIsBusy(t *testing.T) {
	p := newCountingPool(t, 2, 30*time.Second, 0)
	start := time.Now()
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			if _, err := p.Invoke(context.Background(), "spinFor", "200", nil); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	// Four 200 ms calls on two engines take two rounds.
	if elapsed := time.Since(start); elapsed < 350*time.Millisecond {
		t.Fatalf("took %v, want two rounds", elapsed)
	}
}

func nestedOutline(levels int) string {
	var blocks []string
	for depth := range levels {
		parent := "null"
		if depth > 0 {
			parent = fmt.Sprintf(`"n%d"`, depth-1)
		}
		blocks = append(blocks, fmt.Sprintf(`{"id":"n%d","parent":%s,"type":"list","data":{"style":"unordered","text":"level %d"}}`, depth, parent, depth))
	}
	return `{"blocks":[` + strings.Join(blocks, ",") + `]}`
}

func TestConvertsADeeplyNestedOutline(t *testing.T) {
	p, err := NewPool(Options{PoolSize: new(1)})
	if err != nil {
		t.Fatal(err)
	}
	input := nestedOutline(120)
	for _, op := range []string{"blocksToPlainText", "blocksToMarkdown", "blocksToHtml"} {
		got, err := p.Invoke(context.Background(), op, input, new(time.Minute))
		if err != nil || !strings.Contains(got, "level 119") {
			t.Fatalf("%s: err = %v, has level 119 = %v", op, err, strings.Contains(got, "level 119"))
		}
	}
}

// C# JintBlokRuntimeTests.ConvertsTheSameDepthWhateverTheCallerHasSpentOfItsStack:
// a 1000-level outline converts to HTML.
func TestConvertsTheSameDepthWhateverTheCallerHasSpentOfItsStack(t *testing.T) {
	p, err := NewPool(Options{PoolSize: new(1), Timeout: new(2 * time.Minute)})
	if err != nil {
		t.Fatal(err)
	}
	got, err := p.Invoke(context.Background(), "blocksToHtml", nestedOutline(1000), nil)
	if err != nil || !strings.Contains(got, "level 999") {
		t.Fatalf("err = %v, has level 999 = %v", err, strings.Contains(got, "level 999"))
	}
}

// The shared fixture big.default.outline.2300.html is nearly this deep.
func TestConvertsAsManyOutlineLevelsToHTMLAsCSharp(t *testing.T) {
	if testing.Short() || raceEnabled {
		t.Skip("slow")
	}
	p, err := NewPool(Options{PoolSize: new(1), Timeout: new(2 * time.Minute)})
	if err != nil {
		t.Fatal(err)
	}
	got, err := p.Invoke(context.Background(), "blocksToHtml", nestedOutline(2380), nil)
	if err != nil || !strings.Contains(got, "level 2379") {
		t.Fatalf("err = %v, has level 2379 = %v", err, strings.Contains(got, "level 2379"))
	}
}

// Lists in lists take no frames a level, so the frame cap does not bound them.
func TestConvertsFourThousandOutlineLevelsToHTML(t *testing.T) {
	if testing.Short() || raceEnabled {
		t.Skip("slow")
	}
	p, err := NewPool(Options{PoolSize: new(1), Timeout: new(2 * time.Minute)})
	if err != nil {
		t.Fatal(err)
	}
	got, err := p.Invoke(context.Background(), "blocksToHtml", nestedOutline(4000), nil)
	if err != nil || !strings.Contains(got, "level 3999") {
		t.Fatalf("err = %v, has level 3999 = %v", err, strings.Contains(got, "level 3999"))
	}
}

// C# converts 1454 levels to Markdown and, once its process is warm, 11049
// to plain text at its default budget (6750 on a cold first call; measured). The readers spend different frames a level, so
// Go sets its frame cap per reader.
func TestConvertsAsManyOutlineLevelsAsCSharpForEachReader(t *testing.T) {
	if testing.Short() || raceEnabled {
		t.Skip("slow")
	}
	p, err := NewPool(Options{PoolSize: new(1), Timeout: new(2 * time.Minute)})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		op     string
		levels int
	}{{"blocksToMarkdown", 1454}, {"blocksToPlainText", 11049}, {"blocksToPlainTextWithReport", 11049}, {"blocksToHtml", 2380}} {
		want := fmt.Sprintf("level %d", c.levels-1)
		got, err := p.Invoke(context.Background(), c.op, nestedOutline(c.levels), nil)
		if err != nil || !strings.Contains(got, want) {
			t.Errorf("%s %d levels: err = %v, has %q = %v", c.op, c.levels, err, want, strings.Contains(got, want))
		}
	}
}

// A toggle takes frames a level, so one more call a level fails here first.
// 2165 levels is what the frame cap allowed before lists became a loop.
func TestConvertsDeepTogglesInTogglesToHTML(t *testing.T) {
	if testing.Short() || raceEnabled {
		t.Skip("slow")
	}
	p, err := NewPool(Options{PoolSize: new(1), Timeout: new(2 * time.Minute)})
	if err != nil {
		t.Fatal(err)
	}
	toggles := strings.ReplaceAll(nestedOutline(2165), `"type":"list"`, `"type":"toggle"`)
	got, err := p.Invoke(context.Background(), "blocksToHtml", toggles, nil)
	if err != nil || !strings.Contains(got, "level 2164") {
		t.Fatalf("err = %v, has level 2164 = %v", err, strings.Contains(got, "level 2164"))
	}
}

// Raising one reader's cap must not leave it raised for the next call on the
// same engine: HTML still stops where its own cap is.
func TestResetsTheFrameCapForEachCall(t *testing.T) {
	if testing.Short() || raceEnabled {
		t.Skip("slow")
	}
	p, err := NewPool(Options{PoolSize: new(1), Timeout: new(2 * time.Minute)})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.Invoke(context.Background(), "blocksToPlainText", nestedOutline(100), nil); err != nil {
		t.Fatal(err)
	}
	toggles := strings.ReplaceAll(nestedOutline(9000), `"type":"list"`, `"type":"toggle"`)
	_, err = p.Invoke(context.Background(), "blocksToHtml", toggles, nil)
	var overflow *goja.StackOverflowError
	if !errors.As(err, &overflow) {
		t.Fatalf("err = %v, want the HTML frame cap", err)
	}
}

func TestReportsALoadThatRunsPastTheTimeout(t *testing.T) {
	_, err := newPoolFromSource(`for (;;) {}`, 1, 200*time.Millisecond, 0)
	var startup *StartupError
	if !errors.As(err, &startup) || startup.Cause != StartupTimedOut {
		t.Fatalf("err = %v, want a timed-out StartupError", err)
	}
	if !strings.Contains(startup.Error(), "200ms") || !strings.Contains(startup.Error(), "timeout") {
		t.Fatalf("message %q does not name the timeout", startup.Error())
	}
}

func TestReportsALoadThatOutgrowsTheBudget(t *testing.T) {
	_, err := newPoolFromSource(`const kept = []; for (;;) { kept.push([1, 2, 3, 4]); }`, 1, 30*time.Second, 1<<20)
	var startup *StartupError
	if !errors.As(err, &startup) || startup.Cause != StartupOverBudget {
		t.Fatalf("err = %v, want an over-budget StartupError", err)
	}
	// C# says "allocation budget"; Go's budget is live heap, so it says so.
	if !strings.Contains(startup.Error(), "grew the live heap past the 1048576-byte memory budget") ||
		!strings.Contains(startup.Error(), "(1 GiB)") || strings.Contains(startup.Error(), "allocation") {
		t.Fatalf("message %q does not name the budget", startup.Error())
	}
}

func TestReportsAnyOtherLoadFailure(t *testing.T) {
	for _, source := range []string{`throw new Error('broken')`, `var x = 1;`, `syntax error (`} {
		_, err := newPoolFromSource(source, 1, 0, 0)
		var startup *StartupError
		if !errors.As(err, &startup) || startup.Cause != StartupFailed {
			t.Fatalf("%q: err = %v, want a StartupError", source, err)
		}
		if startup.Error() != "Could not load Blok's runtime bundle into an engine." {
			t.Fatalf("message = %q", startup.Error())
		}
	}
}

func TestRefusesLimitsBelowTheirFloors(t *testing.T) {
	cases := []struct {
		options Options
		param   string
	}{
		{Options{MemoryBudget: new(int64(1024))}, "MemoryBudget"},
		{Options{MemoryBudget: new(int64(-1))}, "MemoryBudget"},
		{Options{MemoryBudget: new(int64(0))}, "MemoryBudget"},
		{Options{Timeout: new(time.Millisecond)}, "Timeout"},
		{Options{Timeout: new(-time.Second)}, "Timeout"},
		{Options{Timeout: new(time.Duration(0))}, "Timeout"},
		{Options{PoolSize: new(-1)}, "PoolSize"},
		{Options{PoolSize: new(0)}, "PoolSize"},
	}
	for _, c := range cases {
		_, err := NewPool(c.options)
		var constraint *ConstraintError
		if !errors.As(err, &constraint) || constraint.Param != c.param {
			t.Fatalf("%+v: err = %v, want a %s ConstraintError", c.options, err, c.param)
		}
	}
}

func TestLoadsAtTheFloors(t *testing.T) {
	if _, err := NewPool(Options{PoolSize: new(1), MemoryBudget: new(int64(MinimumMemoryBudget)), Timeout: new(30 * time.Second)}); err != nil {
		t.Fatalf("NewPool at the budget floor: %v", err)
	}
}

func TestTakesTheDefaultsForZeroOptions(t *testing.T) {
	p, err := NewPool(Options{})
	if err != nil {
		t.Fatal(err)
	}
	if p.timeout != 10*time.Second || p.budget != 1<<30 {
		t.Fatalf("timeout = %v, budget = %d", p.timeout, p.budget)
	}
	if want := max(1, min(runtime.NumCPU(), 4)); cap(p.free) != want || len(p.idle) != want {
		t.Fatalf("pool holds %d of %d engines, want %d", len(p.idle), cap(p.free), want)
	}
}

// C# JintBlokRuntimeTests.ReplacesAnEngineAfterCancellation: the call waits
// on the pending promise until the caller cancels, and the next call is
// served.
func TestReplacesAnEngineAfterCancellation(t *testing.T) {
	p, err := newPoolFromSource(`globalThis.blokServerInvoke = async (operation) => {
  if (operation === 'wait') return await new Promise(() => {});
  return 'ok';
};`, 1, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	cancelled, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	if _, err = p.Invoke(cancelled, "wait", "{}", nil); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want the caller's context.DeadlineExceeded", err)
	}
	ready, stop := context.WithTimeout(context.Background(), 5*time.Second)
	defer stop()
	if output, err := p.Invoke(ready, "ready", "{}", nil); err != nil || output != "ok" {
		t.Fatalf("ready = %q, %v", output, err)
	}
}

// C#'s ArgumentOutOfRangeException text, word for word, as
// BlokRuntimeStartupTests.RefusesALimitUnderItsFloorWithThisText pins it.
func TestRefusalsCarryDotnetsText(t *testing.T) {
	ms := func(f float64) *time.Duration { d := time.Duration(f * float64(time.Millisecond)); return &d }
	cases := []struct {
		entry   string
		options Options
		call    *time.Duration
		want    string
	}{
		{"create", Options{PoolSize: new(0)}, nil, "poolSize ('0') must be greater than or equal to '1'. (Parameter 'poolSize')\nActual value was 0."},
		{"create", Options{PoolSize: new(-1)}, nil, "poolSize ('-1') must be greater than or equal to '1'. (Parameter 'poolSize')\nActual value was -1."},
		{"create", Options{Timeout: ms(0)}, nil, "timeout ('00:00:00') must be greater than or equal to '00:00:00.1000000'. (Parameter 'timeout')\nActual value was 00:00:00."},
		{"create", Options{Timeout: ms(50)}, nil, "timeout ('00:00:00.0500000') must be greater than or equal to '00:00:00.1000000'. (Parameter 'timeout')\nActual value was 00:00:00.0500000."},
		{"create", Options{Timeout: ms(-1000)}, nil, "timeout ('-00:00:01') must be greater than or equal to '00:00:00.1000000'. (Parameter 'timeout')\nActual value was -00:00:01."},
		{"create", Options{Timeout: ms(-90061001.5)}, nil, "timeout ('-1.01:01:01.0015000') must be greater than or equal to '00:00:00.1000000'. (Parameter 'timeout')\nActual value was -1.01:01:01.0015000."},
		{"create", Options{MemoryBudget: new(int64(0))}, nil, "allocationBudgetBytes ('0') must be greater than or equal to '8388608'. (Parameter 'allocationBudgetBytes')\nActual value was 0."},
		{"create", Options{MemoryBudget: new(int64(-1))}, nil, "allocationBudgetBytes ('-1') must be greater than or equal to '8388608'. (Parameter 'allocationBudgetBytes')\nActual value was -1."},
		{"invoke", Options{}, ms(0), "timeout ('00:00:00') must be greater than or equal to '00:00:00.1000000'. (Parameter 'timeout')\nActual value was 00:00:00."},
		{"invoke", Options{}, ms(99.9999), "timeout ('00:00:00.0999999') must be greater than or equal to '00:00:00.1000000'. (Parameter 'timeout')\nActual value was 00:00:00.0999999."},
	}
	var pool *Pool
	for _, c := range cases {
		var err error
		if c.entry == "invoke" {
			if pool == nil {
				if pool, err = NewPool(Options{PoolSize: new(1)}); err != nil {
					t.Fatal(err)
				}
			}
			_, err = pool.Invoke(context.Background(), "version", "{}", c.call)
		} else {
			_, err = NewPool(c.options)
		}
		var constraint *ConstraintError
		if !errors.As(err, &constraint) || err.Error() != c.want {
			t.Errorf("%s %+v %v:\n got %v\nwant %s", c.entry, c.options, c.call, err, c.want)
		}
	}
}
