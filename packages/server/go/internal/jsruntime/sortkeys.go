package jsruntime

import (
	"slices"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

// maxSortDepth keeps the recursion off the end of the stack. The bundle sorts
// a deeper text itself.
const maxSortDepth = 500

// sortKeys is canonicalJson (src/shared/agent/revision.ts) over the text
// JSON.stringify wrote: the same text with each object's keys in the order
// Array.prototype.sort gives them. False for a text that is no such JSON.
func sortKeys(text string) (string, bool) {
	s := keySorter{text: text, out: make([]byte, 0, len(text))}
	ok := s.value(0) && s.at == len(text)
	return string(s.out), ok
}

type keySorter struct {
	text string
	at   int
	out  []byte
}

type jsonMember struct {
	key      string
	from, to int
}

func (s *keySorter) value(depth int) bool {
	if s.at >= len(s.text) || depth > maxSortDepth {
		return false
	}
	switch s.text[s.at] {
	case '{':
		return s.object(depth)
	case '[':
		return s.array(depth)
	case '"':
		_, ok := s.string()
		return ok
	}
	from := s.at
	for s.at < len(s.text) && !strings.ContainsRune(",]}", rune(s.text[s.at])) {
		s.at++
	}
	s.out = append(s.out, s.text[from:s.at]...)
	return s.at > from
}

// string copies a string and answers it without its quotes.
func (s *keySorter) string() (string, bool) {
	from := s.at
	for s.at++; s.at < len(s.text); s.at++ {
		switch s.text[s.at] {
		case '\\':
			s.at++
		case '"':
			s.at++
			s.out = append(s.out, s.text[from:s.at]...)
			return s.text[from+1 : s.at-1], true
		}
	}
	return "", false
}

func (s *keySorter) take(c byte) bool {
	if s.at >= len(s.text) || s.text[s.at] != c {
		return false
	}
	s.at++
	s.out = append(s.out, c)
	return true
}

func (s *keySorter) array(depth int) bool {
	s.take('[')
	if s.take(']') {
		return true
	}
	for {
		if !s.value(depth + 1) {
			return false
		}
		if s.take(']') {
			return true
		}
		if !s.take(',') {
			return false
		}
	}
}

func (s *keySorter) object(depth int) bool {
	s.take('{')
	if s.take('}') {
		return true
	}
	start := len(s.out)
	var members []jsonMember
	sorted := true
	for {
		from := len(s.out)
		if s.at >= len(s.text) || s.text[s.at] != '"' {
			return false
		}
		key, ok := s.string()
		if !ok || !s.take(':') || !s.value(depth+1) {
			return false
		}
		sorted = sorted && (len(members) == 0 || compareKeys(members[len(members)-1].key, key) < 0)
		members = append(members, jsonMember{key: key, from: from, to: len(s.out)})
		if s.take('}') {
			break
		}
		if !s.take(',') {
			return false
		}
	}
	if sorted {
		return true
	}
	written := slices.Clone(s.out[start:])
	slices.SortFunc(members, func(a, b jsonMember) int { return compareKeys(a.key, b.key) })
	s.out = s.out[:start]
	for i, member := range members {
		if i > 0 {
			s.out = append(s.out, ',')
		}
		s.out = append(s.out, written[member.from-start:member.to-start]...)
	}
	s.out = append(s.out, '}')
	return true
}

// compareKeys compares two escaped keys by their UTF-16 units.
func compareKeys(a, b string) int {
	if isPlain(a) && isPlain(b) {
		return strings.Compare(a, b)
	}
	return slices.Compare(keyUnits(a), keyUnits(b))
}

func isPlain(key string) bool {
	for i := range len(key) {
		if key[i] == '\\' || key[i] >= utf8.RuneSelf {
			return false
		}
	}
	return true
}

func keyUnits(key string) []uint16 {
	units := make([]uint16, 0, len(key))
	for i := 0; i < len(key); {
		if key[i] != '\\' || i+1 >= len(key) {
			r, size := utf8.DecodeRuneInString(key[i:])
			units = utf16.AppendRune(units, r)
			i += size
			continue
		}
		c := key[i+1]
		i += 2
		if c == 'u' && i+4 <= len(key) {
			unit, _ := strconv.ParseUint(key[i:i+4], 16, 16)
			units = append(units, uint16(unit))
			i += 4
			continue
		}
		if at := strings.IndexByte("bfnrt", c); at >= 0 {
			c = "\b\f\n\r\t"[at]
		}
		units = append(units, uint16(c))
	}
	return units
}
