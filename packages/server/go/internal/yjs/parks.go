package yjs

import (
	"cmp"
	"slices"
)

// ParksNew reports whether applying update would leave a part of it waiting
// for changes the document does not hold. A part that waits here already does
// not count: a peer sends back what it was sent. It changes nothing, and costs
// what the update and the waiting parts hold.
func (d *Doc) ParksNew(update *DecodedUpdate) bool {
	return newReach(d.store, update).parksNew(update)
}

// part is one struct of an update: its clocks, and the ids it needs first.
type part struct {
	clock, end uint64
	needs      [3]*ID
}

// line is all the parts of one client, by clock.
type line struct {
	parts []part
	next  int
	// open while the walk stands on it, stuck once it cannot go on.
	open, stuck bool
}

// reach is how far each client's clock would get. It follows
// integrateStructs, but writes nothing.
type reach struct {
	store  *Store
	clocks map[uint64]uint64
	lines  map[uint64]*line
	// parked is what waits in the store. Ends grow with clocks (mergeParked).
	parked map[uint64][]part
	// looked counts the parts and clocks read.
	looked int
}

func newReach(store *Store, update *DecodedUpdate) *reach {
	r := &reach{store: store, clocks: map[uint64]uint64{}, lines: make(map[uint64]*line, len(update.Groups))}
	for _, group := range update.Groups {
		parts := make([]part, 0, len(group.Structs))
		for _, s := range group.Structs {
			if s.Kind != KindSkip {
				parts = append(parts, part{s.ID.Clock, s.ID.Clock + uint64(s.Length), [3]*ID{s.Origin, s.RightOrigin, s.ParentID}})
			}
		}
		r.lines[group.Client] = &line{parts: parts}
	}
	if len(store.pendingStructs) == 0 {
		return r
	}
	// The update may bring what a waiting part needs, and need that part.
	r.parked = map[uint64][]part{}
	for _, s := range store.pendingStructs {
		h := s.head()
		waiting := part{clock: h.id.Clock, end: h.end()}
		if item, ok := s.(*Item); ok {
			waiting.needs = [3]*ID{item.origin, item.rightOrigin}
			if parent, ok := item.parent.(ID); ok {
				waiting.needs[2] = &parent
			}
		}
		r.parked[h.id.Client] = append(r.parked[h.id.Client], waiting)
	}
	for client, waiting := range r.parked {
		known := r.lines[client]
		if known == nil {
			known = &line{}
			r.lines[client] = known
		}
		known.parts = append(known.parts, waiting...)
		slices.SortStableFunc(known.parts, func(a, b part) int { return cmp.Compare(a.clock, b.clock) })
	}
	return r
}

func (r *reach) of(client uint64) uint64 {
	r.looked++
	clock, known := r.clocks[client]
	if !known {
		clock = r.store.getState(client)
		r.clocks[client] = clock
	}
	return clock
}

// missing is the first id p needs that is not there yet, nil for none.
func (r *reach) missing(client uint64, p part) *ID {
	if p.clock > r.of(client) {
		return &ID{client, p.clock - 1}
	}
	for _, need := range p.needs {
		if need != nil && need.Clock >= r.of(need.Client) {
			return need
		}
	}
	return nil
}

// settled is how far client gets with the update in place.
func (r *reach) settled(client uint64) uint64 {
	if l := r.lines[client]; l != nil && !l.stuck {
		r.walk(client)
	}
	return r.of(client)
}

// walk takes client's line as far as it goes. It leaves a line for the one it
// needs, and comes back as soon as the need is met.
func (r *reach) walk(client uint64) {
	type step struct {
		client uint64
		until  *ID
	}
	steps := []step{{client: client}}
	r.lines[client].open = true
	for len(steps) > 0 {
		at := steps[len(steps)-1]
		current := r.lines[at.client]
		if current.next == len(current.parts) || at.until != nil && r.of(at.until.Client) > at.until.Clock {
			current.open = false
			steps = steps[:len(steps)-1]
			continue
		}
		p := current.parts[current.next]
		r.looked++
		need := r.missing(at.client, p)
		if need == nil {
			r.clocks[at.client] = max(r.of(at.client), p.end)
			current.next++
			continue
		}
		carrier := r.lines[need.Client]
		if carrier == nil || carrier.open || carrier.stuck || carrier.next == len(carrier.parts) {
			// Each line here waits for the next one, so none can go on.
			for _, waiting := range steps {
				r.lines[waiting.client].open, r.lines[waiting.client].stuck = false, true
			}
			return
		}
		carrier.open = true
		steps = append(steps, step{need.Client, need})
	}
}

func (r *reach) parksNew(update *DecodedUpdate) bool {
	for _, group := range update.Groups {
		from := r.settled(group.Client)
		if !r.lines[group.Client].stuck {
			continue
		}
		for _, s := range group.Structs {
			start, end := max(s.ID.Clock, from), s.ID.Clock+uint64(s.Length)
			if s.Kind != KindSkip && start < end && !r.waits(group.Client, start, end) {
				return true
			}
		}
	}
	var waiting *DeleteSet
	for _, entry := range update.DeleteSet.clients {
		from := r.settled(entry.client)
		for _, span := range entry.ranges {
			r.looked++
			start, end := max(span.Clock, from), span.Clock+span.Length
			if start >= end {
				continue
			}
			if r.store.pendingDs == nil {
				return true
			}
			if waiting == nil {
				waiting = &DeleteSet{}
				copyRanges(r.store.pendingDs, waiting)
				waiting.sortAndMerge()
			}
			ranges := waiting.Ranges(entry.client)
			at, _ := slices.BinarySearchFunc(ranges, start+1, func(known DeleteRange, clock uint64) int {
				return cmp.Compare(known.Clock, clock)
			})
			if at == 0 || end > ranges[at-1].Clock+ranges[at-1].Length {
				return true
			}
		}
	}
	return false
}

// waits reports whether ONE parked struct holds all these clocks. Only then
// does mergeParked drop the arriving one: a wider one would take the place of
// the words that wait.
func (r *reach) waits(client, start, end uint64) bool {
	parked := r.parked[client]
	at, _ := slices.BinarySearchFunc(parked, start+1, func(known part, clock uint64) int {
		return cmp.Compare(known.clock, clock)
	})
	return at > 0 && end <= parked[at-1].end
}
