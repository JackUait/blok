package jsruntime

import (
	"context"
	"errors"
)

// ErrNotNeeded ends a call whose answer nobody needs any more.
var ErrNotNeeded = errors.New("jsruntime: nobody needs the answer any more")

type notNeededKey struct{}

// UnlessNotNeeded lets a call wait for an engine only until gone closes. A
// call that runs goes on: stopping it would replace the engine, with all the
// documents it keeps.
func UnlessNotNeeded(ctx context.Context, gone <-chan struct{}) context.Context {
	return context.WithValue(ctx, notNeededKey{}, gone)
}

// NotNeeded closes when nobody needs the answer. Nil, which never closes,
// without UnlessNotNeeded.
func NotNeeded(ctx context.Context) <-chan struct{} {
	gone, _ := ctx.Value(notNeededKey{}).(<-chan struct{})
	return gone
}
