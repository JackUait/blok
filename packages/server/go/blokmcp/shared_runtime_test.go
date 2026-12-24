package blokmcp

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/blokdocs"
)

type recordingInvoker struct {
	inner    blokdocs.Runtime
	mu       sync.Mutex
	ops      []string
	timeouts []*time.Duration
}

func (r *recordingInvoker) Invoke(ctx context.Context, op, input string, timeout *time.Duration) (string, error) {
	r.mu.Lock()
	r.ops = append(r.ops, op)
	r.timeouts = append(r.timeouts, timeout)
	r.mu.Unlock()
	return r.inner.Invoke(ctx, op, input, timeout)
}

func TestNewAndEmbedReuseSharedRuntimeWithMcpCallTimeout(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "doc.json"), []byte(`{"blocks":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	poolSize := 1
	conv, err := blokdocs.New(blokdocs.Options{PoolSize: &poolSize})
	if err != nil {
		t.Fatal(err)
	}
	rec := &recordingInvoker{inner: conv.Runtime()}

	srv, err := New(Options{
		Transport: Transport{Kind: "stdio"},
		Auth:      Auth{Kind: "none"},
		Source:    &Source{Kind: "files", Dir: dir},
		Runtime:   rec,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(srv.Close)

	if srv.bundle.runtime != rec {
		t.Fatalf("expected New to reuse Options.Runtime, got %T", srv.bundle.runtime)
	}
	rec.mu.Lock()
	if len(rec.ops) == 0 {
		rec.mu.Unlock()
		t.Fatal("expected shared runtime to serve MCP startup calls")
	}
	for i, d := range rec.timeouts {
		if d == nil || *d != callTimeout {
			rec.mu.Unlock()
			t.Fatalf("call %d (%s): timeout = %v, want %v", i, rec.ops[i], d, callTimeout)
		}
	}
	rec.mu.Unlock()

	attached, err := Embed(Options{
		Source: &Source{Kind: "files", Dir: dir},
		Authorize: func(context.Context, string, string, bool) (bool, error) {
			return true, nil
		},
		Runtime: rec,
	}, EmbedOptions{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(attached.Close)

	if attached.server.bundle.runtime != rec {
		t.Fatalf("expected Embed to reuse Options.Runtime, got %T", attached.server.bundle.runtime)
	}
}
