package jsruntime

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"
)

// Each engine answers with the inputs it has had.
const rememberingScript = `const had = []; globalThis.blokServerInvoke = async (operation, input) => { had.push(input); return had.join(); };`

func TestACallGoesToTheEngineThatHoldsItsDocument(t *testing.T) {
	pool, err := newPoolFromSource(rememberingScript, 3, time.Minute, 0)
	if err != nil {
		t.Fatal(err)
	}
	call := func(input string, documents ...string) string {
		t.Helper()
		answer, err := pool.Invoke(OnDocuments(context.Background(), documents...), "op", input, nil)
		if err != nil {
			t.Fatal(err)
		}
		return answer
	}
	// New documents go to the engine that rests longest, so each engine gets one.
	for at := range 3 {
		if got, want := call(fmt.Sprint("open", at), fmt.Sprint("d", at)), fmt.Sprint("open", at); got != want {
			t.Fatalf("document %d went to an engine that had %s", at, got)
		}
	}
	if got := call("read0", "d0"); got != "open0,read0" {
		t.Fatalf("a call on a known document went to an engine that had %s", got)
	}
	if got := call("write1", "d1", "d1 after"); got != "open1,write1" {
		t.Fatalf("a write went to an engine that had %s", got)
	}
	call("read2", "d2")
	if got := call("read1", "d1 after"); got != "open1,write1,read1" {
		t.Fatalf("the state after a write was looked for in an engine that had %s", got)
	}
	// One without a document takes the engine used last, whose caches are warm.
	if got := call("convert"); got != "open1,write1,read1,convert" {
		t.Fatalf("a call on no document went to an engine that had %s", got)
	}
}

func TestAPoolForgetsOldDocuments(t *testing.T) {
	pool, err := newPoolFromSource(rememberingScript, 1, time.Minute, 0)
	if err != nil {
		t.Fatal(err)
	}
	for at := range 3 * documentsKnown {
		if _, err := pool.Invoke(OnDocuments(context.Background(), fmt.Sprint(at)), "op", "", nil); err != nil {
			t.Fatal(err)
		}
	}
	if len(pool.holders) > documentsKnown || len(pool.known) > documentsKnown || len(pool.sizes) > documentsKnown {
		t.Fatalf("the pool knows %d documents", len(pool.holders))
	}
}

// Each engine keeps the names it was told to, and answers as the bundle does
// for one it lacks.
const keepingScript = `const kept = new Set(); let asked = 0; globalThis.blokServerInvoke = async (operation, name) => {
  if (operation === 'fail') { throw new TypeError('no document'); }
  if (operation === 'count') { return String(asked); }
  asked += operation === 'ask' ? 1 : 0;
  if (operation === 'keep') { kept.add(name); }
  return kept.has(name) ? 'kept' : '{"documentNotKept":true}'; };`

type keepingPool struct {
	*Pool
	t *testing.T
}

// newKeepingPool has one engine that keeps "d", which it gives, and size-1 that
// keep nothing. Its calls wait for an engine as long as a test needs.
func newKeepingPool(t *testing.T, size int) (keepingPool, *Runtime) {
	t.Helper()
	pool, err := newPoolFromSource(keepingScript, size, time.Minute, 0)
	if err != nil {
		t.Fatal(err)
	}
	pool.patience, pool.copyPatience = time.Hour, time.Hour
	kept := keepingPool{pool, t}
	if got := kept.call(true, "keep"); got != "kept" {
		t.Fatalf("the first copy: %s", got)
	}
	return kept, pool.holders["d"][0]
}

func (p keepingPool) call(brings bool, operation string) string {
	p.t.Helper()
	ctx := OnDocuments(context.Background(), "d")
	if brings {
		ctx = Bringing(ctx)
	}
	answer, err := p.Invoke(ctx, operation, "d", nil)
	if err != nil {
		p.t.Error(err)
	}
	return answer
}

// occupy takes that engine out of the pool, as a call would.
func (p keepingPool) occupy(engine *Runtime, brings string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.idle = slices.DeleteFunc(p.idle, func(idle *Runtime) bool { return idle == engine })
	p.busy[engine] = work{since: time.Now(), brings: brings, size: len(brings)}
}

// later makes the call, and returns once it waits for an engine.
func (p keepingPool) later(ctx context.Context, operation string) <-chan string {
	p.t.Helper()
	answer := make(chan string, 1)
	go func() {
		got, err := p.Invoke(ctx, operation, "d", nil)
		if err != nil {
			got = err.Error()
		}
		answer <- got
	}()
	for p.waiting() == 0 {
		select {
		case got := <-answer:
			p.t.Fatalf("the call did not wait, and got %s", got)
		case <-time.After(time.Millisecond):
		}
	}
	return answer
}

func (p keepingPool) waiting() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.waiters)
}

func TestACallWaitsForTheEngineThatHoldsItsDocument(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	pool.occupy(holder, "")
	answer := pool.later(OnDocuments(t.Context(), "d"), "ask")
	pool.put(holder)
	if got := <-answer; got != "kept" {
		t.Fatalf("the call was answered by another engine: %s", got)
	}
}

func TestACallDoesNotWaitLongForABusyEngine(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	pool.occupy(holder, "")
	pool.patience = time.Millisecond
	if got := pool.call(false, "ask"); got != notKept {
		t.Fatalf("the free engine answered %s", got)
	}
	// Its work is long already: no wait at all.
	pool.patience = time.Hour
	pool.busy[holder] = work{since: time.Now().Add(-2 * time.Hour)}
	if got := pool.call(false, "ask"); got != notKept {
		t.Fatalf("the free engine answered %s", got)
	}
}

// The holder stays busy for longer than a call waits. The free engine is asked
// once, not again and again.
func TestACallAsksAnEngineThatLacksTheDocumentOnce(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	pool.occupy(holder, "")
	pool.patience = 0
	pool.call(false, "ask")
	pool.patience = 20 * time.Millisecond
	pool.call(false, "ask")
	if got := pool.call(false, "count"); got != "2" {
		t.Fatalf("the engine was asked %s times in two calls", got)
	}
}

// A document whose copy failed is in no engine.
func TestAnEngineWhoseCopyFailedDoesNotHoldTheDocument(t *testing.T) {
	pool, err := newPoolFromSource(keepingScript, 1, time.Minute, 0)
	if err != nil {
		t.Fatal(err)
	}
	ctx := Bringing(OnDocuments(t.Context(), "d"))
	if _, err := pool.Invoke(ctx, "fail", "d", nil); err == nil {
		t.Fatal("the copy did not fail")
	}
	if got, err := pool.Invoke(ctx, "keep", "d", nil); err != nil || got != "kept" {
		t.Fatalf("the next copy: %s, %v", got, err)
	}
}

// A command that is refused does nothing to the document its engine keeps.
func TestAFailedCallLeavesTheDocumentWithItsEngine(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	if _, err := pool.Invoke(OnDocuments(t.Context(), "d"), "fail", "d", nil); err == nil {
		t.Fatal("the call did not fail")
	}
	if !slices.Equal(pool.holders["d"], []*Runtime{holder}) {
		t.Fatal("the pool forgot which engine holds the document")
	}
}

// Nothing holds the document any more, so the call goes on at once.
func TestACallDoesNotWaitForAnEngineThatIsGone(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	pool.occupy(holder, "")
	answer := pool.later(OnDocuments(t.Context(), "d"), "ask")
	fresh, err := pool.load()
	if err != nil {
		t.Fatal(err)
	}
	pool.forget(holder)
	pool.put(fresh)
	if got := <-answer; got != notKept {
		t.Fatalf("an engine without the document answered %s", got)
	}
}

func TestACallThatWaitsForAnEngineCanBeCancelled(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	pool.occupy(holder, "")
	ctx, cancel := context.WithCancel(t.Context())
	answer := pool.later(OnDocuments(ctx, "d"), "ask")
	cancel()
	if got := <-answer; got != context.Canceled.Error() {
		t.Fatalf("a cancelled call was answered %s", got)
	}
	if left := pool.waiting(); left != 0 {
		t.Fatalf("%d calls still wait", left)
	}
	pool.put(holder)
	if got := pool.call(false, "ask"); got != "kept" {
		t.Fatalf("after the cancel the engine answered %s", got)
	}
}

// A copy made later would end later: the call waits for the one that is on its way.
func TestACallWaitsForTheCopyOnItsWay(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	pool.occupy(holder, "d")
	pool.patience = 0
	answer := pool.later(Bringing(OnDocuments(t.Context(), "d")), "keep")
	pool.put(holder)
	if got := <-answer; got != Kept {
		t.Fatalf("a second copy was made: %s", got)
	}
}

// Its own copy would hold up the calls on other documents. "d after" is the state
// after a write to "d".
func TestACallWaitsForTheCopyOfAnotherDocument(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	pool.remember([]string{"d", "d after"}, holder)
	pool.patience = 0
	for name, other := range map[string]string{"d": "2x", "d after": "e"} {
		pool.occupy(holder, other)
		answer := pool.later(OnDocuments(t.Context(), name), "ask")
		pool.put(holder)
		if got := <-answer; got != "kept" {
			t.Fatalf("the call on %s was answered by another engine: %s", name, got)
		}
	}
	pool.occupy(holder, "big")
	if got := pool.call(false, "ask"); got != notKept {
		t.Fatalf("the call waited for a larger document, and got %s", got)
	}
}

// The engine dropped the document. If another one has it, that one is asked, and
// nothing is sent again.
func TestAnEngineThatLacksADocumentIsNotItsHolder(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	lacks := pool.idle[0]
	if lacks == holder {
		lacks = pool.idle[1]
	}
	pool.holders["d"] = []*Runtime{lacks, holder}
	if got := pool.call(false, "ask"); got != "kept" {
		t.Fatalf("the engine that has the document was free, and the answer is %s", got)
	}
	if !slices.Equal(pool.holders["d"], []*Runtime{holder}) {
		t.Fatal("the engine without the document still counts as its holder")
	}
}

// A call that waited with a whole document may find that an engine got it
// meanwhile. The engine is asked for it by name: a copy more is work for nothing.
func TestADocumentIsNotBroughtWhenAFreeEngineHasIt(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	if got := pool.call(true, "keep"); got != Kept {
		t.Fatalf("a second copy was brought: %s", got)
	}
	// The engine is busy: the other one gets a copy.
	pool.occupy(holder, "")
	if got := pool.call(true, "keep"); got != "kept" {
		t.Fatalf("no copy for the free engine: %s", got)
	}
	pool.put(holder)
	if len(pool.idle) != 2 || len(pool.busy) != 0 {
		t.Fatalf("%d of 2 engines are free", len(pool.idle))
	}
}

// A large document takes long to write out, so that waits until an engine needs it.
func TestABroughtDocumentIsWrittenForTheEngineThatGetsIt(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	written := 0
	bring := func(broken error) (string, error) {
		return pool.InvokeBringing(OnDocuments(t.Context(), "d"), "keep", 1, func() (string, error) {
			written++
			return "d", broken
		}, nil)
	}
	if got, err := bring(nil); got != Kept || err != nil || written != 0 {
		t.Fatalf("a free engine has it: answered %s %v, written %d times", got, err, written)
	}
	pool.occupy(holder, "")
	broken := errors.New("no text")
	if _, err := bring(broken); !errors.Is(err, broken) || !slices.Equal(pool.holders["d"], []*Runtime{holder}) {
		t.Fatalf("a text that failed: %v, %d holders", err, len(pool.holders["d"]))
	}
	written = 0
	if got, err := bring(nil); got != "kept" || err != nil || written != 1 {
		t.Fatalf("no copy for the free engine: %s %v, written %d times", got, err, written)
	}
	pool.put(holder)
	if len(pool.idle) != 2 || len(pool.busy) != 0 {
		t.Fatalf("%d of 2 engines are free", len(pool.idle))
	}
}

// The caller gets the panic, and the pool keeps its engine.
func TestAWriteThatPanicsGivesItsEngineBack(t *testing.T) {
	pool, holder := newKeepingPool(t, 2)
	pool.occupy(holder, "")
	func() {
		defer func() {
			if got := recover(); got != "no text" {
				t.Fatalf("the caller got %v", got)
			}
		}()
		_, _ = pool.InvokeBringing(OnDocuments(t.Context(), "d"), "keep", 1, func() (string, error) {
			panic("no text")
		}, nil)
	}()
	if !slices.Equal(pool.holders["d"], []*Runtime{holder}) {
		t.Fatalf("%d engines count as holders of a document one of them never got", len(pool.holders["d"]))
	}
	pool.put(holder)
	if len(pool.idle) != 2 || len(pool.busy) != 0 {
		t.Fatalf("%d of 2 engines are free", len(pool.idle))
	}
}

// Asking an engine for a document it lacks is no work. If it counted as the one
// used last, every document would be brought to its neighbor.
func TestAnEngineThatLacksADocumentStillRestsLongest(t *testing.T) {
	pool, err := newPoolFromSource(keepingScript, 2, time.Minute, 0)
	if err != nil {
		t.Fatal(err)
	}
	ctx, longest := OnDocuments(context.Background(), "d"), pool.idle[0]
	if _, err := pool.Invoke(ctx, "ask", "d", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Invoke(Bringing(ctx), "keep", "d", nil); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(pool.holders["d"], []*Runtime{longest}) {
		t.Fatal("the document was brought to another engine")
	}
}
