package ws

import (
	"errors"
	"io"
	"net"
	"testing"
	"time"
)

const (
	pingDelay = 100 * time.Millisecond
	pingLimit = 200 * time.Millisecond
	// How much later than the limit a cut may be seen: the heartbeat, and a slow machine.
	cutSlack = 500 * time.Millisecond
)

var pinged = Options{KeepAliveInterval: pingDelay, KeepAliveTimeout: pingLimit}

// answerPings is a live client: it answers every ping until the connection ends.
func answerPings(t *testing.T, client net.Conn) {
	go func() {
		head := make([]byte, 2)
		for {
			if _, err := io.ReadFull(client, head); err != nil {
				return
			}
			payload := make([]byte, head[1])
			if _, err := io.ReadFull(client, payload); err != nil {
				return
			}
			if head[0] == 0x89 {
				_, _ = client.Write(frame(0x8a, payload))
			}
		}
	}()
}

// receiveMessage receives one whole message.
func receiveMessage(server *Conn) error {
	buffer := make([]byte, 128*1024)
	for {
		if _, _, end, err := server.Receive(buffer); err != nil || end {
			return err
		}
	}
}

// waitingWords sends count messages without waiting for the server to take them.
func waitingWords(client net.Conn, count, size int) {
	one := frame(0x82, make([]byte, size))
	go func() {
		for range count {
			if _, err := client.Write(one); err != nil {
				return
			}
		}
	}()
}

var waiting = []struct {
	name        string
	count, size int
}{
	{"one word", 1, 100},
	{"five words", 5, 9000},
	{"over the read-ahead", 24, 64 * 1024},
}

func TestALiveClientIsNotCutWhileItsWordsWait(t *testing.T) {
	for _, c := range waiting {
		t.Run(c.name, func(t *testing.T) {
			server, client := pair(t, pinged)
			answerPings(t, client)
			waitingWords(client, c.count, c.size)
			if err := receiveMessage(server); err != nil {
				t.Fatal(err)
			}
			// The caller is busy with the first one.
			time.Sleep(5 * (pingDelay + pingLimit))
			for i := 1; i < c.count; i++ {
				if err := receiveMessage(server); err != nil {
					t.Fatalf("word %d: %v", i+1, err)
				}
			}
			go func() { _ = receiveMessage(server) }()
			select {
			case <-server.Done():
				t.Fatal("cut after the words were received")
			case <-time.After(3 * (pingDelay + pingLimit)):
			}
		})
	}
}

func TestASilentPeerIsCutWhileItsWordsWait(t *testing.T) {
	for _, c := range waiting[:2] {
		t.Run(c.name, func(t *testing.T) {
			server, client := pair(t, pinged)
			waitingWords(client, c.count, c.size)
			if err := receiveMessage(server); err != nil {
				t.Fatal(err)
			}
			select {
			case <-server.Done():
			case <-time.After(pingDelay + pingLimit + cutSlack):
				t.Fatal("a dead peer is still held")
			}
		})
	}
}

// While the server itself does not read, silence says nothing about the peer.
// The limit runs again as soon as it reads.
func TestASilentPeerOverTheReadAheadIsCutOnceItIsReadAgain(t *testing.T) {
	server, client := pair(t, pinged)
	c := waiting[2]
	waitingWords(client, c.count, c.size)
	if err := receiveMessage(server); err != nil {
		t.Fatal(err)
	}
	time.Sleep(5 * (pingDelay + pingLimit))
	for i := 1; i < c.count; i++ {
		if err := receiveMessage(server); err != nil {
			t.Fatalf("word %d: %v", i+1, err)
		}
	}
	go func() { _ = receiveMessage(server) }()
	select {
	case <-server.Done():
	case <-time.After(pingDelay + pingLimit + cutSlack):
		t.Fatal("a dead peer is still held")
	}
}

// Bytes count for a pong only while the caller is busy. A caller that reads
// would have seen the pong.
func TestBytesOfAnUnfinishedFrameDoNotAnswerAPingWhileTheCallerReads(t *testing.T) {
	server, client := pair(t, pinged)
	ended := make(chan error, 1)
	go func() { ended <- receiveMessage(server) }()
	if op, _ := serverFrame(t, client); op != 0x89 {
		t.Fatalf("want a ping, got %x", op)
	}
	dribble := frame(0x82, make([]byte, 60000))
	go func() {
		for i := range dribble {
			if _, err := client.Write(dribble[i : i+1]); err != nil {
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
	}()
	select {
	case err := <-ended:
		if !errors.Is(err, ErrKeepAliveTimeout) {
			t.Fatalf("got %v", err)
		}
	case <-time.After(pingLimit + cutSlack):
		t.Fatal("bytes of a frame that never ends keep the socket")
	}
}
