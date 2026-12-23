package yjs

import (
	"cmp"
	"slices"

	"github.com/JackUait/blok/packages/server/go/v3/internal/lib0"
)

// Store holds every integrated struct, one contiguous ascending run per
// client, plus what could not be integrated yet. Clients keep the order
// they were first added in, as a .NET Dictionary does.
type Store struct {
	clients map[uint64][]Struct
	order   []uint64

	pendingStructs []Struct
	hasPending     bool
	pendingDs      *DeleteSet
	pendingMissing *StateVector

	// trial is set while an update is only being tried.
	trial *trial
	// tracking is where the open transaction found each client it adds to.
	tracking *startState
}

type clientStart struct {
	client uint64
	clock  uint64
	known  bool
}

// startState is the state a transaction started from. It names only the
// clients the transaction added to, so a keypress costs the same however
// many clients the document has; for the rest the store still answers.
type startState struct {
	store   *Store
	touched []clientStart
	index   map[uint64]int
}

func (s *Store) startTracking() *startState {
	s.tracking = &startState{store: s}
	return s.tracking
}

func (b *startState) find(client uint64) (clientStart, bool) {
	// Structs arrive in runs of one client.
	if last := len(b.touched) - 1; last >= 0 && b.touched[last].client == client {
		return b.touched[last], true
	}
	if at, ok := b.index[client]; ok {
		return b.touched[at], true
	}
	return clientStart{}, false
}

func (b *startState) record(client uint64) {
	if _, ok := b.find(client); ok {
		return
	}
	if len(b.touched) > 0 {
		if b.index == nil {
			b.index = map[uint64]int{b.touched[0].client: 0}
		}
		b.index[client] = len(b.touched)
	}
	_, known := b.store.clients[client]
	b.touched = append(b.touched, clientStart{client, b.store.getState(client), known})
}

// get is the client's clock when the transaction started, 0 when unknown.
func (b *startState) get(client uint64) uint64 {
	if start, ok := b.find(client); ok {
		return start.clock
	}
	return b.store.getState(client)
}

// changed reports a client that moved or is new.
func (b *startState) changed(client uint64) bool {
	start, ok := b.find(client)
	return ok && (!start.known || b.store.getState(client) != start.clock)
}

func (b *startState) inStoreOrder() []clientStart {
	if len(b.touched) < 2 {
		return b.touched
	}
	ordered := make([]clientStart, 0, len(b.touched))
	for _, client := range b.store.order {
		if start, ok := b.find(client); ok {
			ordered = append(ordered, start)
		}
	}
	return ordered
}

// advanced reports whether any client's clock moved.
func (b *startState) advanced() bool {
	for _, start := range b.touched {
		if b.store.getState(start.client) != start.clock {
			return true
		}
	}
	return false
}

func newStore() *Store { return &Store{clients: map[uint64][]Struct{}} }

func (s *Store) getState(client uint64) uint64 {
	structs, ok := s.clients[client]
	if !ok {
		return 0
	}
	return structs[len(structs)-1].head().end()
}

func (s *Store) getStateVector() *StateVector {
	vector := &StateVector{}
	for _, client := range s.order {
		vector.Set(client, s.getState(client))
	}
	return vector
}

func (s *Store) structs(client uint64) []Struct {
	structs, ok := s.clients[client]
	if !ok {
		fail("yjs: client %d is not in the store.", client)
	}
	return structs
}

func (s *Store) find(id ID) Struct {
	return s.structs(id.Client)[s.findIndex(id.Client, id.Clock)]
}

// findIndex bisects a client's contiguous run. A missing clock is an engine
// error: callers check the state first.
func (s *Store) findIndex(client, clock uint64) int {
	structs := s.structs(client)
	left, right := 0, len(structs)-1
	// yjs tests the last struct for an exact clock first. Only that finds a
	// length-0 last struct, which the state vector names: without it every
	// encode of such a document fails.
	if right >= 0 && structs[right].head().id.Clock == clock {
		return right
	}
	for left <= right {
		middle := left + (right-left)/2
		current := structs[middle].head()
		if clock < current.id.Clock {
			right = middle - 1
			continue
		}
		if clock < current.end() {
			return middle
		}
		left = middle + 1
	}
	fail("yjs: client %d has no struct at clock %d; check the state first.", client, clock)
	return 0
}

func (s *Store) getItemCleanStart(t *Transaction, id ID) *Item {
	item, ok := s.getStructCleanStart(t, id).(*Item)
	if !ok {
		fail("yjs: %v is a collected struct, not an item.", id)
	}
	return item
}

// getStructCleanStart returns the struct starting exactly at id, splitting
// the item that covers it. A GC is returned whole.
func (s *Store) getStructCleanStart(t *Transaction, id ID) Struct {
	index := s.findIndex(id.Client, id.Clock)
	found := s.clients[id.Client][index]
	if item, ok := found.(*Item); ok && item.id.Clock < id.Clock {
		return s.split(t, id.Client, index, item, int(id.Clock-item.id.Clock))
	}
	return found
}

// getItemCleanEnd returns the struct ending exactly at id. A GC is
// returned whole.
func (s *Store) getItemCleanEnd(t *Transaction, id ID) Struct {
	index := s.findIndex(id.Client, id.Clock)
	found := s.clients[id.Client][index]
	if item, ok := found.(*Item); ok && id.Clock != item.lastID().Clock {
		s.split(t, id.Client, index, item, int(id.Clock-item.id.Clock)+1)
	}
	return found
}

func (s *Store) replaceStruct(existing, replacement Struct) {
	id := existing.head().id
	s.clients[id.Client][s.findIndex(id.Client, id.Clock)] = replacement
}

// split cuts item and files the right half straight after it.
func (s *Store) split(t *Transaction, client uint64, index int, item *Item, diff int) *Item {
	if s.trial != nil {
		s.trial.onUndo(item.beforeSplit())
		s.trial.onUndo(func() { s.clients[client] = slices.Delete(s.clients[client], index+1, index+2) })
	}
	right := item.splitAt(diff)
	s.clients[client] = slices.Insert(s.clients[client], index+1, Struct(right))
	if t != nil {
		t.mergeStructs = append(t.mergeStructs, right)
	}
	return right
}

// addStruct appends to the client's run. A first struct may start at any
// clock; a later gap is refused, and no empty run is ever left behind.
func (s *Store) addStruct(added Struct) {
	id := added.head().id
	if s.tracking != nil {
		s.tracking.record(id.Client)
	}
	structs, ok := s.clients[id.Client]
	if !ok {
		s.clients[id.Client] = []Struct{added}
		s.order = append(s.order, id.Client)
		if s.trial != nil {
			s.trial.onUndo(func() {
				delete(s.clients, id.Client)
				s.order = s.order[:len(s.order)-1]
			})
		}
		return
	}
	if end := structs[len(structs)-1].head().end(); end != id.Clock {
		fail("yjs: client %d jumps from clock %d to %d.", id.Client, end, id.Clock)
	}
	s.clients[id.Client] = append(structs, added)
	if s.trial != nil {
		s.trial.onUndo(func() {
			grown := s.clients[id.Client]
			grown[len(grown)-1] = nil
			s.clients[id.Client] = grown[:len(grown)-1]
		})
	}
}

// StateVector is, per client, the next clock that client has not produced.
// It encodes clients in descending id order.
type StateVector struct {
	clocks map[uint64]uint64
	order  []uint64
}

// Get is the client's clock, 0 when unknown.
func (v *StateVector) Get(client uint64) uint64 {
	if v == nil {
		return 0
	}
	return v.clocks[client]
}

// Has reports a listed client.
func (v *StateVector) Has(client uint64) bool {
	if v == nil {
		return false
	}
	_, ok := v.clocks[client]
	return ok
}

// Set records a clock.
func (v *StateVector) Set(client, clock uint64) {
	if v.clocks == nil {
		v.clocks = map[uint64]uint64{}
	}
	if _, ok := v.clocks[client]; !ok {
		v.order = append(v.order, client)
	}
	v.clocks[client] = clock
}

// Len is the number of clients.
func (v *StateVector) Len() int {
	if v == nil {
		return 0
	}
	return len(v.order)
}

// Clients are the listed clients, highest id first.
func (v *StateVector) Clients() []uint64 {
	if v == nil {
		return nil
	}
	clients := slices.Clone(v.order)
	slices.SortFunc(clients, func(a, b uint64) int { return cmp.Compare(b, a) })
	return clients
}

// Encode writes the vector, clients descending. The empty vector is 00.
func (v *StateVector) Encode() []byte {
	w := &writer{}
	w.WriteVarUint(uint64(v.Len()))
	for _, client := range v.Clients() {
		w.WriteVarUint(client)
		w.WriteVarUint(v.clocks[client])
	}
	return w.Bytes()
}

// DecodeStateVector refuses a client listed twice and trailing bytes.
func DecodeStateVector(data []byte) (vector *StateVector, err error) {
	defer recoverFormat(&err)
	r := lib0.NewReader(data)
	vector = &StateVector{}
	count := must(r.ReadVarUint())
	for range count {
		client := must(r.ReadVarUint())
		clock := must(r.ReadVarUint())
		if vector.Has(client) {
			panic(lib0.Errorf("yjs: client %d is listed twice in a state vector.", client))
		}
		vector.Set(client, clock)
	}
	if !r.AtEnd() {
		panic(lib0.Errorf("yjs: %d bytes trail the state vector.", r.Len()-r.Pos()))
	}
	return vector, nil
}
