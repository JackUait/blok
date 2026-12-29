package ws

import (
	"testing"
	"time"
)

// has says whether passed is closed within a moment.
func has(passed <-chan struct{}) bool {
	select {
	case <-passed:
		return true
	case <-time.After(100 * time.Millisecond):
		return false
	}
}

// waitReceived waits until the read-ahead took n bytes.
func waitReceived(t *testing.T, server *Conn, n int) {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); server.Received() < int64(n); time.Sleep(time.Millisecond) {
		if time.Now().After(end) {
			t.Fatalf("%d bytes came, want %d", server.Received(), n)
		}
	}
}

func TestPassedWaitsForTheMessagesThatCameBeforeTheMark(t *testing.T) {
	server, client := pair(t, Options{})
	// Bigger than one read of the framing, so the second message is not taken with the first.
	one := frame(0x82, make([]byte, 5000))
	send(t, client, one, one)
	waitReceived(t, server, 2*len(one))
	passed, stop := server.Passed(server.Received())
	defer stop()
	buffer := make([]byte, 8192)
	for i := range 2 {
		if _, _, end, err := server.Receive(buffer); err != nil || !end {
			t.Fatal(end, err)
		}
		if has(passed) {
			t.Fatalf("message %d still is with the caller", i+1)
		}
	}
	// The next receive says that the caller is done with the last one.
	go func() { _, _, _, _ = server.Receive(buffer) }()
	if !has(passed) {
		t.Fatal("both messages are worked through")
	}
}

func TestPassedDoesNotWaitForTheRestOfAMessage(t *testing.T) {
	server, client := pair(t, Options{})
	whole := frame(0x82, make([]byte, 50))
	send(t, client, whole[:20])
	waitReceived(t, server, 20)
	passed, stop := server.Passed(server.Received())
	defer stop()
	go func() { _, _, _, _ = server.Receive(make([]byte, 100)) }()
	if !has(passed) {
		t.Fatal("a message that never ends held the wait")
	}
}

func TestPassedIsNotHeldByWhatComesAfterTheMark(t *testing.T) {
	server, client := pair(t, Options{})
	one := frame(0x82, make([]byte, 5000))
	send(t, client, one)
	waitReceived(t, server, len(one))
	passed, stop := server.Passed(server.Received())
	defer stop()
	go func() {
		for {
			if _, err := client.Write(one); err != nil {
				return
			}
		}
	}()
	buffer := make([]byte, 8192)
	for range 10 {
		if _, _, _, err := server.Receive(buffer); err != nil {
			t.Fatal(err)
		}
	}
	if !has(passed) {
		t.Fatal("a flood after the mark held the wait")
	}
}

func TestAStoppedWaitLeavesNothingBehind(t *testing.T) {
	server, client := pair(t, Options{})
	send(t, client, frame(0x82, []byte("words")))
	waitReceived(t, server, 11)
	for range 100 {
		_, stop := server.Passed(server.Received())
		stop()
	}
	server.ahead.mu.Lock()
	defer server.ahead.mu.Unlock()
	if len(server.ahead.waiters) != 0 {
		t.Fatalf("%d waits are kept", len(server.ahead.waiters))
	}
}
