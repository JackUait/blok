package blokserver_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/JackUait/blok/packages/server/go/v3/blokserver"
)

// With CollabStampAuthority nobody may say who made a block, or when. The host
// itself may, for blocks it brings back.
func TestOnlyTheHostItselfKeepsTheStampsOfAnEdit(t *testing.T) {
	options := blokserver.DefaultOptions()
	options.Auth = new("none")
	options.StorageDirectory = ""
	options.CollabEnabled = true
	options.CollabJournal = true
	options.CollabDirectory = t.TempDir()
	options.DocEndpoint = nullEndpoint(t)
	options.CollabStampAuthority = true
	server, err := blokserver.New(options)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = server.Drain(context.Background()) })
	handler := server.Handler("")
	send := func(ctx context.Context, method, path, key, body string) *httptest.ResponseRecorder {
		user := blokserver.User{ID: "u1", Authenticated: true, Write: true}
		r := httptest.NewRequest(method, "/sync/doc"+path, strings.NewReader(body)).WithContext(blokserver.WithUser(ctx, user))
		if key != "" {
			r.Header.Set("Blok-Idempotency-Key", key)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	const insert = `{"ops":[{"op":"insert","id":"ID","block":{"type":"paragraph","data":{"text":"x"},"createdAt":1000,"createdBy":"u7","lastEditedAt":2000,"lastEditedBy":"u8"}}]}`
	for id, ctx := range map[string]context.Context{"asked": context.Background(), "kept": blokserver.WithOwnStamps(context.Background())} {
		if w := send(ctx, "POST", "/edit", "key-"+id, strings.Replace(insert, "ID", id, 1)); w.Code != http.StatusNoContent {
			t.Fatalf("%s: %d %s", id, w.Code, w.Body)
		}
	}
	var state struct {
		Blocks []struct {
			ID, CreatedBy, LastEditedBy string
			CreatedAt, LastEditedAt     float64
		}
	}
	w := send(context.Background(), "GET", "/state", "", "")
	if err := json.Unmarshal(w.Body.Bytes(), &state); err != nil {
		t.Fatal(err, w.Body)
	}
	if len(state.Blocks) != 2 {
		t.Fatalf("blocks: %s", w.Body)
	}
	for _, b := range state.Blocks {
		old := b.CreatedAt == 1000 && b.CreatedBy == "u7" && b.LastEditedAt == 2000 && b.LastEditedBy == "u8"
		mine := b.CreatedAt > 2000 && b.CreatedBy == "u1" && b.LastEditedAt > 2000 && b.LastEditedBy == "u1"
		if b.ID == "kept" && !old || b.ID == "asked" && !mine {
			t.Errorf("%+v", b)
		}
	}
}
