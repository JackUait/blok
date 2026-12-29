use std::future::pending;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use tokio::task::JoinHandle;

use crate::documents::{DOCUMENT_KEPT, DOCUMENTS_KNOWN, Documents, NOT_KEPT};
use crate::waiting::Work;
use crate::worker::Worker;
use crate::{InvokeError, Pool};

// Each engine answers with the inputs it has had.
const REMEMBERING_SCRIPT: &str = "const had = []; globalThis.blokServerInvoke = async (operation, input) => { had.push(input); return had.join(); };";

fn pool(size: usize) -> Pool {
    Pool::from_source(REMEMBERING_SCRIPT, size, Duration::from_secs(60), 0).unwrap()
}

async fn call(pool: &Pool, input: &str, documents: &[&str]) -> String {
    pool.invoke_until(pending(), documents, "op", input, None, None, None)
        .await
        .unwrap()
        .unwrap()
}

#[tokio::test]
async fn a_call_goes_to_the_engine_that_holds_its_document() {
    let pool = pool(3);
    // New documents go to the engine that rests longest, so each engine gets one.
    for name in ["d0", "d1", "d2"] {
        assert_eq!(call(&pool, name, &[name]).await, name);
    }
    assert_eq!(call(&pool, "read0", &["d0"]).await, "d0,read0");
    assert_eq!(
        call(&pool, "write1", &["d1", "d1 after"]).await,
        "d1,write1"
    );
    call(&pool, "read2", &["d2"]).await;
    assert_eq!(call(&pool, "read1", &["d1 after"]).await, "d1,write1,read1");
    // One without a document takes the engine used last, whose caches are warm.
    assert_eq!(call(&pool, "convert", &[]).await, "d1,write1,read1,convert");
}

#[tokio::test]
async fn a_pool_forgets_old_documents_and_those_of_a_replaced_engine() {
    let pool = pool(1);
    for at in 0..3 * DOCUMENTS_KNOWN {
        call(&pool, "", &[&at.to_string()]).await;
    }
    assert_eq!(pool.documents_known(), DOCUMENTS_KNOWN);
    pool.forget(0);
    assert_eq!(pool.documents_known(), 0);
}

// Each engine keeps the names it was told to, and answers as the bundle does
// for one it lacks.
const KEEPING_SCRIPT: &str = r#"const kept = new Set(); let asked = 0; globalThis.blokServerInvoke = async (operation, name) => {
  if (operation === 'fail') { throw new TypeError('no document'); }
  if (operation === 'count') { return String(asked); }
  asked += operation === 'ask' ? 1 : 0;
  if (operation === 'keep') { kept.add(name); }
  return kept.has(name) ? 'kept' : '{"documentNotKept":true}'; };"#;

const HOUR: Duration = Duration::from_secs(3600);

/// Two engines that keep nothing. Calls wait for one as long as a test needs.
fn keeping_pool() -> Arc<Pool> {
    let pool = Pool::from_source(KEEPING_SCRIPT, 2, Duration::from_secs(60), 0).unwrap();
    be_patient(&pool, HOUR);
    pool.idle().patience.copy = HOUR;
    Arc::new(pool)
}

fn be_patient(pool: &Pool, holder: Duration) {
    pool.idle().patience.holder = holder;
}

/// The same, where one engine keeps "d". Its slot is given too.
async fn one_holder() -> (Arc<Pool>, usize) {
    let pool = keeping_pool();
    assert_eq!(bring(&pool, "keep").await.unwrap(), "kept");
    let slot = pool.idle().holders["d"][0];
    (pool, slot)
}

async fn bring(pool: &Pool, op: &str) -> Result<String, InvokeError> {
    let brought = Documents::brought(&["d"]);
    pool.invoke_until(pending(), brought, op, "d", None, None, None)
        .await
        .unwrap()
}

async fn ask(pool: &Pool, op: &str) -> Result<String, InvokeError> {
    pool.invoke_until(pending(), &["d"], op, "d", None, None, None)
        .await
        .unwrap()
}

/// Takes that engine out of the pool, as a call would.
fn occupy(pool: &Pool, slot: usize, brings: Option<&str>) -> Worker {
    let mut idle = pool.idle();
    let at = idle.workers.iter().position(|worker| worker.slot == slot);
    let worker = idle.workers.remove(at.unwrap());
    let size = brings.map_or(0, str::len);
    let (since, brings) = (Instant::now(), brings.map(str::to_owned));
    idle.busy.insert(
        slot,
        Work {
            since,
            brings,
            size,
        },
    );
    worker
}

/// Makes the call, and returns once it waits for an engine.
async fn later(
    pool: &Arc<Pool>,
    op: &'static str,
    brings: bool,
) -> JoinHandle<Result<String, InvokeError>> {
    let own = pool.clone();
    let call = tokio::spawn(async move {
        if brings {
            bring(&own, op).await
        } else {
            ask(&own, op).await
        }
    });
    while pool.idle().waiters.is_empty() {
        assert!(!call.is_finished(), "the call did not wait");
        tokio::time::sleep(Duration::from_millis(1)).await;
    }
    call
}

#[tokio::test]
async fn a_call_waits_for_the_engine_that_holds_its_document() {
    let (pool, slot) = one_holder().await;
    let holder = occupy(&pool, slot, None);
    let answer = later(&pool, "ask", false).await;
    pool.give_back(holder);
    assert_eq!(answer.await.unwrap().unwrap(), "kept");
}

#[tokio::test]
async fn a_call_does_not_wait_long_for_a_busy_engine() {
    let (pool, slot) = one_holder().await;
    let _holder = occupy(&pool, slot, None);
    be_patient(&pool, Duration::from_millis(1));
    assert_eq!(ask(&pool, "ask").await.unwrap(), NOT_KEPT);
    // Its work is long already: no wait at all.
    let two_hours_ago = Instant::now().checked_sub(2 * HOUR);
    if let Some(since) = two_hours_ago {
        be_patient(&pool, HOUR);
        let (brings, size) = (None, 0);
        pool.idle().busy.insert(
            slot,
            Work {
                since,
                brings,
                size,
            },
        );
        assert_eq!(ask(&pool, "ask").await.unwrap(), NOT_KEPT);
    }
}

// The holder stays busy for longer than a call waits. The free engine is asked
// once, not again and again.
#[tokio::test]
async fn a_call_asks_an_engine_that_lacks_the_document_once() {
    let (pool, slot) = one_holder().await;
    let _holder = occupy(&pool, slot, None);
    for patience in [0, 20] {
        be_patient(&pool, Duration::from_millis(patience));
        assert_eq!(ask(&pool, "ask").await.unwrap(), NOT_KEPT);
    }
    assert_eq!(ask(&pool, "count").await.unwrap(), "2");
}

// Nothing holds the document any more, so the call goes on at once.
#[tokio::test]
async fn a_call_does_not_wait_for_an_engine_that_is_gone() {
    let (pool, slot) = one_holder().await;
    let holder = occupy(&pool, slot, None);
    let answer = later(&pool, "ask", false).await;
    pool.forget(slot);
    pool.give_back(holder);
    assert_eq!(answer.await.unwrap().unwrap(), NOT_KEPT);
}

#[tokio::test]
async fn a_call_that_waits_for_an_engine_can_be_cancelled() {
    let (pool, slot) = one_holder().await;
    let holder = occupy(&pool, slot, None);
    let answer = later(&pool, "ask", false).await;
    answer.abort();
    assert!(answer.await.unwrap_err().is_cancelled());
    assert!(pool.idle().waiters.is_empty());
    pool.give_back(holder);
    assert_eq!(ask(&pool, "ask").await.unwrap(), "kept");
    assert_eq!(pool.free_engines(), 2);
}

// A copy made later would end later: the call waits for the one on its way.
#[tokio::test]
async fn a_call_waits_for_the_copy_on_its_way() {
    let (pool, slot) = one_holder().await;
    let holder = occupy(&pool, slot, Some("d"));
    be_patient(&pool, Duration::ZERO);
    let answer = later(&pool, "keep", true).await;
    pool.give_back(holder);
    assert_eq!(answer.await.unwrap().unwrap(), DOCUMENT_KEPT);
}

// Its own copy would hold up the calls on other documents.
#[tokio::test]
async fn a_call_waits_for_the_copy_of_another_document() {
    let (pool, slot) = one_holder().await;
    be_patient(&pool, Duration::ZERO);
    let holder = occupy(&pool, slot, Some("2x"));
    let answer = later(&pool, "ask", false).await;
    pool.give_back(holder);
    assert_eq!(answer.await.unwrap().unwrap(), "kept");
    let _holder = occupy(&pool, slot, Some("big"));
    assert_eq!(ask(&pool, "ask").await.unwrap(), NOT_KEPT);
}

#[tokio::test]
async fn a_state_after_a_write_is_as_large_as_the_one_before() {
    let (pool, slot) = one_holder().await;
    pool.idle().remember(&["d", "d after"], slot);
    assert_eq!(pool.idle().sizes["d after"], 1);
}

#[tokio::test]
async fn an_engine_whose_copy_failed_does_not_hold_the_document() {
    let pool = keeping_pool();
    assert!(bring(&pool, "fail").await.is_err());
    assert_eq!(bring(&pool, "keep").await.unwrap(), "kept");
}

// A command that is refused does nothing to the document its engine keeps.
#[tokio::test]
async fn a_failed_call_leaves_the_document_with_its_engine() {
    let (pool, slot) = one_holder().await;
    assert!(ask(&pool, "fail").await.is_err());
    assert_eq!(pool.idle().holders["d"], [slot]);
}

// The engine dropped the document. If another one has it, that one is asked,
// and nothing is sent again.
#[tokio::test]
async fn an_engine_that_lacks_a_document_is_not_its_holder() {
    let (pool, slot) = one_holder().await;
    let holders = vec![1 - slot, slot];
    pool.idle().holders.insert("d".to_owned(), holders);
    assert_eq!(ask(&pool, "ask").await.unwrap(), "kept");
    assert_eq!(pool.idle().holders["d"], [slot]);
}

// A call that waited with a whole document may find that an engine got it
// meanwhile. The engine is asked for it by name: a copy more is work for nothing.
#[tokio::test]
async fn a_document_is_not_brought_when_a_free_engine_has_it() {
    let (pool, slot) = one_holder().await;
    assert_eq!(bring(&pool, "keep").await.unwrap(), DOCUMENT_KEPT);
    // The engine is busy: the other one gets a copy.
    let holder = occupy(&pool, slot, None);
    assert_eq!(bring(&pool, "keep").await.unwrap(), "kept");
    pool.give_back(holder);
    assert_eq!(pool.free_engines(), 2);
}

// A large document takes long to write out, so that waits until an engine needs it.
#[tokio::test]
async fn a_brought_document_is_written_for_the_engine_that_gets_it() {
    let (pool, slot) = one_holder().await;
    let written = AtomicUsize::new(0);
    let write = || {
        written.fetch_add(1, Ordering::Relaxed);
        "d".to_owned()
    };
    let bring = || pool.bring_until(pending(), &["d"], "keep", 1, write, None, None, None);
    assert_eq!(bring().await.unwrap().unwrap(), DOCUMENT_KEPT);
    assert_eq!(written.load(Ordering::Relaxed), 0, "a free engine has it");
    let holder = occupy(&pool, slot, None);
    let other = pool.clone();
    let broken = tokio::spawn(async move {
        let write = || -> String { panic!("no text") };
        other
            .bring_until(pending(), &["d"], "keep", 1, write, None, None, None)
            .await
    });
    assert!(broken.await.unwrap_err().is_panic());
    assert_eq!(pool.idle().holders["d"], [slot]);
    assert_eq!(bring().await.unwrap().unwrap(), "kept");
    assert_eq!(written.load(Ordering::Relaxed), 1);
    pool.give_back(holder);
    assert_eq!(pool.free_engines(), 2);
}

// Asking an engine for a document it lacks is no work. If it counted as the one
// used last, every document would be brought to its neighbor.
#[tokio::test]
async fn an_engine_that_lacks_a_document_still_rests_longest() {
    let pool = keeping_pool();
    let longest = pool.idle().workers[0].slot;
    assert_eq!(ask(&pool, "ask").await.unwrap(), NOT_KEPT);
    assert_eq!(bring(&pool, "keep").await.unwrap(), "kept");
    assert_eq!(pool.idle().holders["d"], [longest]);
}
