package jsruntime

import (
	"context"
	"errors"
	"slices"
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
// leaves. The call runs on the engine that holds one of them, if it is free,
// so that not every engine needs a copy.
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

// choose gives the place in idle of the engine for a call. It only saves work:
// an engine answers for a name it holds, and asks for the document otherwise.
// A document with no free holder goes to the engine that rests longest: the one
// used last would drop its others.
func (p *Pool) choose(documents []string, brings bool) int {
	if len(documents) == 0 {
		return len(p.idle) - 1
	}
	if brings {
		holders := p.holders[documents[0]]
		if at := slices.IndexFunc(p.idle, func(engine *Runtime) bool { return !slices.Contains(holders, engine) }); at >= 0 {
			return at
		}
	}
	for _, name := range documents {
		for _, engine := range p.holders[name] {
			if at := slices.Index(p.idle, engine); at >= 0 {
				return at
			}
		}
	}
	return 0
}

// remember adds the engine to the holders of the documents. One that helped out
// while the others were busy comes after them.
func (p *Pool) remember(documents []string, engine *Runtime) {
	for _, name := range documents {
		holders, ok := p.holders[name]
		if slices.Contains(holders, engine) {
			continue
		}
		if !ok {
			if len(p.known) == documentsKnown {
				delete(p.holders, p.known[0])
				p.known = slices.Delete(p.known, 0, 1)
			}
			p.known = append(p.known, name)
		}
		p.holders[name] = append(holders, engine)
	}
}

// lacks notes that the engine holds none of the documents, and says whether
// one that does is free. Saying so was no work, so the engine rests on.
func (p *Pool) lacks(documents []string, engine *Runtime) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if at := slices.Index(p.idle, engine); at > 0 {
		p.idle = slices.Insert(slices.Delete(p.idle, at, at+1), 0, engine)
	}
	for _, name := range documents {
		if holders, ok := p.holders[name]; ok {
			p.holders[name] = slices.DeleteFunc(holders, func(holder *Runtime) bool { return holder == engine })
		}
	}
	return p.freeHolder(documents)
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
	p.known = slices.DeleteFunc(p.known, func(name string) bool {
		left := slices.DeleteFunc(p.holders[name], func(holder *Runtime) bool { return holder == engine })
		if len(left) > 0 {
			p.holders[name] = left
			return false
		}
		delete(p.holders, name)
		return true
	})
}
