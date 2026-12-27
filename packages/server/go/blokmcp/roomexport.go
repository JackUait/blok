package blokmcp

import (
	"bytes"
	"context"
	"encoding/json"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/convert"
	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/docendpoint"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

// roomExport exports one doc again and again, reading and writing only the
// blocks that changed since. The bytes are docendpoint.Serialize's of a full
// converter.Export.
type roomExport struct {
	cache convert.ExportCache
	// written holds the last export's blocks: the cache answers an untouched
	// block with the very same object.
	written map[*jsjson.Object]exportedBlock
	// agreed holds each block's text here and in the engine's document, once
	// the two were found the same.
	agreed map[string][2]json.RawMessage
	// writes counts blocks written as JSON, compares those read to compare.
	writes, compares int
}

func (e *roomExport) export(ctx context.Context, converter *convert.DocConverter, doc *yjs.Doc) (*heldDocument, error) {
	stamp := &jsjson.Object{}
	stamp.Set(jsjson.FromString("time"), converter.Now().UnixMilli())
	exported, slots, err := converter.ExportBlocks(doc, map[string]bool{}, &e.cache)
	if err != nil {
		return nil, err
	}
	// Read with the blocks, before any wait, so both come from one state.
	fields := convert.ExportPage(doc)
	if err := converter.Resolve(ctx, slots); err != nil {
		return nil, err
	}
	written := make(map[*jsjson.Object]exportedBlock, len(exported))
	blocks := make([]exportedBlock, 0, len(exported))
	size := 0
	for _, value := range exported {
		object, _ := value.(*jsjson.Object)
		block, known := e.written[object]
		if !known {
			// A block sits two levels deep in the document.
			raw, err := docendpoint.SerializeAt(object, 2)
			if err != nil {
				return nil, err
			}
			e.writes++
			_ = json.Unmarshal(raw, &block)
			block.Raw = raw
		}
		written[object] = block
		blocks = append(blocks, block)
		size += len(block.Raw) + 1
	}
	time, err := docendpoint.Serialize(stamp)
	if err != nil {
		return nil, err
	}
	rest, err := docendpoint.Serialize(fields)
	if err != nil {
		return nil, err
	}
	time = time[:len(time)-1]
	document := append(make([]byte, 0, len(time)+size+len(rest)+16), time...)
	document = append(document, `,"blocks":[`...)
	for i, block := range blocks {
		if i > 0 {
			document = append(document, ',')
		}
		document = append(document, block.Raw...)
	}
	if len(rest) > len("{}") {
		rest = append([]byte{','}, rest[1:]...)
	} else {
		rest = []byte{'}'}
	}
	document = append(append(document, ']'), rest...)
	e.written = written
	return &heldDocument{key: newDocumentKey(), document: document, blocks: blocks, page: append(time, rest...)}, nil
}

// keptAs is heldDocument.keptAs for a room's own export: only the blocks that
// changed on either side since the last time are read.
func (e *roomExport) keptAs(held *heldDocument, key string, document json.RawMessage) {
	var ours, theirs map[string]json.RawMessage
	var blocks []json.RawMessage
	if json.Unmarshal(held.page, &ours) != nil || json.Unmarshal(document, &theirs) != nil ||
		json.Unmarshal(theirs["blocks"], &blocks) != nil || len(blocks) != len(held.blocks) {
		return
	}
	delete(theirs, "blocks")
	delete(theirs, "time")
	delete(ours, "time")
	if !sameMembers(ours, theirs) {
		return
	}
	agreed := make(map[string][2]json.RawMessage, len(blocks))
	for i, block := range held.blocks {
		known := e.agreed[block.ID]
		if !bytes.Equal(known[0], block.Raw) || !bytes.Equal(known[1], blocks[i]) {
			var one, two map[string]json.RawMessage
			if json.Unmarshal(block.Raw, &one) != nil || json.Unmarshal(blocks[i], &two) != nil || !sameMembers(one, two) {
				return
			}
			e.compares++
		}
		agreed[block.ID] = [2]json.RawMessage{block.Raw, blocks[i]}
	}
	e.agreed = agreed
	held.key = key
	held.wasSent()
}
