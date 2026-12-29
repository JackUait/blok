package blokserver

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/blokagent"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/wire"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/lib0"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

const limitedDocument = `{"title":"Work","blocks":[
	{"id":"box","type":"toggle","content":["base"],"data":{"text":"Box"}},
	{"id":"base","type":"database","parent":"box","content":["row"],"data":{"title":"Tasks","activeViewId":"v1",
		"schema":[{"id":"title","name":"Name","type":"title"},{"id":"tag","name":"Tag","type":"select"}],
		"views":[{"id":"v1","name":"All","type":"table"}]}},
	{"id":"row","type":"database-row","parent":"base","data":{"title":"A","properties":{"title":"A"}}},
	{"id":"form","type":"database-row","data":{"title":"F","template":true}},
	{"id":"text","type":"paragraph","data":{"text":"Words"}}]}`

// limitedHook lets "ben" write text and rows, but not a database.
type limitedHook struct {
	allowAll
	mu      sync.Mutex
	limited map[string]bool
	failure error
	panics  bool
}

func (h *limitedHook) set(change func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	change()
}

func (h *limitedHook) LimitChanges(_ context.Context, u User, _ string) (ChangeCheck, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.failure != nil || !h.limited[u.ID] {
		return nil, h.failure
	}
	panics := h.panics
	return func(change *Change) bool {
		if panics {
			panic("the check broke")
		}
		for _, b := range change.Blocks {
			if isTemplate(b.Before) != isTemplate(b.After) {
				return false
			}
			was, is := b.Before != nil && b.Before.Type == "database", b.After != nil && b.After.Type == "database"
			if !was && !is {
				continue
			}
			if was != is || b.Moved || !reflect.DeepEqual(databaseData(b.Before), databaseData(b.After)) {
				return false
			}
		}
		return true
	}, nil
}

func isTemplate(b *Block) bool {
	if b == nil || b.Type != "database-row" {
		return false
	}
	data, _ := databaseData(b).(map[string]any)
	return data["template"] == true
}

func databaseData(b *Block) any {
	raw, err := b.JSON()
	if err != nil {
		panic(err)
	}
	var block map[string]any
	if err := json.Unmarshal(raw, &block); err != nil {
		panic(err)
	}
	return block["data"]
}

type limitedApp struct {
	t      testing.TB
	url    string
	server *Server
	hook   *limitedHook
}

func startLimited(t testing.TB, document string, journal bool, configure ...func(*Options)) *limitedApp {
	t.Helper()
	host := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			_, _ = io.WriteString(w, `{"version":"1","data":`+document+`}`)
			return
		}
		_, _ = io.WriteString(w, `{"version":"1"}`)
	}))
	t.Cleanup(host.Close)
	hook := &limitedHook{limited: map[string]bool{"ben": true}}
	off := 0
	o := DefaultOptions()
	o.CollabEnabled, o.CollabJournal = true, journal
	o.CollabDirectory = t.TempDir()
	o.DocEndpoint = host.URL
	o.CollabInboundFramesPerSecond = &off
	o.RateLimitPerMinute = 100000
	o.Authorization = hook
	for _, change := range configure {
		change(&o)
	}
	server, err := New(o)
	if err != nil {
		t.Fatal(err)
	}
	handler := server.Handler("")
	front := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handler.ServeHTTP(w, r.WithContext(WithUser(r.Context(), User{ID: r.Header.Get("X-User"), Authenticated: true})))
	}))
	t.Cleanup(front.Close)
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Drain(ctx)
	})
	return &limitedApp{t: t, url: front.URL, server: server, hook: hook}
}

func (a *limitedApp) request(user, method, path, body string, headers ...string) (int, string, http.Header) {
	a.t.Helper()
	r, _ := http.NewRequest(method, a.url+path, strings.NewReader(body))
	r.Header.Set("X-User", user)
	for i := 0; i < len(headers); i += 2 {
		r.Header.Set(headers[i], headers[i+1])
	}
	response, err := http.DefaultClient.Do(r)
	if err != nil {
		a.t.Fatal(err)
	}
	defer response.Body.Close()
	answer, _ := io.ReadAll(response.Body)
	return response.StatusCode, string(answer), response.Header
}

// state is the live document without its read time, and its journal head.
func (a *limitedApp) state() (document, head string) {
	a.t.Helper()
	status, body, header := a.request("ada", "GET", "/sync/doc/state", "")
	var read map[string]any
	if status != 200 || json.Unmarshal([]byte(body), &read) != nil {
		a.t.Fatalf("state answered %d %s", status, body)
	}
	delete(read, "time")
	plain, _ := json.Marshal(read)
	return string(plain), header.Get("Blok-Doc-Lineage") + ":" + header.Get("Blok-Doc-Sequence")
}

// peer is a hand-made sync client: a raw socket and a Yjs document.
type peer struct {
	t       testing.TB
	conn    net.Conn
	in      *bufio.Reader
	v2      bool
	lineage string
	doc     *yjs.Doc
	next    int
}

func (a *limitedApp) join(user, protocol string) *peer {
	a.t.Helper()
	conn, err := net.Dial("tcp", strings.TrimPrefix(a.url, "http://"))
	if err != nil {
		a.t.Fatal(err)
	}
	a.t.Cleanup(func() { _ = conn.Close() })
	offer := ""
	if protocol != "" {
		offer = "Sec-WebSocket-Protocol: " + protocol + "\r\n"
	}
	_ = conn.SetDeadline(time.Now().Add(60 * time.Second))
	_, _ = fmt.Fprintf(conn, "GET /sync/doc HTTP/1.1\r\nHost: test\r\nX-User: %s\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n"+
		"Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n%s\r\n", user, offer)
	p := &peer{t: a.t, conn: conn, in: bufio.NewReader(conn), v2: protocol == "blok-sync.v2", doc: yjs.NewDoc(yjs.Options{})}
	response, err := http.ReadResponse(p.in, nil)
	if err != nil || response.StatusCode != 101 {
		a.t.Fatalf("the upgrade failed: %v %v", response, err)
	}
	p.send(wire.SyncStep1{StateVector: []byte{0}})
	for synced := false; !synced; {
		switch m := p.read().(type) {
		case wire.BlokControl:
			p.lineage = m.Tag.Lineage
		case wire.SyncStep2:
			p.apply(m.Update)
			synced = true
		}
	}
	return p
}

func (p *peer) apply(update []byte) {
	p.t.Helper()
	if result, err := p.doc.ApplyUpdate(update); err != nil || result.Outcome != yjs.Applied {
		p.t.Fatal(result, err)
	}
}

func (p *peer) send(message wire.Message) {
	p.t.Helper()
	payload, err := wire.Encode(message)
	if err != nil {
		p.t.Fatal(err)
	}
	p.sendRaw(payload)
}

func (p *peer) sendRaw(payload []byte) {
	p.t.Helper()
	// A client frame is masked; a zero mask leaves the bytes as they are.
	frame := binary.BigEndian.AppendUint64([]byte{0x82, 0x80 | 127}, uint64(len(payload)))
	if _, err := p.conn.Write(append(append(frame, 0, 0, 0, 0), payload...)); err != nil {
		p.t.Fatal(err)
	}
}

func (p *peer) read() wire.Message {
	p.t.Helper()
	for {
		var head [2]byte
		if _, err := io.ReadFull(p.in, head[:]); err != nil {
			p.t.Fatal("the socket ended: ", err)
		}
		size := uint64(head[1] & 127)
		if size >= 126 {
			extra := make([]byte, map[uint64]int{126: 2, 127: 8}[size])
			_, _ = io.ReadFull(p.in, extra)
			size = binary.BigEndian.Uint64(append(make([]byte, 8-len(extra)), extra...))
		}
		payload := make([]byte, size)
		_, _ = io.ReadFull(p.in, payload)
		if head[0]&15 == 8 {
			p.t.Fatalf("the server closed the socket: %x", payload)
		}
		if head[0]&15 != 2 {
			continue
		}
		message, failure := wire.Decode(payload)
		if failure != nil {
			p.t.Fatal(failure.Reason)
		}
		return message
	}
}

// submit sends one update and returns the refusal code, "" when accepted.
func (p *peer) submit(update []byte) string {
	p.t.Helper()
	p.next++
	id := fmt.Sprintf("%016x%016x", p.doc.ClientID(), p.next)
	p.send(wire.Operation{Lineage: p.lineage, OperationID: id, Update: update})
	for {
		switch m := p.read().(type) {
		case wire.Acknowledgement:
			if m.OperationID == id {
				return ""
			}
		case wire.Rejection:
			if m.OperationID == id {
				return m.Code
			}
		case wire.SyncUpdate:
			p.apply(m.Update)
		}
	}
}

// ops makes the edit in the peer's own document and returns its update.
func (p *peer) ops(ops string) []byte {
	p.t.Helper()
	parsed, err := convert.ParseEditOps([]byte(`{"ops":` + ops + `}`))
	if err != nil {
		p.t.Fatal(err)
	}
	var update []byte
	stop := p.doc.OnUpdate(func(e yjs.UpdateEvent) { update = e.Update })
	defer stop()
	if err := convert.ApplyOps(p.doc, parsed, convert.Converting(convert.BuiltInRichTextFields(), map[string][]any{"": {}})); err != nil {
		p.t.Fatal(err)
	}
	return update
}

func (p *peer) block(id string) *yjs.Map {
	value, _ := p.doc.GetMap(jsjson.FromString("blocks")).Get(jsjson.FromString(id))
	block, _ := value.(*yjs.Map)
	return block
}

// raw is any write the shared types allow.
func (p *peer) raw(write func(*yjs.Transaction)) []byte { return p.doc.Transact(write) }

const replaceBase = `[{"op":"update","id":"base","data":{"title":"Mine","schema":[],"views":[]}}]`

func TestALimitedWriterCannotReplaceADatabaseOverTheSocket(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	watcher := a.join("ada", "blok-sync.v2")
	before, head := a.state()
	ben := a.join("ben", "blok-sync.v2")
	code := ben.submit(ben.ops(replaceBase))
	after, headAfter := a.state()
	if code != "change-not-allowed" || after != before || headAfter != head {
		t.Errorf("the answer was %q\nbefore %s %s\nafter  %s %s", code, head, before, headAfter, after)
	}
	// The next thing a peer hears is its own write, so it never saw ben's.
	if code := watcher.submit(watcher.ops(`[{"op":"insert","id":"ada1","after":"text","block":{"type":"paragraph","data":{}}}]`)); code != "" {
		t.Fatal(code)
	}
	title, _ := watcher.block("base").Get(jsjson.FromString("data"))
	if name, _ := title.(*yjs.Map).Get(jsjson.FromString("title")); fmt.Sprint(name) != "" {
		if text, ok := name.(*yjs.Text); ok && text.String() != "Tasks" {
			t.Errorf("the refused update reached a peer: %s", text.String())
		}
	}
}

var errHook = errors.New("the database is down")

// refuses runs write and wants the document and its journal as they were.
func (a *limitedApp) refuses(t *testing.T, write func()) {
	t.Helper()
	before, head := a.state()
	write()
	if after, now := a.state(); after != before || now != head {
		t.Errorf("the document changed\nbefore %s %s\nafter  %s %s", head, before, now, after)
	}
}

func mapAt(t testing.TB, from *yjs.Map, key string) *yjs.Map {
	t.Helper()
	value, _ := from.Get(jsjson.FromString(key))
	m, ok := value.(*yjs.Map)
	if !ok {
		t.Fatalf("%q is no map", key)
	}
	return m
}

func TestALimitedWriterStillWritesText(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	watcher := a.join("ada", "blok-sync.v2")
	ben := a.join("ben", "blok-sync.v2")
	str := jsjson.FromString
	typing := func(chars string) []byte {
		value, _ := mapAt(t, ben.block("text"), "data").Get(str("text"))
		return ben.raw(func(tx *yjs.Transaction) { value.(*yjs.XmlText).Insert(tx, 0, str(chars), nil) })
	}
	for _, step := range []struct {
		name   string
		update func() []byte
	}{
		{"typing", func() []byte { return typing("So many ") }},
		{"a new block", func() []byte {
			return ben.ops(`[{"op":"insert","id":"new1","after":"text","block":{"type":"paragraph","data":{}}}]`)
		}},
		{"a row value", func() []byte {
			return ben.raw(func(tx *yjs.Transaction) {
				mapAt(t, mapAt(t, ben.block("row"), "data"), "properties").Set(tx, str("tag"), str("red"))
			})
		}},
		{"a new row", func() []byte {
			return ben.ops(`[{"op":"insert","id":"row2","parent":"base","after":"row","block":{"type":"database-row","data":{"properties":{"title":"B"}}}}]`)
		}},
		{"a moved row", func() []byte {
			value, _ := ben.block("base").Get(str("contentIds"))
			order := value.(*yjs.Array)
			return ben.raw(func(tx *yjs.Transaction) {
				order.Delete(tx, 0, 1)
				order.Insert(tx, 1, []any{str("row")})
			})
		}},
		{"a removed row", func() []byte { return ben.ops(`[{"op":"remove","id":"row2"}]`) }},
	} {
		if code := ben.submit(step.update()); code != "" {
			t.Fatalf("%s was refused: %s", step.name, code)
		}
	}
	document, _ := a.state()
	for _, want := range []string{"So many ", `"id":"new1"`, `"tag":"red"`} {
		if !strings.Contains(document, want) {
			t.Errorf("no %s in %s", want, document)
		}
	}
	if code := watcher.submit(watcher.ops(`[{"op":"insert","id":"ada1","after":"text","block":{"type":"paragraph","data":{}}}]`)); code != "" {
		t.Fatal(code)
	}
	if watcher.block("new1") == nil {
		t.Error("an allowed update did not reach a peer")
	}
}

// Each write is one a hand-made client can send in place of a plain replace.
func TestALimitedWriterCannotReachADatabaseAnotherWay(t *testing.T) {
	str := jsjson.FromString
	for name, write := range map[string]func(*testing.T, *peer) []byte{
		"take it out of its list": func(t *testing.T, p *peer) []byte {
			value, _ := p.block("box").Get(str("contentIds"))
			return p.raw(func(tx *yjs.Transaction) { value.(*yjs.Array).Delete(tx, 0, 1) })
		},
		"remove its holder and leave it": func(_ *testing.T, p *peer) []byte {
			return p.raw(func(tx *yjs.Transaction) { p.doc.GetMap(str("blocks")).Delete(tx, str("box")) })
		},
		"change its type": func(_ *testing.T, p *peer) []byte {
			return p.raw(func(tx *yjs.Transaction) { p.block("base").Set(tx, str("type"), str("paragraph")) })
		},
		"hide it among allowed changes": func(t *testing.T, p *peer) []byte {
			return p.raw(func(tx *yjs.Transaction) {
				p.block("text").Set(tx, str("type"), str("toggle"))
				mapAt(t, p.block("base"), "data").Delete(tx, str("views"))
			})
		},
	} {
		t.Run(name, func(t *testing.T) {
			a := startLimited(t, limitedDocument, true)
			ben := a.join("ben", "blok-sync.v2")
			a.refuses(t, func() {
				if code := ben.submit(write(t, ben)); code != "change-not-allowed" {
					t.Errorf("the answer was %q", code)
				}
			})
		})
	}
}

func TestALimitedV1WriterCannotReplaceADatabase(t *testing.T) {
	for _, journal := range []bool{true, false} {
		t.Run(fmt.Sprint("journal ", journal), func(t *testing.T) {
			a := startLimited(t, limitedDocument, journal)
			ben := a.join("ben", "blok-sync.v1")
			bad := ben.ops(replaceBase)
			a.refuses(t, func() {
				ben.send(wire.SyncUpdate{Update: bad})
				ben.send(wire.SyncStep2{Update: bad})
				ben.settle()
			})
			fresh := a.join("ben", "blok-sync.v1")
			fresh.send(wire.SyncUpdate{Update: fresh.ops(`[{"op":"insert","id":"new1","after":"text","block":{"type":"paragraph","data":{}}}]`)})
			fresh.settle()
			if document, _ := a.state(); !strings.Contains(document, "new1") {
				t.Error("an allowed v1 write was lost")
			}
		})
	}
}

// The second update cannot be judged without the first, and the first must
// not be kept for later either.
func TestAnUpdateWithMissingPartsIsRefusedToALimitedWriter(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	ben := a.join("ben", "blok-sync.v2")
	first := ben.ops(`[{"op":"insert","id":"new1","after":"text","block":{"type":"toggle","data":{}}}]`)
	second := ben.raw(func(tx *yjs.Transaction) {
		ben.block("new1").Set(tx, jsjson.FromString("type"), jsjson.FromString("database"))
	})
	a.refuses(t, func() {
		if code := ben.submit(second); code != "change-not-allowed" {
			t.Errorf("the answer was %q", code)
		}
	})
	if code := ben.submit(first); code != "" {
		t.Fatal(code)
	}
	if document, _ := a.state(); strings.Count(document, `"type":"database"`) != 1 {
		t.Errorf("the refused part came back: %s", document)
	}
}

// The room sends what it holds parked to everyone who joins, and their
// closing sync sends it back. Refused, a client takes the room again and
// sends it again, without end.
func TestAWriterUnderARuleWorksInARoomThatHoldsAParkedPart(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	ada := a.join("ada", "blok-sync.v1")
	_ = ada.ops(`[{"op":"insert","id":"new1","after":"text","block":{"type":"paragraph","data":{}}}]`)
	ada.send(wire.SyncUpdate{Update: ada.raw(func(tx *yjs.Transaction) {
		ada.block("new1").Set(tx, jsjson.FromString("type"), jsjson.FromString("toggle"))
	})})
	ada.settle()

	ben := a.join("ben", "blok-sync.v2")
	if !ben.doc.HasPending() {
		t.Fatal("the room holds nothing parked")
	}
	vector := ben.doc.EncodeStateVector()
	back := func() []byte {
		update, err := ben.doc.EncodeStateAsUpdate(vector)
		if err != nil {
			t.Fatal(err)
		}
		return update
	}
	a.refuses(t, func() {
		if code := ben.submit(back()); code != "" {
			t.Errorf("the closing sync was refused: %s", code)
		}
	})
	insert := func(id string) string {
		return `[{"op":"insert","id":"` + id + `","after":"text","block":{"type":"paragraph","data":{}}}]`
	}
	if code := ben.submit(ben.ops(insert("ben1"))); code != "" {
		t.Errorf("a normal edit was refused: %s", code)
	}
	_ = ben.ops(insert("ben2"))
	if code := ben.submit(back()); code != "" {
		t.Errorf("new words beside the parked part were refused: %s", code)
	}
	if document, _ := a.state(); !strings.Contains(document, "ben1") || !strings.Contains(document, "ben2") {
		t.Errorf("an edit is missing: %s", document)
	}

	// The rule still holds for what comes with it.
	a.refuses(t, func() {
		_ = ben.ops(replaceBase)
		if code := ben.submit(back()); code != "change-not-allowed" {
			t.Errorf("a refused change beside the parked part got %q", code)
		}
	})
	eve := a.join("ben", "blok-sync.v2")
	_ = eve.ops(insert("eve1"))
	a.refuses(t, func() {
		if code := eve.submit(eve.raw(func(tx *yjs.Transaction) {
			eve.block("eve1").Set(tx, jsjson.FromString("type"), jsjson.FromString("database"))
		})); code != "change-not-allowed" {
			t.Errorf("a newly parked part got %q", code)
		}
	})
}

// An offline edit is judged by the rights at the time it arrives.
func TestAnOfflineUpdateIsJudgedWhenItArrives(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	a.hook.set(func() { a.hook.limited["ben"] = false })
	offline := a.join("ben", "blok-sync.v2")
	update := offline.ops(replaceBase)
	_ = offline.conn.Close()
	a.hook.set(func() { a.hook.limited["ben"] = true })
	back := a.join("ben", "blok-sync.v2")
	a.refuses(t, func() {
		if code := back.submit(update); code != "change-not-allowed" {
			t.Errorf("the answer was %q", code)
		}
	})
}

func TestRecheckAccessChangesTheLimitOfAnOpenSocket(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	a.hook.set(func() { a.hook.limited["ben"] = false })
	ben := a.join("ben", "blok-sync.v2")
	if code := ben.submit(ben.ops(`[{"op":"update","id":"base","data":{"title":"One","schema":[],"views":[]}}]`)); code != "" {
		t.Fatal(code)
	}
	a.hook.set(func() { a.hook.limited["ben"] = true })
	if _, err := a.server.RecheckAccess(context.Background(), "doc"); err != nil {
		t.Fatal(err)
	}
	a.refuses(t, func() {
		if code := ben.submit(ben.ops(replaceBase)); code != "change-not-allowed" {
			t.Errorf("the answer was %q", code)
		}
	})
	a.hook.set(func() { a.hook.limited["ben"] = false })
	if _, err := a.server.RecheckAccess(context.Background(), "doc"); err != nil {
		t.Fatal(err)
	}
	free := a.join("ben", "blok-sync.v2")
	if code := free.submit(free.ops(replaceBase)); code != "" {
		t.Errorf("a writer with no limit got %q", code)
	}
}

func TestABrokenCheckRefuses(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	a.hook.set(func() { a.hook.panics = true })
	ben := a.join("ben", "blok-sync.v2")
	a.refuses(t, func() {
		if code := ben.submit(ben.ops(`[{"op":"insert","id":"new1","after":"text","block":{"type":"paragraph","data":{}}}]`)); code != "change-not-allowed" {
			t.Errorf("the answer was %q", code)
		}
	})
	a.hook.set(func() { a.hook.failure = errHook })
	a.refuses(t, func() {
		if status, body, _ := a.request("ben", "POST", "/sync/doc/edit", `{"ops":[]}`); status != 500 {
			t.Errorf("an edit answered %d %s", status, body)
		}
	})
	expelled, err := a.server.RecheckAccess(context.Background(), "doc")
	if err != nil || expelled != 1 {
		t.Errorf("a writer whose limit is unknown stayed: %d %v", expelled, err)
	}
}

func TestTheOtherWaysToWriteAskTheCheckToo(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	_, head := a.state()
	edit := func(user, id, ops string) (int, string) {
		status, body, _ := a.request(user, "POST", "/sync/doc/edit", `{"ops":`+ops+`}`, "Content-Type", "application/json", "Blok-Idempotency-Key", strings.Repeat("0", 32-len(id))+id)
		return status, body
	}
	a.refuses(t, func() {
		if status, body := edit("ben", "a1", replaceBase); status != 403 {
			t.Errorf("an edit answered %d %s", status, body)
		}
		if status, body, _ := a.request("ben", "POST", "/sync/doc/reset", ""); status != 403 {
			t.Errorf("a reset answered %d %s", status, body)
		}
		if status, body, _ := a.request("ben", "DELETE", "/sync/doc/history/"+strings.Repeat("0", 32), ""); status != 403 {
			t.Errorf("a history delete answered %d %s", status, body)
		}
	})
	if status, body := edit("ben", "a2", `[{"op":"insert","id":"new1","after":"text","block":{"type":"paragraph","data":{}}}]`); status != 204 {
		t.Fatalf("an allowed edit answered %d %s", status, body)
	}
	if status, body := edit("ada", "a3", replaceBase); status != 204 {
		t.Fatalf("a full writer's edit answered %d %s", status, body)
	}
	lineage, sequence, _ := strings.Cut(head, ":")
	restore := func(user, id string) (int, string) {
		status, body, _ := a.request(user, "POST", "/sync/doc/history/"+lineage+"/"+sequence+"/restore", "", "Blok-Idempotency-Key", strings.Repeat("0", 32-len(id))+id)
		return status, body
	}
	a.refuses(t, func() {
		if status, body := restore("ben", "b1"); status != 403 {
			t.Errorf("a restore answered %d %s", status, body)
		}
	})
	if status, body := restore("ada", "b2"); status != 204 {
		t.Errorf("a full writer's restore answered %d %s", status, body)
	}
}

func TestAnAgentIsHeldToItsCheck(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	executor, err := a.server.AgentExecutor()
	if err != nil {
		t.Fatal(err)
	}
	check, _ := a.hook.LimitChanges(context.Background(), User{ID: "ben"}, "doc")
	run := func(limited bool, batch string) string {
		options := &blokagent.Options{}
		if limited {
			options.CheckChange = check
		}
		done, err := executor.ExecuteInRoom(context.Background(), "doc", batch, blokagent.Actor{ID: "agent", Name: "Agent"}, options)
		if err != nil {
			t.Fatal(err)
		}
		return done.ResultJSON
	}
	const remove = `{"commands":[{"name":"block.delete","args":{"id":"base"}}]}`
	forbidden := func(name, result string) {
		if !strings.Contains(result, `"ok":false`) || !strings.Contains(result, `"status":"Forbidden"`) {
			t.Errorf("%s answered %s", name, result)
		}
	}
	a.refuses(t, func() { forbidden("a delete", run(true, remove)) })
	if result := run(true, `{"commands":[{"name":"block.insert","args":{"type":"paragraph","data":{"text":"x"}}}]}`); !strings.Contains(result, `"ok":true`) {
		t.Fatal(result)
	}
	if result := run(false, remove); !strings.Contains(result, `"ok":true`) {
		t.Fatal(result)
	}
	a.refuses(t, func() { forbidden("an undo", run(true, `{"commands":[{"name":"history.undo","args":{}}]}`)) })
	if result := run(false, `{"commands":[{"name":"history.undo","args":{}}]}`); !strings.Contains(result, `"ok":true`) {
		t.Fatal(result)
	}
	a.refuses(t, func() { forbidden("a redo", run(true, `{"commands":[{"name":"history.redo","args":{}}]}`)) })
}

// deletedOver is an update with one item, already deleted, over the value a
// live key holds. Nothing in it names what it removes.
func deletedOver(t *testing.T, m *yjs.Map, key string, own bool) []byte {
	t.Helper()
	head, ok := m.HeadID(jsjson.FromString(key))
	if !ok {
		t.Fatalf("nothing is at %q", key)
	}
	const client = 77
	w := &lib0.Writer{}
	for _, n := range []uint64{1, 1, client, 0} {
		w.WriteVarUint(n)
	}
	content := byte(1) // deleted content
	if own {
		content = 8 // a value, which the update's own delete set removes
	}
	w.WriteUint8(0x80 | content)
	w.WriteVarUint(head.Client)
	w.WriteVarUint(head.Clock)
	w.WriteVarUint(1)
	if !own {
		w.WriteVarUint(0)
		return w.Bytes()
	}
	w.WriteUint8(126) // null
	for _, n := range []uint64{1, client, 1, 0, 1} {
		w.WriteVarUint(n)
	}
	return w.Bytes()
}

func TestADeletedItemOverALiveValueIsRefused(t *testing.T) {
	for name, at := range map[string]func(*testing.T, *peer) (*yjs.Map, string){
		"a database": func(_ *testing.T, p *peer) (*yjs.Map, string) {
			return p.doc.GetMap(jsjson.FromString("blocks")), "base"
		},
		"a database's data": func(_ *testing.T, p *peer) (*yjs.Map, string) { return p.block("base"), "data" },
		"a database's type": func(_ *testing.T, p *peer) (*yjs.Map, string) { return p.block("base"), "type" },
		"its properties":    func(t *testing.T, p *peer) (*yjs.Map, string) { return mapAt(t, p.block("base"), "data"), "schema" },
		"a template flag":   func(t *testing.T, p *peer) (*yjs.Map, string) { return mapAt(t, p.block("form"), "data"), "template" },
	} {
		for _, own := range []bool{false, true} {
			for _, protocol := range []string{"blok-sync.v2", "blok-sync.v1"} {
				t.Run(fmt.Sprintf("%s/own=%v/%s", name, own, protocol), func(t *testing.T) {
					a := startLimited(t, limitedDocument, true)
					ben := a.join("ben", protocol)
					m, key := at(t, ben)
					update := deletedOver(t, m, key, own)
					a.refuses(t, func() {
						if ben.v2 {
							if code := ben.submit(update); code != "change-not-allowed" {
								t.Errorf("the answer was %q", code)
							}
							return
						}
						ben.send(wire.SyncUpdate{Update: update})
						ben.settle()
					})
					// The same bytes do remove it for someone who may.
					before, _ := a.state()
					ada := a.join("ada", "blok-sync.v2")
					if code := ada.submit(update); code != "" {
						t.Fatal(code)
					}
					if after, _ := a.state(); after == before {
						t.Error("the update does nothing, so this test proves nothing")
					}
				})
			}
		}
	}
}

// settle waits until the room has handled all this peer sent.
func (p *peer) settle() {
	p.t.Helper()
	p.send(wire.SyncStep1{StateVector: []byte{0}})
	for {
		if _, answered := p.read().(wire.SyncStep2); answered {
			return
		}
	}
}

// long writes n in more bytes than it needs.
func long(n uint64) []byte { return []byte{byte(n&127) | 128, byte(n>>7&127) | 128, 0} }

func TestNoFrameCarriesARefusedEditPastTheCheck(t *testing.T) {
	for _, protocol := range []string{"blok-sync.v2", "blok-sync.v1", ""} {
		t.Run("protocol "+protocol, func(t *testing.T) {
			a := startLimited(t, limitedDocument, true)
			watcher := a.join("ada", "blok-sync.v2")
			source := a.join("ben", "blok-sync.v2")
			update := source.ops(replaceBase)
			sized := append(binary.AppendUvarint(nil, uint64(len(update))), update...)
			sizedLong := append(long(uint64(len(update))), update...)
			frames := map[string][]byte{}
			for _, kind := range []uint64{0, 1, 2, 3, 4, 5, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 127} {
				frames[fmt.Sprintf("type %d", kind)] = append([]byte{byte(kind)}, sized...)
				frames[fmt.Sprintf("type %d, long", kind)] = append(long(kind), sized...)
				frames[fmt.Sprintf("sync %d", kind)] = append([]byte{0, byte(kind)}, sized...)
				frames[fmt.Sprintf("sync %d, long", kind)] = append(append(long(0), long(kind)...), sizedLong...)
			}
			for _, header := range [][]byte{{102}, long(102)} {
				id := fmt.Sprintf("%032x", len(header))
				json := `{"lineage":"` + source.lineage + `","operationId":"` + id + `"}`
				frame := append(append([]byte(nil), header...), long(uint64(len(json)))...)
				frames["operation "+id] = append(append(frame, json...), sizedLong...)
			}
			a.refuses(t, func() {
				for _, frame := range frames {
					// One socket each: some frames end the connection.
					conn := a.join("ben", protocol)
					conn.sendRaw(frame)
					conn.sendRaw([]byte{0, 0, 1, 0})
					conn.drain()
					_ = conn.conn.Close()
				}
			})
			if code := watcher.submit(watcher.ops(`[{"op":"insert","id":"ada1","after":"text","block":{"type":"paragraph","data":{}}}]`)); code != "" {
				t.Fatal(code)
			}
			if schema, _ := mapAt(t, watcher.block("base"), "data").Get(jsjson.FromString("views")); schema == nil {
				t.Error("a peer got the refused edit")
			}
			if title, _ := mapAt(t, watcher.block("base"), "data").Get(jsjson.FromString("title")); fmt.Sprint(title) == fmt.Sprint(jsjson.FromString("Mine")) {
				t.Error("a peer got the refused edit")
			}
		})
	}
}

// drain reads until the answer to a state request, or the end of the socket.
func (p *peer) drain() {
	for {
		var head [2]byte
		if _, err := io.ReadFull(p.in, head[:]); err != nil {
			return
		}
		size := uint64(head[1] & 127)
		if size >= 126 {
			extra := make([]byte, map[uint64]int{126: 2, 127: 8}[size])
			_, _ = io.ReadFull(p.in, extra)
			size = binary.BigEndian.Uint64(append(make([]byte, 8-len(extra)), extra...))
		}
		payload := make([]byte, size)
		_, _ = io.ReadFull(p.in, payload)
		if head[0]&15 == 8 || len(payload) > 1 && payload[0] == 0 && payload[1] == 1 {
			return
		}
	}
}

func TestAJudgedEditReachesNobodyUntilItIsMade(t *testing.T) {
	a := startLimited(t, limitedDocument, true)
	watcher := a.join("ada", "blok-sync.v2")
	edit := func(id, ops string) int {
		status, _, _ := a.request("ben", "POST", "/sync/doc/edit", `{"ops":`+ops+`}`, "Content-Type", "application/json", "Blok-Idempotency-Key", strings.Repeat("0", 32-len(id))+id)
		return status
	}
	const inserted = `{"op":"insert","id":"new1","after":"text","block":{"type":"paragraph","data":{}}}`
	a.refuses(t, func() {
		if status := edit("a1", replaceBase); status != 403 {
			t.Errorf("a forbidden edit answered %d", status)
		}
		if status := edit("a2", `[`+inserted+`,{"op":"remove","id":"nothing"}]`); status < 400 {
			t.Errorf("an impossible edit answered %d", status)
		}
	})
	if status := edit("a3", `[`+inserted+`]`); status != 204 {
		t.Fatalf("an allowed edit answered %d", status)
	}
	for heard := false; !heard; {
		if m, ok := watcher.read().(wire.SyncUpdate); ok {
			watcher.apply(m.Update)
			heard = true
		}
	}
	if watcher.block("new1") == nil {
		t.Error("the first thing another window heard was not the edit that was made")
	}
	stored, _ := a.state()
	fresh := a.join("ada", "blok-sync.v2")
	left, _ := watcher.doc.EncodeStateAsUpdate(nil)
	right, _ := fresh.doc.EncodeStateAsUpdate(nil)
	if !bytes.Equal(left, right) {
		t.Errorf("the other window does not hold the page %s", stored)
	}
}
