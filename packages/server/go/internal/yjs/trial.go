package yjs

import (
	"errors"
	"slices"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
)

// ErrIncomplete: an update names changes the document does not hold, or
// brings ones that a waiting update needs, so what it would do is not known.
var ErrIncomplete = errors.New("yjs: the update needs, or completes, changes this document does not have")

// trial is how to take back what a tried update did, newest last. Every
// place that writes to an integrated struct, a type or the store adds its
// own step while one is set. A write that adds none survives the trial.
type trial struct{ undo []func() }

func (r *trial) onUndo(step func()) { r.undo = append(r.undo, step) }

// Try puts update in place, calls look, and takes it back: nothing is
// emitted, collected or parked. look must only read, and a root it reads
// must have its type before the call. An update that would leave a new part
// waiting (ParksNew), or let a waiting one in, is ErrIncomplete, and look is
// not called. look does not see the parts that wait here already.
func (d *Doc) Try(update *DecodedUpdate, look func(*Transaction) error) (err error) {
	defer recoverEngine(&err)
	if d.current != nil {
		return errors.New("yjs: a trial cannot run inside a transaction")
	}
	store := d.store
	t, takeBack := d.beginTrial(false)
	defer takeBack()
	structs, deletes := integrateStructs(t, store, toRuntimeStructs(update)), update.DeleteSet.apply(t, store)
	waits := structs != nil || deletes != nil
	if store.freesParked() || waits && (!d.HasPending() || d.ParksNew(update)) {
		return ErrIncomplete
	}
	return look(t)
}

// Draft runs write, answers the update it would send, nil for none, and takes
// it back as Try does. Every Transact inside write joins the one transaction,
// and a root it writes to must have its type before the call.
func (d *Doc) Draft(write func() error) (update []byte, err error) {
	if d.current != nil {
		return nil, errors.New("yjs: a trial cannot run inside a transaction")
	}
	t, takeBack := d.beginTrial(true)
	defer takeBack()
	if err := write(); err != nil {
		return nil, err
	}
	defer recoverEngine(&err)
	t.deleteSet.sortAndMerge()
	if d.gc {
		// Only what the draft made: the rest is not in the update, and could
		// not be put back.
		d.collectDeleted(t.madeAndDeleted(), (*Item).inCollected)
	}
	d.findDeletedEnds(t.deleteSet)
	return updateFromTransaction(t), nil
}

// madeAndDeleted is what the transaction deleted of its own additions.
func (t *Transaction) madeAndDeleted() *DeleteSet {
	own := &DeleteSet{}
	for _, entry := range t.deleteSet.clients {
		start, added := t.before.find(entry.client)
		if !added {
			continue
		}
		for _, r := range entry.ranges {
			if from, end := max(r.Clock, start.clock), r.Clock+r.Length; from < end {
				own.add(entry.client, from, end-from)
			}
		}
	}
	return own
}

// inCollected reports a deleted type around the item: collecting that type
// would collect the item with it.
func (i *Item) inCollected() bool {
	for {
		parent, ok := i.parent.(AbstractType)
		if !ok || parent.core().item == nil {
			return false
		}
		if i = parent.core().item; i.deleted && !i.keep {
			return true
		}
	}
}

func (d *Doc) beginTrial(local bool) (*Transaction, func()) {
	store := d.store
	t := &Transaction{doc: d, local: local, before: store.startTracking(), deleteSet: &DeleteSet{}}
	d.current, store.trial = t, &trial{}
	return t, func() {
		steps := store.trial.undo
		d.current, store.trial = nil, nil
		for i := len(steps) - 1; i >= 0; i-- {
			steps[i]()
		}
	}
}

// freesParked reports whether a parked struct or delete could be applied now.
func (s *Store) freesParked() bool {
	if s.hasPending {
		for _, client := range s.pendingMissing.Clients() {
			if s.pendingMissing.Get(client) < s.getState(client) {
				return true
			}
		}
	}
	if s.pendingDs != nil {
		for _, entry := range s.pendingDs.clients {
			state := s.getState(entry.client)
			if slices.ContainsFunc(entry.ranges, func(r DeleteRange) bool { return r.Clock < state }) {
				return true
			}
		}
	}
	return false
}

// Place is where an item sits: its root, then the map keys below it. A list
// position has no key and is nil. Depth counts every level, Keys only the
// first ones.
type Place struct {
	Root  jsjson.Str
	Keys  [3]*jsjson.Str
	Depth int
}

func (p Place) below(key *jsjson.Str) Place {
	if p.Depth < len(p.Keys) {
		p.Keys[p.Depth] = key
	}
	p.Depth++
	return p
}

// placer remembers each type's place, so a deep update is climbed once and
// not once for each item.
type placer struct {
	places map[*typeCore]Place
	steps  int
}

func (p *placer) of(item *Item) Place {
	var climb []*typeCore
	core := item.parent.(AbstractType).core()
	place, known := p.places[core]
	for !known {
		p.steps++
		if core.item == nil {
			place = Place{Root: *core.rootName}
			p.places[core] = place
			break
		}
		climb = append(climb, core)
		core = core.item.parent.(AbstractType).core()
		place, known = p.places[core]
	}
	for i := len(climb) - 1; i >= 0; i-- {
		place = place.below(climb[i].item.parentSub)
		p.places[climb[i]] = place
	}
	return place.below(item.parentSub)
}

// Touched visits every item the transaction added or deleted. One it both
// added and deleted comes twice. A run the document already collected has no
// place and is left out.
func (t *Transaction) Touched(visit func(item *Item, at Place) error) error {
	return t.touched(&placer{places: map[*typeCore]Place{}}, visit)
}

func (t *Transaction) touched(p *placer, visit func(item *Item, at Place) error) error {
	store := t.doc.store
	between := func(client, from, to uint64) error {
		structs := store.clients[client]
		for i := store.findIndex(client, from); i < len(structs) && structs[i].head().id.Clock < to; i++ {
			if item, ok := structs[i].(*Item); ok {
				if err := visit(item, p.of(item)); err != nil {
					return err
				}
			}
		}
		return nil
	}
	for _, start := range t.before.inStoreOrder() {
		if from, to := start.clock, store.getState(start.client); from < to {
			if err := between(start.client, max(from, store.clients[start.client][0].head().id.Clock), to); err != nil {
				return err
			}
		}
	}
	for _, entry := range t.deleteSet.clients {
		for _, r := range entry.ranges {
			if err := between(entry.client, r.Clock, r.Clock+r.Length); err != nil {
				return err
			}
		}
	}
	return nil
}
