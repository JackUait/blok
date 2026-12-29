use std::sync::Arc;
use std::time::Duration;

use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;
use tokio::net::tcp::OwnedReadHalf;
use tokio::sync::Mutex;
use tokio::time::{sleep, timeout};

use super::ws_test::{frame, pair, server_frame};
use super::*;

const DELAY: Duration = Duration::from_millis(100);
const ANSWER: Duration = Duration::from_millis(200);
/// How much later than the limit a cut may be seen: the heartbeat, and a slow
/// machine.
const SLACK: Duration = Duration::from_millis(500);

const ONE: (usize, usize) = (1, 100);
const FIVE: (usize, usize) = (5, 9000);
const OVER_THE_READ_AHEAD: (usize, usize) = (24, 64 * 1024);

fn pinged() -> Options {
    Options {
        keep_alive_interval: DELAY,
        keep_alive_timeout: ANSWER,
        ..Options::default()
    }
}

/// Sends count messages without waiting for the server to take them. A live
/// client also answers every ping; a silent one only keeps the connection.
fn client(stream: TcpStream, (count, size): (usize, usize), live: bool) -> Option<OwnedReadHalf> {
    let (mut read, write) = stream.into_split();
    let write = Arc::new(Mutex::new(write));
    let words = write.clone();
    tokio::spawn(async move {
        let one = frame(0x82, &vec![0; size]);
        for _ in 0..count {
            let _ = words.lock().await.write_all(&one).await;
        }
        // Dropping the last write half would send a FIN.
        std::future::pending::<()>().await;
    });
    if !live {
        return Some(read);
    }
    tokio::spawn(async move {
        loop {
            let (op, payload) = server_frame(&mut read).await;
            if op == 0x89 {
                let _ = write.lock().await.write_all(&frame(0x8a, &payload)).await;
            }
        }
    });
    None
}

/// Receives count whole messages.
async fn receive_messages(server: &Conn, count: usize) -> Result<(), Error> {
    let mut buffer = vec![0u8; 128 * 1024];
    for _ in 0..count {
        while !server.receive(&mut buffer).await?.2 {}
    }
    Ok(())
}

fn receive_on(server: &Conn) {
    let server = server.clone();
    tokio::spawn(async move { receive_messages(&server, 1).await });
}

async fn assert_cut(server: &Conn) {
    assert!(
        timeout(DELAY + ANSWER + SLACK, server.done()).await.is_ok(),
        "a dead peer is still held"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_live_client_is_not_cut_while_its_words_wait() {
    for words in [ONE, FIVE, OVER_THE_READ_AHEAD] {
        let (server, stream) = pair(pinged()).await;
        let _open = client(stream, words, true);
        receive_messages(&server, 1).await.unwrap();
        // The caller is busy with the first one.
        sleep(5 * (DELAY + ANSWER)).await;
        let rest = receive_messages(&server, words.0 - 1).await;
        assert_eq!(rest, Ok(()), "{words:?}");
        receive_on(&server);
        sleep(3 * (DELAY + ANSWER)).await;
        assert!(!server.is_done(), "{words:?}: cut after they came");
        server.abort();
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_silent_peer_is_cut_while_its_words_wait() {
    for words in [ONE, FIVE] {
        let (server, stream) = pair(pinged()).await;
        let _open = client(stream, words, false);
        receive_messages(&server, 1).await.unwrap();
        assert_cut(&server).await;
    }
}

// While the server itself does not read, silence says nothing about the peer.
// The limit runs again as soon as it reads.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_silent_peer_over_the_read_ahead_is_cut_once_it_is_read_again() {
    let (server, stream) = pair(pinged()).await;
    let _open = client(stream, OVER_THE_READ_AHEAD, false);
    receive_messages(&server, 1).await.unwrap();
    sleep(5 * (DELAY + ANSWER)).await;
    let rest = receive_messages(&server, OVER_THE_READ_AHEAD.0 - 1).await;
    assert_eq!(rest, Ok(()));
    receive_on(&server);
    assert_cut(&server).await;
}

// Bytes count for a pong only while the caller is busy. A caller that reads
// would have seen the pong.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn bytes_of_an_unfinished_frame_do_not_answer_a_ping_while_the_caller_reads() {
    let (server, mut stream) = pair(pinged()).await;
    receive_on(&server);
    let (op, _) = server_frame(&mut stream).await;
    assert_eq!(op, 0x89, "a ping");
    tokio::spawn(async move {
        for byte in frame(0x82, &[0; 60000]) {
            if stream.write_all(&[byte]).await.is_err() {
                return;
            }
            sleep(Duration::from_millis(20)).await;
        }
    });
    assert!(
        timeout(ANSWER + SLACK, server.done()).await.is_ok(),
        "bytes of a frame that never ends keep the socket"
    );
}
