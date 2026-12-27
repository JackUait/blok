use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt, copy_bidirectional};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;

use crate::bundle::{Bundle, BusyReads};
use crate::live_orphans_tests::{ORIGIN, SECRET, call, host};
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
    let (asked, _) = busy.counts();
    settles(&busy, asked, 1).await;
    assert!(asked > 3 && busy.most() <= 3, "{asked} {}", busy.most());
    // An engine is free: the places are too, and an open still reads ahead.
    busy.free();
    settles(&busy, asked, 0).await;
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
