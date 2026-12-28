package jsruntime

import (
	"context"
	"errors"
	"slices"
	"time"
)

// documentsKnown bounds what a pool remembers. Each state of a document has
// its own name, and an engine keeps only the last few.
const documentsKnown = 256

// notKept is the bundle's answer from an engine that does not hold the named
// document (src/view/server-runtime.ts).
const notKept = `{"documentNotKept":true}`

// Kept answers a call that brings a document to a pool where a free engine has
// it by now: the caller asks for it by name.
const Kept = `{"documentKept":true}`

var errKept = errors.New("jsruntime: a free engine has the document")

type documentsKey struct{}

// OnDocuments names the kept documents a call works from and the ones it
// leaves. The call runs on an engine that holds one of them, and waits a little
// for it, so that not every engine needs a copy.
func OnDocuments(ctx context.Context, names ...string) context.Context {
	return context.WithValue(ctx, documentsKey{}, names)
}

type bringsKey struct{}

// Bringing says that the call carries the first of its documents whole. It
// runs on an engine without that one, or the next call would lack it again. The
// answer is Kept when a free engine has it.
func Bringing(ctx context.Context) context.Context {
	return context.WithValue(ctx, bringsKey{}, true)
}

func documentsOf(ctx context.Context) []string {
	names, _ := ctx.Value(documentsKey{}).([]string)
	return names
}

// remember adds the engine to the holders of the documents, after those it has.
// A state after a write is as large as the one before.
func (p *Pool) remember(documents []string, engine *Runtime) {
	size := 0
	for _, name := range documents {
		size = max(size, p.sizes[name])
	}
	for _, name := range documents {
		holders, ok := p.holders[name]
		if slices.Contains(holders, engine) {
			continue
		}
		if !ok {
			if len(p.known) == documentsKnown {
				delete(p.holders, p.known[0])
				delete(p.sizes, p.known[0])
				p.known = slices.Delete(p.known, 0, 1)
			}
			p.known = append(p.known, name)
			p.sizes[name] = size
		}
		p.holders[name] = append(holders, engine)
	}
}

// lacks notes that the engine holds none of the documents, and says whether
// one that does is free, or will be soon. Saying so was no work, so the engine
// rests on.
func (p *Pool) lacks(documents []string, engine *Runtime, since time.Time) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if at := slices.Index(p.idle, engine); at > 0 {
		p.idle = slices.Insert(slices.Delete(p.idle, at, at+1), 0, engine)
	}
	p.drop(documents, engine)
	return p.freeHolder(documents) || p.worthWaiting(&waiter{documents: documents, since: since}, time.Now())
}

func (p *Pool) drop(documents []string, engine *Runtime) {
	for _, name := range documents {
		if holders, ok := p.holders[name]; ok {
			p.holders[name] = slices.DeleteFunc(holders, func(holder *Runtime) bool { return holder == engine })
		}
	}
}

// freeHolder says whether a free engine holds one of the documents.
func (p *Pool) freeHolder(documents []string) bool {
	return slices.ContainsFunc(documents, func(name string) bool {
		return slices.ContainsFunc(p.holders[name], func(holder *Runtime) bool { return slices.Contains(p.idle, holder) })
	})
}

// forget drops the documents of an engine that is thrown away.
func (p *Pool) forget(engine *Runtime) {
	p.mu.Lock()
	defer p.mu.Unlock()
	delete(p.busy, engine)
	p.known = slices.DeleteFunc(p.known, func(name string) bool {
		left := slices.DeleteFunc(p.holders[name], func(holder *Runtime) bool { return holder == engine })
		if len(left) > 0 {
			p.holders[name] = left
			return false
		}
		delete(p.holders, name)
		delete(p.sizes, name)
		return true
	})
}
