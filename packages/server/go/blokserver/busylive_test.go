package blokserver

import (
	"encoding/binary"
	"fmt"
	"io"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/collab/wire"
)

// acknowledged reads until the socket ends or count operations are
// acknowledged, and answers every ping on the way.
func (p *peer) acknowledged(count int) (ids []string, err error) {
	for len(ids) < count {
		var head [2]byte
		if _, err := io.ReadFull(p.in, head[:]); err != nil {
			return ids, err
		}
		size := uint64(head[1])
		if size >= 126 {
			extra := make([]byte, map[uint64]int{126: 2, 127: 8}[size])
			_, _ = io.ReadFull(p.in, extra)
			size = binary.BigEndian.Uint64(append(make([]byte, 8-len(extra)), extra...))
		}
		payload := make([]byte, size)
		if _, err := io.ReadFull(p.in, payload); err != nil {
			return ids, err
		}
		if head[0] == 0x89 {
			_, _ = p.conn.Write(append([]byte{0x8a, 0x80 | byte(size), 0, 0, 0, 0}, payload...))
		}
		if head[0] != 0x82 {
			continue
		}
		if message, _ := wire.Decode(payload); message != nil {
			if done, ok := message.(wire.Acknowledgement); ok {
				ids = append(ids, done.OperationID)
			}
		}
	}
	return ids, nil
}

// A document that is busy for longer than a ping may stay unanswered is no
// sign of a dead client.
func TestALiveClientStaysWhileItsWordsWaitForABusyDocument(t *testing.T) {
	interval := 100 * time.Millisecond
	a := startLimited(t, limitedDocument, true, func(o *Options) { o.CollabKeepAliveInterval = &interval })
	ada := a.join("ada", "blok-sync.v2")
	release := a.busy()
	for i := range 5 {
		ada.operation(fmt.Sprintf("%032x", i+1), ada.ops(fmt.Sprintf(`[{"op":"insert","id":"word%d","after":"text","block":{"type":"paragraph","data":{}}}]`, i)))
	}
	time.AfterFunc(1500*time.Millisecond, release)
	if ids, err := ada.acknowledged(5); err != nil {
		t.Fatalf("%d of 5 words kept: %v", len(ids), err)
	}
}
