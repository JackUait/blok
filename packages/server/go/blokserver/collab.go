package blokserver

import (
	"context"
	"errors"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/blokagent"
	"github.com/JackUait/blok/packages/server/go/v3/blokdocs"
	"github.com/JackUait/blok/packages/server/go/v3/internal/blob"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/docendpoint"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/journal"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/room"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/workingset"
	"github.com/JackUait/blok/packages/server/go/v3/internal/dotnet"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsruntime"
)

// CollabLogCategory is the category every room warning carries, as C#'s
// ILogger category. A host filters on it.
const CollabLogCategory = "Blok.Server.Collab"

// docEndpointRequestTimeout is DocEndpointRequestTimeout: 30 s per request.
const docEndpointRequestTimeout = 30 * time.Second

// collabRooms builds the room manager on first use, as C# resolves its
// singletons: a host that never opens a room never touches the directory.
type collabRooms struct {
	server  *Server
	once    sync.Once
	manager *room.Manager
	err     error
}

func (c *collabRooms) get() (*room.Manager, error) {
	c.once.Do(func() { c.manager, c.err = c.server.buildRoomManager() })
	return c.manager, c.err
}

func (c *collabRooms) Join(ctx context.Context, doc string, member collab.Member) (collab.JoinResult, error) {
	manager, err := c.get()
	if err != nil {
		return collab.JoinResult{}, err
	}
	return manager.Join(ctx, doc, member)
}

// hasJournal is CollabOperationStoreSource answering a store.
func (s *Server) hasJournal() bool {
	return s.options.CollabEnabled &&
		(s.options.CollabOperationStore != nil || s.options.CollabJournal || s.conformanceJournal)
}

func (s *Server) collabLog(message string) {
	if logger := s.options.Logger; logger != nil {
		logger.Warn(message, slog.String("category", CollabLogCategory))
	}
}

func (s *Server) corruptLog(doc string) {
	if logger := s.options.Logger; logger != nil {
		logger.Error(`collab: a stored version of "`+doc+`" could not be read`, slog.String("category", CollabLogCategory))
	}
}

func (s *Server) buildRoomManager() (*room.Manager, error) {
	o := &s.options
	var store room.WorkingSetStore
	if o.CollabS3Prefix != "" {
		objects, err := blob.NewS3(&blob.S3{
			Endpoint: o.S3Endpoint, Region: o.S3Region, Bucket: o.S3Bucket, AccessKey: o.S3AccessKey,
			SecretKey: o.S3SecretKey, PublicURL: o.S3BucketURL, Addressing: o.S3Addressing,
			MaxSpoolBytes: o.MaxUploadBytes, Now: s.clock,
		})
		if err != nil {
			return nil, err
		}
		s3, err := workingset.NewS3Store(objects, o.CollabS3Prefix, s.collabLog)
		if err != nil {
			return nil, err
		}
		store = s3
	} else {
		store = workingset.NewLocalStore(o.CollabDirectory, s.collabLog)
	}

	endpoint, _ := dotnet.ParseAbsoluteURI(o.DocEndpoint)
	client := docendpoint.New(docendpoint.Options{
		Endpoint:       endpoint,
		Authorization:  o.DocEndpointAuth,
		RequestTimeout: docEndpointRequestTimeout,
	}, nil)

	fields, err := convert.NewRichTextFields(richTextFieldEntries(o.RichTextFields))
	if err != nil {
		return nil, err
	}
	converter := &convert.DocConverter{
		Now:    func() time.Time { return s.clock() },
		HTML:   convert.RuntimeHTMLReader{Runtime: s.runtime},
		Fields: fields,
		Log:    s.collabLog,
	}

	roomOptions := s.options.roomOptions(func() time.Time { return s.clock() })
	var operations room.OperationStore
	if o.CollabOperationStore != nil {
		// Only the built-in journal states its append limit.
		operations = o.CollabOperationStore
	} else if s.hasJournal() {
		local, err := journal.NewStore(o.CollabDirectory, journal.StoreOptions{
			MaxUpdateBytes: journalUpdateLimit(o.CollabMaxMessageBytes),
			Log:            s.collabLog,
		})
		if err != nil {
			return nil, err
		}
		operations = room.LocalJournal{Store: local}
		roomOptions.MaxUpdateBytes = local.MaxUpdateBytes()
	}
	return room.NewManager(room.ManagerOptions{
		Store:      store,
		Endpoint:   client,
		Converter:  converter,
		Room:       roomOptions,
		Log:        s.collabLog,
		Operations: operations,
		Activity:   o.CollabActivityObserver,
		Notes:      o.CollabRecordNotes,
	}), nil
}

// journalUpdateLimit lets the built-in journal keep whatever a socket may
// send, up to what a record can hold. A lower message limit does not lower
// it: an HTTP edit is not a socket message.
func journalUpdateLimit(maxMessageBytes int) int64 {
	return min(max(int64(maxMessageBytes), journal.DefaultMaxUpdateBytes), journal.MaxUpdateLength)
}

func (o *settings) roomOptions(clock func() time.Time) room.Options {
	return room.OptionsWith(func(ro *room.Options) {
		ro.AnnouncedMaxMessageBytes = int64(o.CollabMaxMessageBytes)
		ro.RestoreTrashesPages = o.CollabRestoreTrashesPages
		if o.CollabChangeSignalWindow > 0 {
			ro.ChangeSignalWindow = o.CollabChangeSignalWindow
		}
		ro.ReplayMemoryBytes = o.CollabReplayMemoryBytes
		ro.Now = clock
		if o.Timers != nil {
			ro.Timers = o.Timers
		}
	})
}

// richTextFieldEntries orders the map by block type: a Go map has no input
// order to keep.
func richTextFieldEntries(fields map[string][]string) []convert.RichTextFieldEntry {
	types := make([]string, 0, len(fields))
	for kind := range fields {
		types = append(types, kind)
	}
	slices.Sort(types)
	entries := make([]convert.RichTextFieldEntry, 0, len(types))
	for _, kind := range types {
		entries = append(entries, convert.RichTextFieldEntry{Type: kind, Fields: fields[kind]})
	}
	return entries
}

// lazyRuntime builds the engine pool on its first use (an HTML read or an
// agent call): C# registers the runtime but does not warm it for a
// collaboration host.
type lazyRuntime struct {
	options jsruntime.Options
	once    sync.Once
	pool    *jsruntime.Pool
	err     error
}

// newCollabRuntime is a variable so a test can count the builds.
var newCollabRuntime = jsruntime.NewPool

func (l *lazyRuntime) Invoke(ctx context.Context, op, input string, timeout *time.Duration) (string, error) {
	l.once.Do(func() { l.pool, l.err = newCollabRuntime(l.options) })
	if l.err != nil {
		return "", l.err
	}
	return l.pool.Invoke(ctx, op, input, timeout)
}

func (l *lazyRuntime) InvokeBringing(ctx context.Context, op string, size int, write func() (string, error), timeout *time.Duration) (string, error) {
	l.once.Do(func() { l.pool, l.err = newCollabRuntime(l.options) })
	if l.err != nil {
		return "", l.err
	}
	return l.pool.InvokeBringing(ctx, op, size, write, timeout)
}

// ErrCollabDisabled: a collab call on a server built without CollabEnabled.
var ErrCollabDisabled = errors.New("Collaboration is disabled.")

// ErrNoAuthorize: PurgeDocument needs its authorize callback.
var ErrNoAuthorize = errors.New("collab: document purge needs an authorize callback.")

// PurgeDocument's and RecheckAccess's refusals, matched with errors.Is.
// They stand in for C#'s exception types:
//   - ErrEmptyDocID and ErrNotSingleSegment: ArgumentException;
//   - ErrPurgeNotAuthorized: UnauthorizedAccessException;
//   - ErrPurgeUnsupported: NotSupportedException (a CollabOperationStore
//     that is not also a collabstore.PurgeStore).
var (
	ErrEmptyDocID         = room.ErrEmptyDocID
	ErrNotSingleSegment   = room.ErrNotSingleSegment
	ErrPurgeNotAuthorized = room.ErrPurgeNotAuthorized
	ErrPurgeUnsupported   = room.ErrPurgeUnsupported
)

// ErrStillReceiving is AfterReceived's refusal, matched with errors.Is: the
// change did not run.
var ErrStillReceiving = room.ErrStillReceiving

// PurgeOutcome is CollabDocumentPurgeOutcome.
type PurgeOutcome int

const (
	// Purged: the document is gone, and its id is refused until the process
	// restarts.
	Purged PurgeOutcome = iota
	// PurgeOpenElsewhere: another live process holds the journal.
	PurgeOpenElsewhere
)

// RecheckAccess is ICollabRoomManager.RecheckAccessAsync: it rechecks every
// member of a loaded document against the Authorization hook and closes the
// ones that fail with 4403. It answers how many were closed. A client
// that offered blok-sync.access and may still read is not closed when it loses
// or regains write: it is told, and stays. A check that fails closes its member
// with 4503, and the client comes back to be checked again.
//
// When ctx ends first, the members that were not asked yet keep their rights,
// and the error is that of ctx. Call it again then.
func (s *Server) RecheckAccess(ctx context.Context, doc string) (int, error) {
	if s.collab == nil {
		return 0, ErrCollabDisabled
	}
	manager, err := s.collab.get()
	if err != nil {
		return 0, err
	}
	return manager.RecheckAccess(ctx, doc)
}

// AfterReceived takes a right away without losing what people already sent.
// It waits until every message that this server received for doc before the
// call is worked through, under the rights it came with. Then it runs change,
// where the host commits the new rights, and rechecks every connection as
// RecheckAccess does. No message is served between change and the recheck. It
// answers how many connections were closed.
//
// The recheck has 5 seconds for all connections together. Who is not checked by
// then is closed with 4503 and comes back to be checked again. Those count as
// closed, and the error is context.DeadlineExceeded.
//
// ctx bounds the wait only. When it ends first, change does not run and the
// error is ErrStillReceiving. What comes after the call does not lengthen the
// wait, and a connection that ended is not waited for.
//
// change holds up everybody in doc. Its context ends after 5 seconds, and it
// must return then. It must not call this server for the same doc: that waits
// for change itself. The connections are rechecked after a change that failed
// too, because it may have been committed.
//
// Use RecheckAccess where a right must end at once, such as a removed person
// or a signed-out session. A client that is over the read-ahead limit of 1 MiB
// has more on the way, and that counts as later. Call it on each server that
// serves doc, as RecheckAccess.
func (s *Server) AfterReceived(ctx context.Context, doc string, change func(context.Context) error) (int, error) {
	if s.collab == nil {
		return 0, ErrCollabDisabled
	}
	manager, err := s.collab.get()
	if err != nil {
		return 0, err
	}
	return manager.AfterReceived(ctx, doc, change)
}

// PurgeDocument is ICollabDocumentPurger.PurgeDocumentAsync: authorize
// runs first; then open sockets close 4403 and the working set and journal
// are deleted.
func (s *Server) PurgeDocument(ctx context.Context, doc string, authorize func(context.Context) (bool, error)) (PurgeOutcome, error) {
	if s.collab == nil {
		return 0, ErrCollabDisabled
	}
	// C# checks the id before the callback.
	if doc == "" {
		return 0, ErrEmptyDocID
	}
	if authorize == nil {
		return 0, ErrNoAuthorize
	}
	manager, err := s.collab.get()
	if err != nil {
		return 0, err
	}
	outcome, err := manager.Purge(ctx, doc, authorize)
	if err != nil {
		return 0, err
	}
	if outcome == journal.PurgeOpenElsewhere {
		return PurgeOpenElsewhere, nil
	}
	return Purged, nil
}

// warnOpenSyncRoutes is the open-routes warning, under the host category:
// the standalone host prints only the room category, so it never shows it.
func (s *Server) warnOpenSyncRoutes(prefix string) {
	logger := s.options.Logger
	if logger == nil {
		return
	}
	history := []string{
		"GET " + prefix + "/sync/{doc}/history",
		"GET " + prefix + "/sync/{doc}/history/{lineage}/{sequence}",
		"DELETE " + prefix + "/sync/{doc}/history/{lineage}",
		"POST " + prefix + "/sync/{doc}/history/{lineage}/{sequence}/restore",
		"POST " + prefix + "/sync/{doc}/history/{lineage}/{sequence}/restore/preview",
		"GET " + prefix + "/sync/{doc}/history/{lineage}/{sequence}/changes",
		"GET " + prefix + "/sync/{doc}/history/at",
		"GET " + prefix + "/sync/{doc}/history/changes",
	}
	sync, reset, edit, state := "GET "+prefix+"/sync/{doc}", "POST "+prefix+"/sync/{doc}/reset",
		"POST "+prefix+"/sync/{doc}/edit", "GET "+prefix+"/sync/{doc}/state"
	// The fields are C#'s EventId 2 "CollabOpen" and its message fields.
	logger.Warn(`collab: no authorization hook is set and Auth is "none", so `+sync+`, `+reset+`, `+edit+`, `+state+` and `+
		strings.Join(history, ", ")+
		` are open to anyone who can reach this app unless the host puts its own auth in front; set Options.Authorization or set Auth to "ticket"`,
		slog.String("category", "Blok.Server.AspNetCore"),
		slog.Int("EventId", 2), slog.String("EventName", "CollabOpen"),
		slog.String("Sync", sync), slog.String("Reset", reset), slog.String("Edit", edit), slog.String("State", state),
		slog.String("History", strings.Join(history, ", ")))
}

// Runtime is the server's shared JS engine pool, so blokmcp (via
// blokmcp.Options.Runtime) can run on the same pool as DocumentConverter,
// AgentExecutor and the rooms without loading a second set of engines.
func (s *Server) Runtime() blokdocs.Runtime { return s.runtime }

// DocumentConverter is the server's IBlokDocumentConverter: one converter
// over the engine pool AgentExecutor and the rooms use, as C# AddBlokServer
// registers it. Nothing is built until the first conversion.
func (s *Server) DocumentConverter() *blokdocs.Converter {
	s.documentsOnce.Do(func() { s.documents = blokdocs.NewOnRuntime(s.runtime) })
	return s.documents
}

// AgentExecutor is the server's IBlokAgentExecutor: one executor over the
// server's engine pool that edits its live rooms when collaboration is on,
// as C# AddBlokDocuments registers it. No route calls it; a host embedding
// the server does. Nothing is built until the first call.
func (s *Server) AgentExecutor() (*blokagent.Executor, error) {
	s.agentOnce.Do(func() {
		var rooms *blokagent.Rooms
		if s.collab != nil {
			manager, err := s.collab.get()
			if err != nil {
				s.agentErr = err
				return
			}
			rooms = blokagent.NewRoomsWithHistory(manager, agentHistoryPolicy(s.options.Authorization))
		}
		s.agent = blokagent.NewOnRuntime(s.runtime, rooms)
	})
	return s.agent, s.agentErr
}

// agentHistoryPolicy is the host's history hooks for an agent call. The
// agent has no request, so the hooks get a user named by the person it acts
// for, else the agent. Nil when the host sets neither hook.
func agentHistoryPolicy(hook Authorization) blokagent.HistoryPolicy {
	reader, reads := hook.(HistoryReadAuthorizer)
	windower, windows := hook.(HistoryWindower)
	if !reads && !windows {
		return nil
	}
	return func(ctx context.Context, userID, docID string) (blokagent.HistoryAccess, error) {
		user := User{ID: userID, Name: userID, Authenticated: true}
		access := blokagent.HistoryAccess{CanRead: true}
		if reads {
			allowed, err := reader.CanReadHistory(ctx, user, docID)
			if err != nil {
				return blokagent.HistoryAccess{}, err
			}
			access.CanRead = allowed
		}
		if windows {
			window, err := windower.HistoryWindow(ctx, user, docID)
			if err != nil {
				return blokagent.HistoryAccess{}, err
			}
			access.Window = window
		}
		return access, nil
	}
}
