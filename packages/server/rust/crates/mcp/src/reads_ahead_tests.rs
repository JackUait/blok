use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use blok_blokserver::{Authorization, Extensions, User};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt, copy_bidirectional};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;

use crate::bundle::{Bundle, BusyReads};
use crate::live_orphans_tests::{ORIGIN, SECRET, call, host, host_asking};
use crate::server::tests::stored_write_with;
use crate::server::{Approval, Caller, Mcp, Outcome};

async fn run(mcp: &Mcp, who: &str, name: &str, args: Value) -> Value {
    let caller = Caller {
        principal: who.to_owned(),
        client_name: None,
        scopes: None,
    };
    match mcp
        .call(name, &args, &caller, &Approval::default(), &|| false)
        .await
        .unwrap()
    {
        Outcome::Answer(answer) => serde_json::from_str(&answer.structured).unwrap(),
        other => panic!("{name}: {other:?}"),
    }
}

/// Waits until `asked` reads were started and `now` of them wait.
async fn settles(busy: &BusyReads, asked: usize, now: usize) {
    for _ in 0..500 {
        if busy.counts() == (asked, now) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(busy.counts(), (asked, now), "reads started and waiting");
}

/// A read starts and gives its place back a moment after the open and the
/// close that cause it.
async fn taken(mcp: &Mcp, want: usize) {
    for _ in 0..500 {
        if mcp.reads_ahead.taken() == want {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(mcp.reads_ahead.taken(), want, "places taken");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_person_has_at_most_two_reads_ahead_and_closing_ends_them() {
    let bundle = Arc::new(Bundle::new(1).unwrap());
    let (mcp, dir, first) = stored_write_with(bundle.clone(), json!({})).await;
    // It waits for the read that open started.
    run(&mcp, "alice", "blok_read", json!({ "handle": first })).await;
    let busy = bundle.busy_reads();
    let open = json!({ "documentId": "doc" });
    let mut handles = Vec::new();
    for _ in 0..5 {
        handles.push(run(&mcp, "carol", "blok_open", open.clone()).await["handle"].clone());
    }
    settles(&busy, 2, 2).await;
    run(&mcp, "bob", "blok_open", open.clone()).await;
    settles(&busy, 3, 3).await;
    for handle in handles {
        run(&mcp, "carol", "blok_close", json!({ "handle": handle })).await;
    }
    settles(&busy, 3, 1).await;
    for _ in 0..100 {
        let opened = run(&mcp, "carol", "blok_open", open.clone()).await;
        run(
            &mcp,
            "carol",
            "blok_close",
            json!({ "handle": opened["handle"] }),
        )
        .await;
    }
    taken(&mcp, 1).await;
    let (asked, _) = busy.counts();
    settles(&busy, asked, 1).await;
    assert!(asked > 3 && busy.most() <= 3, "{asked} {}", busy.most());
    // An engine is free: the places are too, and an open still reads ahead.
    busy.free();
    settles(&busy, asked, 0).await;
    taken(&mcp, 0).await;
    run(&mcp, "carol", "blok_open", open).await;
    settles(&busy, asked + 1, 0).await;
    let _ = std::fs::remove_dir_all(dir);
}

/// Passes bytes on to `to`, and ends each connection with the close "forbidden"
/// once `refuse` is set.
async fn relay(to: SocketAddr, refuse: watch::Receiver<bool>) -> SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move {
        while let Ok((mut near, _)) = listener.accept().await {
            let mut refuse = refuse.clone();
            tokio::spawn(async move {
                let mut far = TcpStream::connect(to).await.unwrap();
                tokio::select! {
                    _ = copy_bidirectional(&mut near, &mut far) => return,
                    _ = refuse.wait_for(|refuse| *refuse) => {}
                }
                let code = 4403_u16.to_be_bytes();
                near.write_all(&[0x88, 2, code[0], code[1]]).await.unwrap();
                // Open until the room answers the close.
                let _ = near.read(&mut [0; 64]).await;
            });
        }
    });
    address
}

async fn a_live_open_that_waits(name: &str) -> (Mcp, Arc<BusyReads>, Value, watch::Sender<bool>) {
    let (refuse, refused) = watch::channel(false);
    let address = relay(host(name).await, refused).await;
    let bundle = Arc::new(Bundle::new(1).unwrap());
    let options = json!({
        "transport": { "kind": "stdio" },
        "auth": { "kind": "none" },
        "sync": { "url": format!("ws://{address}/sync"), "origin": ORIGIN },
        "tickets": { "kind": "secret", "secret": SECRET },
    });
    let mcp = Mcp::new(bundle.clone(), &options, None, None)
        .await
        .unwrap();
    let busy = bundle.busy_reads();
    let open = json!({ "documentId": "doc", "mode": "live" });
    let opened = call(&mcp, "blok_open", open).await.unwrap();
    settles(&busy, 1, 1).await;
    (mcp, busy, opened["handle"].clone(), refuse)
}

#[tokio::test(flavor = "multi_thread")]
async fn closing_a_room_ends_its_read_ahead() {
    let (mcp, busy, handle, _refuse) = a_live_open_that_waits("ahead").await;
    call(&mcp, "blok_close", json!({ "handle": handle }))
        .await
        .unwrap();
    settles(&busy, 1, 0).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_room_that_ends_ends_its_read_ahead() {
    let (_mcp, busy, _handle, refuse) = a_live_open_that_waits("ahead-ends").await;
    refuse.send_replace(true);
    settles(&busy, 1, 0).await;
}

type Allowed<'a> = Pin<
    Box<dyn Future<Output = Result<bool, Box<dyn std::error::Error + Send + Sync>>> + Send + 'a>,
>;

/// A host's right to write, which can change at any time.
struct WriteRight(AtomicBool);

impl Authorization for WriteRight {
    fn can_read_document<'a>(&'a self, _: &'a User, _: &'a str, _: &'a Extensions) -> Allowed<'a> {
        Box::pin(async { Ok(true) })
    }
    fn can_write_document<'a>(&'a self, _: &'a User, _: &'a str, _: &'a Extensions) -> Allowed<'a> {
        Box::pin(async { Ok(self.0.load(Ordering::SeqCst)) })
    }
}

async fn open_to_write(mcp: &Mcp) -> Value {
    let open = json!({ "documentId": "doc", "mode": "live", "write": true });
    call(mcp, "blok_open", open).await.unwrap()["handle"].clone()
}

/// The error code of a write, or "" when it is saved.
async fn write(mcp: &Mcp, handle: &Value, id: &str) -> String {
    let command = json!({
        "name": "block.insert",
        "args": { "type": "paragraph", "id": id, "data": { "text": id } },
    });
    let batch = json!({ "handle": handle, "commands": [command] });
    let answer = call(mcp, "blok_execute", batch).await.unwrap();
    let code = answer["error"]["code"].as_str().unwrap_or_default();
    assert_eq!(answer["ok"] == true, code.is_empty(), "{answer}");
    code.to_owned()
}

async fn ids(mcp: &Mcp, handle: &Value) -> Vec<Value> {
    let read = call(mcp, "blok_read", json!({ "handle": handle }))
        .await
        .unwrap();
    let blocks = read["blocks"].as_array().unwrap();
    blocks.iter().map(|block| block["id"].clone()).collect()
}

async fn the_right_to_write_changes() {
    let may_write = Arc::new(WriteRight(AtomicBool::new(true)));
    let (address, host) = host_asking("right", Some(may_write.clone())).await;
    let right = async |held: bool, ended: usize| {
        may_write.0.store(held, Ordering::SeqCst);
        assert_eq!(host.recheck_access("doc").await.unwrap(), ended);
    };
    let bundle = Arc::new(Bundle::new(1).unwrap());
    let options = json!({
        "transport": { "kind": "stdio" },
        "auth": { "kind": "none" },
        "sync": { "url": format!("ws://{address}/sync"), "origin": ORIGIN },
        "tickets": { "kind": "secret", "secret": SECRET },
    });
    let mcp = Mcp::new(bundle.clone(), &options, None, None)
        .await
        .unwrap();
    let busy = bundle.busy_reads();

    let early = open_to_write(&mcp).await;
    settles(&busy, 1, 1).await;
    right(false, 1).await;
    settles(&busy, 1, 0).await;
    assert_eq!(write(&mcp, &early, "lost").await, "FORBIDDEN");
    busy.free();

    right(true, 0).await;
    let warm = open_to_write(&mcp).await;
    assert_eq!(write(&mcp, &warm, "first").await, "");
    assert_eq!(ids(&mcp, &warm).await, ["first"]);

    // The engine holds the document now.
    right(false, 1).await;
    assert_eq!(write(&mcp, &warm, "lost").await, "FORBIDDEN");
    let reader = open_to_write(&mcp).await;
    assert_eq!(write(&mcp, &reader, "lost").await, "READ_ONLY");

    right(true, 0).await;
    let again = open_to_write(&mcp).await;
    assert_eq!(write(&mcp, &again, "second").await, "");
    assert_eq!(ids(&mcp, &again).await, ["first", "second"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_right_to_write_changes_during_a_read_ahead_and_on_a_warm_engine() {
    tokio::time::timeout(Duration::from_secs(30), the_right_to_write_changes())
        .await
        .expect("no call hangs");
}
