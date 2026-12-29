use blok_collab_wire::Message;
use blok_yjs::{Doc, Options as DocOptions};

use crate::test_support::*;
use crate::*;

/// The refusal code operation_id got, None when it was acknowledged.
fn verdict(member: &FakeMember, id: &str) -> Option<String> {
    member
        .messages()
        .into_iter()
        .find_map(|m| match m {
            Message::Rejection {
                operation_id, code, ..
            } if operation_id == id => Some(Some(code)),
            Message::Acknowledgement { operation_id, .. } if operation_id == id => Some(None),
            _ => None,
        })
        .expect("an answer")
}

fn journal_room() -> (TextRoom, Manager) {
    let r = TextRoom::new();
    r.endpoint.holds(TEST_DOC, "hello", None);
    let manager = r.manager(Options::default(), true);
    (r, manager)
}

// The client drops its copy on an acknowledgement, so an update the room can
// only park must be refused, and none of it kept.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_operation_without_its_base_is_refused() {
    type Build = fn(&Doc) -> Vec<u8>;
    let builds: [(Build, &str); 2] = [
        (|author| update_appending(author, "b"), "helloab"),
        (|author| update_deleting(author, 5, 1), "hello"),
    ];
    for (build, whole) in builds {
        let (r, manager) = journal_room();
        let writer = FakeMember::v2();
        let membership = join_synced(&manager, TEST_DOC, &writer).await;
        let other = FakeMember::v1(false);
        let _other = join(&manager, TEST_DOC, &other).await;
        let author = synced_client(&manager, TEST_DOC, "hello").await;
        let first = update_appending(&author, "a");
        let second = build(&author);
        let before = probe_step2(&manager, TEST_DOC, vec![0]).await;
        other.clear();

        send_operation(&membership, &writer, OP_ONE, second.clone()).await;

        assert_eq!(verdict(&writer, OP_ONE).as_deref(), Some("invalid-update"));
        assert!(other.messages().is_empty(), "a peer heard of it");
        assert!(writer.closed().is_empty());
        assert!(r.operations.committed(TEST_DOC).is_empty());
        assert_eq!(probe_step2(&manager, TEST_DOC, vec![0]).await, before);

        send_operation(&membership, &writer, OP_TWO, first).await;
        assert!(manager.checkpoint(TEST_DOC).await.expect("checkpoint"));
        let published = r.operations.checkpoint(TEST_DOC).expect("published");
        let replica = new_client();
        replica.apply_update(&published.state).expect("applies");
        assert_eq!(doc_text(&replica), "helloa");

        send_operation(&membership, &writer, OP_THREE, second).await;
        assert_eq!(verdict(&writer, OP_THREE), None);
        assert_eq!(exported_text(&manager, TEST_DOC).await, whole);
    }
}

// A room sends what it holds parked to everyone who joins, and their closing
// sync sends it back, alone or with new words.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn what_the_room_already_holds_parked_does_not_refuse_an_operation() {
    let (r, manager) = journal_room();
    let author = synced_client(&manager, TEST_DOC, "hello").await;
    update_appending(&author, "a");
    receive_v1(&manager, update_appending(&author, "b")).await;
    // Deletes the "a" the room does not have.
    receive_v1(&manager, update_deleting(&author, 5, 1)).await;
    let writer = FakeMember::v2();
    let membership = join_synced(&manager, TEST_DOC, &writer).await;
    let joiner = synced_client(&manager, TEST_DOC, "hello").await;
    assert!(joiner.has_pending(), "the joiner got nothing parked");
    let vector = joiner.encode_state_vector();
    let back = || joiner.encode_state_as_update(&vector).expect("encodes");

    send_operation(&membership, &writer, OP_ONE, back()).await;
    assert_eq!(verdict(&writer, OP_ONE), None);
    assert_eq!(r.operations.committed(TEST_DOC).len(), 2);

    update_appending(&joiner, "!");
    send_operation(&membership, &writer, OP_TWO, back()).await;
    assert_eq!(verdict(&writer, OP_TWO), None);
    assert_eq!(exported_text(&manager, TEST_DOC).await, "hello!");

    // The same again with one more part that waits for something new.
    let stranger = synced_client(&manager, TEST_DOC, "hello!").await;
    update_appending(&stranger, "c");
    joiner
        .apply_update(&update_appending(&stranger, "d"))
        .expect("parks");
    let held = probe_step2(&manager, TEST_DOC, vec![0]).await;
    send_operation(&membership, &writer, OP_THREE, back()).await;
    assert_eq!(
        verdict(&writer, OP_THREE).as_deref(),
        Some("invalid-update")
    );
    assert_eq!(probe_step2(&manager, TEST_DOC, vec![0]).await, held);
    assert_eq!(r.operations.committed(TEST_DOC).len(), 3);
}

// Merging parked parts keeps the wider of two that start together, so one
// that covers several parked ones would replace their words.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn words_that_wait_cannot_be_swapped() {
    let (_, manager) = journal_room();
    let id = 4_000_000_001;
    let twin = || {
        Doc::new(DocOptions {
            client_id: Some(id),
            ..DocOptions::default()
        })
    };
    let (author, forger) = (twin(), twin());
    let state = probe_step2(&manager, TEST_DOC, vec![0]).await;
    for doc in [&author, &forger] {
        doc.apply_update(&state).expect("applies");
    }
    let first = update_appending(&author, "a");
    receive_v1(&manager, update_appending(&author, "b")).await;
    receive_v1(&manager, update_appending(&author, "c")).await;
    update_appending(&forger, "a");
    let writer = FakeMember::v2();
    let membership = join_synced(&manager, TEST_DOC, &writer).await;

    send_operation(
        &membership,
        &writer,
        OP_ONE,
        update_appending(&forger, "XY"),
    )
    .await;

    assert_eq!(verdict(&writer, OP_ONE).as_deref(), Some("invalid-update"));
    receive_v1(&manager, first).await;
    assert_eq!(exported_text(&manager, TEST_DOC).await, "helloabc");
}
