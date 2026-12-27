package jsruntime

import (
	"context"
	"slices"
)

// documentsKnown bounds what a pool remembers. Each state of a document has
// its own name, and an engine keeps only the last few.
const documentsKnown = 256

type documentsKey struct{}

// OnDocuments names the kept documents a call works from and the ones it
// leaves. The call runs on the engine that holds one of them, if it is free,
// so that not every engine needs a copy.
func OnDocuments(ctx context.Context, names ...string) context.Context {
	return context.WithValue(ctx, documentsKey{}, names)
}

func documentsOf(ctx context.Context) []string {
	names, _ := ctx.Value(documentsKey{}).([]string)
	return names
}

// choose gives the place in idle of the engine for a call. A new document goes
// to the engine that rests longest: the one used last would drop its others.
func (p *Pool) choose(documents []string) int {
	if len(documents) == 0 {
		return len(p.idle) - 1
	}
	for _, name := range documents {
		if engine := p.holders[name]; engine != nil {
			if at := slices.Index(p.idle, engine); at >= 0 {
				return at
			}
		}
	}
	return 0
}

// remember leaves a known document with its engine: one that only helped out
// while that one was busy has it for a single call.
func (p *Pool) remember(documents []string, engine *Runtime) {
	for _, name := range documents {
		if p.holders[name] != nil {
			continue
		}
		if len(p.known) == documentsKnown {
			delete(p.holders, p.known[0])
			p.known = slices.Delete(p.known, 0, 1)
		}
		p.holders[name], p.known = engine, append(p.known, name)
	}
}

// forget drops the documents of an engine that is thrown away.
func (p *Pool) forget(engine *Runtime) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.known = slices.DeleteFunc(p.known, func(name string) bool {
		if p.holders[name] != engine {
			return false
		}
		delete(p.holders, name)
		return true
	})
}
