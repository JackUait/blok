package blokagent

import (
	"context"
	"slices"
	"sync"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
)

// keptDocument is a room's document as an engine may keep it under key.
type keptDocument struct {
	docID string
	// options are the batch's options: they decide how the engine loads the
	// document.
	options  string
	key      string
	document *jsjson.Node
	size     int
}

// keptDocuments holds the last documents, oldest first, so a room's next
// batch sends the key alone. A key is random and never leaves the host, and
// only its own room and options find it.
type keptDocuments struct {
	mu   sync.Mutex
	list []keptDocument
}

// As KEPT_DOCUMENT_LIMITS in src/view/kept-documents.ts: an engine keeps no
// more, so more would help nobody.
const (
	maxKeptDocuments = 8
	maxKeptSize      = 8 * 1024 * 1024
)

// take hands the kept document over: a batch that runs meanwhile sends its
// own whole.
func (k *keptDocuments) take(docID, options string) (keptDocument, bool) {
	k.mu.Lock()
	defer k.mu.Unlock()
	at := slices.IndexFunc(k.list, func(d keptDocument) bool { return d.docID == docID && d.options == options })
	if at < 0 {
		return keptDocument{}, false
	}
	found := k.list[at]
	k.list = slices.Delete(k.list, at, at+1)
	return found, true
}

func (k *keptDocuments) put(d keptDocument) {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.list = slices.DeleteFunc(k.list, func(old keptDocument) bool { return old.docID == d.docID && old.options == d.options })
	k.list = append(k.list, d)
	size := 0
	for _, kept := range k.list {
		size += kept.size
	}
	for len(k.list) > 1 && (len(k.list) > maxKeptDocuments || size > maxKeptSize) {
		size -= k.list[0].size
		k.list = slices.Delete(k.list, 0, 1)
	}
}

func (k *keptDocuments) forget(docID string) {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.list = slices.DeleteFunc(k.list, func(d keptDocument) bool { return d.docID == docID })
}

// sameDocument compares all but time: a room stamps it on every export, and
// no batch reads it.
func sameDocument(left, right *jsjson.Node) bool {
	return jsjson.Same(without(left, "time"), without(right, "time"))
}

// without is a shallow copy, so node stays as it is.
func without(node *jsjson.Node, names ...string) *jsjson.Node {
	left := *node
	left.Members = slices.Clone(node.Members)
	for _, name := range names {
		left.Remove(name)
	}
	return &left
}

// executeKept runs a room's batch on document. It sends the document only
// when the room's last one was another, or when the engine that runs does
// not keep it. It also answers the document after the batch.
func (e *Executor) executeKept(ctx context.Context, docID string, input, document *jsjson.Node) (output, after *jsjson.Node, err error) {
	call := without(input, "document")
	options, err := write(without(call, "batch", "actor"))
	if err != nil {
		return nil, nil, err
	}
	state, kept := e.kept.take(docID, options)
	if kept = kept && sameDocument(state.document, document); !kept {
		state = keptDocument{docID: docID, options: options, key: newGUID(), document: document, size: jsjson.TextSize(document)}
	}
	nextKey := newGUID()
	call.Members = append(call.Members, member("documentKey", str(state.key)), member("nextDocumentKey", str(nextKey)))
	if kept {
		if output, err = e.agentExecute(ctx, call); err != nil {
			return nil, nil, err
		}
		missing, err := isTrue(output, "documentNotKept")
		if err != nil {
			return nil, nil, err
		}
		kept = !missing
	}
	if !kept {
		call.Members = append(call.Members, member("document", document))
		if output, err = e.agentExecute(ctx, call); err != nil {
			return nil, nil, err
		}
	}
	unchanged, err := isTrue(output, "unchanged")
	if err != nil {
		return nil, nil, err
	}
	if unchanged {
		e.kept.put(state)
		return output, document, nil
	}
	if after, err = field(output, "document"); err != nil {
		return nil, nil, err
	}
	if after != nil && after.Kind == jsjson.KindObject {
		state.key, state.document, state.size = nextKey, after, jsjson.TextSize(after)
		e.kept.put(state)
	}
	return output, after, nil
}
