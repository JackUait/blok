package blokmcp

import (
	"reflect"
	"testing"
)

func TestParseArgsCarriesMediaOriginsAsTheBundleNormalisesThem(t *testing.T) {
	options, err := ParseArgs([]string{"--media-origins", "HTTPS://CDN.Example.com:443/, http:"}, map[string]string{})
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"https://cdn.example.com", "http:"}; !reflect.DeepEqual(options.MediaOrigins, want) {
		t.Fatalf("MediaOrigins: %q, want %q", options.MediaOrigins, want)
	}
}

func TestMediaOriginsRefusesAnImageFromAnUnlistedOrigin(t *testing.T) {
	client := newCustomClient(t, newMemorySource(nil), Options{MediaOrigins: []string{"https://cdn.example.com"}})
	opened := client.call("alice", "Desktop", "blok_open", map[string]any{"documentId": "doc", "write": true})
	insert := func(id, url string) map[string]any {
		return client.call("alice", "Desktop", "blok_execute", map[string]any{"handle": opened["handle"],
			"commands": []any{map[string]any{"name": "block.insert", "args": map[string]any{"id": id, "type": "image", "data": map[string]any{"url": url}}}}})
	}
	refused := insert("bad", "https://evil.example/x.png")
	failure, _ := refused["error"].(map[string]any)
	details, _ := failure["details"].(map[string]any)
	if code, _ := errorCodeOf(refused); code != "DATA_REJECTED" || details["reason"] != "media-url" {
		t.Fatalf("foreign origin: %v", refused)
	}
	if kept := insert("good", "https://cdn.example.com/x.png"); kept["ok"] != true {
		t.Fatalf("listed origin: %v", kept)
	}
}
