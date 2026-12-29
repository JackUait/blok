package blokagent

import (
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
)

// placedBlocks is a document's blocks in order, where a block is put in place
// without a search: a replay puts back every block its step wrote.
type placedBlocks struct {
	nodes []placedNode
	head  int
	tail  int
	// The first block in document order with each id, and with each parent.
	byID     map[string]int
	byParent map[string]int
}

type placedNode struct {
	block      *jsjson.Object
	parent     string
	prev, next int
}

const noNode = -1

func newPlacedBlocks(blocks []*jsjson.Object) (*placedBlocks, error) {
	p := &placedBlocks{
		nodes: make([]placedNode, 0, len(blocks)), head: noNode, tail: noNode,
		byID: make(map[string]int, len(blocks)), byParent: map[string]int{},
	}
	for _, block := range blocks {
		if err := p.insert(block, p.tail); err != nil {
			return nil, err
		}
	}
	return p, nil
}

// put places block after the first block named after, else before the first
// child of its parent, else at the end.
func (p *placedBlocks) put(block *jsjson.Object, after *string) error {
	if after != nil {
		if at, ok := p.byID[*after]; ok {
			return p.insert(block, at)
		}
	}
	parent, err := parentKeyOf(block)
	if err != nil {
		return err
	}
	if first, ok := p.byParent[parent]; ok {
		return p.insert(block, p.nodes[first].prev)
	}
	return p.insert(block, p.tail)
}

func (p *placedBlocks) list() []*jsjson.Object {
	list := make([]*jsjson.Object, 0, len(p.nodes))
	for at := p.head; at != noNode; at = p.nodes[at].next {
		list = append(list, p.nodes[at].block)
	}
	return list
}

func (p *placedBlocks) insert(block *jsjson.Object, prev int) error {
	parent, err := parentKeyOf(block)
	if err != nil {
		return err
	}
	at, next := len(p.nodes), p.head
	if prev != noNode {
		next = p.nodes[prev].next
		p.nodes[prev].next = at
	} else {
		p.head = at
	}
	if next != noNode {
		p.nodes[next].prev = at
	} else {
		p.tail = at
	}
	p.nodes = append(p.nodes, placedNode{block: block, parent: parent, prev: prev, next: next})
	if id, ok := idOfBlock(block); ok {
		p.note(p.byID, id, at)
	}
	// After a sibling it is not the first one, so the usual case needs no walk.
	if prev == noNode || p.nodes[prev].parent != parent {
		p.note(p.byParent, parent, at)
	}
	return nil
}

// note keeps the first node in document order under key.
func (p *placedBlocks) note(first map[string]int, key string, at int) {
	known, ok := first[key]
	if !ok || p.isBefore(at, known) {
		first[key] = at
	}
}

// isBefore walks, so it is only for a repeated id, or a sibling that someone moved to another parent.
func (p *placedBlocks) isBefore(at, other int) bool {
	for next := p.nodes[at].next; next != noNode; next = p.nodes[next].next {
		if next == other {
			return true
		}
	}
	return false
}

// parentKeyOf tells a root block from one whose parent is "".
func parentKeyOf(block *jsjson.Object) (string, error) {
	value, present := block.Get(jsjson.FromString("parent"))
	parent, err := netString(value, present)
	if err != nil || parent == nil {
		return "", err
	}
	return "/" + *parent, nil
}
