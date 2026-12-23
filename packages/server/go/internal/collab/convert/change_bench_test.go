package convert

import (
	"fmt"
	"strings"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/internal/jsjson"
	"github.com/JackUait/blok/packages/server/go/v3/internal/yjs"
)

func BenchmarkDescribeOneLetter(b *testing.B) {
	for _, rows := range []int{10, 10000} {
		b.Run(fmt.Sprintf("rows=%d", rows), func(b *testing.B) {
			blocks := make([]string, rows)
			for i := range blocks {
				blocks[i] = fmt.Sprintf(`{"id":"r%d","type":"database-row","data":{"title":"Row %d"}}`, i, i)
			}
			parsed, err := jsjson.ParseNode([]byte(`[{"id":"text","type":"paragraph","data":{"text":""}},`+strings.Join(blocks, ",")+`]`), jsjson.Options{})
			if err != nil {
				b.Fatal(err)
			}
			live, writer := yjs.NewDoc(yjs.Options{}), yjs.NewDoc(yjs.Options{})
			if err := Seed(live, parsed.Items, Converting(BuiltInRichTextFields(), map[string][]any{"": {}}), nil); err != nil {
				b.Fatal(err)
			}
			state, _ := live.EncodeStateAsUpdate(nil)
			if _, err := writer.ApplyUpdate(state); err != nil {
				b.Fatal(err)
			}
			block, _ := writer.GetMap(str("blocks")).Get(str("text"))
			text := value(value(block.(*yjs.Map), "data").(*yjs.Map), "text").(*yjs.XmlText)
			update := writer.Transact(func(tx *yjs.Transaction) { text.Insert(tx, 0, str("x"), nil) })
			b.ReportAllocs()
			for b.Loop() {
				decoded, err := yjs.Decode(update)
				if err != nil {
					b.Fatal(err)
				}
				change, done, err := DescribeChange(live, decoded, writeJS)
				if err != nil || len(change.Blocks) != 1 {
					b.Fatal(change, err)
				}
				done()
			}
		})
	}
}
