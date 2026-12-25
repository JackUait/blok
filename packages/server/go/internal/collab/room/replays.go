package room

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"hash"
	"iter"
	"slices"
	"sync"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/operation"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

const (
	maxReplays = 4
	// memoryPerByte is what a rebuilt document takes for a byte of its updates:
	// 28 was measured with short paragraphs, 19 with table rows.
	memoryPerByte = 28
	keepReplayFor = 5 * time.Minute
)

// keptReplay is one lineage rebuilt up to a record, with its export there.
type keptReplay struct {
	docID, lineage string
	doc            *yjs.Doc
	cache          *convert.ExportCache
	last           *stepExport
	at             uint64
	bytes          int64
	// use is the number of the last put.
	use uint64
	// applied counts the updates of the last run.
	applied int
	// past is the hash of the baseline and the records up to at.
	past [sha256.Size]byte
}

func (r *keptReplay) memory() int64 { return r.bytes * memoryPerByte }

// replays keeps the last few, so a change signal need not start from the
// baseline each time.
type replays struct {
	// limit is Options.ReplayMemoryBytes, for all of them together.
	limit int64
	// timers drop what is not used. Without them it stays.
	timers Timers

	mu   sync.Mutex
	kept []*keptReplay // the last used one is last
	// purges changes with each forget, for the replays that are in use then.
	purges int
	uses   uint64
	// applied and read count updates and blocks, for tests.
	applied, read int
}

var errOtherPast = errors.New("collab: the kept replay has another past")

// changes is ReplayChanges, from a kept replay when that has the same past.
// Call done after the last use of the answer: the blocks in it are the kept
// replay's own, and done makes them ready for the next one.
func (k *replays) changes(ctx context.Context, docID, lineage string, baseline [][]byte, records iter.Seq2[operation.Record, error],
	firstBefore uint64, converter HistoryConverter, maxBytes int64) (changes []RecordChanges, done func(), err error) {
	r, purges := k.take(docID, lineage, firstBefore)
	var slots []convert.RichTextHTMLSlot
	if r != nil {
		changes, slots, err = k.run(ctx, r, baseline, records, firstBefore, converter, maxBytes)
	}
	if r == nil || errors.Is(err, errOtherPast) {
		r = &keptReplay{docID: docID, lineage: lineage, cache: &convert.ExportCache{}}
		changes, slots, err = k.run(ctx, r, baseline, records, firstBefore, converter, maxBytes)
	}
	if err != nil {
		return nil, nil, err
	}
	return changes, func() {
		// Resolve wrote segments over the HTML that the next diff compares.
		for _, slot := range slots {
			slot.Target.Set(slot.Key, slot.HTML.HTML)
		}
		k.put(r, purges)
	}, nil
}

// unseen leaves out the records that r holds, and fails when the past is not
// the one r was built from.
func (r *keptReplay) unseen(past hash.Hash, records iter.Seq2[operation.Record, error]) iter.Seq2[operation.Record, error] {
	built, at, known := r.doc != nil, r.at, r.past
	return func(yield func(operation.Record, error) bool) {
		same := !built
		check := func() bool {
			same = same || [sha256.Size]byte(past.Sum(nil)) == known
			return same
		}
		for record, err := range records {
			if err != nil {
				yield(record, err)
				return
			}
			held := built && record.Sequence <= at
			if !held && !check() {
				yield(record, errOtherPast)
				return
			}
			size := hashUpdate(past, record.Sequence, record.Update)
			if held {
				r.bytes += size
				continue
			}
			if !yield(record, nil) {
				return
			}
		}
		if !check() {
			yield(operation.Record{}, errOtherPast)
		}
	}
}

func (k *replays) run(ctx context.Context, r *keptReplay, baseline [][]byte, records iter.Seq2[operation.Record, error],
	firstBefore uint64, converter HistoryConverter, maxBytes int64) ([]RecordChanges, []convert.RichTextHTMLSlot, error) {
	past := sha256.New()
	r.bytes, r.applied = 0, 0
	for _, frame := range baseline {
		r.bytes += hashUpdate(past, 0, frame)
	}
	read := r.cache.Reads()
	changes, slots, err := replayChanges(ctx, r, baseline, r.unseen(past, records), firstBefore, converter, maxBytes)
	k.mu.Lock()
	k.applied += r.applied
	k.read += r.cache.Reads() - read
	k.mu.Unlock()
	past.Sum(r.past[:0])
	return changes, slots, err
}

func hashUpdate(past hash.Hash, sequence uint64, update []byte) int64 {
	var head [16]byte
	binary.BigEndian.PutUint64(head[:8], sequence)
	binary.BigEndian.PutUint64(head[8:], uint64(len(update)))
	past.Write(head[:])
	past.Write(update)
	return int64(len(update))
}

// take also removes: a replay changes while it is in use, and one that failed
// must not be found again.
func (k *replays) take(docID, lineage string, firstBefore uint64) (*keptReplay, int) {
	k.mu.Lock()
	defer k.mu.Unlock()
	i := slices.IndexFunc(k.kept, func(r *keptReplay) bool { return r.docID == docID })
	if i < 0 {
		return nil, k.purges
	}
	r := k.kept[i]
	k.kept = slices.Delete(k.kept, i, i+1)
	if r.lineage != lineage || r.at > firstBefore {
		return nil, k.purges
	}
	return r, k.purges
}

func (k *replays) put(r *keptReplay, purges int) {
	if r.memory() > k.limit {
		return
	}
	k.mu.Lock()
	if k.purges != purges {
		k.mu.Unlock()
		return
	}
	k.kept = append(slices.DeleteFunc(k.kept, func(o *keptReplay) bool { return o.docID == r.docID }), r)
	var memory int64
	for i := len(k.kept) - 1; i >= 0; i-- {
		if memory += k.kept[i].memory(); memory > k.limit || len(k.kept)-i > maxReplays {
			k.kept = slices.Delete(k.kept, 0, i+1)
			break
		}
	}
	k.uses++
	use := k.uses
	r.use = use
	k.mu.Unlock()
	if k.timers != nil {
		// Holds only the number: a timer must not keep a dropped document alive.
		// Armed outside the lock: a timer that fires at once takes it.
		k.timers.AfterFunc(keepReplayFor, func() { k.expire(use) })
	}
}

// expire drops the replay that was not used again since use.
func (k *replays) expire(use uint64) {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.kept = slices.DeleteFunc(k.kept, func(r *keptReplay) bool { return r.use == use })
}

func (k *replays) forget(docID string) {
	if k == nil {
		return
	}
	k.mu.Lock()
	defer k.mu.Unlock()
	k.purges++
	k.kept = slices.DeleteFunc(k.kept, func(r *keptReplay) bool { return r.docID == docID })
}
