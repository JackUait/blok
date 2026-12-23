package yjs

import (
	"fmt"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
)

func peerWrites(t testing.TB, client uint32, state []byte, write func(*Doc, *Transaction)) *DecodedUpdate {
	t.Helper()
	peer := NewDoc(Options{ClientID: &client})
	if len(state) > 0 {
		if _, err := peer.ApplyUpdate(state); err != nil {
			t.Fatal(err)
		}
	}
	peer.GetMap(s("m"))
	decoded, err := Decode(peer.Transact(func(txn *Transaction) { write(peer, txn) }))
	if err != nil {
		t.Fatal(err)
	}
	return decoded
}

func TestARemoteChangeIsNotEncodedForListenersOfLocalOnes(t *testing.T) {
	doc := docWithID(1)
	encoded, events := 0, []UpdateEvent{}
	encode := doc.encoder
	doc.encoder = func(txn *Transaction) []byte { encoded++; return encode(txn) }
	doc.OnLocalUpdate(func(event UpdateEvent) { events = append(events, event) })
	update := peerWrites(t, 7, nil, func(d *Doc, txn *Transaction) { d.GetMap(s("m")).Set(txn, s("k"), 1.0) })
	for range 2 {
		if _, err := doc.ApplyDecoded(update); err != nil {
			t.Fatal(err)
		}
	}
	if encoded != 0 || len(events) != 1 || events[0].Local || events[0].Update != nil {
		t.Fatalf("encoded %d times, events %+v", encoded, events)
	}
	doc.Transact(func(txn *Transaction) { doc.GetMap(s("m")).Set(txn, s("k"), 2.0) })
	if encoded != 1 || len(events) != 2 || !events[1].Local || len(events[1].Update) == 0 {
		t.Fatalf("encoded %d times, events %+v", encoded, events)
	}
}

func TestAKeypressCostsTheSameWithManyClients(t *testing.T) {
	allocated := func(clients int) float64 {
		doc := docWithID(1)
		for i := range clients {
			update := peerWrites(t, uint32(100+i), nil, func(d *Doc, txn *Transaction) { d.GetMap(s("m")).Set(txn, s("k"), 1.0) })
			if _, err := doc.ApplyDecoded(update); err != nil {
				t.Fatal(err)
			}
		}
		state, err := doc.EncodeStateAsUpdate(nil)
		if err != nil {
			t.Fatal(err)
		}
		var updates []*DecodedUpdate
		client := uint32(7)
		peer := NewDoc(Options{ClientID: &client})
		if _, err := peer.ApplyUpdate(state); err != nil {
			t.Fatal(err)
		}
		for range 60 {
			decoded, err := Decode(peer.Transact(func(txn *Transaction) { peer.GetMap(s("m")).Set(txn, s("k"), 1.0) }))
			if err != nil {
				t.Fatal(err)
			}
			updates = append(updates, decoded)
		}
		next := 0
		return testing.AllocsPerRun(50, func() {
			if _, err := doc.ApplyDecoded(updates[next]); err != nil {
				t.Fatal(err)
			}
			next++
		})
	}
	if few, many := allocated(1), allocated(500); many > few {
		t.Fatalf("%v allocations with one client, %v with 500", few, many)
	}
}

func TestTryingAnOverwriteDoesNotWalkTheKeysHistory(t *testing.T) {
	fastest := func(past int) time.Duration {
		doc := docWithID(1)
		m := doc.GetMap(s("m"))
		for range past {
			doc.Transact(func(txn *Transaction) { m.Set(txn, s("k"), 1.0) })
		}
		state, err := doc.EncodeStateAsUpdate(nil)
		if err != nil {
			t.Fatal(err)
		}
		update := peerWrites(t, 7, state, func(d *Doc, txn *Transaction) { d.GetMap(s("m")).Set(txn, s("k"), 2.0) })
		best := time.Hour
		for range 200 {
			start := time.Now()
			if err := doc.Try(update, func(*Transaction) error { return nil }); err != nil {
				t.Fatal(err)
			}
			best = min(best, time.Since(start))
		}
		return best
	}
	// Walking 20000 past values takes over 30 times as long as one try.
	if short, long := fastest(10), fastest(20000); long > 20*short+20*time.Microsecond {
		t.Fatalf("%v after 10 past values, %v after 20000", short, long)
	}
}

func TestMapsKeepTheirKeysPastTheScan(t *testing.T) {
	doc := docWithID(1)
	m := doc.GetMap(s("m"))
	keys := []jsjson.Str{}
	for i := range 3 * maxScanned {
		keys = append(keys, jsjson.Str{0xd800, uint16(i)})
	}
	doc.Transact(func(txn *Transaction) {
		for i, key := range keys {
			m.Set(txn, key, float64(i))
		}
	})
	for i, key := range keys {
		if value, ok := m.Get(key); !ok || value != float64(i) {
			t.Fatalf("key %d reads %v", i, value)
		}
	}
	if _, ok := m.Get(jsjson.Str{0xd800}); ok {
		t.Fatal("a prefix of a key was found")
	}
}

// A room encodes its whole document every 64 frames, so the lists it fills
// are sized once and not grown from nothing.
func TestAStateIsEncodedWithoutGrowingLists(t *testing.T) {
	allocations := func(keys int) float64 {
		doc := docWithID(1)
		doc.Transact(func(txn *Transaction) {
			for i := range keys {
				doc.GetMap(s("m")).Set(txn, s(fmt.Sprintf("key %d", i)), true)
			}
		})
		return testing.AllocsPerRun(5, func() {
			if _, err := doc.EncodeStateAsUpdate(nil); err != nil {
				t.Fatal(err)
			}
		})
	}
	if few, many := allocations(100), allocations(20000); many > few+3 {
		t.Errorf("%v allocations for 100 keys, %v for 20000", few, many)
	}
}
