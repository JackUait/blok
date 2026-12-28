use std::sync::Arc;
use std::time::Duration;

use serde_json::json;
use tokio::runtime::Builder;

use crate::bundle::Bundle;
use crate::live_orphans_tests::{ORIGIN, SECRET, call, host};
use crate::server::Mcp;

/// Freeing a big document takes long, and the caller waits on that thread.
#[test]
fn a_close_answers_before_its_room_is_freed() {
    let away = Builder::new_multi_thread().enable_all().build().unwrap();
    let address = away.block_on(host("close"));
    let here = Builder::new_current_thread()
        .enable_all()
        .max_blocking_threads(1)
        .build()
        .unwrap();
    here.block_on(async {
        let options = json!({
            "transport": { "kind": "stdio" },
            "auth": { "kind": "none" },
            "sync": { "url": format!("ws://{address}/sync"), "origin": ORIGIN },
            "tickets": { "kind": "secret", "secret": SECRET },
        });
        let mcp = Mcp::new(Arc::new(Bundle::new(1).unwrap()), &options, None, None)
            .await
            .unwrap();
        let shared = mcp.live_shared.clone().unwrap();
        let unused = Arc::strong_count(&shared);
        let open = json!({ "documentId": "doc", "mode": "live", "write": true });
        let handle = call(&mcp, "blok_open", open).await.unwrap()["handle"].clone();
        assert_eq!(Arc::strong_count(&shared), unused + 1, "the room is open");

        // Takes the only thread that frees rooms.
        let (free, taken) = std::sync::mpsc::channel::<()>();
        let busy = tokio::task::spawn_blocking(move || taken.recv());
        let closed = call(&mcp, "blok_close", json!({ "handle": handle })).await;
        let held = Arc::strong_count(&shared);
        drop(free);
        let _ = busy.await;
        assert_eq!(closed.unwrap()["closed"], true);
        assert_eq!(
            held,
            unused + 1,
            "the close waited until the room was freed"
        );
        for _ in 0..500 {
            if Arc::strong_count(&shared) == unused {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("the room is never freed");
    });
}
