package blokagent

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/JackUait/blok/packages/server/go/v3/blokdocs"
	"github.com/JackUait/blok/packages/server/go/v3/internal/jsruntime"
)

// limited ends every batch with a runtime limit.
type limited struct {
	inner invoker
	kind  jsruntime.Kind
}

func (l limited) Invoke(ctx context.Context, op, input string, timeout *time.Duration) (string, error) {
	if op == "agentExecute" {
		return "", &jsruntime.Failure{Kind: l.kind, Err: errors.New("stopped")}
	}
	return l.inner.Invoke(ctx, op, input, timeout)
}

// Twins: C# BlokAgentLimitMessageTests, Rust limit_message_test.
func TestABatchThatHitsALimitSaysSoAndThatNothingWasWritten(t *testing.T) {
	for kind, want := range map[jsruntime.Kind]string{
		jsruntime.KindDocumentTooLarge: "The agent call ran past the runtime's per-call allocation budget. Nothing was written.",
		jsruntime.KindTimedOut:         "The agent call ran past the runtime's timeout. Nothing was written.",
	} {
		check := func(err error) {
			t.Helper()
			var conversion *blokdocs.ConversionError
			if !errors.As(err, &conversion) || conversion.Reason != blokdocs.Reason(kind) {
				t.Fatalf("got %v", err)
			}
			var failure *jsruntime.Failure
			if !errors.As(err, &failure) || failure.Kind != kind {
				t.Fatalf("the runtime's own failure is gone: %v", err)
			}
			if err.Error() != want {
				t.Fatalf("got %q, want %q", err, want)
			}
		}
		r := newTestRoom(t, false, func(inner invoker) invoker { return limited{inner, kind} })
		r.docs.hold("d", historySeed)
		before, head := roomText(t, r, "d"), r.head(t, "d")
		batch := `{"commands":[{"name":"text.replace","args":{"id":"p","with":"One"}}]}`

		stored, err := r.executor.Execute(context.Background(), historySeed, batch, roomAgent, nil)
		check(err)
		if stored.DocumentJSON != nil {
			t.Fatal("a stopped batch gave a document to save")
		}
		_, err = r.executor.ExecuteInRoom(context.Background(), "d", batch, roomAgent, nil)
		check(err)
		if before == "" || roomText(t, r, "d") != before || r.head(t, "d") != head {
			t.Fatal("the stopped batch changed the room")
		}
	}
}

func TestAConversionThatHitsALimitKeepsItsOwnMessage(t *testing.T) {
	err := &blokdocs.ConversionError{Reason: blokdocs.TimedOut, Err: &jsruntime.Failure{Kind: jsruntime.KindTimedOut}}
	if got := err.Error(); got != "Converting this document ran past the runtime's timeout." {
		t.Fatal(got)
	}
}
