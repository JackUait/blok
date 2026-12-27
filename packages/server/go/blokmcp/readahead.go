package blokmcp

import "sync"

// Reads ahead that one principal may have at once. Closing a handle frees its
// place among the open handles, so that limit does not bound them.
const maxReadsAhead = 2

// readsAhead counts the reads of opened documents ahead of a first call.
type readsAhead struct {
	mu    sync.Mutex
	count map[string]int
}

// start takes a place for one read. done, called once, gives it back. False
// when the principal has no place left: the first call then reads the document.
func (r *readsAhead) start(principal string) (done func(), ok bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.count[principal] >= maxReadsAhead {
		return nil, false
	}
	if r.count == nil {
		r.count = map[string]int{}
	}
	r.count[principal]++
	return func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		if r.count[principal]--; r.count[principal] == 0 {
			delete(r.count, principal)
		}
	}, true
}

// readAhead lets an engine read what sess opened before the first call on it.
func (s *Server) readAhead(principal string, sess session) {
	opened, ok := sess.(interface{ prepare(done func()) })
	if !ok {
		return
	}
	if done, ok := s.reads.start(principal); ok {
		opened.prepare(done)
	}
}

// gone closes once, when nobody will call on a session any more.
type gone struct {
	once   sync.Once
	closed chan struct{}
}

func newGone() *gone { return &gone{closed: make(chan struct{})} }

func (g *gone) close() { g.once.Do(func() { close(g.closed) }) }
