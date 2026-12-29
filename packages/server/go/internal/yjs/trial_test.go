package yjs

import (
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
)

// dump writes out every link the engine holds, so two equal dumps are the
// same document inside and not only in what it encodes to.
func dump(d *Doc) string {
	var b strings.Builder
	name := func(i *Item) string {
		if i == nil {
			return "-"
		}
		return i.id.String()
	}
	seen := map[*typeCore]bool{}
	var walk func(label string, c *typeCore)
	walk = func(label string, c *typeCore) {
		if seen[c] {
			return
		}
		seen[c] = true
		fmt.Fprintf(&b, "type %s start %s length %d index %d\n", label, name(c.start), c.length, len(c.index))
		for i, entry := range c.entries {
			fmt.Fprintf(&b, "  %s=%s at %d\n", entry.key, name(entry.head), c.index[unitsKey(entry.key)]-i)
		}
	}
	roots := make([]string, 0, len(d.share))
	for key := range d.share {
		roots = append(roots, key)
	}
	slices.Sort(roots)
	for _, key := range roots {
		walk(fmt.Sprintf("%T %x", d.share[key], key), d.share[key].core())
	}
	fmt.Fprintf(&b, "client %d order %v pending %v %v %v\n", d.clientID, d.store.order, d.store.hasPending, len(d.store.pendingStructs), d.store.pendingDs)
	for _, client := range d.store.order {
		for _, s := range d.store.clients[client] {
			item, ok := s.(*Item)
			if !ok {
				fmt.Fprintf(&b, "%T %v+%d\n", s, s.head().id, s.head().length)
				continue
			}
			sub, parent := "-", "-"
			if item.parentSub != nil {
				sub = item.parentSub.String()
			}
			if t, ok := item.parent.(AbstractType); ok {
				parent = fmt.Sprintf("%p", t.core())
			}
			w := &writer{}
			item.write(w, 0)
			fmt.Fprintf(&b, "%v+%d deleted %v left %s right %s in %s at %s content %T %d %x\n", item.id, item.length, item.deleted,
				name(item.left), name(item.right), parent, sub, item.content, item.content.Len(), w.Bytes())
			if nested, ok := item.content.(*ContentType); ok {
				walk(item.id.String(), nested.Type.core())
			}
		}
	}
	return b.String()
}

// scribble makes one random local change: nested maps, lists and text.
func scribble(r *rand.Rand, d *Doc) []byte {
	root, list, text := d.GetMap(s("blocks")), d.GetArray(s("root")), d.GetText(s("words"))
	key := s(fmt.Sprintf("k%d", r.IntN(4)))
	return d.Transact(func(t *Transaction) {
		for range 1 + r.IntN(3) {
			switch r.IntN(8) {
			case 0:
				root.Set(t, key, NewMap(MapEntry{s("data"), NewMap(MapEntry{s("text"), true})}, MapEntry{s("list"), NewArray(s("a"), s("b"), s("c"))}))
			case 1:
				root.Delete(t, key)
			case 2:
				list.Insert(t, r.IntN(list.Len()+1), []any{s("one"), float64(r.IntN(9)), s("three")})
			case 3:
				if n := list.Len(); n > 0 {
					at := r.IntN(n)
					list.Delete(t, at, 1+r.IntN(n-at))
				}
			case 4, 5:
				text.Insert(t, r.IntN(len(text.Units())+1), s("héllo\U0001F600"), nil)
			case 6:
				if n := len(text.Units()); n > 0 {
					at := r.IntN(n)
					text.Delete(t, at, 1+r.IntN(n-at))
				}
			case 7:
				if value, _ := root.Get(key); value != nil {
					if block, ok := value.(*Map); ok {
						block.Set(t, s("n"), float64(r.IntN(99)))
						if items, _ := block.Get(s("list")); items != nil {
							items.(*Array).Insert(t, 0, []any{s("new"), s("er")})
						}
					}
				}
			}
		}
	})
}

func TestATriedUpdateLeavesNothingBehind(t *testing.T) {
	refused := 0
	for seed := range uint64(60) {
		r := rand.New(rand.NewPCG(seed, 7))
		var writers []*Doc
		for i := range uint32(3) {
			id := 10 + i*1000
			writers = append(writers, NewDoc(Options{ClientID: &id}))
		}
		one, two := uint32(5), uint32(5)
		tried, twin := NewDoc(Options{ClientID: &one}), NewDoc(Options{ClientID: &two})
		for _, d := range []*Doc{tried, twin} {
			d.GetMap(s("blocks"))
			d.GetArray(s("root"))
			d.GetText(s("words"))
		}
		var updates [][]byte
		for range 25 {
			from := writers[r.IntN(3)]
			if update := scribble(r, from); update != nil {
				updates = append(updates, update)
			}
			if r.IntN(3) == 0 {
				state, _ := writers[r.IntN(3)].EncodeStateAsUpdate(nil)
				_, _ = from.ApplyUpdate(state)
			}
			if r.IntN(4) == 0 {
				state, _ := from.EncodeStateAsUpdate(nil)
				updates = append(updates, state)
			}
		}
		// Out of order, so some need parts that are not there yet.
		for i := range updates {
			if r.IntN(4) == 0 {
				j := r.IntN(len(updates))
				updates[i], updates[j] = updates[j], updates[i]
			}
		}
		for step, update := range updates {
			before := dump(tried)
			looked := errors.New("looked")
			err := tried.Try(mustDecode(t, update), func(*Transaction) error { return looked })
			if errors.Is(err, ErrIncomplete) {
				refused++
			} else if err != looked {
				t.Fatalf("seed %d step %d: %v", seed, step, err)
			}
			if after := dump(tried); after != before {
				t.Fatalf("seed %d step %d changed the document:\n%s\n---\n%s", seed, step, before, after)
			}
			a, errA := tried.ApplyUpdate(update)
			b, errB := twin.ApplyUpdate(update)
			if a != b || errA != nil || errB != nil {
				t.Fatalf("seed %d step %d: %v %v, %v %v", seed, step, a, errA, b, errB)
			}
			left, right := encodeState(t, tried, nil), encodeState(t, twin, nil)
			if !slices.Equal(left, right) {
				t.Fatalf("seed %d step %d: the tried document went its own way", seed, step)
			}
		}
	}
	if refused == 0 {
		t.Fatal("no update was incomplete, so that path is not covered")
	}
}

func TestATriedUpdateIsInPlaceWhileItIsLookedAt(t *testing.T) {
	one := uint32(1)
	author := NewDoc(Options{ClientID: &one})
	first := author.Transact(func(tx *Transaction) { author.GetMap(s("page")).Set(tx, s("title"), s("old")) })
	second := author.Transact(func(tx *Transaction) { author.GetMap(s("page")).Set(tx, s("title"), s("new")) })
	doc := NewDoc(Options{})
	page := doc.GetMap(s("page"))
	emitted := 0
	doc.OnUpdate(func(UpdateEvent) { emitted++ })
	if err := doc.Try(mustDecode(t, second), nil); !errors.Is(err, ErrIncomplete) {
		t.Fatalf("an update without its base answered %v", err)
	}
	if _, err := doc.ApplyUpdate(first); err != nil {
		t.Fatal(err)
	}
	var seen any
	if err := doc.Try(mustDecode(t, second), func(*Transaction) error {
		seen, _ = page.Get(s("title"))
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	now, _ := page.Get(s("title"))
	if jsjson.Compare(seen.(jsjson.Str), s("new")) != 0 || jsjson.Compare(now.(jsjson.Str), s("old")) != 0 || emitted != 1 {
		t.Fatalf("saw %v, holds %v, emitted %d", seen, now, emitted)
	}
}

// A place names the keys above an item, however deep it is.
func TestTouchedNamesThePlaceOfEveryItem(t *testing.T) {
	one := uint32(1)
	author := NewDoc(Options{ClientID: &one})
	update := author.Transact(func(tx *Transaction) {
		author.GetMap(s("blocks")).Set(tx, s("a"), NewMap(MapEntry{s("data"), NewMap(MapEntry{s("views"), NewArray(NewMap(MapEntry{s("name"), s("All")}))})}))
	})
	doc := NewDoc(Options{})
	var places []string
	err := doc.Try(mustDecode(t, update), func(tx *Transaction) error {
		return tx.Touched(func(_ *Item, at Place) error {
			place := at.Root.String()
			for _, key := range at.Keys[:min(at.Depth, len(at.Keys))] {
				if key == nil {
					place += "/*"
				} else {
					place += "/" + key.String()
				}
			}
			places = append(places, fmt.Sprintf("%s %d", place, at.Depth))
			return nil
		})
	})
	want := []string{"blocks/a 1", "blocks/a/data 2", "blocks/a/data/views 3", "blocks/a/data/views 4", "blocks/a/data/views 5"}
	if err != nil || !slices.Equal(places, want) {
		t.Fatalf("%v %q", err, places)
	}
}

// Every item climbs to its root, so the climb must not start over each time.
func TestTouchedDoesNotClimbADeepUpdateAgainForEachItem(t *testing.T) {
	one := uint32(1)
	author := NewDoc(Options{ClientID: &one})
	const depth = 60000
	update := author.Transact(func(tx *Transaction) {
		at := author.GetMap(s("blocks"))
		for range depth {
			next := NewMap()
			at.Set(tx, s("a"), next)
			at = next
		}
	})
	doc := NewDoc(Options{})
	deepest := 0
	if err := doc.Try(mustDecode(t, update), func(tx *Transaction) error {
		climb := &placer{places: map[*typeCore]Place{}}
		err := tx.touched(climb, func(_ *Item, at Place) error { deepest = max(deepest, at.Depth); return nil })
		if climb.steps > 2*depth {
			return fmt.Errorf("%d steps for %d items", climb.steps, depth)
		}
		return err
	}); err != nil || deepest != depth {
		t.Fatal(deepest, err)
	}
}

// Applying such an update would also let in what waited for it, which look
// never saw.
func TestATriedUpdateMayNotFreeWhatWaits(t *testing.T) {
	one, two := uint32(1), uint32(2)
	author, other := NewDoc(Options{ClientID: &one}), NewDoc(Options{ClientID: &two})
	first := author.Transact(func(tx *Transaction) { author.GetMap(s("page")).Set(tx, s("a"), s("1")) })
	second := author.Transact(func(tx *Transaction) { author.GetMap(s("page")).Set(tx, s("b"), s("2")) })
	remove := &DecodedUpdate{DeleteSet: &DeleteSet{}}
	remove.DeleteSet.add(1, 0, 1)
	unrelated := other.Transact(func(tx *Transaction) { other.GetMap(s("page")).Set(tx, s("c"), s("3")) })
	for name, waiting := range map[string]*DecodedUpdate{"a struct": mustDecode(t, second), "a delete": remove} {
		doc := NewDoc(Options{})
		doc.GetMap(s("page"))
		if result, err := doc.ApplyDecoded(waiting); err != nil || !result.PendingRemains {
			t.Fatal(name, result, err)
		}
		before := dump(doc)
		if err := doc.Try(mustDecode(t, first), func(*Transaction) error { return nil }); !errors.Is(err, ErrIncomplete) {
			t.Errorf("%s: %v", name, err)
		}
		if err := doc.Try(mustDecode(t, unrelated), func(*Transaction) error { return nil }); err != nil {
			t.Errorf("%s stops an update that has nothing to do with it: %v", name, err)
		}
		if after := dump(doc); after != before {
			t.Errorf("%s: the document changed", name)
		}
	}
}

// A drafted change is what the same change sends when it is made, and the
// document stays as if it was never drafted.
func TestADraftedChangeLeavesNothingBehind(t *testing.T) {
	sent := 0
	for seed := range uint64(60) {
		r := rand.New(rand.NewPCG(seed, 11))
		one, two := uint32(5), uint32(5)
		drafted, twin := NewDoc(Options{ClientID: &one}), NewDoc(Options{ClientID: &two})
		for _, d := range []*Doc{drafted, twin} {
			d.GetMap(s("blocks"))
			d.GetArray(s("root"))
			d.GetText(s("words"))
		}
		emitted := 0
		drafted.OnUpdate(func(UpdateEvent) { emitted++ })
		for step := range 40 {
			change := r.Uint64()
			write := func(d *Doc) []byte { return scribble(rand.New(rand.NewPCG(change, 3)), d) }
			before, heard := dump(drafted), emitted
			update, err := drafted.Draft(func() error { write(drafted); return nil })
			if err != nil {
				t.Fatalf("seed %d step %d: %v", seed, step, err)
			}
			if after := dump(drafted); after != before || emitted != heard {
				t.Fatalf("seed %d step %d changed the document:\n%s\n---\n%s", seed, step, before, after)
			}
			if update != nil {
				sent++
			}
			if made := write(twin); !slices.Equal(update, made) {
				t.Fatalf("seed %d step %d: the draft says %x and the change %x", seed, step, update, made)
			}
			write(drafted)
			if !slices.Equal(encodeState(t, drafted, nil), encodeState(t, twin, nil)) {
				t.Fatalf("seed %d step %d: the drafted document went its own way", seed, step)
			}
		}
	}
	if sent == 0 {
		t.Fatal("no draft held a change")
	}
}

func TestADraftThatFailsLeavesNothingBehind(t *testing.T) {
	d := NewDoc(Options{})
	list := d.GetArray(s("root"))
	d.Transact(func(tx *Transaction) { list.Insert(tx, 0, []any{s("a"), s("b"), s("c")}) })
	before, broken := dump(d), errors.New("broken")
	fail := func(how func()) error {
		_, err := d.Draft(func() error {
			d.Transact(func(tx *Transaction) { list.Delete(tx, 1, 1); how() })
			return broken
		})
		return err
	}
	if err := fail(func() {}); !errors.Is(err, broken) {
		t.Fatalf("got %v", err)
	}
	func() {
		defer func() {
			if recover() != "in the middle" {
				t.Error("a panic was not told")
			}
		}()
		_ = fail(func() { panic("in the middle") })
	}()
	if after := dump(d); after != before {
		t.Fatalf("the document changed:\n%s\n---\n%s", before, after)
	}
}
