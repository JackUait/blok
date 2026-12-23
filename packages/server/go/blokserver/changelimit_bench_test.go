package blokserver

import (
	"fmt"
	"strings"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

func benchDocument(rows int) string {
	ids, blocks := make([]string, rows), make([]string, rows)
	for i := range rows {
		ids[i] = fmt.Sprintf(`"r%d"`, i)
		blocks[i] = fmt.Sprintf(`{"id":"r%d","type":"database-row","parent":"base","data":{"title":"Row %d","properties":{"title":"Row %d","tag":"o1"}}}`, i, i, i)
	}
	return `{"title":"Work","blocks":[{"id":"base","type":"database","content":[` + strings.Join(ids, ",") + `],"data":{"title":"Tasks","schema":[{"id":"title"}],"views":[{"id":"v1"}]}},` +
		strings.Join(blocks, ",") + `,{"id":"text","type":"paragraph","data":{"text":"Words"}}]}`
}

// BenchmarkKeyPress is one letter from a socket to its receipt, with
// the journal write a real one has.
func BenchmarkKeyPress(b *testing.B) {
	for _, rows := range []int{10, 10000} {
		for _, user := range []string{"ada", "ben"} {
			b.Run(fmt.Sprintf("rows=%d/limited=%v", rows, user == "ben"), func(b *testing.B) {
				a := startLimited(b, benchDocument(rows), true)
				p := a.join(user, "blok-sync.v2")
				value, _ := mapAt(b, p.block("text"), "data").Get(jsjson.FromString("text"))
				text := value.(*yjs.XmlText)
				updates := make([][]byte, b.N)
				for i := range updates {
					updates[i] = p.raw(func(tx *yjs.Transaction) { text.Insert(tx, i%50, jsjson.FromString("x"), nil) })
				}
				b.ReportAllocs()
				b.ResetTimer()
				for _, update := range updates {
					if code := p.submit(update); code != "" {
						b.Fatal(code)
					}
				}
			})
		}
	}
}
