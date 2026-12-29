package room

import (
	"context"
	"errors"
	"sync"
	"time"
)

// ErrStillReceiving: the time was over before all that was received was
// worked through. The change did not run.
var ErrStillReceiving = errors.New("collab: what was received before is not worked through yet.")

// changeLimit bounds the host's change, and the recheck after it, because
// the document serves nobody meanwhile.
const changeLimit = 5 * time.Second

// receiver is a member that counts what it received (SocketMember). Received
// is a mark; WorkedThrough waits until all before that mark is done.
type receiver interface {
	Received() int64
	WorkedThrough(ctx context.Context, upTo int64) error
}

// memberSet changes only inside the lane, as the rest of the room, but
// receivers may be asked at any time.
type memberSet struct {
	ordered[*Membership, struct{}]
	mu sync.Mutex
}

func (s *memberSet) set(membership *Membership, value struct{}) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ordered.set(membership, value)
}

func (s *memberSet) remove(membership *Membership) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.ordered.remove(membership)
}

func (s *memberSet) clear() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ordered.clear()
}

// received marks what every member received up to now.
func (s *memberSet) received() map[receiver]int64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	marks := make(map[receiver]int64, s.ordered.len())
	for membership := range s.ordered.all() {
		if member, ok := membership.member.(receiver); ok {
			marks[member] = member.Received()
		}
	}
	return marks
}

// AfterReceived runs change once all that the document's members sent before
// the call is worked through, and rechecks every member before the document
// serves anything else. It answers how many members the recheck closed, those
// it could not check in time too. ctx bounds the wait only.
func (m *Manager) AfterReceived(ctx context.Context, docID string, change func(context.Context) error) (int, error) {
	if docID == "" {
		return 0, ErrEmptyDocID
	}
	r := m.loaded(docID)
	expelled, err := 0, error(nil)
	if r == nil {
		if ctx.Err() != nil {
			return 0, errors.Join(ErrStillReceiving, ctx.Err())
		}
		err = limited(ctx, change)
	} else {
		expelled, err = r.afterReceived(ctx, change)
	}
	if errors.Is(err, ErrStillReceiving) {
		return expelled, err
	}
	// Opened meanwhile: its members may have been let in before the change.
	if opened := m.loaded(docID); opened != nil && opened != r {
		more, failed := opened.recheckEverybody(ctx)
		expelled += more
		err = errors.Join(err, failed)
	}
	return expelled, err
}

func (m *Manager) loaded(docID string) *Room {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.rooms[docID]
}

func (r *Room) afterReceived(ctx context.Context, change func(context.Context) error) (expelled int, err error) {
	for member, upTo := range r.members.received() {
		if err := member.WorkedThrough(ctx, upTo); err != nil {
			return 0, errors.Join(ErrStillReceiving, err)
		}
	}
	if err := r.lane.enter(ctx); err != nil {
		return 0, errors.Join(ErrStillReceiving, err)
	}
	defer r.lane.leave()
	err = limited(ctx, change)
	// Also after a failure: the change may have been made all the same.
	expelled, failed := r.recheckEverybodyLocked(ctx)
	return expelled, errors.Join(err, failed)
}

// recheckEverybody waits for the document without a limit: a member that is
// not asked would keep its old right.
func (r *Room) recheckEverybody(ctx context.Context) (int, error) {
	if err := r.lane.enter(context.WithoutCancel(ctx)); err != nil {
		return 0, err
	}
	defer r.lane.leave()
	return r.recheckEverybodyLocked(ctx)
}

// recheckEverybodyLocked closes every member that is not checked in time.
func (r *Room) recheckEverybodyLocked(ctx context.Context) (expelled int, err error) {
	err = limited(ctx, func(ctx context.Context) (err error) {
		expelled, err = r.recheckAccessLocked(ctx, true)
		return err
	})
	return expelled, err
}

// limited outlives the caller: a change that is made needs its recheck.
func limited(ctx context.Context, run func(context.Context) error) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), changeLimit)
	defer cancel()
	return run(ctx)
}
