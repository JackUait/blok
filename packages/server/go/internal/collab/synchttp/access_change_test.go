package synchttp

import (
	"context"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/wire"
)

// What a client offers that knows the type-108 frame.
const synAccess = "blok-sync.access"

func accessNow(t *testing.T, app *synApp, want int) {
	t.Helper()
	if closed, err := app.manager.RecheckAccess(context.Background(), synDoc); err != nil || closed != want {
		t.Fatalf("RecheckAccess = %d, %v; want %d closed", closed, err, want)
	}
}

// A v2 client is told about its right in place: no close, so its caret, its
// scroll and its document stay.
func TestAWriterWhoLosesWriteReadsOnAndWritesAgain(t *testing.T) {
	hook := newSynHook()
	app := synStart(t, synOptions{ticket: true, hook: hook, journal: true})
	client := app.open(t, synProtocolV2, synAccess, writeTicket)
	lineage := synNext[wire.BlokControl](t, client).Tag.Lineage
	doc := synNewDoc()
	client.send(t, wire.SyncStep1{StateVector: doc.EncodeStateVector()})
	synApply(t, doc, synNext[wire.SyncStep2](t, client).Update)
	synNext[wire.SyncStep1](t, client)

	hook.edit(func(h *synHook) { h.deniedWrite["u1"] = true })
	accessNow(t, app, 0)
	if got := synNext[wire.Access](t, client); got.Write {
		t.Fatal("the client was told that it may write")
	}
	accessNow(t, app, 0) // Nothing changed, so nothing more is sent.
	update := synAppend(doc, "!")
	operation := wire.Operation{Lineage: lineage, OperationID: synOpOne, Update: update}
	client.send(t, operation)
	if got := synNext[wire.Rejection](t, client); got.Code != "read-only" {
		t.Fatalf("rejected with %q", got.Code)
	}

	hook.edit(func(h *synHook) { h.deniedWrite["u1"] = false })
	accessNow(t, app, 0)
	if got := synNext[wire.Access](t, client); !got.Write {
		t.Fatal("the client was not told that it may write again")
	}
	client.send(t, operation)
	synNext[wire.SyncUpdate](t, client)
	synNext[wire.Acknowledgement](t, client)

	hook.edit(func(h *synHook) { h.deniedRead["u1"] = true })
	accessNow(t, app, 1)
	if close := client.closeFrame(t); close != CloseForbidden {
		t.Fatalf("closed %+v", close)
	}
}

func TestAReaderIsToldSoWhenItJoinsAndWhenItMayWrite(t *testing.T) {
	hook := newSynHook()
	hook.deniedWrite["u1"] = true
	app := synStart(t, synOptions{ticket: true, hook: hook, journal: true})
	client := app.open(t, synProtocolV2, synAccess, writeTicket)
	synNext[wire.BlokControl](t, client)
	if got := synNext[wire.Access](t, client); got.Write {
		t.Fatal("a reader was told that it may write")
	}
	hook.edit(func(h *synHook) { h.deniedWrite["u1"] = false })
	accessNow(t, app, 0)
	if got := synNext[wire.Access](t, client); !got.Write {
		t.Fatal("the reader was not told that it may write")
	}
}

func TestARecheckNeverGivesMoreThanTheTicket(t *testing.T) {
	app := synStart(t, synOptions{ticket: true, hook: newSynHook(), journal: true})
	client := app.open(t, synProtocolV2, synAccess, readTicket)
	synNext[wire.BlokControl](t, client)
	synNext[wire.Access](t, client)
	accessNow(t, app, 0)
	client.send(t, wire.Operation{Lineage: "00000000000000000000000000000000", OperationID: synOpOne, Update: synAppend(synNewDoc(), "!")})
	if got := synNext[wire.Rejection](t, client); got.Code != "read-only" {
		t.Fatalf("rejected with %q", got.Code)
	}
}

// A client that skips the frame would show words the server refuses, so it is
// closed as before.
func TestAClientThatDoesNotKnowTheFrameIsClosedWhenItLosesWrite(t *testing.T) {
	hook := newSynHook()
	app := synStart(t, synOptions{ticket: true, hook: hook, journal: true})
	client := app.open(t, synProtocolV2, writeTicket)
	synNext[wire.BlokControl](t, client)

	hook.edit(func(h *synHook) { h.deniedWrite["u1"] = true })
	accessNow(t, app, 1)
	if close := client.closeFrame(t); close != CloseForbidden {
		t.Fatalf("closed %+v", close)
	}

	// It comes back as a reader and is not sent what it does not know.
	reader := app.open(t, synProtocolV2, writeTicket)
	synNext[wire.BlokControl](t, reader)
	synNext[wire.Identities](t, reader)
	hook.edit(func(h *synHook) { h.deniedWrite["u1"] = false })
	accessNow(t, app, 0)
	hook.edit(func(h *synHook) { h.deniedRead["u1"] = true })
	accessNow(t, app, 1)
	if close := reader.closeFrame(t); close != CloseForbidden {
		t.Fatalf("closed %+v", close)
	}
}

func TestTheAccessTokenIsNeitherAPassNorAProtocol(t *testing.T) {
	app := synStart(t, synOptions{ticket: true, hook: newSynHook(), journal: true})
	client := app.open(t, synAccess, synProtocolV2)
	if got := client.subProtocol(); got != synProtocolV2 {
		t.Fatalf("subprotocol %q", got)
	}
	if close := client.closeFrame(t); close != CloseMissingPass {
		t.Fatalf("closed %+v", close)
	}
}
