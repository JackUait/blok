package jsruntime

import (
	"context"
	"slices"
	"time"
)

const (
	// A call on a kept document takes a few ms, and up to 60 after an edit. A
	// copy for another engine takes 500 or more, all of it the caller's.
	holderPatience = 100 * time.Millisecond
	// A copy that is on its way ends before one that starts now: it takes up to
	// 1.4 s, and 2 in a new process.
	copyPatience = 2 * time.Second
)

// waiter is a call that waits for an engine.
type waiter struct {
	documents []string
	// brings is the length of the document it carries, 0 for none.
	brings int
	since  time.Time
	// engine gets one engine, or nil: a free one has the brought document.
	engine chan *Runtime
}

// work is what a busy engine does. brings is the document it is given, and
// size the length of that one.
type work struct {
	since  time.Time
	brings string
	size   int
}

// take waits for an engine for a call with an input of this size. since is when
// it began.
func (p *Pool) take(ctx context.Context, size int, since time.Time) (*Runtime, error) {
	w := &waiter{documents: documentsOf(ctx), since: since, engine: make(chan *Runtime, 1)}
	if ctx.Value(bringsKey{}) != nil && len(w.documents) > 0 {
		w.brings = size
	}
	p.mu.Lock()
	p.waiters = append(p.waiters, w)
	p.serve()
	p.mu.Unlock()
	select {
	case engine := <-w.engine:
		return taken(engine)
	default:
	}
	// No engine tells when its call has become too long to wait for.
	var holderOver, copyOver <-chan time.Time
	if len(w.documents) > 0 {
		holderOver, copyOver = time.After(time.Until(since.Add(p.patience))), time.After(time.Until(since.Add(p.copyPatience)))
	}
	for {
		select {
		case engine := <-w.engine:
			return taken(engine)
		case <-holderOver:
			p.lookAgain()
		case <-copyOver:
			p.lookAgain()
		case <-ctx.Done():
			p.leave(w)
			return nil, ctx.Err()
		case <-NotNeeded(ctx):
			p.leave(w)
			return nil, ErrNotNeeded
		}
	}
}

func taken(engine *Runtime) (*Runtime, error) {
	if engine == nil {
		return nil, errKept
	}
	return engine, nil
}

func (p *Pool) lookAgain() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.serve()
}

// leave ends the wait. An engine that came at the same moment goes back.
func (p *Pool) leave(w *waiter) {
	p.mu.Lock()
	at := slices.Index(p.waiters, w)
	if at >= 0 {
		p.waiters = slices.Delete(p.waiters, at, at+1)
	}
	p.mu.Unlock()
	if at < 0 {
		if engine := <-w.engine; engine != nil {
			p.put(engine)
		}
	}
}

// serve gives the free engines to the calls that wait, the first one first. It
// runs whenever an engine is free again and when a call has waited long enough,
// so no call waits for an engine that is gone.
func (p *Pool) serve() {
	now := time.Now()
	p.waiters = slices.DeleteFunc(p.waiters, func(w *waiter) bool {
		if len(p.idle) == 0 {
			return false
		}
		if w.brings > 0 && p.freeHolder(w.documents[:1]) {
			w.engine <- nil
			return true
		}
		at := p.choose(w, now)
		if at < 0 {
			return false
		}
		engine := p.idle[at]
		p.idle = slices.Delete(p.idle, at, at+1)
		does := work{since: now}
		if w.brings > 0 {
			does.brings, does.size = w.documents[0], w.brings
			p.sizes[does.brings] = w.brings
			p.remember(w.documents[:1], engine)
		}
		p.busy[engine] = does
		w.engine <- engine
		return true
	})
}

// choose gives the place in idle of the engine for a call, or -1 to wait for a
// busy one. It only saves work: an engine answers for a name it holds, and asks
// for the document otherwise. A document that no engine holds goes to the one
// that rests longest: the one used last would drop its others.
func (p *Pool) choose(w *waiter, now time.Time) int {
	if len(w.documents) == 0 {
		return len(p.idle) - 1
	}
	for _, name := range w.documents {
		for _, engine := range p.holders[name] {
			if at := slices.Index(p.idle, engine); at >= 0 {
				return at
			}
		}
	}
	if p.worthWaiting(w, now) {
		return -1
	}
	return 0
}

// worthWaiting says whether a busy engine that holds one of the documents will
// be free sooner than another one has a copy. One that reads another document
// may end a little later, if that one is up to twice as large. But the call's own
// copy would keep an engine from the documents there, and their calls would then
// bring copies too.
func (p *Pool) worthWaiting(w *waiter, now time.Time) bool {
	return slices.ContainsFunc(w.documents, func(name string) bool {
		return slices.ContainsFunc(p.holders[name], func(holder *Runtime) bool {
			does, busy := p.busy[holder]
			limit := p.patience
			if does.brings == name || does.brings != "" && does.size <= 2*p.sizes[name] {
				limit = p.copyPatience
			}
			if w.brings > 0 && does.brings != name {
				return false
			}
			return busy && now.Sub(does.since) < limit && now.Sub(w.since) < limit
		})
	})
}
