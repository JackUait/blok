package auth

import (
	"context"
	"encoding/json"
)

// ChangeLimiter is an optional Authorization hook for a writer who may change
// only some things. It is asked after CanWriteDocument said yes: when a
// socket joins, on each RecheckAccess, on POST /edit and on a history
// restore. A nil check lets the writer change everything. A writer with a
// check may not reset the document or delete its history. An error refuses
// the writer. A host that wraps its Authorization in another type must
// implement it on the wrapper too, or it is not found and nobody is limited.
type ChangeLimiter interface {
	LimitChanges(ctx context.Context, u User, documentID string) (ChangeCheck, error)
}

// ChangeCheck reports whether the writer may make change. It is asked for
// every update, before anything is applied, stored or sent. False or a panic
// refuses the whole update. It holds up everyone on the document, so it must
// not wait for anything, and must not use change after it returns.
type ChangeCheck func(change *Change) bool

// Change is what one update would do to a document.
type Change struct {
	// Blocks are the blocks it adds, removes, edits or moves.
	Blocks []BlockChange
	// Page are the page's own fields it writes: "title", and "values.<key>".
	Page []string
	// Find is a block as it is before the change, touched or not, or nil.
	Find func(id string) *Block
	// Children are the blocks below id before the change: those its list
	// names and those that name it as parent. The first call reads every
	// block's parent, so call it only for a block that is moved or removed.
	Children func(id string) []string
}

// BlockChange is one block an update touches. It may be equal before and
// after: the update can write what is already there.
type BlockChange struct {
	ID string
	// Before is nil for a new block, After for a removed one.
	Before, After *Block
	// Fields are the block's stored keys the update writes, sorted, one level
	// deeper in data: "type", "data.text". All of them for a new block.
	Fields []string
	// Moved: its place in a parent's list, or its parent, is written. True
	// too for the children listed in a removed block.
	Moved bool
}

// Block is a block on one side of a change.
type Block struct {
	Type string
	// Parent is "" at the top level.
	Parent string
	// JSON is the block as in the document JSON. Names keep their case, so
	// read it into a map: a Go struct takes "Data" for "data" too. Rich text
	// still held as HTML stays an HTML string. It is read on demand, so call it only when
	// the type does not settle the answer.
	JSON func() (json.RawMessage, error)
}

// LimitChanges asks hook for the writer's check, nil when it has no
// ChangeLimiter.
func LimitChanges(ctx context.Context, hook Authorization, u User, documentID string) (ChangeCheck, error) {
	if limiter, limits := hook.(ChangeLimiter); limits {
		return limiter.LimitChanges(ctx, u, documentID)
	}
	return nil, nil
}
