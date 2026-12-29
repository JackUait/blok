//! The engine bundle's MCP operations. Every pure MCP rule lives in the
//! bundle (docs/plans/2026-11-06-csharp-mcp-research/08-bundle-contract.md);
//! this crate only does IO.

use std::borrow::Cow;
use std::sync::Arc;
use std::time::Duration;

use blok_jsruntime::{Documents, Options, Pool};
use serde_json::Value;
use serde_json::value::RawValue;

/// A bundle call that threw: a host bug or an engine failure. Node answers
/// these as JSON-RPC -32603.
#[derive(Debug, Clone)]
pub struct BundleError(pub String);

impl std::fmt::Display for BundleError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for BundleError {}

pub struct Bundle {
    pool: Arc<Pool>,
    budget: i64,
    /// Tests only: a call to this op whose input holds this text fails.
    #[cfg(test)]
    pub(crate) fail: std::sync::Mutex<Option<(&'static str, &'static str)>>,
    /// Tests only: this many matching calls pass before `fail` fails one.
    #[cfg(test)]
    pub(crate) fail_after: std::sync::atomic::AtomicUsize,
    /// Tests only: a live room fails a batch right after writing it.
    #[cfg(test)]
    pub(crate) fail_after_room_write: std::sync::atomic::AtomicBool,
    /// Tests only: a live room cannot give its document.
    #[cfg(test)]
    pub(crate) fail_room_read: std::sync::atomic::AtomicBool,
    /// Tests only: this op's answer loses this top-level member.
    #[cfg(test)]
    pub(crate) drop_member: std::sync::Mutex<Option<(&'static str, &'static str)>>,
    /// Tests only: calls on a held document, and whether each sent it whole.
    #[cfg(test)]
    pub(crate) held_calls: std::sync::Mutex<Vec<(String, bool)>>,
    /// Tests only: a whole document takes this long to write out.
    #[cfg(test)]
    pub(crate) slow_whole: std::sync::Mutex<Option<std::time::Duration>>,
    /// Tests only: calls that sent what changed since a kept document.
    #[cfg(test)]
    pub(crate) change_calls: std::sync::atomic::AtomicUsize,
    /// Tests only: see `BusyReads`.
    #[cfg(test)]
    busy: std::sync::Mutex<Option<Arc<BusyReads>>>,
}

/// Tests only: no engine is free for a call that may end unneeded.
#[cfg(test)]
#[derive(Default)]
pub(crate) struct BusyReads {
    /// Reads asked for, those waiting now, and the most that waited at once.
    state: std::sync::Mutex<(usize, usize, usize)>,
    free: tokio::sync::watch::Sender<bool>,
}

#[cfg(test)]
impl BusyReads {
    pub(crate) fn counts(&self) -> (usize, usize) {
        let state = self.state.lock().unwrap();
        (state.0, state.1)
    }

    pub(crate) fn most(&self) -> usize {
        self.state.lock().unwrap().2
    }

    pub(crate) fn free(&self) {
        self.free.send_replace(true);
    }

    fn join(&self) {
        let mut state = self.state.lock().unwrap();
        state.0 += 1;
        state.1 += 1;
        state.2 = state.2.max(state.1);
    }

    async fn wait(&self) {
        let _ = self.free.subscribe().wait_for(|free| *free).await;
    }

    fn left(&self) {
        self.state.lock().unwrap().1 -= 1;
    }
}

/// A client's number past f64 crosses rmcp as a stand-in (lenient.rs); the
/// engine reads it back as Infinity. mcpCheckCall keeps it: the step it gives
/// back would carry Infinity as null.
fn engine_numbers<'a>(op: &str, input: &'a str) -> Cow<'a, str> {
    if op != "mcpCheckCall" && input.contains(crate::lenient::INFINITY_STAND_IN) {
        return crate::lenient::restore_infinities(input).into();
    }
    input.into()
}

// A big batch can take seconds; the pool's own 10 s default would cut it.
const CALL_TIMEOUT: Duration = Duration::from_secs(60);
// Each call is charged what it holds, not every byte it allocates. A batch
// of 300 inserts of 2000 characters allocates about 620 MiB but holds under
// 32 MiB; one that fills the 4 MiB HTTP body (1300 inserts) holds under
// 64 MiB. Node runs both, its heap peaking at 46 and 66 MiB. The limit is
// per engine, and loading the bundle needs about 30 MiB of it.
const MEMORY_BUDGET: i64 = 256 << 20;

impl Bundle {
    /// Loads the engines. Every process start pays for each one, and the
    /// conformance suite starts one process per case, so keep the pool small.
    pub fn new(pool_size: usize) -> Result<Bundle, BundleError> {
        Bundle::with_budget(pool_size, MEMORY_BUDGET)
    }

    /// `budget`: the bytes one call may hold at once.
    pub fn with_budget(pool_size: usize, budget: i64) -> Result<Bundle, BundleError> {
        let pool = Pool::new(Options {
            pool_size: Some(pool_size),
            timeout: Some(CALL_TIMEOUT),
            memory_budget: Some(budget),
        })
        .map_err(|e| BundleError(e.to_string()))?
        .charging_held();
        Ok(Bundle::on_pool_with_budget(Arc::new(pool), budget))
    }

    /// Runs MCP operations on a host-supplied shared engine pool (for example
    /// `blok_blokserver::Server::pool().await?`) instead of loading a second
    /// set of QuickJS engines. Each call uses MCP's 60 s timeout and held-byte
    /// memory budget without changing the pool's defaults for other callers.
    pub fn on_pool(pool: Arc<Pool>) -> Bundle {
        Bundle::on_pool_with_budget(pool, MEMORY_BUDGET)
    }

    /// Like [`Bundle::on_pool`], with an explicit held-memory budget per call.
    pub fn on_pool_with_budget(pool: Arc<Pool>, budget: i64) -> Bundle {
        Bundle {
            pool,
            budget,
            #[cfg(test)]
            fail: std::sync::Mutex::default(),
            #[cfg(test)]
            fail_after: std::sync::atomic::AtomicUsize::new(0),
            #[cfg(test)]
            fail_after_room_write: std::sync::atomic::AtomicBool::new(false),
            #[cfg(test)]
            fail_room_read: std::sync::atomic::AtomicBool::new(false),
            #[cfg(test)]
            drop_member: std::sync::Mutex::default(),
            #[cfg(test)]
            held_calls: std::sync::Mutex::default(),
            #[cfg(test)]
            slow_whole: std::sync::Mutex::default(),
            #[cfg(test)]
            change_calls: std::sync::atomic::AtomicUsize::new(0),
            #[cfg(test)]
            busy: std::sync::Mutex::default(),
        }
    }

    /// The engines, for the collab converter's HTML reads.
    pub fn pool(&self) -> &Pool {
        &self.pool
    }

    /// Shared handle to the underlying engine pool.
    pub fn shared_pool(&self) -> Arc<Pool> {
        Arc::clone(&self.pool)
    }

    #[cfg(test)]
    pub(crate) fn busy_reads(&self) -> Arc<BusyReads> {
        let busy = Arc::<BusyReads>::default();
        *self.busy.lock().unwrap() = Some(busy.clone());
        busy
    }

    pub async fn call_text(&self, op: &str, input: &str) -> Result<String, BundleError> {
        self.call_on(&[] as &[&str], op, input).await
    }

    /// Like `call_text`, on the engine that holds one of these documents, if
    /// it is free.
    async fn call_on<'a>(
        &self,
        documents: impl Into<Documents<'a>>,
        op: &str,
        input: &str,
    ) -> Result<String, BundleError> {
        self.call_until(std::future::pending(), documents, op, input)
            .await
            .expect("a call that is always needed runs")
    }

    /// Like `call_on`, but waits for an engine only until `gone` ends, and
    /// is None then.
    pub(crate) async fn call_until<'a>(
        &self,
        gone: impl Future<Output = ()>,
        documents: impl Into<Documents<'a>>,
        op: &str,
        input: &str,
    ) -> Option<Result<String, BundleError>> {
        let input = engine_numbers(op, input);
        let input = input.as_ref();
        #[cfg(test)]
        if input.contains("\"documentKey\":") {
            self.held_calls.lock().unwrap().push((op.to_owned(), false));
            if input.contains("\"documentChange\":{") {
                self.change_calls
                    .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            }
        }
        #[cfg(test)]
        if self.fails(op, input) {
            return Some(Err(BundleError(format!("{op}: failed for a test"))));
        }
        let timeout = Some(CALL_TIMEOUT);
        let answer = self
            .pool
            .invoke_until(
                gone,
                documents,
                op,
                input,
                timeout,
                Some(self.budget),
                Some(true),
            )
            .await?;
        Some(answer.map_err(|e| BundleError(format!("{op}: {e}"))))
    }

    /// Like `call_until`, for a call that brings the first of the documents
    /// whole. `write` gives the input, of about `size` bytes, once an engine
    /// needs it.
    pub(crate) async fn bring_until(
        &self,
        gone: impl Future<Output = ()>,
        documents: &[&str],
        op: &str,
        size: usize,
        write: impl Fn() -> String,
    ) -> Option<Result<String, BundleError>> {
        #[cfg(test)]
        if self.fail.lock().unwrap().is_some() && self.fails(op, &write()) {
            return Some(Err(BundleError(format!("{op}: failed for a test"))));
        }
        #[cfg(test)]
        let mut gone = std::pin::pin!(gone);
        #[cfg(test)]
        if op == "agentKeepDocument" {
            let busy = self.busy.lock().unwrap().clone();
            if let Some(busy) = busy {
                busy.join();
                let needed = tokio::select! {
                    () = &mut gone => false,
                    () = busy.wait() => true,
                };
                busy.left();
                if !needed {
                    return None;
                }
            }
        }
        let timeout = Some(CALL_TIMEOUT);
        let answer = self
            .pool
            .bring_until(
                gone,
                documents,
                op,
                size,
                || self.written(op, &write()),
                timeout,
                Some(self.budget),
                Some(true),
            )
            .await?;
        Some(answer.map_err(|e| BundleError(format!("{op}: {e}"))))
    }

    /// A whole document as its engine gets it.
    fn written(&self, op: &str, input: &str) -> String {
        #[cfg(test)]
        {
            self.held_calls.lock().unwrap().push((op.to_owned(), true));
            if let Some(slow) = *self.slow_whole.lock().unwrap() {
                std::thread::sleep(slow);
            }
        }
        engine_numbers(op, input).into_owned()
    }

    /// Tests only: whether `fail` fails this call.
    #[cfg(test)]
    fn fails(&self, op: &str, input: &str) -> bool {
        matches!(*self.fail.lock().unwrap(), Some((failing, marker)) if op == failing && input.contains(marker))
            && self
                .fail_after
                .try_update(
                    std::sync::atomic::Ordering::SeqCst,
                    std::sync::atomic::Ordering::SeqCst,
                    |left| left.checked_sub(1),
                )
                .is_err()
    }

    pub async fn call(&self, op: &str, input: &str) -> Result<Value, BundleError> {
        let text = self.call_text(op, input).await?;
        serde_json::from_str(&text).map_err(|e| BundleError(format!("{op}: {e}")))
    }

    /// The answer's top-level members, kept as their exact JSON text.
    pub async fn call_raw(&self, op: &str, input: &str) -> Result<RawObject, BundleError> {
        self.call_raw_on(&[] as &[&str], op, input).await
    }

    /// Like `call_raw`, on the engine that holds one of these documents, if
    /// it is free.
    pub(crate) async fn call_raw_on<'a>(
        &self,
        documents: impl Into<Documents<'a>>,
        op: &str,
        input: &str,
    ) -> Result<RawObject, BundleError> {
        self.raw_of(op, &self.call_on(documents, op, input).await?)
    }

    /// Like `call_raw_on`, for a call that brings the first of the documents
    /// whole.
    pub(crate) async fn bring_raw(
        &self,
        documents: &[&str],
        op: &str,
        size: usize,
        write: impl Fn() -> String,
    ) -> Result<RawObject, BundleError> {
        let needed = std::future::pending();
        let answer = self.bring_until(needed, documents, op, size, write).await;
        self.raw_of(op, &answer.expect("a call that is always needed runs")?)
    }

    fn raw_of(&self, op: &str, text: &str) -> Result<RawObject, BundleError> {
        #[allow(unused_mut)]
        let mut raw = RawObject::parse(text).map_err(|e| BundleError(format!("{op}: {e}")))?;
        #[cfg(test)]
        if let Some((dropping, member)) = *self.drop_member.lock().unwrap()
            && op == dropping
        {
            raw.0.retain(|(key, _)| key != member);
        }
        Ok(raw)
    }
}

/// A JSON object whose member values stay as text, in order.
#[derive(Debug, Default)]
pub struct RawObject(Vec<(String, Box<RawValue>)>);

impl RawObject {
    pub fn parse(text: &str) -> Result<RawObject, serde_json::Error> {
        let members: members::Members = serde_json::from_str(text)?;
        Ok(RawObject(members.0))
    }

    pub fn get(&self, key: &str) -> Option<&RawValue> {
        // The last copy wins, as in JSON.parse.
        self.0
            .iter()
            .rev()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.as_ref())
    }

    pub fn take(&mut self, key: &str) -> Option<Box<RawValue>> {
        // The last copy wins, as in JSON.parse.
        let pos = self.0.iter().rposition(|(k, _)| k == key)?;
        let (_, val) = self.0.remove(pos);
        self.0.retain(|(k, _)| k != key);
        Some(val)
    }

    pub fn has(&self, key: &str) -> bool {
        self.get(key).is_some()
    }

    pub fn value(&self, key: &str) -> Option<Value> {
        self.get(key)
            .and_then(|raw| serde_json::from_str(raw.get()).ok())
    }

    pub fn to_value(&self) -> Value {
        Value::Object(
            self.0
                .iter()
                .filter_map(|(key, raw)| Some((key.clone(), serde_json::from_str(raw.get()).ok()?)))
                .collect(),
        )
    }

    pub fn text(&self, key: &str) -> Option<&str> {
        self.get(key).map(RawValue::get)
    }
}

mod members {
    use serde::de::{Deserialize, Deserializer, MapAccess, Visitor};
    use serde_json::value::RawValue;

    pub struct Members(pub Vec<(String, Box<RawValue>)>);

    impl<'de> Deserialize<'de> for Members {
        fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
            struct V;
            impl<'de> Visitor<'de> for V {
                type Value = Members;
                fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                    f.write_str("a JSON object")
                }
                fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Members, A::Error> {
                    let mut out = Vec::new();
                    while let Some((k, v)) = map.next_entry::<String, Box<RawValue>>()? {
                        out.push((k, v));
                    }
                    Ok(Members(out))
                }
            }
            deserializer.deserialize_map(V)
        }
    }
}

/// Builds a JSON object as text, so raw members are written as they came.
#[derive(Clone, Default)]
pub struct Obj {
    text: String,
    next_document: Option<String>,
}

impl Obj {
    pub fn new() -> Obj {
        Obj {
            text: String::from("{"),
            next_document: None,
        }
    }

    fn key(&mut self, key: &str) {
        if self.text.len() > 1 {
            self.text.push(',');
        }
        self.text
            .push_str(&serde_json::to_string(key).unwrap_or_default());
        self.text.push(':');
    }

    pub fn val(mut self, key: &str, value: &Value) -> Obj {
        self.key(key);
        self.text
            .push_str(&serde_json::to_string(value).unwrap_or_default());
        self
    }

    pub fn str(self, key: &str, value: &str) -> Obj {
        self.val(key, &Value::String(value.to_owned()))
    }

    pub fn bool(self, key: &str, value: bool) -> Obj {
        self.val(key, &Value::Bool(value))
    }

    /// `raw` must be one JSON value.
    pub fn raw(mut self, key: &str, raw: &str) -> Obj {
        self.key(key);
        self.text.push_str(raw);
        self
    }

    /// The key an engine keeps the document by that a batch leaves.
    pub(crate) fn next_document(mut self, key: &str) -> Obj {
        self.next_document = Some(key.to_owned());
        self.str("nextDocumentKey", key)
    }

    pub(crate) fn take_next_document(&mut self) -> Option<String> {
        self.next_document.take()
    }

    pub fn finish(mut self) -> String {
        self.text.push('}');
        self.text
    }
}

/// The bundle's engines as the collab converter's runtime.
#[derive(Clone)]
pub struct BundleInvoker(pub std::sync::Arc<Bundle>);

impl blok_collab_convert::Invoker for BundleInvoker {
    fn invoke(
        &self,
        op: &str,
        input: &str,
        timeout: Option<Duration>,
    ) -> impl std::future::Future<Output = Result<String, blok_jsruntime::InvokeError>> + Send {
        let bundle = self.0.clone();
        let (op, input) = (op.to_owned(), input.to_owned());
        async move {
            #[cfg(test)]
            if bundle.fails(&op, &input) {
                return Err(blok_jsruntime::InvokeError::Failure(
                    blok_jsruntime::Failure {
                        kind: blok_jsruntime::Kind::Unknown,
                        err: blok_jsruntime::Error::Js(blok_jsruntime::JsError {
                            name: "Error".to_owned(),
                            message: format!("{op}: failed for a test"),
                        }),
                    },
                ));
            }
            bundle.pool.invoke(&op, &input, timeout).await
        }
    }
}

#[cfg(test)]
mod shared_pool_tests {
    use super::*;

    #[tokio::test]
    async fn bundle_on_pool_reuses_shared_pool_with_mcp_limits() {
        let shared = Arc::new(
            Pool::new(Options {
                pool_size: Some(1),
                ..Options::default()
            })
            .unwrap(),
        );
        let bundle = Bundle::on_pool(Arc::clone(&shared));
        assert!(Arc::ptr_eq(&shared, &bundle.shared_pool()));

        let version = bundle.call_text("version", "{}").await.unwrap();
        assert!(!version.is_empty());
    }
}
