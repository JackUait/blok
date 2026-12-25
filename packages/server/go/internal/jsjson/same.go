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
		two := right.Members[i].Value
		if !bytes.Equal(one.raw, right.Members[i].raw) {
			name, err := one.Key()
			if err != nil {
				return false
			}
			if two, err = right.Lookup(name.String()); err != nil || two == nil {
				return false
			}
		}
		if !Same(one.Value, two) {
			return false
		}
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
