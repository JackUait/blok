package blokagent

import (
	"fmt"
	"math/rand/v2"
	"slices"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
)

func placedBlock(id, parent string) *jsjson.Object {
	block := &jsjson.Object{}
	block.Set(jsjson.FromString("id"), jsjson.FromString(id))
	if parent != "" {
		block.Set(jsjson.FromString("parent"), jsjson.FromString(parent))
	}
	return block
}

// searchedPlace is the rule in its plainest form: after the first block with
// that id, else before the parent's first child, else at the end.
func searchedPlace(target []*jsjson.Object, block *jsjson.Object, after *string) []*jsjson.Object {
	at := -1
	if after != nil {
		at = slices.IndexFunc(target, func(other *jsjson.Object) bool {
			id, ok := idOfBlock(other)
			return ok && id == *after
		})
	}
	if at < 0 {
		value, present := block.Get(jsjson.FromString("parent"))
		first := slices.IndexFunc(target, func(other *jsjson.Object) bool {
			otherValue, otherPresent := other.Get(jsjson.FromString("parent"))
			return present == otherPresent && (!present || value.(jsjson.Str).String() == otherValue.(jsjson.Str).String())
		})
		at = len(target) - 1
		if first >= 0 {
			at = first - 1
		}
	}
	return slices.Insert(target, at+1, block)
}

// Few ids and parents, so repeated ids and siblings under another parent come up often.
func TestPlacedBlocksPutsEachBlockWhereASearchWould(t *testing.T) {
	random := rand.New(rand.NewPCG(1, 2))
	for round := range 2000 {
		name := func() string { return fmt.Sprintf("b%d", random.IntN(12)) }
		parent := func() string { return []string{"", "", "x", "y", "z"}[random.IntN(5)] }
		var start []*jsjson.Object
		for range random.IntN(8) {
			start = append(start, placedBlock(name(), parent()))
		}
		placed, err := newPlacedBlocks(start)
		if err != nil {
			t.Fatal(err)
		}
		want := slices.Clone(start)
		for range random.IntN(12) {
			var after *string
			if random.IntN(3) > 0 {
				after = new(name())
			}
			block := placedBlock(name(), parent())
			if err := placed.put(block, after); err != nil {
				t.Fatal(err)
			}
			want = searchedPlace(want, block, after)
		}
		if !slices.Equal(placed.list(), want) {
			t.Fatalf("round %d: the order differs from a search", round)
		}
	}
}

// A search per block makes four times the blocks cost sixteen times the work.
func TestReplayingAStepCostsInProportionToItsBlocks(t *testing.T) {
	cost := func(size int) float64 {
		blocks := make([]any, size)
		ids := map[string]bool{}
		for i := range blocks {
			id := fmt.Sprintf("b%d", i)
			blocks[i] = placedBlock(id, "")
			ids[id] = true
		}
		export := &jsjson.Object{}
		export.Set(jsjson.FromString("blocks"), blocks)
		return testing.AllocsPerRun(1, func() {
			wanted, err := project(export, nil, ids, nil)
			if err != nil {
				t.Fatal(err)
			}
			restored, _, err := restoreTarget(export, nil, &roomStep{ids: ids}, wanted, nil)
			if err != nil || len(restored) != size {
				t.Fatalf("%d blocks, %v", len(restored), err)
			}
		})
	}
	if small, large := cost(400), cost(1600); large > 5*small {
		t.Fatalf("%.0f allocations for 400 blocks, %.0f for 1600", small, large)
	}
}
