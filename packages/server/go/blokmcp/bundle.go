package blokmcp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsruntime"
)

// invoker runs one bundle operation; a *jsruntime.Pool is one.
type invoker interface {
	Invoke(ctx context.Context, op, input string, timeout *time.Duration) (string, error)
}

// bringer is an invoker that asks for a large input once an engine needs it. A
// host's own runtime may not be one: it gets the input at once.
type bringer interface {
	InvokeBringing(ctx context.Context, op string, size int, write func() (string, error), timeout *time.Duration) (string, error)
}

// bundle calls the shared runtime's mcp* operations. Their output is kept as
// raw JSON, so a document's bytes and key order pass through untouched.
type bundle struct{ runtime invoker }

// callTimeout bounds one bundle call. Node has none; a batch on a big
// document can take seconds.
var callTimeout = 60 * time.Second

func newPool(size int) (*jsruntime.Pool, error) {
	timeout := callTimeout
	return jsruntime.NewPool(jsruntime.Options{PoolSize: &size, Timeout: &timeout})
}

// resolveRuntime reuses a host-supplied engine pool when present (Options.Runtime,
// or Options.Rooms.Runtime() for live rooms) so a host embedding Blok never loads
// a second set of JS engines; standalone callers get a fresh pool as before.
func resolveRuntime(options Options) (invoker, error) {
	if options.Runtime != nil {
		return options.Runtime, nil
	}
	if options.Rooms != nil {
		if runtime := options.Rooms.Runtime(); runtime != nil {
			return runtime, nil
		}
	}
	return newPool(1)
}

// marshal writes JSON without HTML escaping; the bundle reads either form.
func marshal(value any) ([]byte, error) {
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil {
		return nil, err
	}
	return rawLineSeparators(bytes.TrimRight(buffer.Bytes(), "\n")), nil
}

// rawLineSeparators turns the escapes Go's encoder writes and
// JSON.stringify does not (\u2028, \u2029, \ufffd, and with HTML escaping
// \u0026, \u003c, \u003e) back into the characters. An escape whose
// backslash is itself escaped is text and stays.
func rawLineSeparators(written []byte) []byte {
	if !bytes.Contains(written, []byte(`\u`)) {
		return written
	}
	out := make([]byte, 0, len(written))
	for i := 0; i < len(written); i++ {
		if written[i] != '\\' {
			out = append(out, written[i])
			continue
		}
		if i+5 < len(written) {
			if char, ok := rawEscapes[string(written[i+1:i+6])]; ok {
				out = append(out, char...)
				i += 5
				continue
			}
		}
		// Any other escape is two bytes or \uXXXX; copy its backslash and
		// the next byte together so an escaped backslash is never read as
		// the start of an escape.
		out = append(out, written[i])
		if i+1 < len(written) {
			out = append(out, written[i+1])
			i++
		}
	}
	return out
}

var rawEscapes = map[string]string{
	"u2028": "\u2028", "u2029": "\u2029", "ufffd": "\ufffd",
	"u0026": "&", "u003c": "<", "u003e": ">",
}

// call runs op on input and decodes the answer into out (a pointer), unless
// out is nil. The raw answer is returned too. A heldDocument in the input is
// sent only to an engine that does not hold it.
func (b bundle) call(ctx context.Context, op string, input any, out any) (json.RawMessage, error) {
	members, _ := input.(map[string]any)
	held, ok := members["document"].(*heldDocument)
	if !ok {
		return b.invoke(ctx, op, input, out)
	}
	if held.ready != nil {
		// Until then the engine reads the document. A cancelled call fails in invoke.
		select {
		case <-held.ready:
		case <-ctx.Done():
			return b.invoke(ctx, op, map[string]any{}, nil)
		}
	}
	wire := maps.Clone(members)
	delete(wire, "document")
	wire["documentKey"] = held.key
	if held.from != "" {
		wire["documentFrom"] = held.from
	}
	named := held.sent.Load()
	if change, from := held.changeForEngine(ctx); !named && change != nil {
		wire["documentFrom"], wire["documentChange"] = from, change
		named = true
	}
	ctx = jsruntime.OnDocuments(ctx, documentNames(wire)...)
	var whole map[string]any
	for {
		if named {
			answer, err := b.invoke(ctx, op, wire, nil)
			if err != nil {
				return nil, err
			}
			if !bytes.Equal(answer, documentNotKept) {
				held.wasSent()
				return answer, decodeAnswer(op, answer, out)
			}
		}
		if whole == nil {
			delete(wire, "documentFrom")
			delete(wire, "documentChange")
			whole = maps.Clone(wire)
			whole["document"] = held.document
			if held.history != nil {
				whole["history"] = held.history.json()
			}
		}
		answer, err := b.bring(ctx, op, len(held.document), whole)
		if err != nil {
			return nil, err
		}
		if string(answer) != jsruntime.Kept {
			held.wasSent()
			return answer, decodeAnswer(op, answer, out)
		}
		// Another call brought it while this one waited.
		named = true
	}
}

// documentNames are the kept documents a call works from, then the one it leaves.
func documentNames(wire map[string]any) []string {
	var names []string
	for _, member := range []string{"documentKey", "documentFrom", "nextDocumentKey"} {
		if name, ok := wire[member].(string); ok {
			names = append(names, name)
		}
	}
	return names
}

// changeForEngine is what another person changed since base, and base's key.
// Nil when no engine holds base, or when most of the document changed.
func (h *heldDocument) changeForEngine(ctx context.Context) (*stepChange, string) {
	base := h.base.Load()
	if base == nil {
		return nil, ""
	}
	if base.ready != nil {
		select {
		case <-base.ready:
		case <-ctx.Done():
			return nil, ""
		}
	}
	if !base.sent.Load() {
		return nil, ""
	}
	change, ok := changeInPlace(base.exportedBlocks(), h.exportedBlocks(), h.page)
	if !ok {
		change = changeBetween(base.exportedBlocks(), h.exportedBlocks(), h.page)
	}
	if len(change.Changed) > len(h.exportedBlocks())/2 {
		return nil, ""
	}
	return &change, base.key
}

// prepare lets an engine read the document before the first call on it, which
// then waits for no more than what is left. A failure is that call's to report.
// done is called when the read ends, or when none is needed.
func (b bundle) prepare(stopped, gone <-chan struct{}, held *heldDocument, flags map[string]any, done func()) {
	if held.sent.Load() {
		done()
		return
	}
	ready := make(chan struct{})
	held.ready = ready
	ctx, cancel := context.WithCancel(jsruntime.UnlessNotNeeded(context.Background(), gone))
	go func() {
		select {
		case <-stopped:
		case <-ready:
		}
		cancel()
	}()
	go func() {
		defer done()
		defer close(ready)
		input := map[string]any{"mcp": flags, "documentKey": held.key, "document": held.document}
		if _, err := b.bring(jsruntime.OnDocuments(ctx, held.key), "agentKeepDocument", len(held.document), input); err == nil {
			held.sent.Store(true)
		}
	}()
}

// documentNotKept is the bundle's answer from an engine that does not hold
// the named document (src/view/server-runtime.ts).
var documentNotKept = []byte(`{"documentNotKept":true}`)

func (b bundle) invoke(ctx context.Context, op string, input any, out any) (json.RawMessage, error) {
	written, err := marshal(input)
	if err != nil {
		return nil, err
	}
	timeout := callTimeout
	answer, err := b.runtime.Invoke(ctx, op, string(engineJSON(op, written)), &timeout)
	return answered(op, answer, err, out)
}

// bring runs op on an input that holds a whole document of this size.
func (b bundle) bring(ctx context.Context, op string, size int, input map[string]any) (json.RawMessage, error) {
	runtime, ok := b.runtime.(bringer)
	if !ok {
		return b.invoke(jsruntime.Bringing(ctx), op, input, nil)
	}
	timeout := callTimeout
	answer, err := runtime.InvokeBringing(ctx, op, size, func() (string, error) {
		written, err := marshal(input)
		return string(engineJSON(op, written)), err
	}, &timeout)
	return answered(op, answer, err, nil)
}

func answered(op, answer string, err error, out any) (json.RawMessage, error) {
	if err != nil {
		// The engine's stack means nothing to a caller: a limit is named.
		var failure *jsruntime.Failure
		if errors.As(err, &failure) {
			switch failure.Kind {
			case jsruntime.KindTimedOut:
				return nil, fmt.Errorf("blok-mcp: the document took longer than %d s to process; it may be too large.", int(callTimeout.Seconds()))
			case jsruntime.KindDocumentTooLarge:
				return nil, errors.New("blok-mcp: the document is too large to process.")
			}
		}
		return nil, fmt.Errorf("blok-mcp: bundle operation %s failed: %w", op, err)
	}
	raw := json.RawMessage(answer)
	if err := decodeAnswer(op, raw, out); err != nil {
		return nil, err
	}
	return raw, nil
}

func decodeAnswer(op string, raw json.RawMessage, out any) error {
	if out == nil {
		return nil
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return fmt.Errorf("blok-mcp: bundle operation %s answered unreadable JSON: %w", op, err)
	}
	return nil
}
