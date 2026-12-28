use std::future::pending;
use std::time::Duration;

use crate::Pool;
use crate::documents::{DOCUMENT_KEPT, DOCUMENTS_KNOWN, Documents, NOT_KEPT};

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
async fn a_call_does_not_wait_for_the_engine_that_holds_its_document() {
    let pool = pool(3);
    let first = pool.take(&["d"]).await;
    let second = pool.take(&["d"]).await;
    assert_ne!(first.slot, second.slot);
    let (holder, helper) = (first.slot, second.slot);
    pool.give_back(first);
    pool.give_back(second);
    // The document did not move to the engine that only helped out.
    let first = pool.take(&["d"]).await;
    assert_eq!(first.slot, holder);
    // While it is busy, the one that helped out has the document too.
    assert_eq!(pool.take(&["d"]).await.slot, helper);
}

#[tokio::test]
async fn a_pool_forgets_old_documents_and_those_of_a_replaced_engine() {
    let pool = pool(1);
    for at in 0..3 * DOCUMENTS_KNOWN {
        call(&pool, "", &[&at.to_string()]).await;
    }
    assert_eq!(pool.documents_known(), DOCUMENTS_KNOWN);
    let slot = pool.take(&[]).await;
    pool.forget(slot.slot);
    assert_eq!(pool.documents_known(), 0);
}

// Each engine keeps the names it was told to, and answers as the bundle does
// for one it lacks.
const KEEPING_SCRIPT: &str = r#"const kept = new Set(); globalThis.blokServerInvoke = async (operation, name) => {
  if (operation === 'keep') { kept.add(name); }
  return kept.has(name) ? 'kept' : '{"documentNotKept":true}'; };"#;

// The helper of a busy engine lacks the document. If the engine that has it is
// free by then, it is asked, and nothing is sent again.
#[tokio::test]
async fn an_engine_that_lacks_a_document_is_not_its_holder() {
    let pool = Pool::from_source(KEEPING_SCRIPT, 2, Duration::from_secs(60), 0).unwrap();
    let call = async |op: &str| {
        pool.invoke_until(pending(), &["d"], op, "d", None, None, None)
            .await
            .unwrap()
            .unwrap()
    };
    let lacking = pool.take(&["d"]).await;
    let slot = lacking.slot;
    call("keep").await;
    pool.give_back(lacking);
    assert_eq!(call("ask").await, "kept");
    // The one without the document no longer counts as its holder.
    let holder = pool.take(&["d"]).await;
    assert_ne!(holder.slot, slot);
    // Busy now: the call does not wait for it.
    assert_eq!(call("ask").await, NOT_KEPT);
}

// A call that waited with a whole document may find that an engine got it
// meanwhile. The engine is asked for it by name: a copy more is work for nothing.
#[tokio::test]
async fn a_document_is_not_brought_when_a_free_engine_has_it() {
    let pool = Pool::from_source(KEEPING_SCRIPT, 2, Duration::from_secs(60), 0).unwrap();
    let bring = async || {
        let brought = Documents::brought(&["d"]);
        pool.invoke_until(pending(), brought, "keep", "d", None, None, None)
            .await
            .unwrap()
            .unwrap()
    };
    assert_eq!(bring().await, "kept");
    assert_eq!(bring().await, DOCUMENT_KEPT);
    // The engine is busy: the other one gets a copy.
    let holder = pool.take(&["d"]).await;
    assert_eq!(bring().await, "kept");
    pool.give_back(holder);
    assert_eq!(pool.free_engines().await, 2);
}

// Asking an engine for a document it lacks is no work. If it counted as the one
// used last, every document would be brought to its neighbor.
#[tokio::test]
async fn an_engine_that_lacks_a_document_still_rests_longest() {
    let pool = Pool::from_source(KEEPING_SCRIPT, 2, Duration::from_secs(60), 0).unwrap();
    let first = pool.take(&["other"]).await;
    let (first, second) = (first.slot, {
        let second = pool.take(&["other"]).await;
        pool.give_back(first);
        let slot = second.slot;
        pool.give_back(second);
        slot
    });
    assert_ne!(first, second);
    let asked = pool.invoke_until(pending(), &["d"], "ask", "d", None, None, None);
    assert_eq!(asked.await.unwrap().unwrap(), NOT_KEPT);
    assert_eq!(pool.take(Documents::brought(&["d"])).await.slot, first);
}
