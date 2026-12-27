use std::future::pending;
use std::time::Duration;

use crate::Pool;
use crate::documents::DOCUMENTS_KNOWN;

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
