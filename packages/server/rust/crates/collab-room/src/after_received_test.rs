use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use blok_collab::CloseReason;
use blok_collab_wire::Message;
use tokio::sync::oneshot;

use crate::test_support::{
    FakeMember, Gate, Joined, client_update, join, lock, receive, test_manager,
};
use crate::{Error, Manager, Options};

const SHORT: Duration = Duration::from_millis(50);
const LONG: Duration = Duration::from_secs(10);

fn manager() -> Manager {
    test_manager(Options::default(), None).0
}

async fn must_not_run() -> Result<(), Error> {
    panic!("the change ran")
}

/// The wait ends with StillReceiving, and the change does not run.
async fn assert_given_up(manager: &Manager) {
    let answer = manager.after_received("doc", SHORT, must_not_run).await;
    assert!(matches!(answer, Err(Error::StillReceiving)), "{answer:?}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn waits_then_changes_and_rechecks_in_one_turn() {
    let manager = manager();
    let member = FakeMember::reading();
    let _membership = join(&manager, "doc", &member).await;
    let ran = Arc::new(AtomicUsize::new(0));
    let (m, changes, counts) = (manager.clone(), member.clone(), ran.clone());
    let call = tokio::spawn(async move {
        m.after_received("doc", LONG, move || async move {
            counts.fetch_add(1, Ordering::SeqCst);
            changes.revoke(None);
            Ok(())
        })
        .await
    });

    tokio::time::sleep(SHORT).await;
    assert_eq!(
        ran.load(Ordering::SeqCst),
        0,
        "the change ran before what was received"
    );

    member
        .reading
        .as_ref()
        .expect("a reading member")
        .send_replace(true);
    assert_eq!(call.await.expect("the call").expect("the change"), 1);
    assert_eq!(member.closed(), [CloseReason::Forbidden]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn changes_nothing_when_the_time_is_over() {
    let manager = manager();
    let _membership = join(&manager, "doc", &FakeMember::reading()).await;

    assert_given_up(&manager).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn changes_nothing_when_the_document_stays_busy() {
    let manager = manager();
    let _membership = join(&manager, "doc", &FakeMember::v2()).await;
    let (busy, is_busy) = oneshot::channel();
    let (free, is_free) = oneshot::channel::<()>();
    let m = manager.clone();
    let first = tokio::spawn(async move {
        m.after_received("doc", LONG, || async {
            let _ = busy.send(());
            let _ = is_free.await;
            Ok(())
        })
        .await
    });
    is_busy.await.expect("the first change to start");

    assert_given_up(&manager).await;

    drop(free);
    first.await.expect("the call").expect("the first change");
}

// A dropped call gives its wait up.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn changes_nothing_for_a_caller_that_left_while_waiting() {
    let manager = manager();
    let member = FakeMember::reading();
    let _membership = join(&manager, "doc", &member).await;
    let call = manager.after_received("doc", LONG, must_not_run);
    assert!(tokio::time::timeout(SHORT, call).await.is_err());

    member
        .reading
        .as_ref()
        .expect("a reading member")
        .send_replace(true);
    manager.settle().await;

    assert!(member.closed().is_empty());
}

// A change that failed may still have been made, so the rights are asked again.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn rechecks_after_a_failed_change() {
    let manager = manager();
    let member = FakeMember::v2();
    let _membership = join(&manager, "doc", &member).await;
    let changes = member.clone();

    let err = manager
        .after_received("doc", LONG, move || async move {
            changes.revoke(None);
            Err(Error::message("the commit was not answered"))
        })
        .await
        .expect_err("the change's error");

    assert_eq!(err.to_string(), "the commit was not answered");
    assert_eq!(member.closed(), [CloseReason::Forbidden]);
}

// The caller may be gone by then, and the change is made.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn rechecks_for_a_caller_that_left() {
    let manager = manager();
    let member = FakeMember::v2();
    let _membership = join(&manager, "doc", &member).await;
    let (started, has_started) = oneshot::channel();
    let (go, may_go) = oneshot::channel::<()>();
    let (m, changes) = (manager.clone(), member.clone());
    let call = tokio::spawn(async move {
        m.after_received("doc", LONG, || async move {
            let _ = started.send(());
            let _ = may_go.await;
            changes.revoke(None);
            Ok(())
        })
        .await
    });
    has_started.await.expect("the change to start");

    call.abort();
    let _ = call.await;
    drop(go);
    manager.settle().await;

    assert_eq!(member.closed(), [CloseReason::Forbidden]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_change_that_overruns_is_dropped_and_the_rights_are_asked_again() {
    let manager = manager();
    let member = FakeMember::v2();
    let _membership = join(&manager, "doc", &member).await;
    let changes = member.clone();

    let answer = manager
        .after_received("doc", LONG, move || async move {
            changes.revoke(None);
            std::future::pending().await
        })
        .await;

    assert!(matches!(answer, Err(Error::DeadlineExceeded)), "{answer:?}");
    assert_eq!(member.closed(), [CloseReason::Forbidden]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn changes_a_document_that_nobody_has_open() {
    let manager = manager();
    let member = FakeMember::v2();
    let (m, opens) = (manager.clone(), member.clone());

    let closed = manager
        .after_received("doc", LONG, move || async move {
            // Somebody opens it just before the change is made.
            let _membership = join(&m, "doc", &opens).await;
            opens.revoke(None);
            Ok(())
        })
        .await
        .expect("the change");

    assert_eq!(closed, 1);
    assert_eq!(member.closed(), [CloseReason::Forbidden]);
    let empty = manager.after_received("", LONG, must_not_run).await;
    assert!(matches!(empty, Err(Error::EmptyDocId)), "{empty:?}");
}

/// What the member still sends reaches nobody.
async fn assert_writes_nothing(manager: &Manager, membership: &Joined) {
    let later = FakeMember::v1(true);
    let _later = join(manager, "doc", &later).await;
    let update = client_update(9, "stolen");
    receive(membership, Message::SyncUpdate { update }).await;
    manager.settle().await;
    assert!(
        !later
            .messages()
            .iter()
            .any(|message| matches!(message, Message::SyncUpdate { .. })),
        "a member that lost its right wrote"
    );
}

// One check that does not end in time must not keep the members after it in
// the document unchecked.
async fn closes_everybody_it_could_not_check(opened_meanwhile: bool) {
    let manager = manager();
    let (slow, lost) = (FakeMember::v1(true), FakeMember::v1(true));
    let (m, s, l) = (manager.clone(), slow.clone(), lost.clone());
    let enter = async move {
        let _slow = join(&m, "doc", &s).await;
        join(&m, "doc", &l).await
    };
    let (mut before, mut meanwhile) = (None, None);
    if opened_meanwhile {
        meanwhile = Some(enter);
    } else {
        before = Some(enter.await);
    }
    let (hangs, revoked) = (slow.clone(), lost.clone());
    let (entered, has_entered) = oneshot::channel();

    let answer = manager
        .after_received("doc", LONG, move || async move {
            if let Some(enter) = meanwhile {
                let _ = entered.send(enter.await);
            }
            *lock(&hangs.check_gate) = Some(Gate::new());
            revoked.revoke(None);
            Ok(())
        })
        .await;

    assert!(matches!(answer, Err(Error::DeadlineExceeded)), "{answer:?}");
    assert_eq!(slow.closed(), [CloseReason::AccessUnknown]);
    assert_eq!(lost.closed(), [CloseReason::AccessUnknown]);
    if opened_meanwhile {
        before = has_entered.await.ok();
    }
    assert_writes_nothing(&manager, &before.expect("a membership")).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn closes_everybody_it_could_not_check_in_time() {
    closes_everybody_it_could_not_check(false).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn closes_everybody_it_could_not_check_in_a_document_opened_meanwhile() {
    closes_everybody_it_could_not_check(true).await;
}

async fn goes_on_after(fail: impl FnOnce(&FakeMember) + Send + 'static) {
    let manager = manager();
    let (failing, lost) = (FakeMember::v1(true), FakeMember::v1(true));
    let allowed = FakeMember::v1(true);
    let _failing = join(&manager, "doc", &failing).await;
    let membership = join(&manager, "doc", &lost).await;
    let _allowed = join(&manager, "doc", &allowed).await;
    let (fails, revoked) = (failing.clone(), lost.clone());

    let closed = manager
        .after_received("doc", LONG, move || async move {
            fail(&fails);
            revoked.revoke(None);
            Ok(())
        })
        .await
        .expect("the change");

    assert_eq!(closed, 2);
    assert_eq!(failing.closed(), [CloseReason::AccessUnknown]);
    assert_eq!(lost.closed(), [CloseReason::Forbidden]);
    assert!(allowed.closed().is_empty(), "the allowed member was closed");
    assert_writes_nothing(&manager, &membership).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn goes_on_after_a_check_that_fails() {
    goes_on_after(|member| member.revoke(Some("the policy failed"))).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn goes_on_after_a_check_that_panics() {
    goes_on_after(|member| member.check_panics.store(true, Ordering::SeqCst)).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn closes_nobody_whose_check_is_fine() {
    let manager = manager();
    let (first, second) = (FakeMember::v1(true), FakeMember::v1(true));
    let _first = join(&manager, "doc", &first).await;
    let _second = join(&manager, "doc", &second).await;

    let closed = manager
        .after_received("doc", LONG, || async { Ok(()) })
        .await
        .expect("the change");

    assert_eq!(closed, 0);
    assert!(first.closed().is_empty() && second.closed().is_empty());
}

// The time limit is for the checks. A document that is busy for longer must
// not keep its members unchecked.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn waits_for_a_busy_document_opened_meanwhile() {
    let manager = manager();
    let (lost, joining) = (FakeMember::v1(true), FakeMember::v1(true));
    let gate = Gate::new();
    *lock(&joining.check_gate) = Some(gate.clone());
    let (m, revoked) = (manager.clone(), lost.clone());
    let (entered, has_entered) = oneshot::channel();

    let closed = manager
        .after_received("doc", LONG, move || async move {
            let _ = entered.send(join(&m, "doc", &revoked).await);
            revoked.revoke(None);
            // Its access check holds the document.
            tokio::spawn(async move { m.join("doc", joining).await.map(|_| ()) });
            tokio::time::sleep(SHORT).await;
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(5500)).await;
                gate.open();
            });
            Ok(())
        })
        .await
        .expect("the change");

    assert_eq!(closed, 1);
    assert_eq!(lost.closed(), [CloseReason::Forbidden]);
    let membership = has_entered.await.expect("a membership");
    assert_writes_nothing(&manager, &membership).await;
}
