package blokmcp

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"strings"
	"testing"
)

// go-sdk 1.9 turned on SSE keep-alive by default (30s). It flushes headers early,
// so a slow call that then fails answers 200 + SSE error instead of its own
// status. Node, C# and Rust never do that, so every handler opts out on purpose.
func TestEveryStreamableHandlerSetsStreamKeepAlive(t *testing.T) {
	root := ".."
	found := 0
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		file, err := parser.ParseFile(token.NewFileSet(), path, nil, 0)
		if err != nil {
			return err
		}
		ast.Inspect(file, func(n ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}
			sel, ok := call.Fun.(*ast.SelectorExpr)
			if !ok || sel.Sel.Name != "NewStreamableHTTPHandler" {
				return true
			}
			found++
			if !setsKey(call, "StreamKeepAlive") {
				t.Errorf("%s: NewStreamableHTTPHandler must set StreamKeepAlive (use -1 to match the other servers)", path)
			}
			return true
		})
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if found == 0 {
		t.Fatal("found no NewStreamableHTTPHandler call; the scan is broken")
	}
}

func setsKey(call *ast.CallExpr, key string) bool {
	if len(call.Args) < 2 {
		return false
	}
	arg := call.Args[1]
	if u, ok := arg.(*ast.UnaryExpr); ok {
		arg = u.X
	}
	lit, ok := arg.(*ast.CompositeLit)
	if !ok {
		return false
	}
	for _, elt := range lit.Elts {
		if kv, ok := elt.(*ast.KeyValueExpr); ok {
			if id, ok := kv.Key.(*ast.Ident); ok && id.Name == key {
				return true
			}
		}
	}
	return false
}
