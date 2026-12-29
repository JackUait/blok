package yjs

import (
	"fmt"
	"testing"
)

// The parts of several people need each other in turn, so no one client's
// part can go in whole.
func TestPartsThatNeedEachOtherInTurnAreNotParked(t *testing.T) {
	one, two := uint32(1), uint32(2)
	left, right := NewDoc(Options{ClientID: &one}), NewDoc(Options{ClientID: &two})
	for i := range 20 {
		author, other := left, right
		if i%2 == 1 {
			author, other = right, left
		}
		text := author.GetText(s("t"))
		update := author.Transact(func(tx *Transaction) { text.Insert(tx, i, s("x"), nil) })
		if _, err := other.ApplyUpdate(update); err != nil {
			t.Fatal(err)
		}
	}
	whole, err := left.EncodeStateAsUpdate(nil)
	if err != nil {
		t.Fatal(err)
	}
	doc := NewDoc(Options{})
	if doc.ParksNew(mustDecode(t, whole)) {
		t.Error("a whole document would wait")
	}
	if result, err := doc.ApplyUpdate(whole); err != nil || result.PendingRemains {
		t.Fatal(result, err)
	}
}

// An update may need a part that waits here, and bring what that part needs.
func TestAnUpdateThatFreesWhatWaitsAndNeedsItIsNotParked(t *testing.T) {
	one := uint32(1)
	author := NewDoc(Options{ClientID: &one})
	text := author.GetText(s("t"))
	var updates [][]byte
	for i := range 3 {
		updates = append(updates, author.Transact(func(tx *Transaction) { text.Insert(tx, i, s("x"), nil) }))
	}
	doc := NewDoc(Options{})
	if _, err := doc.ApplyUpdate(updates[1]); err != nil {
		t.Fatal(err)
	}
	first, last := mustDecode(t, updates[0]), mustDecode(t, updates[2])
	if !doc.ParksNew(last) {
		t.Error("the last part has no base yet")
	}
	both := &DecodedUpdate{
		Groups: []ClientStructs{{Client: 1, Structs: []*DecodedStruct{
			first.Groups[0].Structs[0],
			{ID: ID{1, 1}, Length: 1, Kind: KindSkip},
			last.Groups[0].Structs[0],
		}}},
		DeleteSet: &DeleteSet{},
	}
	if doc.ParksNew(both) {
		t.Error("the part that waits closes the gap")
	}
	if result, err := doc.ApplyDecoded(both); err != nil || result.PendingRemains {
		t.Fatal(result, err)
	}
}

func TestLookingForWhatWouldWaitCostsWhatTheUpdateHolds(t *testing.T) {
	var looked []int
	for _, blocks := range []int{10, 10000} {
		one, two := uint32(1), uint32(2)
		doc, writer := NewDoc(Options{ClientID: &one}), NewDoc(Options{ClientID: &two})
		doc.Transact(func(tx *Transaction) {
			for i := range blocks {
				doc.GetMap(s("blocks")).Set(tx, s(fmt.Sprint("b", i)), NewMap(MapEntry{s("type"), s("paragraph")}))
			}
			doc.GetText(s("t")).Insert(tx, 0, s("word"), nil)
		})
		state, err := doc.EncodeStateAsUpdate(nil)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := writer.ApplyUpdate(state); err != nil {
			t.Fatal(err)
		}
		letter := mustDecode(t, writer.Transact(func(tx *Transaction) { writer.GetText(s("t")).Insert(tx, 4, s("s"), nil) }))
		r := newReach(doc.store, letter)
		if r.parksNew(letter) {
			t.Fatal("a letter would wait")
		}
		looked = append(looked, r.looked)
	}
	if looked[0] != looked[1] || looked[0] > 10 {
		t.Errorf("looked %v times with 10 and 10,000 blocks", looked)
	}
}
