package blokserver

import (
	"context"

	"github.com/JackUait/blok/packages/server/go/v3/internal/auth"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/room"
)

// User is the caller of one request.
type User = auth.User

// Authorization narrows document access, like IBlokAuthorization: it may
// only refuse what the ticket would allow.
type Authorization = auth.Authorization

// HistoryReadAuthorizer, HistoryWindower and HistoryHolder are optional:
// an Authorization that also implements one is asked by the history routes.
// See internal/auth for what each decides.
type (
	HistoryReadAuthorizer = auth.HistoryReadAuthorizer
	HistoryWindower       = auth.HistoryWindower
	HistoryHolder         = auth.HistoryHolder
)

// WithUser returns ctx carrying u, for a host's own auth middleware.
func WithUser(ctx context.Context, u User) context.Context { return auth.WithUser(ctx, u) }

// WithOwnStamps returns ctx for an edit the host itself sends to the handler.
// Its inserts keep the createdAt/By/With and lastEditedAt/By/With they bring,
// also with CollabStampAuthority, for blocks the host brings back. Never put it
// on a request from outside: the caller could say who wrote a block.
func WithOwnStamps(ctx context.Context) context.Context { return room.WithOwnStamps(ctx) }

// UserFrom returns the user the request carries. In ticket mode the guard
// sets it from the verified pass.
func UserFrom(ctx context.Context) (User, bool) { return auth.UserFrom(ctx) }

// ChangeLimiter is optional too: it limits what a writer may change. See
// internal/auth for when it is asked.
type (
	ChangeLimiter = auth.ChangeLimiter
	ChangeCheck   = auth.ChangeCheck
	Change        = auth.Change
	BlockChange   = auth.BlockChange
	Block         = auth.Block
)
