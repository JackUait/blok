package room

import (
	"context"
	"errors"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

// MaxFreePlans is how often AgentCommand plans with the lane free before it
// holds the lane for one last plan.
const MaxFreePlans = 3

// Command is an edit too slow to plan inside the lane. Both parts may run
// several times; the last run is the one that is applied.
type Command struct {
	// Read copies what Plan needs out of the live doc, in the lane. head is
	// nil in a room without a journal.
	Read func(ctx context.Context, doc *yjs.Doc, head *Receipt) error
	// Plan works out the edit from that copy. It must not touch the doc.
	Plan func(ctx context.Context) ([]convert.EditOp, error)
}

// errDocumentMoved: the doc changed between a command's read and its apply.
var errDocumentMoved = errors.New("collab: the document changed while the command was planned.")

// docStamp names one state of one loaded doc.
type docStamp struct {
	doc     *yjs.Doc
	lineage string
	changes uint64
}

func (r *Room) stampLocked() docStamp {
	return docStamp{doc: r.doc, lineage: r.tag.Lineage, changes: r.docChanges}
}

func (r *Room) headLocked() *Receipt {
	if r.session == nil {
		return nil
	}
	return &Receipt{r.tag, r.committedThrough}
}

// AgentCommand is AgentEdit for a slow plan: people's edits go on while it
// plans, and only the read and the apply take the lane. A doc that changed
// meanwhile is read and planned again. An expect the doc moved past refuses
// the edit instead. Commands on one doc run one at a time, in arrival order.
func (m *Manager) AgentCommand(ctx context.Context, docID string, command Command, operationID string, digest []byte,
	actorID string, expect *Precondition, applied Applied, note *RecordNote) (EditResult, error) {
	if err := checkEditIDs(docID, operationID); err != nil {
		return EditResult{}, err
	}
	if expect != nil && m.operations == nil {
		return EditResult{Status: EditPreconditionRequired}, nil
	}
	leave, err := m.QueueCommand(ctx, docID)
	if err != nil {
		return EditResult{}, err
	}
	defer leave()

	for range MaxFreePlans {
		var seen docStamp
		read, err := m.editInRoom(docID, func(r *Room) (*EditResult, error) {
			return r.preview(ctx, func(ctx context.Context, doc *yjs.Doc) ([]convert.EditOp, error) {
				seen = r.stampLocked()
				return nil, command.Read(ctx, doc, r.headLocked())
			}, expect)
		})
		if err != nil || read.Status != EditPreviewed {
			return read, err
		}
		ops, err := command.Plan(ctx)
		if err != nil {
			return planRefusal(err)
		}
		edit, err := m.editInRoom(docID, func(r *Room) (*EditResult, error) {
			return r.edit(ctx, func(context.Context, *yjs.Doc) ([]convert.EditOp, error) {
				if r.stampLocked() != seen {
					return nil, errDocumentMoved
				}
				return ops, nil
			}, true, operationID, digest, actorID, expect, applied, note)
		})
		if !errors.Is(err, errDocumentMoved) {
			return edit, err
		}
	}

	return m.editInRoom(docID, func(r *Room) (*EditResult, error) {
		return r.edit(ctx, func(lifetime context.Context, doc *yjs.Doc) ([]convert.EditOp, error) {
			if err := command.Read(lifetime, doc, r.headLocked()); err != nil {
				return nil, err
			}
			return command.Plan(ctx)
		}, true, operationID, digest, actorID, expect, applied, note)
	})
}

// planRefusal is the answer for a plan that failed. The doc is untouched.
func planRefusal(err error) (EditResult, error) {
	if refusal, ok := isEditRefusal(err); ok {
		return EditResult{Status: refusalStatus(refusal), Err: refusal}, nil
	}
	if isTransient(err) {
		return EditResult{Status: EditOverloaded, Err: err}, nil
	}
	return EditResult{}, err
}

// commandLine is one doc's queue of commands. users counts the holder and
// the waiters, so the last one out removes it.
type commandLine struct {
	lane  lane
	users int
}

// hasCommands is whether a command on this doc runs or waits.
func (m *Manager) hasCommands(docID string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.commands[docID] != nil
}

// QueueCommand waits for this doc's earlier commands and returns the call
// that lets the next one in. Do not call it again before leave: it would
// wait for itself.
func (m *Manager) QueueCommand(ctx context.Context, docID string) (leave func(), err error) {
	m.mu.Lock()
	line := m.commands[docID]
	if line == nil {
		line = &commandLine{}
		m.commands[docID] = line
	}
	line.users++
	m.mu.Unlock()
	drop := func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		line.users--
		if line.users == 0 {
			delete(m.commands, docID)
		}
	}
	if err := line.lane.enter(ctx); err != nil {
		drop()
		return nil, err
	}
	return func() {
		line.lane.leave()
		drop()
	}, nil
}
