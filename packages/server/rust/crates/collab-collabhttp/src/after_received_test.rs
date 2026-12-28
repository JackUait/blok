//! Words that came before a right was taken away, while the document was
//! busy. The real sync endpoint over the real room manager.

use std::sync::Arc;
use std::sync::atomic::{AtomicI64, Ordering};
use std::time::Duration;

use blok_auth::{Authorization, BoxFuture, Error, Extensions, User};
use blok_collab_room::Manager;
use blok_collab_wire::Message;
use blok_yjs::Doc;
use tokio::sync::oneshot;
use tokio::time::sleep;

use crate::dropped_peer_test::{Peer, serve, text_at};
use crate::test_support::{App, AppOptions, Running, start_app};

const LONG: Duration = Duration::from_secs(10);
/// Long enough for a frame to reach the server.
const MOMENT: Duration = Duration::from_millis(300);

/// Everybody reads. A write is allowed for as many questions as are left.
struct Hook(AtomicI64);

impl Hook {
    fn allow_writes(&self, questions: i64) {
        self.0.store(questions, Ordering::SeqCst);
    }
}

impl Authorization for Hook {
    fn can_read_document<'a>(
        &'a self,
        _: &'a User,
        _: &'a str,
        _: &'a Extensions,
    ) -> BoxFuture<'a, Result<bool, Error>> {
        Box::pin(async { Ok(true) })
    }

    fn can_write_document<'a>(
        &'a self,
        _: &'a User,
        _: &'a str,
        _: &'a Extensions,
    ) -> BoxFuture<'a, Result<bool, Error>> {
        Box::pin(async move { Ok(self.0.fetch_sub(1, Ordering::SeqCst) > 0) })
    }
}

async fn start() -> (App, Arc<Hook>, Running) {
    let app = start_app(AppOptions::default()).await;
    let hook = Arc::new(Hook(AtomicI64::new(1000)));
    let running = serve(app.manager.clone(), hook.clone(), Duration::ZERO).await;
    (app, hook, running)
}

/// Keeps the document from serving anything until the sender is dropped.
async fn keep_busy(manager: &Manager) -> oneshot::Sender<()> {
    let (busy, is_busy) = oneshot::channel();
    let (free, is_free) = oneshot::channel::<()>();
    let manager = manager.clone();
    tokio::spawn(async move {
        manager
            .after_received("doc", LONG, || async {
                let _ = busy.send(());
                let _ = is_free.await;
                Ok(())
            })
            .await
    });
    is_busy.await.unwrap();
    free
}

/// Five words and one more, each bigger than one read of the framing.
fn words() -> (Vec<Message>, Message) {
    let client = Doc::new(blok_yjs::Options::default());
    let text = client.get_text("content").unwrap();
    let mut words: Vec<Message> = (0i64..)
        .zip(["a", "b", "c", "d", "e", "f"])
        .map(|(i, word)| Message::SyncUpdate {
            update: client
                .transact(|txn| text.insert(Some(txn), i * 9000, word.repeat(9000).as_str(), None))
                .unwrap()
                .expect("an update"),
        })
        .collect();
    let late = words.pop().expect("the last word");
    (words, late)
}

/// The words of a text, each once.
fn short(text: &str) -> String {
    let mut letters: Vec<char> = text.chars().collect();
    letters.dedup();
    letters.into_iter().collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn what_came_before_a_right_was_taken_away_is_kept() {
    let (app, hook, running) = start().await;
    let mut peer = Peer::connect(running.address).await;
    let free = keep_busy(&app.manager).await;
    let (early, late) = words();
    for word in &early {
        peer.send(word).await;
    }
    sleep(MOMENT).await;

    let (back, peer_back) = oneshot::channel();
    let (manager, takes) = (app.manager.clone(), hook.clone());
    let call = tokio::spawn(async move {
        manager
            .after_received("doc", LONG, || async move {
                peer.send(&late).await;
                sleep(MOMENT).await;
                takes.allow_writes(0);
                let _ = back.send(peer);
                Ok(())
            })
            .await
    });
    sleep(MOMENT).await;
    drop(free);
    call.await.unwrap().unwrap();
    let _peer = peer_back.await.unwrap();
    sleep(MOMENT).await;

    assert_eq!(short(&text_at(running.address).await), "abcde");
}

// A plain recheck takes the right away at once, so the words that still wait
// behind the first one are lost.
#[tokio::test(flavor = "multi_thread")]
async fn a_plain_recheck_refuses_the_words_that_still_wait() {
    let (app, hook, running) = start().await;
    let mut peer = Peer::connect(running.address).await;
    let free = keep_busy(&app.manager).await;
    let (early, _) = words();
    for word in &early {
        peer.send(word).await;
    }
    sleep(MOMENT).await;

    // The change that keeps the document busy has a recheck of its own.
    hook.allow_writes(1);
    let manager = app.manager.clone();
    let call = tokio::spawn(async move { manager.recheck_access("doc").await });
    sleep(MOMENT).await;
    drop(free);
    call.await.unwrap().unwrap();
    sleep(MOMENT).await;

    assert_eq!(short(&text_at(running.address).await), "a");
}

// A client that is gone cannot hold a change up, whatever it left unread.
#[tokio::test(flavor = "multi_thread")]
async fn a_connection_that_ended_is_not_waited_for() {
    let (app, _hook, running) = start().await;
    let mut peer = Peer::connect(running.address).await;
    let free = keep_busy(&app.manager).await;
    for word in &words().0 {
        peer.send(word).await;
    }
    sleep(MOMENT).await;

    let manager = app.manager.clone();
    let call = tokio::spawn(async move {
        manager
            .after_received("doc", LONG, || async { Ok(()) })
            .await
    });
    sleep(MOMENT).await;
    drop(peer);
    sleep(MOMENT).await;
    drop(free);

    call.await.unwrap().unwrap();
}
