package jsjson

import (
	"fmt"
	"slices"
	"strings"
	"testing"
)

func sameText(t *testing.T, left, right string) bool {
	t.Helper()
	nodes := make([]*Node, 0, 2)
	for _, text := range []string{left, right} {
		node, err := ParseNode([]byte(text), Options{})
		if err != nil {
			t.Fatal(err)
		}
		nodes = append(nodes, node)
	}
	return Same(nodes[0], nodes[1])
}

func TestSameGivesEveryKeyItsOwnPartner(t *testing.T) {
	for _, pair := range [][2]string{
		{`{"a":1,"a":1}`, `{"a":1,"b":2}`},
		{`{"a":1,"b":2}`, `{"a":1,"a":1}`},
		{`{"b":2,"a":1,"a":1}`, `{"a":1,"b":2,"c":3}`},
		{`{"c":3,"a":1,"b":2}`, `{"a":1,"b":2,"b":2}`},
		{`{"a":1,"b":2}`, `{"b":2,"a":2}`},
		{`{"\ud800":1,"a":1}`, `{"a":1,"\ufffd":1}`},
	} {
		if sameText(t, pair[0], pair[1]) || sameText(t, pair[1], pair[0]) {
			t.Errorf("%s is not %s", pair[0], pair[1])
		}
	}
	if !sameText(t, `{"x":0,"a":1,"b":{"c":1,"d":2}}`, `{"x":0,"b":{"d":2,"\u0063":1},"a":1}`) {
		t.Error("the order or an escape of a key made two values of one")
	}
}

func reversedKeys(n int) (left, right *Node) {
	members := make([]string, n)
	for i := range members {
		members[i] = fmt.Sprintf(`"key%d":%d`, i, i)
	}
	left, _ = ParseNode([]byte("{"+strings.Join(members, ",")+"}"), Options{})
	slices.Reverse(members)
	right, _ = ParseNode([]byte("{"+strings.Join(members, ",")+"}"), Options{})
	return left, right
}

// Allocations count the keys read: a search per key reads n x n of them.
func TestSameReadsReversedKeysOnce(t *testing.T) {
	const keys = 20_000
	left, right := reversedKeys(keys)
	if !Same(left, right) {
		t.Fatal("the order made two objects of one")
	}
	if each := testing.AllocsPerRun(1, func() { Same(left, right) }) / keys; each > 40 {
		t.Fatalf("%.0f allocations a key", each)
	}
}
