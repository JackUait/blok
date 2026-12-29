package room

import (
	"context"
	"fmt"

	"github.com/JackUait/blok/packages/server/go/v3/internal/auth"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/docendpoint"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

// changeRefused is the rejection code for a change the writer may not make.
const changeRefused = "change-not-allowed"

type changeCheckKey struct{}

// WithChangeCheck limits the edits made under ctx: Edit, AgentEdit and
// Restore ask check before they apply anything. Nil limits nothing.
func WithChangeCheck(ctx context.Context, check auth.ChangeCheck) context.Context {
	return context.WithValue(ctx, changeCheckKey{}, check)
}

// ChangeCheckFrom is the check WithChangeCheck put there, or nil.
func ChangeCheckFrom(ctx context.Context) auth.ChangeCheck {
	check, _ := ctx.Value(changeCheckKey{}).(auth.ChangeCheck)
	return check
}

// allowsLocked asks check about update, with nothing applied. Whatever goes
// wrong on the way is a no.
func (r *Room) allowsLocked(check auth.ChangeCheck, update *yjs.DecodedUpdate) (allowed bool) {
	refuse := func(why any) {
		r.logf(fmt.Sprintf(`collab: room "%s" could not check a change, so it is refused: %v`, r.docID, why))
	}
	defer func() {
		if failure := recover(); failure != nil {
			refuse(failure)
			allowed = false
		}
	}()
	change, done, err := convert.DescribeChange(r.doc, update, docendpoint.Serialize)
	if err != nil {
		refuse(err)
		return false
	}
	defer done()
	return len(change.Blocks)+len(change.Page) == 0 || check(change)
}

// allowsOpsLocked is allowsLocked for an edit: it is drafted first, for the
// update it would send. That costs what the edit holds, not what the document
// does.
func (r *Room) allowsOpsLocked(check auth.ChangeCheck, ops []convert.EditOp) (bool, error) {
	convert.TypeRoots(r.doc)
	update, err := r.doc.Draft(func() error { return r.converter.ApplyOps(r.lifetime, r.doc, ops) })
	if err != nil || update == nil {
		return true, err
	}
	decoded, err := yjs.Decode(update)
	if err != nil {
		return false, err
	}
	return r.allowsLocked(check, decoded), nil
}
