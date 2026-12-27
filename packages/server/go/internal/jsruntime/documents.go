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

// choose gives the place in idle of the engine for a call. It only saves work:
// an engine answers for a name it holds, and asks for the document otherwise.
// A document with no free holder goes to the engine that rests longest: the one
// used last would drop its others.
func (p *Pool) choose(documents []string) int {
	if len(documents) == 0 {
		return len(p.idle) - 1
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
