use std::time::Duration;

use tokio::io::AsyncWriteExt;
use tokio::net::{TcpListener, TcpStream};
use tokio::time::{sleep, timeout};

use super::*;

async fn pair() -> (Conn, TcpStream) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let (client, accepted) = tokio::join!(TcpStream::connect(address), listener.accept());
    let (read, write) = accepted.unwrap().0.into_split();
    (
        Conn::new(read, write, Vec::new(), Options::default()),
        client.unwrap(),
    )
}

/// One binary message of size bytes, under a zero mask.
fn frame(size: u16) -> Vec<u8> {
    let mut frame = vec![0x82, 0x80 | 126];
    frame.extend_from_slice(&size.to_be_bytes());
    frame.resize(frame.len() + 4 + usize::from(size), 0);
    frame
}

/// Waits until the read-ahead took n bytes.
async fn wait_received(server: &Conn, n: usize) {
    timeout(Duration::from_secs(5), async {
        while server.received() < n as u64 {
            sleep(Duration::from_millis(1)).await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("{} bytes came, want {n}", server.received()));
}

/// Whether the first up_to bytes are passed within a moment.
async fn has(server: &Conn, up_to: u64) -> bool {
    timeout(Duration::from_millis(100), server.passed(up_to))
        .await
        .is_ok()
}

fn receive_on(server: &Conn) -> tokio::task::JoinHandle<()> {
    let server = server.clone();
    tokio::spawn(async move {
        let _ = server.receive(&mut [0u8; 8192]).await;
    })
}

#[tokio::test]
async fn passed_waits_for_the_messages_that_came_before_the_mark() {
    let (server, mut client) = pair().await;
    // Bigger than one read of the framing, so the second message is not taken
    // with the first.
    let one = frame(5000);
    client.write_all(&one).await.unwrap();
    client.write_all(&one).await.unwrap();
    wait_received(&server, 2 * one.len()).await;
    let mark = server.received();
    let mut buffer = vec![0u8; 8192];
    for i in 1..=2 {
        let (_, _, end) = server.receive(&mut buffer).await.unwrap();
        assert!(end);
        assert!(
            !has(&server, mark).await,
            "message {i} still is with the caller"
        );
    }
    // The next receive says that the caller is done with the last one.
    let _next = receive_on(&server);
    assert!(
        has(&server, mark).await,
        "the two messages are worked through"
    );
}

#[tokio::test]
async fn passed_does_not_wait_for_the_rest_of_a_message() {
    let (server, mut client) = pair().await;
    client.write_all(&frame(50)[..20]).await.unwrap();
    wait_received(&server, 20).await;
    let mark = server.received();
    let _next = receive_on(&server);
    assert!(
        has(&server, mark).await,
        "a message that never ends held the wait"
    );
}

#[tokio::test]
async fn passed_is_not_held_by_what_comes_after_the_mark() {
    let (server, mut client) = pair().await;
    let one = frame(5000);
    client.write_all(&one).await.unwrap();
    wait_received(&server, one.len()).await;
    let mark = server.received();
    let flood = tokio::spawn(async move {
        // More than the read-ahead and the buffers under it.
        for _ in 0..4000 {
            let _ = client.write_all(&one).await;
        }
    });
    let mut buffer = vec![0u8; 8192];
    for _ in 0..10 {
        server.receive(&mut buffer).await.unwrap();
    }
    assert!(
        has(&server, mark).await,
        "a flood after the mark held the wait"
    );
    flood.abort();
}
