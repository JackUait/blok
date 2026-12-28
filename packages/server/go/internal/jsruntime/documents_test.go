package jsruntime

import (
	"context"
	"fmt"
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

func TestACallDoesNotWaitForTheEngineThatHoldsItsDocument(t *testing.T) {
	pool, err := newPoolFromSource(rememberingScript, 2, time.Minute, 0)
	if err != nil {
		t.Fatal(err)
	}
	ctx := OnDocuments(context.Background(), "d")
	first, err := pool.take(ctx)
	if err != nil {
		t.Fatal(err)
	}
	second, err := pool.take(ctx)
	if err != nil || first == second {
		t.Fatalf("no second engine for the document: %v", err)
	}
	pool.put(first)
	pool.put(second)
	if again, err := pool.take(ctx); err != nil || again != first {
		t.Fatalf("the document moved to the engine that only helped out: %v", err)
	}
	// While the first is busy, the one that helped out has the document too.
	fresh, err := pool.load()
	if err != nil {
		t.Fatal(err)
	}
	pool.idle = append([]*Runtime{fresh}, pool.idle...)
	pool.free = make(chan struct{}, 2)
	pool.free <- struct{}{}
	if helper, err := pool.take(ctx); err != nil || helper != second {
		t.Fatalf("the document went to an engine that never had it: %v", err)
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
	if len(pool.holders) > documentsKnown || len(pool.known) > documentsKnown {
		t.Fatalf("the pool knows %d documents", len(pool.holders))
	}
}

// Each engine keeps the names it was told to, and answers as the bundle does
// for one it lacks.
const keepingScript = `const kept = new Set(); globalThis.blokServerInvoke = async (operation, name) => {
  if (operation === 'keep') { kept.add(name); }
  return kept.has(name) ? 'kept' : '{"documentNotKept":true}'; };`

// The helper of a busy engine lacks the document. If the engine that has it is
// free by then, it is asked, and nothing is sent again.
func TestAnEngineThatLacksADocumentIsNotItsHolder(t *testing.T) {
	pool, err := newPoolFromSource(keepingScript, 2, time.Minute, 0)
	if err != nil {
		t.Fatal(err)
	}
	ctx := OnDocuments(context.Background(), "d")
	call := func(operation string) string {
		t.Helper()
		answer, err := pool.Invoke(ctx, operation, "d", nil)
		if err != nil {
			t.Fatal(err)
		}
		return answer
	}
	lacks, err := pool.take(ctx)
	if err != nil {
		t.Fatal(err)
	}
	call("keep")
	pool.put(lacks)
	if got := call("ask"); got != "kept" {
		t.Fatalf("the engine that has the document was free, and the answer is %s", got)
	}
	holder, err := pool.take(ctx)
	if err != nil || holder == lacks {
		t.Fatalf("the engine without the document still counts as its holder: %v", err)
	}
	// Busy now: the call does not wait for it.
	if got := call("ask"); got != notKept {
		t.Fatalf("an engine without the document answered %s", got)
	}
}

// A call that waited with a whole document may find that an engine got it
// meanwhile. The engine is asked for it by name: a copy more is work for nothing.
func TestADocumentIsNotBroughtWhenAFreeEngineHasIt(t *testing.T) {
	pool, err := newPoolFromSource(keepingScript, 2, time.Minute, 0)
	if err != nil {
		t.Fatal(err)
	}
	ctx := OnDocuments(context.Background(), "d")
	bring := func() string {
		t.Helper()
		answer, err := pool.Invoke(Bringing(ctx), "keep", "d", nil)
		if err != nil {
			t.Fatal(err)
		}
		return answer
	}
	if got := bring(); got != "kept" {
		t.Fatalf("the first copy: %s", got)
	}
	if got := bring(); got != Kept {
		t.Fatalf("a second copy was brought: %s", got)
	}
	// The engine is busy: the other one gets a copy.
	holder, err := pool.take(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if got := bring(); got != "kept" {
		t.Fatalf("no copy for the free engine: %s", got)
	}
	pool.put(holder)
	if len(pool.free) != 2 || len(pool.idle) != 2 {
		t.Fatalf("%d of 2 engines are free", len(pool.free))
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
	if got, err := pool.take(Bringing(ctx)); err != nil || got != longest {
		t.Fatalf("the document was brought to another engine: %v", err)
	}
}
