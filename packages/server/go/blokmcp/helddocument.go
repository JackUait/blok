package blokmcp

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"maps"
	"reflect"
	"slices"
	"sync"
	"sync/atomic"
)

// heldDocument is one state of a stored handle's document with its undo
// steps. An engine keeps the states it worked on under their key, so a call
// sends the key, and the document only to an engine that does not hold it
// (bundle.call). It never changes: a write makes another one.
type heldDocument struct {
	key string
	// from is the state this one adds an "other" step to, so an engine that
	// holds that one needs no document.
	from string
	// sent is set once an engine got the document. Before that no engine
	// can hold it, unless it has from.
	sent atomic.Bool
	// ready closes when prepare ends; nil when it never ran.
	ready    chan struct{}
	document json.RawMessage
	// history is nil in a live room, whose steps are its Y doc's.
	history *documentHistory
	// blocks is the document read once, for a live room's steps.
	blocks []exportedBlock
	// page is a live room's own fields, all but its blocks, as one object.
	page json.RawMessage
	// base is the state of the room an engine got last, nil once it has this
	// one: such an engine needs only what changed since.
	base atomic.Pointer[heldDocument]
}

// asBase is what a later state of the room is compared with. It leaves the
// document's text out, unless an engine is still reading it.
func (h *heldDocument) asBase() *heldDocument {
	if h.ready != nil {
		select {
		case <-h.ready:
		default:
			return h
		}
	}
	if !h.sent.Load() {
		return h.base.Load()
	}
	base := &heldDocument{key: h.key, blocks: h.exportedBlocks(), page: h.page}
	base.sent.Store(true)
	return base
}

// wasSent notes that an engine holds this document.
func (h *heldDocument) wasSent() {
	h.sent.Store(true)
	h.base.Store(nil)
}

// exportedBlocks reads the document's blocks the first time only. Nothing may
// change them: every step that asks gets the same ones.
func (h *heldDocument) exportedBlocks() []exportedBlock {
	if h.blocks == nil {
		h.blocks = blocksOf(h.document)
	}
	return h.blocks
}

// documentHistory is the undo and redo steps, {past, future, lost?,
// revision}. raw is as a call answered or a record holds it, read into steps
// only when a step is added.
type documentHistory struct {
	raw    json.RawMessage
	past   []json.RawMessage
	future []json.RawMessage
	rest   map[string]json.RawMessage
}

func newDocumentKey() string {
	random := make([]byte, 16)
	_, _ = rand.Read(random)
	return hex.EncodeToString(random)
}

func holdDocument(document, history json.RawMessage) *heldDocument {
	return &heldDocument{key: newDocumentKey(), document: document, history: &documentHistory{raw: history}}
}

// read fills the steps. A malformed member is no step, as in the bundle.
func (h *documentHistory) read() {
	if h.rest != nil {
		return
	}
	h.rest = map[string]json.RawMessage{}
	_ = json.Unmarshal(h.raw, &h.rest)
	if h.rest == nil {
		h.rest = map[string]json.RawMessage{}
	}
	_ = json.Unmarshal(h.rest["past"], &h.past)
	_ = json.Unmarshal(h.rest["future"], &h.future)
	delete(h.rest, "past")
	delete(h.rest, "future")
}

func (h *documentHistory) json() json.RawMessage {
	if h.raw != nil {
		return h.raw
	}
	list := func(steps []json.RawMessage) []byte {
		return append(append([]byte{'['}, bytes.Join(asBytes(steps), []byte{','})...), ']')
	}
	written := append([]byte(`{"past":`), list(h.past)...)
	written = append(append(written, `,"future":`...), list(h.future)...)
	for _, name := range []string{"lost", "revision"} {
		if value, ok := h.rest[name]; ok {
			written = append(append(append(append(written, `,"`...), name...), `":`...), value...)
		}
	}
	h.raw = append(written, '}')
	return h.raw
}

func asBytes(steps []json.RawMessage) [][]byte {
	out := make([][]byte, len(steps))
	for i, step := range steps {
		out[i] = step
	}
	return out
}

// withOtherStep marks a batch that wrote only another document in the undo
// steps, as Node's executor does: undoing it later is refused.
func (d *heldDocument) withOtherStep(revision json.RawMessage) *heldDocument {
	d.history.read()
	rest := map[string]json.RawMessage{}
	for name, value := range d.history.rest {
		rest[name] = value
	}
	if _, ok := rest["revision"]; !ok {
		rest["revision"] = revision
	}
	past := append(append([]json.RawMessage{}, d.history.past...), quoted("other"))
	next := &heldDocument{
		key: newDocumentKey(), from: d.key, document: d.document,
		history: &documentHistory{past: past, future: d.history.future, rest: rest},
	}
	next.sent.Store(d.sent.Load())
	return next
}

// stepNames is the bundle's StepNames (src/view/kept-documents.ts): each
// step as "before", "other", {past: n} or {future: n}.
type stepNames struct {
	Past     []json.RawMessage `json:"past"`
	Future   []json.RawMessage `json:"future"`
	Lost     bool              `json:"lost"`
	Revision json.RawMessage   `json:"revision"`
}

var errUnknownStep = errors.New("blok-mcp: the bundle named an undo step this handle does not hold")

func (d *heldDocument) step(name json.RawMessage) (json.RawMessage, error) {
	switch string(name) {
	case `"before"`:
		return d.document, nil
	case `"other"`:
		return name, nil
	}
	var at struct{ Past, Future *int }
	if json.Unmarshal(name, &at) != nil {
		return nil, errUnknownStep
	}
	if at.Past != nil && *at.Past >= 0 && *at.Past < len(d.history.past) {
		return d.history.past[*at.Past], nil
	}
	if at.Future != nil && *at.Future >= 0 && *at.Future < len(d.history.future) {
		return d.history.future[*at.Future], nil
	}
	return nil, errUnknownStep
}

func (d *heldDocument) steps(names []json.RawMessage) ([]json.RawMessage, error) {
	out := make([]json.RawMessage, len(names))
	for i, name := range names {
		step, err := d.step(name)
		if err != nil {
			return nil, err
		}
		out[i] = step
	}
	return out, nil
}

// after is the state a batch left, under the key the call gave for it.
func (d *heldDocument) after(out *executeOutput, nextKey string) (*heldDocument, error) {
	if out.Unchanged || len(out.Document) == 0 {
		return d, nil
	}
	next := &heldDocument{key: nextKey, document: out.Document}
	next.sent.Store(true)
	if out.HistorySteps == nil {
		next.history = &documentHistory{raw: out.History}
		return next, nil
	}
	d.history.read()
	past, err := d.steps(out.HistorySteps.Past)
	if err != nil {
		return nil, err
	}
	future, err := d.steps(out.HistorySteps.Future)
	if err != nil {
		return nil, err
	}
	rest := map[string]json.RawMessage{"revision": out.HistorySteps.Revision}
	if out.HistorySteps.Lost {
		rest["lost"] = json.RawMessage("true")
	}
	next.history = &documentHistory{past: past, future: future, rest: rest}
	return next, nil
}

// keptAs names a room's fresh export by the key an engine keeps document
// under, when both are the same document. Otherwise the next call sends it.
func (d *heldDocument) keptAs(key string, document json.RawMessage) {
	if sameDocument(d.document, document) {
		d.key = key
		d.wasSent()
	}
}

// sameDocument compares two documents as JSON values, but for time: a room
// stamps it on every export, and no call reads it. Most members are the same
// text, so only the others are read.
func sameDocument(left, right json.RawMessage) bool {
	if bytes.Equal(left, right) {
		return true
	}
	var one, two map[string]json.RawMessage
	var oneBlocks, twoBlocks []map[string]json.RawMessage
	if json.Unmarshal(left, &one) != nil || json.Unmarshal(right, &two) != nil ||
		json.Unmarshal(one["blocks"], &oneBlocks) != nil || json.Unmarshal(two["blocks"], &twoBlocks) != nil {
		return false
	}
	for _, document := range []map[string]json.RawMessage{one, two} {
		delete(document, "blocks")
		delete(document, "time")
	}
	return sameMembers(one, two) && slices.EqualFunc(oneBlocks, twoBlocks, sameMembers)
}

func sameMembers(left, right map[string]json.RawMessage) bool {
	return maps.EqualFunc(left, right, func(one, two json.RawMessage) bool {
		if bytes.Equal(one, two) {
			return true
		}
		var a, b any
		return json.Unmarshal(one, &a) == nil && json.Unmarshal(two, &b) == nil && reflect.DeepEqual(a, b)
	})
}

// textFor is the text a save writes: the bundle's documentTextOf
// (src/view/server-runtime.ts). The document is JSON.stringify's text, so
// indenting it gives JSON.stringify(document, null, 2).
func (d *heldDocument) textFor(form string) ([]byte, error) {
	if form != "file" {
		return d.document, nil
	}
	var written bytes.Buffer
	written.Grow(2 * len(d.document))
	if err := json.Indent(&written, d.document, "", "  "); err != nil {
		return nil, err
	}
	written.WriteByte('\n')
	return written.Bytes(), nil
}

// heldKeys finds the state of a handle that a HandleStore brings back: the
// record holds no key, so it is found by its text.
type heldKeys struct {
	mu    sync.Mutex
	order []string
	keys  map[string]string
}

const maxHeldKeys = 64

func textName(document, history json.RawMessage) string {
	hash := sha256.New()
	first := sha256.Sum256(document)
	hash.Write(first[:])
	hash.Write(history)
	return string(hash.Sum(nil))
}

func (k *heldKeys) remember(d *heldDocument) {
	if !d.sent.Load() {
		return
	}
	name := textName(d.document, d.history.json())
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.keys == nil {
		k.keys = map[string]string{}
	}
	if _, ok := k.keys[name]; !ok {
		k.order = append(k.order, name)
	}
	k.keys[name] = d.key
	if len(k.order) > maxHeldKeys {
		delete(k.keys, k.order[0])
		k.order = k.order[1:]
	}
}

func (k *heldKeys) restore(document, history json.RawMessage) *heldDocument {
	held := holdDocument(document, history)
	k.mu.Lock()
	defer k.mu.Unlock()
	if len(k.keys) == 0 {
		return held
	}
	if key, ok := k.keys[textName(document, history)]; ok {
		held.key = key
		held.sent.Store(true)
	}
	return held
}
