//! Reads the socket in the background, as Kestrel's transport does, so the
//! peer's FIN or RST is seen while nothing is being received.

use std::collections::VecDeque;
use std::io;
use std::pin::Pin;
use std::sync::{Arc, Mutex, MutexGuard};
use std::task::{Context, Poll, Waker};

use tokio::io::{AsyncRead, AsyncReadExt, ReadBuf};
use tokio::sync::{Notify, watch};
use tokio::time::Instant;

/// Kestrel's SocketTransportOptions.MaxReadBufferSize default: the most
/// unconsumed bytes its transport buffers, upgraded or not (measured).
pub(crate) const LIMIT: usize = 1 << 20;
const CHUNK: usize = 16 * 1024;
const SMALL: usize = 512;

#[derive(Default)]
struct State {
    buf: VecDeque<u8>,
    /// How the socket ended: Ok for a FIN, else the error's kind.
    ended: Option<Result<(), io::ErrorKind>>,
    reader: Option<Waker>,
    /// Bytes the socket gave, and bytes the framing took.
    came: u64,
    served: u64,
    /// When the socket last gave bytes.
    last_came: Option<Instant>,
}

#[derive(Default)]
pub(crate) struct Shared {
    state: Mutex<State>,
    space: Notify,
    /// Bytes the receiver was done with when it came for more.
    passed: watch::Sender<u64>,
    /// Chunks alive now; an idle socket must hold none.
    #[cfg(test)]
    pub(crate) chunks: std::sync::atomic::AtomicUsize,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
    }

    pub(crate) fn buffered(&self) -> usize {
        self.lock().buf.len()
    }

    /// When bytes last came, and whether the read-ahead is full, so that
    /// nothing more is read.
    pub(crate) fn life(&self) -> (Option<Instant>, bool) {
        let state = self.lock();
        (state.last_came, state.buf.len() >= LIMIT)
    }

    pub(crate) fn came(&self) -> u64 {
        self.lock().came
    }

    /// Resolves once the first up_to bytes are passed.
    pub(crate) async fn passed(&self, up_to: u64) {
        let mut passed = self.passed.subscribe();
        let _ = passed.wait_for(|passed| *passed >= up_to).await;
    }

    #[cfg(test)]
    pub(crate) fn capacity(&self) -> usize {
        self.lock().buf.capacity()
    }

    fn push(&self, bytes: &[u8]) {
        let mut state = self.lock();
        state.came += bytes.len() as u64;
        state.last_came = Some(Instant::now());
        // Grow by hand: extend's doubling would pass LIMIT.
        let (len, capacity) = (state.buf.len(), state.buf.capacity());
        if len + bytes.len() > capacity {
            let target = (len + bytes.len()).max(LIMIT.min(capacity * 2));
            state.buf.reserve_exact(target - len);
        }
        state.buf.extend(bytes);
        if let Some(waker) = state.reader.take() {
            waker.wake();
        }
    }

    /// Reads what the source has ready without waiting. Some is how the
    /// socket ended.
    async fn drain_ready(
        &self,
        source: &mut (impl AsyncRead + Unpin),
    ) -> Option<Result<(), io::ErrorKind>> {
        let mut chunk = vec![0u8; CHUNK];
        #[cfg(test)]
        let _alive = ChunkAlive::new(self);
        loop {
            let room = LIMIT - self.buffered();
            if room == 0 {
                return None;
            }
            let mut buf = ReadBuf::new(&mut chunk[..room.min(CHUNK)]);
            let ready = std::future::poll_fn(|cx| {
                Poll::Ready(match Pin::new(&mut *source).poll_read(cx, &mut buf) {
                    Poll::Ready(result) => Some(result),
                    Poll::Pending => None,
                })
            })
            .await;
            match ready {
                None => return None,
                Some(Err(error)) => return Some(Err(error.kind())),
                Some(Ok(())) if buf.filled().is_empty() => return Some(Ok(())),
                Some(Ok(())) => self.push(buf.filled()),
            }
        }
    }

    fn end(&self, how: Result<(), io::ErrorKind>) {
        let mut state = self.lock();
        state.ended = Some(how);
        if let Some(waker) = state.reader.take() {
            waker.wake();
        }
    }
}

pub(crate) struct ReadAhead(Arc<Shared>);

impl ReadAhead {
    /// Spawns the reader. gone turns true when the peer ended the socket;
    /// a dispose (done) stops the reader without setting it.
    pub(crate) fn spawn(
        mut source: impl AsyncRead + Send + Unpin + 'static,
        mut done: watch::Receiver<bool>,
        gone: watch::Sender<bool>,
    ) -> (Self, Arc<Shared>) {
        let shared = Arc::new(Shared::default());
        let task = Arc::clone(&shared);
        tokio::spawn(async move {
            let how = loop {
                let room = loop {
                    let space = task.space.notified();
                    let room = LIMIT - task.buffered();
                    if room > 0 {
                        break room;
                    }
                    tokio::select! {
                        () = space => {}
                        _ = done.wait_for(|done| *done) => {
                            task.end(Err(io::ErrorKind::NotConnected));
                            return;
                        }
                    }
                };
                // An idle socket waits in this small buffer, not a chunk.
                let mut small = [0u8; SMALL];
                let read = tokio::select! {
                    read = source.read(&mut small[..room.min(SMALL)]) => read,
                    _ = done.wait_for(|done| *done) => {
                        task.end(Err(io::ErrorKind::NotConnected));
                        return;
                    }
                };
                match read {
                    Ok(0) => break Ok(()),
                    Ok(n) => {
                        task.push(&small[..n]);
                        if n < SMALL {
                            continue;
                        }
                    }
                    Err(error) => break Err(error.kind()),
                }
                // A full small read: take what else is ready now into a
                // chunk that lives only while bytes keep coming.
                if let Some(how) = task.drain_ready(&mut source).await {
                    break how;
                }
            };
            if !*done.borrow() {
                gone.send_replace(true);
            }
            task.end(how);
        });
        (Self(Arc::clone(&shared)), shared)
    }
}

impl AsyncRead for ReadAhead {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        let mut state = self.0.lock();
        // The framing reads on only when it used up what it had, and the
        // receiver receives on only when it is done with the message before.
        let served = state.served;
        self.0
            .passed
            .send_if_modified(|passed| std::mem::replace(passed, served) != served);
        if !state.buf.is_empty() {
            let n = buf.remaining().min(state.buf.len());
            state.served += n as u64;
            let (front, back) = state.buf.as_slices();
            let first = n.min(front.len());
            buf.put_slice(&front[..first]);
            buf.put_slice(&back[..n - first]);
            state.buf.drain(..n);
            if state.buf.is_empty() && state.buf.capacity() > CHUNK {
                state.buf = VecDeque::new();
            }
            drop(state);
            self.0.space.notify_one();
            return Poll::Ready(Ok(()));
        }
        match state.ended {
            Some(Ok(())) => Poll::Ready(Ok(())),
            Some(Err(kind)) => Poll::Ready(Err(kind.into())),
            None => {
                state.reader = Some(cx.waker().clone());
                Poll::Pending
            }
        }
    }
}

#[cfg(test)]
struct ChunkAlive<'a>(&'a Shared);

#[cfg(test)]
impl<'a> ChunkAlive<'a> {
    fn new(shared: &'a Shared) -> Self {
        shared
            .chunks
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        ChunkAlive(shared)
    }
}

#[cfg(test)]
impl Drop for ChunkAlive<'_> {
    fn drop(&mut self) {
        self.0
            .chunks
            .fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
    }
}
