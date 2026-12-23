package room

import (
	"math/rand/v2"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs/yjstest"
)

var blockChangeKindNames = map[BlockChangeKind]string{
	BlockAdded: "added", BlockRemoved: "removed", BlockChanged: "changed", BlockMoved: "moved",
}

func readRepoJSON(t *testing.T, parts ...string) *jsjson.Object {
	t.Helper()
	root, err := yjstest.RepoRoot()
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(append([]string{root}, parts...)...))
	if err != nil {
		t.Fatal(err)
	}
	value, err := jsjson.Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	object, ok := value.(*jsjson.Object)
	if !ok {
		t.Fatalf("%v is not an object", parts)
	}
	return object
}

func member(t *testing.T, object *jsjson.Object, key string) any {
	t.Helper()
	value, ok := object.Get(jsjson.FromString(key))
	if !ok {
		t.Fatalf("no %q", key)
	}
	return value
}

// Twin of C# EveryKindFixtureCaseMarksTheExpectedBlocks: the drawer's
// changePreview runs the same file.
func TestDiffBlocksMarksEveryKindFixtureCase(t *testing.T) {
	fixture := readRepoJSON(t, "test", "fixtures", "version-history", "kind-cases.json")
	cases, _ := member(t, fixture, "cases").([]any)
	if len(cases) <= 10 {
		t.Fatalf("only %d cases", len(cases))
	}
	for _, item := range cases {
		testCase := item.(*jsjson.Object)
		name := member(t, testCase, "name").(jsjson.Str).String()
		before, _ := member(t, testCase, "before").([]any)
		after, _ := member(t, testCase, "after").([]any)
		want := map[string]string{}
		for _, entry := range member(t, testCase, "kinds").(*jsjson.Object).Members() {
			want[entry.Key.String()] = entry.Value.(jsjson.Str).String()
		}
		got := map[string]string{}
		for _, change := range DiffBlocks(before, after) {
			got[change.ID.String()] = blockChangeKindNames[change.Kind]
		}
		if len(got) != len(want) {
			t.Errorf("%s: got %v, want %v", name, got, want)
			continue
		}
		for id, kind := range want {
			if got[id] != kind {
				t.Errorf("%s: got %v, want %v", name, got, want)
				break
			}
		}
	}
}

// Steps of a replay share untouched blocks, so the short diff must answer as
// the full one does, repeated ids and absent parents included.
func TestDiffBlocksInPlaceAnswersAsTheFullDiff(t *testing.T) {
	r := rand.New(rand.NewPCG(1, 2))
	block := func() any {
		made := &jsjson.Object{}
		data := &jsjson.Object{}
		data.Set(jsjson.FromString("n"), float64(r.IntN(3)))
		if r.IntN(20) > 0 {
			made.Set(jsjson.FromString("id"), jsjson.FromString(string(rune('a'+r.IntN(6)))))
		}
		made.Set(jsjson.FromString("data"), data)
		if r.IntN(3) == 0 {
			made.Set(jsjson.FromString("parent"), jsjson.FromString(string(rune('a'+r.IntN(2)))))
		}
		return made
	}
	short := 0
	for range 20000 {
		var before []any
		for range r.IntN(6) {
			before = append(before, block())
		}
		after := slices.Clone(before)
		for range r.IntN(3) {
			if len(after) > 0 {
				after[r.IntN(len(after))] = block()
			}
		}
		if got, ok := diffInPlace(before, after); ok {
			short++
			if want := diffByID(before, after); !reflect.DeepEqual(got, want) {
				t.Fatalf("got %v, want %v", got, want)
			}
		}
	}
	if short < 1000 {
		t.Fatalf("only %d short diffs", short)
	}
}
