//! SyncSocketMember: one WebSocket as the room sees it. send and close only
//! enqueue; one pump owns every write, and the receive loop never sends.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use blok_collab::{BoxFuture, CloseReason, Error, Member, Membership, OperationSource};
use blok_ws::MessageType;
use tokio::sync::{Notify, watch};
use tokio::time::{Instant, sleep, sleep_until};

use crate::budget::InboundBudget;
use crate::close::*;
use crate::conntable::Lease;

const RECEIVE_BUFFER_SIZE: usize = 16 * 1024;
// RECEIVE_SLACK plus one receive per MIN_BYTES_PER_RECEIVE bytes is what one
// message may take; an empty-fragment flood closes at the 17th receive.
const RECEIVE_SLACK: usize = 16;
const MIN_BYTES_PER_RECEIVE: usize = 64;
const DEFAULT_CLOSE_GRACE: Duration = Duration::from_secs(5);
/// How long our close may wait behind a message the peer does not take. The
/// default keep-alive gives a silent peer as long. Sooner would cut a slow one
/// in the middle of a message it is still taking.
const DEFAULT_STUCK_CLOSE: Duration = Duration::from_secs(45);

pub type SocketResult<T> = Result<T, blok_ws::Error>;

/// (bytes, message type, end of message), as ReceiveAsync answers.
pub type Receipt = (usize, MessageType, bool);

/// The part of blok_ws::Conn the member drives. Every error means the
/// socket is gone.
pub trait Socket: Send + Sync {
    fn receive<'a>(&'a self, buf: &'a mut [u8]) -> BoxFuture<'a, SocketResult<Receipt>>;
    fn send_binary<'a>(&'a self, payload: &'a [u8]) -> BoxFuture<'a, SocketResult<()>>;
    fn close_output<'a>(&'a self, status: u16, reason: &'a str) -> BoxFuture<'a, SocketResult<()>>;
    fn abort(&self);
    /// Resolves once the peer ended the connection while nobody receives
    /// (Kestrel's RequestAborted). Never, by default.
    fn peer_gone(&self) -> BoxFuture<'_, ()> {
        Box::pin(std::future::pending())
    }
    /// The connection, which tells what came and what is worked through. None
    /// by default: nothing is waited for.
    fn conn(&self) -> Option<blok_ws::Conn> {
        None
    }
    /// Resolves once the socket is disposed, a keep-alive timeout included.
    /// Never, by default.
    fn done(&self) -> BoxFuture<'_, ()> {
        Box::pin(std::future::pending())
    }
}

impl Socket for blok_ws::Conn {
    fn receive<'a>(&'a self, buf: &'a mut [u8]) -> BoxFuture<'a, SocketResult<Receipt>> {
        Box::pin(blok_ws::Conn::receive(self, buf))
    }

    fn send_binary<'a>(&'a self, payload: &'a [u8]) -> BoxFuture<'a, SocketResult<()>> {
        Box::pin(blok_ws::Conn::send_binary(self, payload))
    }

    fn close_output<'a>(&'a self, status: u16, reason: &'a str) -> BoxFuture<'a, SocketResult<()>> {
        Box::pin(blok_ws::Conn::close_output(self, status, reason))
    }

    fn abort(&self) {
        blok_ws::Conn::abort(self);
    }

    fn peer_gone(&self) -> BoxFuture<'_, ()> {
        Box::pin(blok_ws::Conn::peer_gone(self))
    }

    fn done(&self) -> BoxFuture<'_, ()> {
        Box::pin(blok_ws::Conn::done(self))
    }

    fn conn(&self) -> Option<blok_ws::Conn> {
        Some(self.clone())
    }
}

/// Checks the admitted rights again; see Member::recheck_access.
pub type Recheck = Arc<dyn Fn() -> BoxFuture<'static, Result<bool, Error>> + Send + Sync>;

/// SyncSocketMember's constructor arguments.
pub struct MemberOptions {
    /// Shared with the recheck, which changes it for a member that follows
    /// access.
    pub can_write: Arc<AtomicBool>,
    pub accepts_control_frames: bool,
    pub max_queued_bytes: i64,
    /// None means no budget (a rejected handshake).
    pub inbound: Option<InboundBudget>,
    /// Zero means 5 s.
    pub close_grace: Duration,
    /// Zero means 45 s.
    pub stuck_close: Duration,
    pub actor_id: String,
    pub protocol_source: OperationSource,
    pub follows_access: bool,
    /// None always allows.
    pub recheck: Option<Recheck>,
}

impl Default for MemberOptions {
    /// protocol_source is ClientV1, C#'s default argument.
    fn default() -> Self {
        Self {
            can_write: Arc::new(AtomicBool::new(false)),
            accepts_control_frames: false,
            max_queued_bytes: 0,
            inbound: None,
            close_grace: Duration::ZERO,
            stuck_close: Duration::ZERO,
            actor_id: String::new(),
            protocol_source: OperationSource::ClientV1,
            follows_access: false,
            recheck: None,
        }
    }
}

enum Outbound {
    Frame(Vec<u8>),
    Close(CloseFrame),
}

#[derive(Default)]
struct Queue {
    items: VecDeque<Outbound>,
    completed: bool,
}

pub struct SocketMember {
    can_write: Arc<AtomicBool>,
    accepts_control_frames: bool,
    max_queued_bytes: i64,
    close_grace: Duration,
    stuck_close: Duration,
    /// Holds one permit once a close was asked for.
    closing: Notify,
    actor_id: String,
    protocol_source: OperationSource,
    follows_access: bool,
    recheck: Option<Recheck>,
    inbound: Mutex<Option<InboundBudget>>,
    queued_bytes: AtomicI64,
    requested_close: Mutex<Option<CloseFrame>>,
    queue: Mutex<Queue>,
    signal: Notify,
    /// The connection while run reads it.
    reading: Mutex<Option<blok_ws::Conn>>,
    /// True once nothing more is read.
    read: watch::Sender<bool>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poison| poison.into_inner())
}

impl SocketMember {
    pub fn new(options: MemberOptions) -> Self {
        Self {
            can_write: options.can_write,
            accepts_control_frames: options.accepts_control_frames,
            max_queued_bytes: options.max_queued_bytes,
            close_grace: if options.close_grace.is_zero() {
                DEFAULT_CLOSE_GRACE
            } else {
                options.close_grace
            },
            stuck_close: if options.stuck_close.is_zero() {
                DEFAULT_STUCK_CLOSE
            } else {
                options.stuck_close
            },
            closing: Notify::new(),
            actor_id: options.actor_id,
            protocol_source: options.protocol_source,
            follows_access: options.follows_access,
            recheck: options.recheck,
            inbound: Mutex::new(options.inbound),
            queued_bytes: AtomicI64::new(0),
            requested_close: Mutex::new(None),
            queue: Mutex::new(Queue::default()),
            signal: Notify::new(),
            reading: Mutex::new(None),
            read: watch::Sender::new(false),
        }
    }

    /// The close that won, None before one was requested.
    pub fn requested_close(&self) -> Option<CloseFrame> {
        *lock(&self.requested_close)
    }

    /// False once the writer completed.
    fn enqueue(&self, item: Outbound, complete: bool) -> bool {
        {
            let mut queue = lock(&self.queue);
            if queue.completed {
                return false;
            }
            queue.items.push_back(item);
            queue.completed = complete;
        }
        self.signal.notify_one();
        true
    }

    /// Queues a close. Forbidden overtakes an earlier close, so a revoked
    /// member cannot drain its queued frames.
    pub fn request_close(&self, close: CloseFrame) {
        let previous = {
            let mut requested = lock(&self.requested_close);
            if close == CLOSE_FORBIDDEN {
                requested.replace(close)
            } else if requested.is_none() {
                *requested = Some(close);
                None
            } else {
                *requested
            }
        };
        if previous.is_some() {
            return;
        }
        self.enqueue(Outbound::Close(close), true);
        self.closing.notify_one();
    }

    /// The next item, or None once the writer completed and drained, or the
    /// socket ended.
    async fn next(&self, gone: &Canceller) -> Option<Outbound> {
        loop {
            {
                let mut queue = lock(&self.queue);
                if let Some(item) = queue.items.pop_front() {
                    return Some(item);
                }
                if queue.completed {
                    return None;
                }
            }
            tokio::select! {
                () = self.signal.notified() => {}
                () = gone.fired() => return None,
            }
        }
    }

    /// Pumps outbound frames and reads inbound ones until the peer closes,
    /// the socket ends, or a requested close goes unanswered for the grace.
    /// It leaves the room and frees the lease BEFORE answering the peer's
    /// close, so a reconnecting client never races its own slot.
    pub async fn run(
        &self,
        socket: &dyn Socket,
        membership: Option<&dyn Membership>,
        max_message_bytes: usize,
        lease: Option<&Lease>,
    ) {
        *lock(&self.reading) = socket.conn();
        let receiving = Canceller::new();
        let pump = self.pump(socket, &receiving);
        tokio::pin!(pump);
        // The canceller aborts the socket, which is what cancelling a .NET
        // receive does; it must keep running after the pump returns.
        let watchdog = async {
            receiving.fired().await;
            socket.abort();
        };
        tokio::pin!(watchdog);
        let receive = self.receive_loop(socket, membership, max_message_bytes, &receiving);
        tokio::pin!(receive);
        // C# links the receive token to RequestAborted for the whole run. A
        // keep-alive timeout aborts the connection there too, so a frame
        // already waiting on the lane is dropped (SyncDroppedPeerTests.cs).
        let peer_gone = async {
            tokio::select! {
                () = socket.peer_gone() => {}
                () = socket.done() => {}
            }
        };
        tokio::pin!(peer_gone);

        let stuck = async {
            self.closing.notified().await;
            sleep(self.stuck_close).await;
        };
        tokio::pin!(stuck);

        let (mut pump_done, mut aborted, mut gone, mut cut) = (false, false, false, false);
        loop {
            tokio::select! {
                () = &mut receive => break,
                () = &mut stuck, if !pump_done && !cut => {
                    cut = true;
                    receiving.after(Duration::ZERO);
                }
                () = &mut pump, if !pump_done => pump_done = true,
                () = &mut watchdog, if !aborted => aborted = true,
                () = &mut peer_gone, if !gone => {
                    gone = true;
                    receiving.after(Duration::ZERO);
                }
            }
        }

        lock(&self.reading).take();
        self.read.send_replace(true);

        if let Some(membership) = membership {
            membership.leave();
        }
        if let Some(lease) = lease {
            lease.release();
        }
        self.request_close(CLOSE_NORMAL);

        let grace = sleep(self.close_grace);
        tokio::pin!(grace);
        while !pump_done {
            tokio::select! {
                () = &mut pump => pump_done = true,
                () = &mut watchdog, if !aborted => aborted = true,
                () = &mut peer_gone, if !gone => {
                    gone = true;
                    receiving.after(Duration::ZERO);
                }
                () = &mut grace => {
                    socket.abort();
                    (&mut pump).await;
                    pump_done = true;
                }
            }
        }
    }

    async fn pump(&self, socket: &dyn Socket, receiving: &Canceller) {
        while let Some(item) = self.next(receiving).await {
            match item {
                Outbound::Frame(frame) => {
                    if self.requested_close() != Some(CLOSE_FORBIDDEN)
                        && socket.send_binary(&frame).await.is_err()
                    {
                        receiving.after(Duration::ZERO);
                        return;
                    }
                    self.queued_bytes
                        .fetch_sub(frame.len() as i64, Ordering::AcqRel);
                }
                Outbound::Close(queued) => {
                    let close = self.requested_close().unwrap_or(queued);
                    if socket
                        .close_output(close.status, close.reason)
                        .await
                        .is_err()
                    {
                        receiving.after(Duration::ZERO);
                        return;
                    }
                    // The peer now owes us its close; do not wait for it forever.
                    receiving.after(self.close_grace);
                    return;
                }
            }
        }
    }

    async fn receive_loop(
        &self,
        socket: &dyn Socket,
        membership: Option<&dyn Membership>,
        max_message_bytes: usize,
        receiving: &Canceller,
    ) {
        let mut buffer = vec![0u8; RECEIVE_BUFFER_SIZE];
        let mut message = Vec::new();
        // With no membership, or once a close was requested, frames are read
        // only to reach the peer's close.
        let mut discarding = false;
        let mut receives = 0;
        loop {
            let Ok((n, kind, end_of_message)) = socket.receive(&mut buffer).await else {
                return;
            };
            if kind == MessageType::Close {
                return;
            }
            let membership = match membership {
                Some(membership) if !discarding && self.requested_close().is_none() => membership,
                _ => {
                    discarding = true;
                    continue;
                }
            };
            if kind == MessageType::Text {
                self.request_close(CLOSE_TEXT_FRAME);
                discarding = true;
                continue;
            }
            let received = message.len() + n;
            receives += 1;
            if receives > RECEIVE_SLACK + received / MIN_BYTES_PER_RECEIVE {
                self.request_close(CLOSE_INBOUND_RATE_EXCEEDED);
                discarding = true;
                continue;
            }
            if received > max_message_bytes {
                self.request_close(CLOSE_TOO_BIG);
                discarding = true;
                continue;
            }
            message.extend_from_slice(&buffer[..n]);
            if !end_of_message {
                continue;
            }
            let frame = std::mem::take(&mut message);
            receives = 0;
            let allowed = lock(&self.inbound)
                .as_mut()
                .is_none_or(|budget| budget.allows(&frame));
            if !allowed {
                self.request_close(CLOSE_INBOUND_RATE_EXCEEDED);
                discarding = true;
                continue;
            }
            // C#'s receive token: when it fires, a frame still waiting for
            // the room lane is dropped, not applied.
            tokio::select! {
                result = membership.receive(frame) => {
                    if result.is_err() {
                        return;
                    }
                }
                () = receiving.fired() => return,
            }
        }
    }
}

impl Member for SocketMember {
    fn can_write(&self) -> bool {
        self.can_write.load(Ordering::SeqCst)
    }

    fn accepts_control_frames(&self) -> bool {
        self.accepts_control_frames
    }

    fn actor_id(&self) -> String {
        self.actor_id.clone()
    }

    fn protocol_source(&self) -> OperationSource {
        self.protocol_source
    }

    fn follows_access(&self) -> bool {
        self.follows_access
    }

    fn recheck_access(&self) -> BoxFuture<'_, Result<bool, Error>> {
        match &self.recheck {
            Some(recheck) => recheck(),
            None => Box::pin(async { Ok(true) }),
        }
    }

    fn received(&self) -> u64 {
        lock(&self.reading)
            .as_ref()
            .map_or(0, blok_ws::Conn::received)
    }

    fn worked_through(&self, mark: u64) -> BoxFuture<'_, ()> {
        let conn = lock(&self.reading).clone();
        Box::pin(async move {
            let Some(conn) = conn else { return };
            let mut read = self.read.subscribe();
            tokio::select! {
                () = conn.passed(mark) => {}
                () = conn.done() => {}
                _ = read.wait_for(|read| *read) => {}
            }
        })
    }

    /// Admits a frame while the backlog queued BEFORE it is within budget,
    /// so one large frame always fits.
    fn send(&self, frame: Vec<u8>) {
        if self.requested_close().is_some() {
            return;
        }
        let size = frame.len() as i64;
        let backlog = self.queued_bytes.fetch_add(size, Ordering::AcqRel);
        if backlog > self.max_queued_bytes {
            self.request_close(CLOSE_SLOW_CONSUMER);
            return;
        }
        self.enqueue(Outbound::Frame(frame), false);
    }

    fn close(&self, reason: CloseReason) {
        self.request_close(close_for(reason));
    }
}

/// CancellationTokenSource.CancelAfter over the receive: the latest call
/// sets the time.
struct Canceller {
    deadline: watch::Sender<Option<Instant>>,
}

impl Canceller {
    fn new() -> Self {
        Self {
            deadline: watch::Sender::new(None),
        }
    }

    fn after(&self, delay: Duration) {
        self.deadline.send_replace(Some(Instant::now() + delay));
    }

    async fn fired(&self) {
        let mut deadline = self.deadline.subscribe();
        loop {
            let at = *deadline.borrow_and_update();
            match at {
                None => {
                    let _ = deadline.changed().await;
                }
                Some(at) => {
                    tokio::select! {
                        () = sleep_until(at) => return,
                        _ = deadline.changed() => {}
                    }
                }
            }
        }
    }
}
