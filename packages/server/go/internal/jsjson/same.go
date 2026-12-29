package jsjson

import (
	"bytes"
	"slices"
)

// Same compares two values, whatever the order of their keys. It never calls
// them the same when they may differ: two spellings of one number are different.
func Same(left, right *Node) bool {
	if left.Kind != right.Kind || len(left.Items) != len(right.Items) || len(left.Members) != len(right.Members) {
		return false
	}
	if left.Kind == KindString || left.Kind == KindNumber {
		if bytes.Equal(left.raw, right.raw) {
			return true
		}
		if left.Kind == KindNumber {
			return false
		}
		one, err := left.Text()
		two, other := right.Text()
		return err == nil && other == nil && slices.Equal(one, two)
	}
	for i, item := range left.Items {
		if !Same(item, right.Items[i]) {
			return false
		}
	}
	for i, one := range left.Members {
		if !bytes.Equal(one.raw, right.Members[i].raw) {
			return sameUnordered(left.Members[i:], right.Members[i:])
		}
		if !Same(one.Value, right.Members[i].Value) {
			return false
		}
	}
	return true
}

// sameUnordered reads each key once: a document's writers choose its keys, so
// a search per key would let them make it cost n x n. A repeated key is never
// the same, and an entry is used up, so two keys cannot share one partner.
func sameUnordered(left, right []NodeMember) bool {
	rest := make(map[string]*Node, len(right))
	for _, m := range right {
		name, err := m.Key()
		if err != nil {
			return false
		}
		rest[name.String()] = m.Value
	}
	if len(rest) != len(right) {
		return false
	}
	for _, m := range left {
		name, err := m.Key()
		if err != nil {
			return false
		}
		key := name.String()
		value, ok := rest[key]
		if !ok || !Same(m.Value, value) {
			return false
		}
		delete(rest, key)
	}
	return true
}

// TextSize is about how long node is as JSON.
func TextSize(node *Node) int {
	size := len(node.raw) + 2
	for _, item := range node.Items {
		size += TextSize(item)
	}
	for _, m := range node.Members {
		size += len(m.raw) + 4 + TextSize(m.Value)
	}
	return size
}
