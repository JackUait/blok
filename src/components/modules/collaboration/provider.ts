import { logLabeled } from '../../utils/logger';

import { decode, encode } from './sync-wire';
import type { CollaborationConnectResult } from '../../../../types/api';
import type {
  CollabOutbox,
  CollabOutboxRow,
  CollabProvider,
  CollabProviderOptions,
  CollabSocketFactory,
  CollabStatus,
  CollabStatusDetail,
  CollabTerminalError,
  QuarantineFilter,
  SessionProtocol,
  SyncWireFrame,
  WebSocketLike,
  WorkingSetTag,
} from './types';

/**
 * The client half of Blok's sync protocol: one WebSocket per document, the
 * y-protocols message set over {@link encode}/{@link decode}, and every byte of
 * document traffic passing through the binary seam (`CollabDocSeam`).
 *
 * Two rules carry the whole design:
 *
 * 1. HANDSHAKE ORDER. The only frame that may leave before the server's control
 *    frame is validated is SyncStep1 — a state vector is inert. SyncStep2 and
 *    Update carry history, and a document whose lineage no longer matches the
 *    room must never leak that history into a room that was reset. So the
 *    provider opens in `awaiting-control`, sends SyncStep1, BUFFERS every
 *    inbound frame, and only wires the seam once the control frame passes.
 * 2. ONE ORIGIN PER GENERATION. The seam remembers every origin handed to
 *    `applyRemoteUpdate` forever (its echo-suppression set is never pruned), so
 *    the provider mints exactly one origin object per connection and reuses it
 *    for every message on that connection.
 *
 * No DOM, no module wiring: the Collaboration module owns those.
 */

/** The token every server selects when it has no durable operation store. */
/** Stands in for the recovery snapshot a memory-mode store would discard. */
const NO_SNAPSHOT = new Uint8Array(0);

const SYNC_SUBPROTOCOL_V1 = 'blok-sync.v1';

/** The token a server with a durable operation store selects. */
const SYNC_SUBPROTOCOL_V2 = 'blok-sync.v2';

/** Not a version: it says that this client acts on the type-108 frame. A server closes one that does not say so when it loses write. */
const ACCESS_TOKEN = 'blok-sync.access';

/**
 * Version tokens this client offers, in order, before the ticket (if any).
 *
 * v2 is offered ONLY with an outbox, because that is the whole v2 write path:
 * without one the seam drops every local edit (`hookSeam` returns under v2) and
 * the drain that replaces it returns before it can ask for the residual state
 * vector, so a v2 selection would leave the client unable to send anything at
 * all after its opening SyncStep1.
 * @param outbox - the durable outbox, when this provider has one
 * @param followsAccess - whether the host acts on a changed right to write
 */
const subprotocolOffers = (outbox: CollabOutbox | undefined, followsAccess: boolean): string[] =>
  outbox === undefined
    ? [SYNC_SUBPROTOCOL_V1]
    : [SYNC_SUBPROTOCOL_V2, SYNC_SUBPROTOCOL_V1, ...(followsAccess ? [ACCESS_TOKEN] : [])];

/** CRDT schema this client speaks. A control frame naming another is terminal. */
const SUPPORTED_FORMAT = 2;

const DEFAULT_HANDSHAKE_TIMEOUT_MS = 10_000;
const DEFAULT_AWARENESS_THROTTLE_MS = 100;

/**
 * Silent handshakes since the last completed sync before the session is called
 * dead. A timeout is an INFERENCE, not a verdict: a cold-starting server and a
 * buffering proxy look exactly like an endpoint that does not speak the
 * protocol, so a single one may not end the session — a server that refuses the
 * connection outright retries forever, and a slow one must not fare worse. Two
 * attempts land inside ~11s, which is not long enough to tell those apart;
 * three span ~33s, which is.
 */
const MAX_HANDSHAKE_TIMEOUTS_SINCE_SYNC = 3;

/**
 * How often the wait for the first sync doubles. The sync comes in one message,
 * so a slow line looks like a silent server until all of it is in, and the next
 * try starts from zero. With the default wait: 10, 20, 40, then 80 seconds.
 */
const MAX_FIRST_SYNC_DOUBLINGS = 3;

const BACKOFF_BASE_MS = 1000;
const BACKOFF_CAP_MS = 30_000;

/** A planned restart is back within moments; do not make the user wait a second. */
const SHORT_RECONNECT_MS = 250;

/** Budget for the handshake-time activity send; matches presence's own gate. */
const ACTIVITY_HANDSHAKE_INTERVAL_MS = 60_000;

/**
 * How long one operation may stay unacknowledged before the connection is
 * dropped and the SAME id redriven on the next one. Nothing is deleted: an
 * unanswered operation's commit outcome is unknown, and re-sending the same id
 * with the same bytes is what resolves it (protocol section 7.2).
 */
const ACK_TIMEOUT_MS = 15_000;

/** As long as the longest wait for a first sync: the answer is the same size. */
const COPY_TIMEOUT_MS = 80_000;

/** How long refused words wait for a tool whose save does not end. Sending waits with them. */
const SAVES_DEADLINE_MS = 2000;

/**
 * A Yjs v1 update carrying nothing: `varUint(0)` for the structs and
 * `varUint(0)` for the delete set. Anything longer holds something the peer's
 * state vector does not account for.
 */
const EMPTY_UPDATE_BYTES = 2;

/** The state vector of a document with no history: `varUint(0)` entries. */
const EMPTY_STATE_VECTOR = new Uint8Array([0]);

/** Rejection codes that are not final. `not-synced` is the only one. */
const TRANSIENT_REJECTION_CODE = 'not-synced';

/** The refusal that is about the person, not about the edit (protocol section 6). */
const READ_ONLY_CODE = 'read-only';

/** The rejection that says our history belongs to a lineage the server dropped. */
const LINEAGE_MISMATCH_CODE = 'lineage-mismatch';

/** Recorded with rows a lineage reset quarantines. Never free text from a peer. */
export const RELINEAGE_REASON = 'lineage-reset';

/** Recorded with a row this client refused to write because it exceeds the cap. */
const OVERSIZED_REASON = 'oversized-update';

/** Recorded with a row left behind by a quarantine that did not commit. */
export const STALE_LINEAGE_REASON = 'stale-lineage';

/**
 * Recorded with a row an older build wrote in another format. Client-only on
 * purpose: rejection codes are an open set and land in the same field, so a
 * server code with this name would be counted as a sweep, not a rejection.
 */
export const STALE_FORMAT_REASON = 'stale-format';

/** Enough to hold a whole first sync ahead of the control frame, not enough to flood us. */
const MAX_BUFFERED_INBOUND = 64;

const CLOSE_NORMAL = 1000;
const CLOSE_GOING_AWAY = 1001;
const CLOSE_POLICY_VIOLATION = 1008;
const CLOSE_MESSAGE_TOO_BIG = 1009;
const CLOSE_UNAUTHORIZED = 4401;

/** The room was reset: our history does not belong to it. Recoverable, not terminal. */
const CLOSE_LINEAGE_RESET = 4409;

/** Close codes that end the session outright — reconnecting would only repeat them. */
const TERMINAL_CLOSE_CODES: Record<number, CollabTerminalError> = {
  4400: 'bad-request',
  4403: 'forbidden',
};

/** Identifies the transactions this connection applied, for echo suppression. */
interface ProviderOrigin {
  readonly provider: 'blok-collab';
}

type Phase = 'idle' | 'connecting' | 'awaiting-control' | 'ready' | 'offline' | 'relineage' | 'terminal';

interface ProviderState {
  /** Bumped per connection attempt; every async continuation checks it. */
  generation: number;
  phase: Phase;
  status: CollabStatus;
  socket: WebSocketLike | null;
  origin: ProviderOrigin | null;
  tag: WorkingSetTag | null;
  /**
   * What the server selected on the connection that last validated a control
   * frame. Read from the socket rather than inferred from the offers — a proxy
   * or an older server may select nothing at all — because the whole
   * local-write route hangs off it.
   */
  protocol: SessionProtocol;
  /**
   * Lineage this document's history belongs to. Normally learned from the
   * first control frame; PRE-SEEDED when the document was adopted from the
   * offline cache, so the first frame is compared rather than believed.
   */
  lineage: string | null;
  buffered: SyncWireFrame[];
  unhookDoc: (() => void) | null;
  unhookAwareness: (() => void) | null;
  handshakeTimer: ReturnType<typeof setTimeout> | null;
  /** Armed once the control frame validates; a first sync is what disarms it. */
  firstSyncTimer: ReturnType<typeof setTimeout> | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  /** The host is being told of the lost connection, so its `connect` replaces the wait. */
  reportingOffline: boolean;
  awarenessTimer: ReturnType<typeof setTimeout> | null;
  awarenessClients: Set<number>;
  /** A queryAwareness reply needs every state, not just the deltas. */
  awarenessFull: boolean;
  /** This connection still owes the room a frame with this client's state alone. */
  awarenessJoin: boolean;
  attempt: number;
  /** Counters run since the LAST COMPLETED SYNC, not since the last close. */
  unauthorizedSinceSync: number;
  /**
   * Since the last resync answer that SHIPPED, not since the last sync: the
   * server's SyncStep2 lands before its SyncStep1, so a sync completing
   * proves nothing about the answer that follows it. See `answerResync`.
   */
  oversizedSinceSync: number;
  handshakeTimeoutsSinceSync: number;
  /** Tries since the last completed sync that ended before their first sync was in. */
  firstSyncsMissed: number;
  /** Largest frame written on the CURRENT connection, in encoded bytes. */
  largestSentBytes: number;
  /**
   * Smallest frame size the server has refused as too big, if it has. Cleared
   * with `oversizedSinceSync`, by a shipped resync answer.
   */
  refusedFrameBytes: number | null;
  /**
   * The cap the server ANNOUNCED in its limits frame, in bytes — fact, not
   * inference, so unlike `refusedFrameBytes` a completed sync does not clear
   * it. It belongs to the connection that announced it: reset per connection
   * so another server's cap never leaks across a reconnect.
   */
  announcedMaxBytes: number | null;
  forceTicketRefresh: boolean;
  synced: boolean;
  destroyed: boolean;
  /** The one operation on the wire, or none. Never two at a time per provider. */
  inFlight: { operationId: string; lineage: string; bytes: Uint8Array } | null;
  /** Rows answered on this connection whose deletion has not committed: until then the outbox still names them as the oldest. */
  retiring: number;
  /** Fires when an operation goes unanswered: reconnect and redrive the same id. */
  ackTimer: ReturnType<typeof setTimeout> | null;
  /** One drain pass at a time; a pass is asynchronous. */
  draining: boolean;
  /**
   * A wake that arrived while a pass was already running, so the pass's read of
   * the outbox may predate it. The pass re-runs when it finishes, but ONLY if
   * it did not act on the head row itself — see `runDrain`.
   */
  redrainRequested: boolean;
  /**
   * Whether the pass now running reached the head row. Lives on the state
   * rather than in the pass because the `finally` that replays a swallowed wake
   * has to read it, and only one pass runs at a time.
   */
  drainActedOnHead: boolean;
  /** A server SyncStep1 we deferred because operations were still pending. */
  resyncOwed: boolean;
  /**
   * The once-per-connection residual round of protocol section 7.1 step 4. Once
   * per connection because the server answers every SyncStep1 with one of its
   * own, and a second round would ping-pong for the life of the socket.
   */
  residual: 'none' | 'requested' | 'done';
  /**
   * The room refused a local write for good, but the document still holds it.
   * Nothing local may be sent until the next connection's first SyncStep2
   * replaces the document with the room's own copy: every later edit of this
   * client depends on the refused one, and a residual round would send it.
   * Outlives the connection on purpose.
   */
  rebuild: boolean;
  /** Refused rows are being moved out of the outbox. Nothing is sent, and the room is not taken again, before it ends. */
  settingAside: Promise<void> | null;
  /**
   * One change was refused and the later ones are held, until the document is
   * the room's own again. Outlives the connection: the next one asks anew.
   */
  gap: { refused: Uint8Array; reason: string } | null;
  /**
   * The room's document and every update since, kept only from a refusal until
   * the outbox is empty: the next refusal then needs no second copy.
   */
  room: Uint8Array[] | null;
  /** The answer with the room's document is on its way on this connection. */
  copyAsked: boolean;
  /** Fires when that answer does not come. */
  copyTimer: ReturnType<typeof setTimeout> | null;
  /** What this connection may do; a new one may write until the server says otherwise. */
  mayWrite: boolean;
  /** What `onWriteAccess` was told last. Outlives the connection, so a reconnect does not blink. */
  toldMayWrite: boolean;
  /** This connection opened with an empty state vector, so its first SyncStep2 is the whole room. */
  wholeRoomOwed: boolean;
  /**
   * Last time the handshake-time activity send actually shipped, across every
   * connection generation — deliberately NOT reset by `teardownGeneration`. A
   * fast reconnect loop (a rolling deploy closing with 1001, which
   * `nextDelayMs` answers in `SHORT_RECONNECT_MS`, and `markSynced` resets
   * `attempt` to 0 on every completed sync) would otherwise re-arm the budget
   * on every new socket and turn a once-a-minute signal into one per
   * reconnect.
   */
  lastActivitySentAt: number | null;
}

/**
 * The DOM WebSocket's handler properties are typed with `MessageEvent` /
 * `CloseEvent`; under `strictFunctionTypes` those parameters are checked
 * contravariantly, so the class does not structurally satisfy the mock-shaped
 * {@link WebSocketLike}. The runtime shapes are identical — this cast is the
 * entire adapter, and keeping the interface mock-shaped is what gives us the
 * mock tier and a node tier.
 * @param url - the sync URL
 * @param protocols - the subprotocols to offer
 */
const defaultSocketFactory: CollabSocketFactory = (url, protocols) =>
  new WebSocket(url, protocols) as unknown as WebSocketLike;

/**
 * Normalizes whatever the transport hands us into bytes. We ask for
 * `arraybuffer`, so anything else is not a frame we can read.
 * @param data - the message payload as the transport delivered it
 */
function toBytes(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) {
    return data;
  }

  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }

  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }

  return null;
}

/**
 * Builds a collaboration provider for one document. It does NOT connect on its
 * own — the caller decides when, and calls {@link CollabProvider.destroy} when
 * the editor goes away.
 * @param options - the sync URL, the document id, the seam, and the injectables
 */
export function createCollabProvider(options: CollabProviderOptions): CollabProvider {
  const { url, docId, yjs, ticketSource, onStatus } = options;
  const socketFactory = options.socketFactory ?? defaultSocketFactory;
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS;
  const awarenessThrottleMs = options.awarenessThrottleMs ?? DEFAULT_AWARENESS_THROTTLE_MS;
  const random = options.random ?? ((): number => Math.random());
  const rejoins = options.rejoinAfterRefusal === true;

  const state: ProviderState = {
    generation: 0,
    phase: 'idle',
    status: 'offline',
    socket: null,
    origin: null,
    protocol: 'v1',
    tag: null,
    lineage: options.initialLineage ?? null,
    buffered: [],
    unhookDoc: null,
    unhookAwareness: null,
    handshakeTimer: null,
    firstSyncTimer: null,
    reconnectTimer: null,
    reportingOffline: false,
    awarenessTimer: null,
    awarenessClients: new Set<number>(),
    awarenessFull: false,
    awarenessJoin: false,
    attempt: 0,
    unauthorizedSinceSync: 0,
    oversizedSinceSync: 0,
    handshakeTimeoutsSinceSync: 0,
    firstSyncsMissed: 0,
    largestSentBytes: 0,
    refusedFrameBytes: null,
    announcedMaxBytes: null,
    forceTicketRefresh: false,
    synced: false,
    destroyed: false,
    inFlight: null,
    retiring: 0,
    ackTimer: null,
    draining: false,
    redrainRequested: false,
    drainActedOnHead: false,
    resyncOwed: false,
    residual: 'none',
    rebuild: false,
    settingAside: null,
    mayWrite: true,
    toldMayWrite: true,
    wholeRoomOwed: false,
    gap: null,
    room: null,
    copyAsked: false,
    copyTimer: null,
    lastActivitySentAt: null,
  };

  /** True once this continuation belongs to a connection nobody is waiting for. */
  const isStale = (generation: number): boolean => state.destroyed || generation !== state.generation;

  const report = (status: CollabStatus, detail?: CollabStatusDetail): void => {
    if (state.destroyed) {
      return;
    }

    state.status = status;
    onStatus?.(status, detail);
  };

  const clearTimer = (timer: ReturnType<typeof setTimeout> | null): null => {
    if (timer !== null) {
      clearTimeout(timer);
    }

    return null;
  };

  /**
   * Writes bytes already on the wire format, remembering the largest frame this
   * connection has written: a 1009 names no frame, so the largest one we wrote
   * is the only estimate we have of what tripped the server's message cap.
   *
   * A socket that died between the check and the write throws; the close
   * handler owns recovery, so there is nothing useful to do here.
   * @param socket - the live transport
   * @param bytes - the encoded frame
   */
  const sendBytes = (socket: WebSocketLike, bytes: Uint8Array): void => {
    state.largestSentBytes = Math.max(state.largestSentBytes, bytes.byteLength);

    try {
      socket.send(bytes);
    } catch {
      // Intentionally inert: `onclose` drives reconnection.
    }
  };

  /**
   * Writes one frame.
   * @param socket - the live transport
   * @param frame - the frame to write
   */
  const send = (socket: WebSocketLike, frame: SyncWireFrame): void => {
    sendBytes(socket, encode(frame));
  };

  const flushAwareness = (): void => {
    const socket = state.socket;
    const full = state.awarenessFull;
    const joining = state.awarenessJoin;
    const clients = Array.from(state.awarenessClients);

    state.awarenessFull = false;
    state.awarenessJoin = false;
    state.awarenessClients.clear();

    if (socket === null || state.phase !== 'ready') {
      return;
    }

    // The server learns whose client id this is only from a frame with that one
    // id, and by now this client may already know the others.
    const own = joining ? yjs.encodeLocalAwarenessUpdate() : null;

    if (own !== null) {
      send(socket, { type: 'awareness', update: own });
    }

    const others = yjs.getAwarenessStates().size > 1;

    if (own !== null ? !(full && others) : !full && clients.length === 0) {
      return;
    }

    // `undefined` means "every state we know", which is what a queryAwareness
    // asks for.
    const update = yjs.encodeAwarenessUpdate(full ? undefined : clients);

    send(socket, { type: 'awareness', update });
  };

  /**
   * Withdraw this client's presence NOW, on the caller's turn.
   *
   * Deliberately not `scheduleAwareness`: the callers are `pagehide` and
   * `destroy`, and a frame parked in the 100ms window dies with the page. The
   * frame carries a null state at the current clock, which is the removal
   * y-protocols documents; without it the room keeps drawing this tab for up
   * to 30s and a reload — which mints a new client id — reads as a stranger
   * arriving.
   */
  const announceDeparture = (): void => {
    const socket = state.socket;

    if (socket === null || state.phase !== 'ready') {
      return;
    }

    const update = yjs.encodeLocalAwarenessDeparture();

    if (update === null) {
      return;
    }

    send(socket, { type: 'awareness', update });
  };

  /**
   * Tell the sync service this client is here, right now.
   *
   * A no-op before a connection is negotiated: an `activity` frame carries no
   * document state, so there is nothing lost in skipping it on a dead or
   * unready socket — the next one covers it.
   */
  const sendActivity = (): boolean => {
    const socket = state.socket;

    if (socket === null || state.phase !== 'ready') {
      return false;
    }

    send(socket, { type: 'activity' });

    return true;
  };

  /**
   * The activity send that follows a validated handshake, budgeted across
   * generations rather than reset by every reconnect. A close-and-reconnect
   * loop revalidates a control frame on every new socket; without a budget
   * that outlives `teardownGeneration`, each of those would put a fresh
   * activity frame on the wire. A genuine first connection still sends
   * immediately, since `lastActivitySentAt` starts `null`.
   */
  const sendActivityOnHandshake = (): void => {
    const now = Date.now();

    if (state.lastActivitySentAt !== null && now - state.lastActivitySentAt < ACTIVITY_HANDSHAKE_INTERVAL_MS) {
      return;
    }

    state.lastActivitySentAt = now;
    sendActivity();
  };

  /**
   * Coalesces presence traffic into one frame per window — including the reply
   * to queryAwareness, so a peer spamming type-3 cannot push us past the
   * server's own inbound budget.
   * @param full - whether the pending send must carry every known state
   */
  const scheduleAwareness = (full: boolean): void => {
    state.awarenessFull = state.awarenessFull || full;

    if (state.awarenessTimer !== null) {
      return;
    }

    state.awarenessTimer = setTimeout(() => {
      state.awarenessTimer = null;
      flushAwareness();
    }, awarenessThrottleMs);
  };

  /**
   * Wires the seam for one connection. Both directions filter on the connection's
   * own origin: what we applied FROM the server must never be sent back to it.
   * @param origin - this generation's origin object
   */
  const hookSeam = (origin: ProviderOrigin): void => {
    state.unhookDoc = yjs.onDocUpdate((update, updateOrigin) => {
      if (updateOrigin === origin || state.socket === null) {
        return;
      }

      // Under v2 the send path is the outbox drain (Task 4.4): an operation
      // leaves only once the store has committed it, so writing a raw type-0
      // here would put the edit on the wire before that.
      if (state.protocol === 'v2') {
        return;
      }

      const bytes = encode({ type: 'update', update });
      const announced = state.announcedMaxBytes;

      // Refuse BEFORE the write: the server told us its cap, so shipping a
      // bigger frame buys nothing but a 1009. One update alone past the cap
      // can never be shipped — same terminal verdict as a refused resync.
      if (announced !== null && bytes.byteLength > announced) {
        terminate('oversized-update', {
          reason:
            `${docId} cannot be sent: a local update takes ${bytes.byteLength} bytes, ` +
            `and the server takes at most ${announced} bytes per message`,
        });

        return;
      }

      sendBytes(state.socket, bytes);
    });

    state.unhookAwareness = yjs.onAwarenessUpdate((changes, changeOrigin) => {
      if (changeOrigin === origin) {
        return;
      }

      for (const client of [...changes.added, ...changes.updated, ...changes.removed]) {
        state.awarenessClients.add(client);
      }

      scheduleAwareness(false);
    });
  };

  /**
   * Ends one connection generation: unhook the seam, cancel its timers, drop
   * remote presence, and detach (optionally close) the socket. The seam is
   * unhooked BEFORE presence is cleared so that dropping our REMOTE
   * bookkeeping — peers we merely stop tracking, who have not gone anywhere —
   * is not broadcast onto a connection that is going away.
   *
   * This client's OWN departure is the opposite case and must reach the wire:
   * {@link announceDeparture} sends it before this runs.
   * @param closeSocket - whether to send a normal close (client-initiated ends)
   */
  const teardownGeneration = (closeSocket: boolean): void => {
    state.unhookDoc?.();
    state.unhookDoc = null;
    state.unhookAwareness?.();
    state.unhookAwareness = null;

    state.handshakeTimer = clearTimer(state.handshakeTimer);
    state.firstSyncTimer = clearTimer(state.firstSyncTimer);
    state.awarenessTimer = clearTimer(state.awarenessTimer);
    state.ackTimer = clearTimer(state.ackTimer);
    state.copyTimer = clearTimer(state.copyTimer);
    state.copyAsked = false;
    // Updates are missed from here on.
    state.room = null;
    // Per connection: the in-flight slot, a deferred resync and the once-only
    // residual round all belong to the socket that opened them. `draining` is
    // deliberately NOT reset here — `runDrain`'s own `finally` always restores
    // it, so a second reset would be a line nothing can tell apart.
    state.inFlight = null;
    state.retiring = 0;
    state.resyncOwed = false;
    state.residual = 'none';
    state.wholeRoomOwed = false;
    state.awarenessClients.clear();
    state.awarenessFull = false;
    state.awarenessJoin = false;

    const socket = state.socket;

    if (socket !== null) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
    }

    if (socket !== null && closeSocket) {
      try {
        socket.close(CLOSE_NORMAL);
      } catch {
        // Already closed — nothing to do.
      }
    }

    state.socket = null;
    state.origin = null;
    state.buffered = [];
    state.synced = false;
    state.phase = 'offline';

    yjs.clearRemoteAwarenessStates();
  };

  const terminate = (error: CollabTerminalError, detail: CollabStatusDetail = {}): void => {
    teardownGeneration(true);
    state.reconnectTimer = clearTimer(state.reconnectTimer);
    state.phase = 'terminal';
    report('error', { ...detail, error });
  };

  /**
   * Exponential backoff with jitter, capped at 30s. A policy close (1008) costs
   * two steps instead of one — the server is telling us we are too loud.
   * @param code - the close code that triggered the retry, if any
   */
  const nextDelayMs = (code: number | undefined): number => {
    state.attempt += code === CLOSE_POLICY_VIOLATION ? 2 : 1;

    if (code === CLOSE_GOING_AWAY && state.attempt === 1) {
      return SHORT_RECONNECT_MS;
    }

    const ceiling = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (state.attempt - 1));

    return Math.round(ceiling * (0.5 + random() * 0.5));
  };

  // Forward reference: the reconnect timer restarts the connect cycle.
  const cycle: { open: () => void } = { open: (): void => undefined };

  const scheduleReconnect = (code: number | undefined, reason: string | undefined): void => {
    const delay = nextDelayMs(code);

    // Before the report: a host may call `connectNow` from it, which has to find this timer.
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      cycle.open();
    }, delay);

    state.reportingOffline = true;
    try {
      report('offline', { code, reason, retryInMs: delay });
    } finally {
      state.reportingOffline = false;
    }
  };

  /**
   * Moves every pending row of `lineage` out of the outbox, with a recovery
   * snapshot beside them, because nothing stamped with it can be sent any more.
   *
   * The FLUSH comes first. The coalescing write buffer may still hold the last
   * thing typed, and the Collaboration module's lifetime capture tap turns that
   * flush into an `appendLocal`. Quarantining before it would leave that edit
   * behind, stamped with a lineage nothing will ever drain — and the outbox's
   * write queue is serial, so the append the flush provokes is already ahead of
   * this call. The snapshot is taken after the flush for the same reason: it is
   * the recovery copy, and it has to contain what was just typed.
   * @param lineage - the lineage to empty
   * @param reason - a fixed string, or a codec-validated rejection code; never
   * text a peer wrote
   * @param filter - narrows the move; see `QuarantineFilter`
   * @returns whether the move committed — a caller that goes on to read the
   * outbox has to know, because a failure leaves the rows in place
   */
  const quarantineTail = async (lineage: string, reason: string, filter?: QuarantineFilter): Promise<boolean> => {
    const outbox = options.outbox;

    if (outbox === undefined) {
      return false;
    }

    try {
      yjs.flushPendingWrites?.();
      // The flush above is the ONLY thing that drains the write buffer when no
      // snapshot is encoded: `encodeStateAsUpdate` flushes as its first
      // statement, so skipping it moves that job entirely onto the seam.
      await outbox.quarantineLineage(
        lineage,
        reason,
        options.keepsLocalCopy === true ? yjs.encodeStateAsUpdate() : NO_SNAPSHOT,
        filter
      );

      return true;
    } catch (thrown) {
      logLabeled(`collaboration could not quarantine the pending operations of ${docId}`, 'error', thrown);
      options.onOutboxFailure?.(thrown);

      return false;
    }
  };

  /**
   * Discards the document and asks for the room again — the second half of a
   * relineage, once nothing of the old lineage is left to strand.
   * @param code - the close code that triggered it, if any
   * @param reason - human explanation for the status detail
   */
  const finishRelineage = (code: number | undefined, reason: string): void => {
    yjs.resetForRelineage();

    // Load-bearing: the next control frame announces the NEW lineage, and a
    // remembered old one would mismatch against it and reset forever.
    state.lineage = null;
    state.tag = null;

    scheduleReconnect(code, reason);
  };

  /**
   * The room's history is not ours any more — a control frame announcing a new
   * lineage, or the server closing with 4409.
   *
   * Discard our document for a genuinely fresh one and reconnect. It is NEVER
   * continued on the same socket: this connection already sent a SyncStep1 for
   * the state vector we just threw away, so the server's answer would be a diff
   * against history that no longer exists here. A new connection re-does the
   * handshake from an empty state vector and receives the room whole.
   *
   * Always through `scheduleReconnect`, never `openGeneration` — a server that
   * announces a fresh lineage every time would otherwise spin without backoff.
   * @param code - the close code that triggered it, if any
   * @param reason - human explanation for the status detail
   */
  const relineage = (code: number | undefined, reason: string): void => {
    const lineage = state.lineage;

    // No outbox (a v1 session), or a boot that never learned a lineage: nothing
    // is journalled under it, so the reset stays exactly as synchronous as it
    // has always been. NOT gated on `state.protocol`: a control frame that
    // mismatches is compared BEFORE the selected subprotocol is read, so a
    // cache-adopted boot holding v2 rows would still read 'v1' here.
    if (options.outbox === undefined || lineage === null) {
      finishRelineage(code, reason);

      return;
    }

    // The reconnect waits for the preparation. The phase keeps `connect()` out
    // while it runs: 'offline' would let a host open a generation on a document
    // that is still being discarded.
    state.phase = 'relineage';

    const generation = state.generation;

    // Unconditional on the outcome, deliberately. Refusing to finish would park
    // the provider in 'relineage' with no socket and no reconnect — a silent
    // wedge. A quarantine that did not commit leaves old-lineage rows behind
    // (the store ends the session before its transaction and does not roll that
    // back), and `runDrain`'s stale-lineage guard is what stops those reaching
    // the wire.
    void quarantineTail(lineage, RELINEAGE_REASON).then(() => {
      if (isStale(generation)) {
        return;
      }

      finishRelineage(code, reason);
    });
  };

  /**
   * Writes one operation frame (type 102) and starts its acknowledgement
   * deadline.
   * @param socket - the live transport
   * @param row - the oldest pending outbox row
   */
  const sendOperation = (socket: WebSocketLike, row: CollabOutboxRow): void => {
    const bytes = encode({
      type: 'operation',
      lineage: row.lineage,
      operationId: row.operationId,
      update: row.bytes,
    });
    const announced = state.announcedMaxBytes;

    // Measured on the FRAMED operation, not on the bare update: the metadata
    // section and the two length prefixes ride the same message, and the
    // server's cap counts the message.
    if (announced !== null && bytes.byteLength > announced) {
      // Quarantined, not terminal, and not retried: the row is DURABLE, so a
      // session that ended here would adopt it on the next boot and end again.
      // Same verdict the server's own `oversized-update` rejection carries.
      state.rebuild = true;
      void quarantineTail(row.lineage, OVERSIZED_REASON);

      return;
    }

    sendBytes(socket, bytes);
    state.inFlight = { operationId: row.operationId, lineage: row.lineage, bytes: row.bytes };
    state.ackTimer = setTimeout(() => {
      state.ackTimer = null;
      teardownGeneration(true);
      scheduleReconnect(undefined, `${docId} did not acknowledge an operation`);
    }, ACK_TIMEOUT_MS);
  };

  /** See `CollabProvider.sendUnsent`. No deadline and no retry: the page is closing, and a page that comes back drains as usual. */
  const sendUnsent = (): void => {
    const { socket, announcedMaxBytes } = state;

    if (socket === null || state.phase !== 'ready' || state.protocol !== 'v2' || !state.synced) {
      return;
    }

    for (const row of options.outbox?.unsent?.() ?? []) {
      if (row.lineage !== state.lineage || row.format !== SUPPORTED_FORMAT || row.operationId === state.inFlight?.operationId) {
        continue;
      }

      const bytes = encode({ type: 'operation', lineage: row.lineage, operationId: row.operationId, update: row.bytes });

      // Later edits may build on one that cannot go.
      if (announcedMaxBytes !== null && bytes.byteLength > announcedMaxBytes) {
        return;
      }

      sendBytes(socket, bytes);
    }
  };

  /**
   * Protocol section 7.1 step 4: the outbox is empty, so ask for a fresh server
   * state vector and envelope whatever local history it turns out to be
   * missing. Once per connection — the server answers every SyncStep1 with one
   * of its own, and a second round would ping-pong for the life of the socket.
   * @param socket - the live transport
   */
  const requestResidualSync = (socket: WebSocketLike): void => {
    if (!state.resyncOwed || state.residual !== 'none') {
      return;
    }

    state.resyncOwed = false;
    state.residual = 'requested';
    send(socket, { type: 'syncStep1', stateVector: yjs.getStateVector() });
  };

  /**
   * The body of one drain pass: re-read the oldest pending row and put it on
   * the wire.
   *
   * The row is re-read every time rather than held in a queue, because another
   * tab writes into the same store and may have added or deleted rows since the
   * last pass.
   * @param generation - the connection the pass belongs to
   * @returns whether the pass acted on the head row. A pass that read an empty
   * outbox, or bailed because its connection went away, acted on nothing — and
   * that is what decides whether a wake swallowed during it has to be replayed.
   */
  const runDrainPass = async (generation: number): Promise<boolean> => {
    const outbox = options.outbox;

    if (outbox === undefined) {
      return false;
    }

    const row = await outbox.oldestPending();
    const socket = state.socket;

    // Everything below belongs to the connection that started the pass.
    if (isStale(generation) || state.phase !== 'ready' || socket === null) {
      return false;
    }

    if (row === null) {
      if (state.room !== null) {
        state.room = null;
        options.onCaughtUp?.();
      }
      requestResidualSync(socket);

      return false;
    }

    // Checked before the lineage, and on its own: a server that migrated a room
    // without minting a new lineage would otherwise get format-1 bytes (HTML
    // characters) replayed into its rich text.
    if (row.format !== SUPPORTED_FORMAT) {
      // Only the stale rows go. The lineage may be this session's own, and
      // nothing reconnects after this sweep to record a new one.
      void quarantineTail(row.lineage, STALE_FORMAT_REASON, { keepFormat: SUPPORTED_FORMAT }).then((moved) => {
        if (moved && !isStale(generation)) {
          drain();
        }
      });

      return true;
    }

    // A row of a lineage this session no longer serves. It exists only after a
    // quarantine that did not commit, and sending it is an unbounded loop: the
    // server answers `lineage-mismatch`, that relineage quarantines the
    // CURRENT lineage and moves nothing, reconnect, repeat — with no terminal
    // state and nothing the user can see. A bare `return` is NOT the fix
    // either: the row stays `oldestPending`'s answer and wedges the drain for
    // the session. Its OWN lineage has to go.
    if (row.lineage !== state.lineage) {
      void quarantineTail(row.lineage, STALE_LINEAGE_REASON).then((moved) => {
        // Only on a move that committed: re-waking after a failure would read
        // the same row back and spin.
        if (moved && !isStale(generation)) {
          drain();
        }
      });

      return true;
    }

    sendOperation(socket, row);

    return true;
  };

  /**
   * One drain pass, and the late delivery of any wake it swallowed.
   */
  const runDrain = async (): Promise<void> => {
    if (state.draining || state.settingAside !== null || state.retiring > 0) {
      // The running pass read the outbox before this wake, so a row committed
      // since is not in its answer. Replayed when that pass finishes rather
      // than dropped. While an answered row is being deleted a pass would read
      // that row and send it again.
      state.redrainRequested = true;

      return;
    }

    if (
      options.outbox === undefined ||
      state.socket === null ||
      state.phase !== 'ready' ||
      state.protocol !== 'v2' ||
      // An operation before our own first sync draws `not-synced`.
      !state.synced ||
      state.gap !== null ||
      state.inFlight !== null
    ) {
      return;
    }

    state.draining = true;
    // A pass that throws acted on nothing, so this starts false: the `finally`
    // reads it on every exit, including the one the catch takes.
    state.drainActedOnHead = false;

    try {
      state.drainActedOnHead = await runDrainPass(state.generation);
    } catch (thrown) {
      logLabeled(`collaboration could not drain the outbox of ${docId}`, 'error', thrown);
    } finally {
      state.draining = false;

      const swallowed = state.redrainRequested;

      // Cleared either way: a pass that DID act on the head row consumed the
      // wake — its acknowledgement, or its committed quarantine, re-reads the
      // outbox and finds the newer row there. Replaying on top of that would
      // read the same head back and act on it twice.
      state.redrainRequested = false;

      // The swallowed wake, delivered late. Without this a row committed while
      // a pass was READING has no wake left at all: `onCommitted` does not fire
      // for the tab that wrote it, no acknowledgement is coming for an
      // operation never sent, and the residual round is spent once per
      // connection.
      if (swallowed && !state.drainActedOnHead) {
        drain();
      }
    }
  };

  const drain = (): void => {
    void runDrain();
  };

  /**
   * A server SyncStep1 on a v2 connection. The client NEVER answers one with a
   * raw SyncStep2 (protocol section 7): that frame carries no operation id, so
   * the server can neither acknowledge nor reject it, and it would put pending
   * offline work on the wire outside its envelope. While operations are pending
   * the frame is ignored and the outbox drains instead; once none are left the
   * client asks again and envelopes the residual diff as one more operation.
   * @param stateVector - what the server says it already has
   */
  const handleResync = (stateVector: Uint8Array): void => {
    const outbox = options.outbox;

    // The document still holds the refused change.
    if (state.gap !== null) {
      state.residual = 'none';
      state.resyncOwed = true;

      return;
    }

    if (state.residual !== 'requested') {
      state.resyncOwed = true;
      drain();

      return;
    }

    // The server took this vector before it had the operation now in flight, so the diff
    // would send that work a second time. Ask again once the outbox drains.
    if (state.inFlight !== null) {
      state.residual = 'none';
      state.resyncOwed = true;

      return;
    }

    state.residual = 'done';

    // The diff would carry the refused write back to the room.
    if (state.rebuild) {
      return;
    }

    const residual = yjs.encodeStateAsUpdate(stateVector);

    // Everything the server already has encodes as varUint(0) twice; enveloping
    // that would journal an empty operation on every v2 connection.
    if (outbox === undefined || residual.byteLength <= EMPTY_UPDATE_BYTES) {
      return;
    }

    const generation = state.generation;

    // The ONLY path by which edits cached under an earlier v1 session — stored
    // with no outbox row — reach a server that has since gained a durable store.
    void outbox.appendLocal(residual).then(
      () => {
        if (isStale(generation)) {
          return;
        }

        drain();
      },
      (thrown: unknown) => {
        logLabeled(`collaboration could not journal the residual state of ${docId}`, 'error', thrown);
        options.onOutboxFailure?.(thrown);
      }
    );
  };

  /**
   * Frame 103. The lineage must be ours; the id may name any row in the store,
   * because another tab submits from the same outbox — so the deletion is by
   * exact id and an id no row carries is a no-op. Only an acknowledgement of the
   * operation WE have on the wire releases the in-flight slot: releasing it on
   * another tab's would put a second operation out while the first is unanswered.
   *
   * `serverSequence` needs nothing more from us: the codec already refuses
   * anything but a decimal string of at least 1 (decoder rule 12). It is
   * deliberately NOT required to increase — a re-sent operation is answered with
   * its ORIGINAL acknowledgement (section 7.2), so a monotonicity rule would
   * refuse a legitimate duplicate.
   *
   * Gated on the negotiated protocol, unlike `relineage`: a v1 session claimed
   * no durability (section 2) and may retire nothing, and reading the protocol
   * here is safe because `onmessage` drops 103/104 arriving BEFORE the control
   * frame, which is the frame that reads it.
   * @param frame - the decoded acknowledgement
   */
  const handleAcknowledgement = (frame: Extract<SyncWireFrame, { type: 'acknowledgement' }>): void => {
    const outbox = options.outbox;

    if (outbox === undefined || state.protocol !== 'v2' || state.lineage === null || frame.lineage !== state.lineage) {
      return;
    }

    if (state.inFlight?.operationId === frame.operationId) {
      state.inFlight = null;
      state.ackTimer = clearTimer(state.ackTimer);
    }

    options.onOperationAcknowledged?.(frame.serverSequence);

    const generation = state.generation;

    // The next operation waits for the deletion to COMMIT: draining first would
    // re-read a row this acknowledgement has already retired.
    state.retiring += 1;
    void outbox.acknowledge(frame.operationId).then(
      () => {
        if (isStale(generation)) {
          return;
        }

        state.retiring -= 1;
        state.redrainRequested = false;
        drain();
      },
      (thrown: unknown) => {
        logLabeled(`collaboration could not delete an acknowledged operation of ${docId}`, 'error', thrown);

        if (isStale(generation)) {
          return;
        }

        state.retiring -= 1;

        if (state.redrainRequested) {
          state.redrainRequested = false;
          drain();
        }
      }
    );
  };

  const tellWriteAccess = (allowed: boolean): void => {
    if (state.toldMayWrite === allowed) {
      return;
    }
    state.toldMayWrite = allowed;
    options.onWriteAccess?.(allowed);
  };

  /** Refused words are in the document: replaces it with the room's own over a new connection. */
  const takeRoomAgain = (): void => {
    // Not synced: the connection dropped, and its reconnect takes the room, or the session ended.
    if (state.synced && state.mayWrite) {
      teardownGeneration(true);
      cycle.open();
    }
  };

  /**
   * Waits for the saves that still run: their rows build on the refused one,
   * and after the quarantine the store has no lineage to stamp them with.
   */
  const setAside = async (lineage: string, code: string): Promise<void> => {
    if (yjs.savesSettled !== undefined) {
      await new Promise<void>((resolve) => {
        const deadline = setTimeout(resolve, SAVES_DEADLINE_MS);

        void yjs.savesSettled?.().then(() => {
          clearTimeout(deadline);
          resolve();
        });
      });
    }
    const moved = await quarantineTail(lineage, code);

    state.settingAside = null;

    // Rows that stayed would be refused again on every new connection.
    if (moved && rejoins) {
      takeRoomAgain();
    }

    if (state.redrainRequested) {
      state.redrainRequested = false;
      drain();
    }
  };

  /** Asks for the room's document on this connection. Without one, the next connection asks as it opens. */
  const askForRoom = (): void => {
    if (state.gap === null || state.room !== null || state.copyAsked || !state.synced || state.socket === null) {
      return;
    }
    state.copyAsked = true;
    state.copyTimer = setTimeout(() => {
      state.copyTimer = null;
      teardownGeneration(true);
      scheduleReconnect(undefined, `${docId} did not send its document after a refused change`);
    }, COPY_TIMEOUT_MS);
    send(state.socket, { type: 'syncStep1', stateVector: EMPTY_STATE_VECTOR });
  };

  /**
   * Puts this person's later changes on the room's document. From the flush to
   * `replaceHeld` nothing may wait: an edit in between would be written on the
   * old document and sent for the new one.
   */
  const takeRoom = async (): Promise<void> => {
    const { gap } = state;
    const { outbox } = options;

    await yjs.whenCalm?.();

    const { room, origin } = state;

    if (gap === null || state.gap !== gap || room === null || outbox?.heldRows === undefined || outbox.replaceHeld === undefined || yjs.takeRoom === undefined) {
      return;
    }
    yjs.flushPendingWrites?.();

    const held = outbox.heldRows();

    // The new document has a new presence id. Others would keep the old one for 30 s.
    announceDeparture();
    state.unhookDoc?.();
    state.unhookAwareness?.();

    const { moved, aside } = yjs.takeRoom({ room, refused: [gap.refused], changes: held.map(({ bytes }) => bytes) });

    if (origin !== null) {
      hookSeam(origin);
      state.awarenessClients.clear();
      state.awarenessJoin = true;
      scheduleAwareness(false);
    }
    state.gap = null;

    const replaced = outbox.replaceHeld(
      held.map(({ operationId }, index) => ({ operationId, moved: moved[index], aside: aside[index] })),
      gap.reason
    ).catch((thrown: unknown) => {
      logLabeled(`collaboration could not store the moved operations of ${docId}`, 'error', thrown);
      options.onOutboxFailure?.(thrown);
    }).then(() => {
      if (state.settingAside === replaced) {
        state.settingAside = null;
      }
      state.redrainRequested = false;
      drain();
    });

    state.settingAside = replaced;
  };

  const openGap = (refused: Uint8Array, reason: string): void => {
    state.gap = { refused, reason };

    if (state.room === null) {
      askForRoom();
    } else {
      void takeRoom();
    }
  };

  /** Takes one refused change out alone. The page stays open, and what is typed meanwhile is held. */
  const holdBehind = (operationId: string, code: string, refused: Uint8Array): void => {
    yjs.flushPendingWrites?.();

    // One copy of the page for a chain of refusals.
    const snapshot = state.room === null && options.keepsLocalCopy === true ? yjs.encodeStateAsUpdate() : null;
    const held = (options.outbox?.refuseOne?.(operationId, code, snapshot) ?? Promise.resolve(false)).then((isMine) => {
      state.settingAside = null;

      if (isMine) {
        openGap(refused, code);
      }
      state.redrainRequested = false;
      drain();
    }, (thrown: unknown) => {
      state.settingAside = null;
      logLabeled(`collaboration could not set a refused operation of ${docId} aside`, 'error', thrown);
      options.onOutboxFailure?.(thrown);
    });

    state.settingAside = held;
  };

  const checkOtherTabs = (): void => {
    void options.outbox?.wasRefusedElsewhere?.().then((refused) => {
      if (refused !== null && !state.destroyed) {
        openGap(refused, 'operation-rejected');
      }
    }, () => undefined);
  };

  /**
   * Frame 104. The codes are an OPEN set (protocol section 6): an unrecognised
   * one is FINAL, because treating it as malformed would leave the row in the
   * outbox to be redriven and refused forever. The code is the only thing
   * branched on — it is the codec-validated kebab-case token, and a rejection
   * carries no free text at all.
   *
   * Protocol-gated for the same reason frame 103 is: a v1 session sent no
   * operation, so it may act on no verdict about one.
   * @param frame - the decoded rejection
   */
  const handleRejection = (frame: Extract<SyncWireFrame, { type: 'rejection' }>): void => {
    const lineage = state.lineage;

    if (options.outbox === undefined || state.protocol !== 'v2' || lineage === null || frame.lineage !== lineage) {
      return;
    }

    const refused = state.inFlight?.operationId === frame.operationId ? state.inFlight.bytes : null;

    if (refused !== null) {
      state.inFlight = null;
      state.ackTimer = clearTimer(state.ackTimer);
    }

    if (frame.code === LINEAGE_MISMATCH_CODE) {
      teardownGeneration(true);
      relineage(undefined, `${docId} was reset; its history is not ours`);

      return;
    }

    if (frame.code === TRANSIENT_REJECTION_CODE) {
      // The room was not ready and nothing was judged invalid. We only drain
      // after our OWN first sync, so this is a server-side race: keep every row
      // and let reconnect backoff bound the retry.
      teardownGeneration(true);
      scheduleReconnect(undefined, `${docId} was not ready for an operation`);

      return;
    }

    // About this change, not about the right to write.
    if (
      rejoins && frame.code !== READ_ONLY_CODE && !state.rebuild &&
      options.outbox.refuseOne !== undefined && yjs.takeRoom !== undefined
    ) {
      // `sendUnsent` sent it out of turn, maybe on top of a refused one. Its
      // row is still here, or written anew, and gets its answer in its turn.
      if (refused !== null) {
        holdBehind(frame.operationId, frame.code, refused);
      }

      return;
    }
    // Everything goes aside now, held rows too.
    state.gap = null;
    state.room = null;

    // Final. The tail goes with it: later updates in this lineage may depend on
    // the rejected one, so sending them alone would apply a dependent edit the
    // server has no base for.
    state.rebuild = true;

    if (!rejoins) {
      state.settingAside = setAside(lineage, frame.code);

      return;
    }
    // A reader stays on this connection; the next one asks for the right again.
    state.mayWrite = state.mayWrite && frame.code !== READ_ONLY_CODE;
    // The last typed words go aside with the refused ones. After that the store takes no edit before the next connection.
    yjs.flushPendingWrites?.();
    tellWriteAccess(false);
    // One pass takes every row, so a second refusal needs no second one.
    state.settingAside ??= setAside(lineage, frame.code);
  };

  /** Lets the host write again, once the document is the room's own. */
  const grantWrite = (): void => {
    if (state.synced && state.mayWrite && !state.rebuild) {
      tellWriteAccess(true);
    }
  };

  const handleAccess = (write: boolean): void => {
    state.mayWrite = write;

    if (!write) {
      // The last typed words still go out, so that the server refuses them and
      // they are kept aside, not left in the buffer.
      yjs.flushPendingWrites?.();
      tellWriteAccess(false);

      return;
    }

    // Refused words are in the document, and nothing written on top of them
    // can be sent: take the room again first.
    if (state.rebuild && state.synced) {
      const { generation, settingAside } = state;

      if (settingAside === null) {
        takeRoomAgain();
      } else if (!rejoins) {
        // Otherwise `setAside` does it once the refused rows are out.
        void settingAside.then(() => {
          if (!isStale(generation)) {
            takeRoomAgain();
          }
        });
      }

      return;
    }

    grantWrite();
  };

  const markSynced = (): void => {
    if (state.synced) {
      return;
    }

    // A completed sync is the proof that the ticket is accepted and that this
    // endpoint speaks the protocol, so those counters and the backoff clear
    // here. NOT the size memory: the server sends SyncStep2 BEFORE its own
    // SyncStep1, so clearing the refused bound on the sync let the answer
    // that followed re-ship the refused bytes every time — 1009, reconnect,
    // repeat, never terminal. `answerResync` clears it once an answer ships.
    // The ANNOUNCED cap is never cleared: it is the server's stated fact.
    state.synced = true;
    state.firstSyncTimer = clearTimer(state.firstSyncTimer);
    state.attempt = 0;
    state.unauthorizedSinceSync = 0;
    state.handshakeTimeoutsSinceSync = 0;
    state.firstSyncsMissed = 0;
    report('connected');
    // After the report: the host lifts read-only here, and an edit needs the
    // lineage the report records.
    grantWrite();

    askForRoom();
    // A completed sync is what makes a v2 write legal: an operation sent before
    // it is answered `not-synced`.
    drain();
  };

  /**
   * Answers the server's SyncStep1 with everything it is missing — unless that
   * answer is bigger than the cap the server announced, or at least as big as
   * a frame the server has already refused.
   *
   * Without the checks one oversized write ends the session in two rounds with
   * nothing to show for it: the 1009 drops the connection, the reconnect's
   * SyncStep1 draws the server's own SyncStep1, and answering it re-ships the
   * very bytes that were just refused — a second 1009, terminal, and no word
   * about what was too big. The wire carries one y-protocols message per frame
   * (so a large answer cannot be split across frames the server would
   * reassemble), which leaves refusing to write it, and SAYING SO, as the only
   * honest move.
   *
   * The ANNOUNCED cap (the server's limits frame) is consulted first: it is the
   * server's own number, checked with the server's own comparison (strictly
   * larger is refused). A server that announces nothing leaves the LEARNED
   * bound, which is deliberately porous — it is the largest frame we wrote on
   * the refused connection, not the server's real cap, so a frame between the
   * two still ships and still draws the second 1009 through the ordinary path.
   * It is a loop-breaker, not a limit oracle.
   *
   * An answer that ships is what clears the bound and the 1009 count: the
   * stranded bytes either went out or were refused here, and either way the
   * memory has done its job.
   * @param socket - the connection it arrived on
   * @param stateVector - what the server says it already has
   */
  const answerResync = (socket: WebSocketLike, stateVector: Uint8Array): void => {
    const bytes = encode({ type: 'syncStep2', update: yjs.encodeStateAsUpdate(stateVector) });
    const announced = state.announcedMaxBytes;

    if (announced !== null && bytes.byteLength > announced) {
      terminate('oversized-update', {
        reason:
          `${docId} cannot be sent: answering the server's resync takes ${bytes.byteLength} bytes, ` +
          `and the server takes at most ${announced} bytes per message`,
      });

      return;
    }

    const refused = state.refusedFrameBytes;

    if (refused !== null && bytes.byteLength >= refused) {
      terminate('oversized-update', {
        reason:
          `${docId} cannot be sent: answering the server's resync takes ${bytes.byteLength} bytes, ` +
          `and it already refused a frame of ${refused} bytes as too big`,
      });

      return;
    }

    sendBytes(socket, bytes);
    state.refusedFrameBytes = null;
    state.oversizedSinceSync = 0;
  };

  /**
   * Drops the document that holds a refused write, just before the room's
   * whole copy is applied. Only on the SyncStep2 that answers an empty state
   * vector (see `onopen`): any other one is a diff, and the copy would have holes.
   *
   * The seam is hooked again: the reset builds a new Awareness, and the old
   * subscription would stay on the dead one.
   * @param origin - this generation's origin object
   */
  const rebuildFromRoom = (origin: ProviderOrigin): void => {
    state.rebuild = false;
    state.wholeRoomOwed = false;
    state.unhookDoc?.();
    state.unhookAwareness?.();
    (yjs.rebuildFromRoom ?? yjs.resetForRelineage)();
    hookSeam(origin);
  };

  /**
   * Runs one presence frame, dropping it if it throws. Never terminal: the
   * server relays awareness after reading only the client count, so a
   * malformed frame from any pass-holder would otherwise end every other
   * member's session — and a host listener that throws on the peer list rides
   * this same path. Nothing later depends on a presence frame, so a drop
   * stalls nothing.
   * @param apply - the presence work to run
   */
  const dropOnThrow = (apply: () => void): void => {
    try {
      apply();
    } catch (thrown) {
      logLabeled(`collaboration dropped a presence frame for ${docId}`, 'warn', thrown);
    }
  };

  /**
   * Handles one validated frame on a negotiated connection. Only the doc
   * frames may end the session by throwing (see the `onmessage` catch).
   * @param socket - the connection it arrived on
   * @param origin - this generation's origin object
   * @param frame - the decoded frame
   */
  const handleFrame = (socket: WebSocketLike, origin: ProviderOrigin, frame: SyncWireFrame): void => {
    switch (frame.type) {
      case 'syncStep2':
        if (state.gap !== null && !state.rebuild && (state.copyAsked || state.wholeRoomOwed)) {
          state.copyTimer = clearTimer(state.copyTimer);
          state.copyAsked = false;
          state.wholeRoomOwed = false;
          state.room = [frame.update];
          markSynced();
          void takeRoom();
          break;
        }
        if (state.wholeRoomOwed) {
          rebuildFromRoom(origin);
        }
        yjs.applyRemoteUpdate(frame.update, origin);
        markSynced();
        break;
      case 'update':
        state.room?.push(frame.update);
        yjs.applyRemoteUpdate(frame.update, origin);
        break;
      case 'syncStep1':
        if (state.protocol === 'v2') {
          handleResync(frame.stateVector);
        } else {
          answerResync(socket, frame.stateVector);
        }
        break;
      case 'awareness':
        dropOnThrow(() => yjs.applyAwarenessUpdate(frame.update, origin));
        break;
      case 'queryAwareness':
        dropOnThrow(() => scheduleAwareness(true));
        break;
      case 'permissionDenied':
        // Inert by design: the server simply drops a read-only member's writes,
        // and read-only arbitration is the Collaboration module's job.
        break;
      case 'control':
        // Handled before buffering; a repeat here would already have been validated.
        break;
      case 'limits':
        state.announcedMaxBytes = frame.maxMessageBytes;
        break;
      // blok-sync.v2 (packages/server/protocol/blok-sync-v2.md).
      case 'acknowledgement':
        handleAcknowledgement(frame);
        break;
      case 'rejection':
        handleRejection(frame);
        break;
      case 'operation':
        // Client → server only, and `onmessage` drops it before this; the case
        // stays so a new frame type cannot fall into a silent default.
        break;
      case 'activity':
        // Client → server only, same as `operation` — a server sending one is
        // misbehaving, and `onmessage` drops it before this anyway.
        break;
      case 'identities':
        // Presence-adjacent, same as awareness: a throw here must not end
        // the session over a peer list.
        dropOnThrow(() => options.onVerifiedIdentities?.(frame.identities));
        break;
      case 'access':
        handleAccess(frame.write);
        break;
    }
  };

  /**
   * Validates the server's first frame, then opens the connection for business.
   * @param socket - the connection it arrived on
   * @param origin - this generation's origin object
   * @param tag - the announced working-set tag
   */
  const handleControl = (socket: WebSocketLike, origin: ProviderOrigin, tag: WorkingSetTag): void => {
    state.handshakeTimer = clearTimer(state.handshakeTimer);

    if (tag.format !== SUPPORTED_FORMAT) {
      terminate('unsupported-format', { reason: `${docId} is stored in format ${tag.format}` });

      return;
    }

    // Lineage only: epoch is captured but never compared here — epoch counts
    // resets, and a peer that missed one still recognises the lineage it holds.
    if (state.lineage !== null && state.lineage !== tag.lineage) {
      // Close first: this connection is negotiated against the history we are
      // about to drop, and the reconnect re-does the handshake from empty.
      teardownGeneration(true);
      relineage(undefined, `${docId} was reset; its history is not ours`);

      return;
    }

    state.lineage = tag.lineage;
    state.tag = tag;
    // Read from the socket, not inferred from the offers: a proxy or an older
    // server may select nothing at all, and that is v1.
    state.protocol = socket.protocol === SYNC_SUBPROTOCOL_V2 ? 'v2' : 'v1';

    // A repeat control frame on a live connection must not hook the seam twice —
    // that would broadcast every local edit once per hook.
    if (state.phase === 'ready') {
      return;
    }

    state.phase = 'ready';
    state.mayWrite = true;

    hookSeam(origin);

    // A reader who never touches the keyboard is still activity: opening the
    // document is proof enough, budgeted across reconnects by sendActivityOnHandshake.
    sendActivityOnHandshake();

    const buffered = state.buffered;

    state.buffered = [];

    for (const frame of buffered) {
      // A refused resync answer ends the session by RETURNING, not by throwing,
      // so the loop has to notice: the rest of the buffer belongs to a
      // connection that no longer exists, and applying a syncStep2 from it
      // would report 'connected' after 'error' — un-latching a terminal state
      // the module treats as the provider's last word.
      if (state.phase !== 'ready') {
        break;
      }

      handleFrame(socket, origin, frame);
    }

    // Everything below belongs to a LIVE connection, and the drain may have
    // ended this one — arming a deadline on a terminated provider would raise
    // it from the dead ten seconds later.
    if (state.phase !== 'ready') {
      return;
    }

    // Re-announce our own presence to a server that has never heard it.
    if (yjs.getAwarenessStates().size > 0) {
      state.awarenessJoin = true;
      scheduleAwareness(false);
    }

    // AFTER the drain: a buffered SyncStep2 completes the sync right here, and
    // `markSynced` is what disarms this. Validating a control frame is not a
    // sync — nothing else re-arms a deadline once the handshake timer is
    // cleared, so without this the client sits in `connecting` forever when the
    // first sync never lands: read-only, empty, no reconnect, and no degrade
    // view (that runs on offline/error only).
    // Distinct from the phase guard above: a drain that COMPLETED the sync
    // leaves the phase 'ready', so only this check stops a deadline being armed
    // on a connection that is already live.
    if (!state.synced) {
      state.firstSyncTimer = setTimeout(() => {
        state.firstSyncTimer = null;
        state.firstSyncsMissed += 1;
        teardownGeneration(true);

        // Offline, not terminal: the control frame PROVED this is a Blok sync
        // endpoint, so silence after it is a server fault that may heal — the
        // same reading as a dropped connection, and it shows the degrade view.
        scheduleReconnect(undefined, `${docId} validated the handshake but sent no first sync`);
      }, handshakeTimeoutMs * 2 ** Math.min(state.firstSyncsMissed, MAX_FIRST_SYNC_DOUBLINGS));
    }
  };

  /**
   * Holds one frame that arrived before the control frame.
   *
   * At the cap the connection is DROPPED rather than the frame: Yjs parks every
   * later update on a missing dependency, so a silent drop leaves a document
   * that stalls with nothing to show for it. The reconnect re-does the handshake
   * from a state vector, which the server answers whole — the stall heals.
   * @param frame - the frame to hold until the control frame validates
   */
  const bufferInbound = (frame: SyncWireFrame): void => {
    if (state.buffered.length >= MAX_BUFFERED_INBOUND) {
      teardownGeneration(true);
      scheduleReconnect(undefined, `${docId} sent more than ${MAX_BUFFERED_INBOUND} frames before its control frame`);

      return;
    }

    state.buffered.push(frame);
  };

  /**
   * Applies the close-code policy. The counters here run since the last
   * proof that clears them — a completed sync for the ticket count
   * ({@link markSynced}), a shipped resync answer for the size count and the
   * refused-frame bound beside it ({@link answerResync}). An unrelated close
   * in between (a dropped connection, a restart) says nothing about whether
   * the ticket is accepted or our frames fit, and clearing the count on one
   * let a flapping server hide a permanently rejected ticket forever.
   * @param code - the WebSocket close code
   * @param reason - the close reason, for the status detail
   */
  const handleClose = (code: number, reason: string): void => {
    teardownGeneration(false);

    if (code === CLOSE_MESSAGE_TOO_BIG) {
      state.oversizedSinceSync += 1;

      // The close names no frame, so the largest one we wrote is the estimate.
      // `> 0` is load-bearing: a 1009 on a connection we never wrote to says
      // nothing about our frames, and a bound of zero would refuse every
      // resync answer for the rest of the session.
      if (state.largestSentBytes > 0) {
        state.refusedFrameBytes = Math.min(state.refusedFrameBytes ?? Infinity, state.largestSentBytes);
      }
    }

    if (code === CLOSE_UNAUTHORIZED) {
      state.unauthorizedSinceSync += 1;
    }

    const terminalError = TERMINAL_CLOSE_CODES[code];

    if (terminalError !== undefined) {
      terminate(terminalError, { code, reason });

      return;
    }

    if (code === CLOSE_LINEAGE_RESET) {
      relineage(code, reason);

      return;
    }

    if (code === CLOSE_UNAUTHORIZED && state.unauthorizedSinceSync > 1) {
      terminate('unauthorized', { code, reason });

      return;
    }

    if (code === CLOSE_MESSAGE_TOO_BIG && state.oversizedSinceSync > 1) {
      terminate('oversized-update', { code, reason });

      return;
    }

    if (code === CLOSE_UNAUTHORIZED) {
      state.forceTicketRefresh = true;
    }

    scheduleReconnect(code, reason);
  };

  /**
   * The control frame never came — the socket never opened, or it opened and
   * the server sent nothing.
   *
   * Retried like any other transient failure rather than ended outright: this
   * is an inference from silence, not the server's verdict, and a cold start or
   * a buffering proxy is indistinguishable from an endpoint that does not speak
   * the protocol. A server that refuses the connection altogether is retried
   * forever, so a merely SLOW one must not lose the session in ten seconds.
   * Only a run of them says the endpoint is wrong.
   */
  const handleHandshakeTimeout = (): void => {
    state.handshakeTimeoutsSinceSync += 1;

    const reason = `${url} sent no control frame`;

    if (state.handshakeTimeoutsSinceSync >= MAX_HANDSHAKE_TIMEOUTS_SINCE_SYNC) {
      terminate('handshake-timeout', { reason });

      return;
    }

    teardownGeneration(true);
    scheduleReconnect(undefined, reason);
  };

  /**
   * Attaches the transport for one generation and sends the ONLY frame that may
   * precede the control frame.
   * @param generation - the generation this socket belongs to
   * @param token - the connection ticket, if the host mints them
   */
  const openSocket = (generation: number, token: string | null): void => {
    const offers = subprotocolOffers(options.outbox, options.onWriteAccess !== undefined);
    const protocols = token === null ? offers : [...offers, token];

    // The try covers the factory call ALONE: a throw while attaching handlers
    // would leave a half-wired socket in `state`, which is the strand this
    // guards against in the first place.
    const attempt = ((): { socket: WebSocketLike } | { failure: string } => {
      try {
        return { socket: socketFactory(url, protocols) };
      } catch (thrown) {
        return { failure: thrown instanceof Error ? thrown.message : `${url} could not be opened` };
      }
    })();

    if (!('socket' in attempt)) {
      // A factory that throws (CSP, a bad URL, an exhausted transport) is a
      // FAILED CONNECTION, not a dead provider — same recovery as a ticket that
      // could not be minted. Without this the reconnect timer's callback throws,
      // the phase stays 'connecting', and `connect()` refuses forever.
      state.phase = 'offline';
      scheduleReconnect(undefined, attempt.failure);

      return;
    }

    const socket = attempt.socket;
    const origin: ProviderOrigin = { provider: 'blok-collab' };

    socket.binaryType = 'arraybuffer';
    state.socket = socket;
    state.origin = origin;
    state.phase = 'awaiting-control';
    state.buffered = [];
    state.largestSentBytes = 0;
    // Per connection: the cap belongs to the server that announced it, and the
    // next connection may reach a different one. It re-learns from the next
    // limits frame; a server that sends none leaves the learned-bound fallback.
    state.announcedMaxBytes = null;

    // Armed at creation, not at `onopen`: browsers put no deadline on the
    // opening handshake, so a server that accepts the TCP connection and never
    // completes the upgrade would otherwise park the client in `connecting`
    // for good.
    state.handshakeTimer = setTimeout(() => {
      state.handshakeTimer = null;
      handleHandshakeTimeout();
    }, handshakeTimeoutMs);

    socket.onopen = (): void => {
      if (isStale(generation)) {
        return;
      }

      // A state vector carries no history, so it is safe before validation.
      // An empty one after a refusal: the answer is then the whole room.
      state.wholeRoomOwed = state.rebuild || state.gap !== null;
      send(socket, { type: 'syncStep1', stateVector: state.wholeRoomOwed ? EMPTY_STATE_VECTOR : yjs.getStateVector() });
    };

    socket.onmessage = (event): void => {
      if (isStale(generation)) {
        return;
      }

      try {
        const bytes = toBytes(event.data);
        const frame = bytes === null ? null : decode(bytes);

        // `unknown` is forward compatibility; `malformed` is a frame we refuse to
        // guess at; `operation` is a client→server frame a server has no
        // business sending; `activity` is client→server only, symmetrically.
        // None of these is worth buffering: buffering counts toward
        // MAX_BUFFERED_INBOUND, and a peer sending 64+ would force a teardown
        // and a reconnect over frames nothing here acts on.
        if (
          frame === null || frame.type === 'unknown' || frame.type === 'malformed' ||
          frame.type === 'operation' || frame.type === 'activity'
        ) {
          return;
        }

        if (frame.type === 'control') {
          handleControl(socket, origin, frame.tag);

          return;
        }

        const beforeControl = state.phase === 'awaiting-control';

        // A v2 acknowledgement or rejection names a lineage the control frame
        // has not announced yet, so there is nothing to check it against.
        // `identities` before control is likewise moot: the room re-sends its
        // whole map right after control on every join (see `CollabRoom`), so
        // an earlier copy is redundant, not lost. All three DROPPED rather
        // than buffered: buffering would count them toward
        // MAX_BUFFERED_INBOUND, and a peer sending 64+ would force a teardown
        // and a reconnect over frames that mean nothing here.
        if (
          beforeControl &&
          (frame.type === 'acknowledgement' || frame.type === 'rejection' || frame.type === 'identities')
        ) {
          return;
        }

        if (beforeControl) {
          bufferInbound(frame);

          return;
        }

        handleFrame(socket, origin, frame);
      } catch (thrown) {
        // The seam could not materialise a DOC frame (presence frames are
        // dropped inside `handleFrame`). The same frame would throw again on a
        // retry, and skipping it parks every later update on the one that is
        // missing — so the document wedges either way. End the session
        // instead: an editor whose document never loaded must not look live.
        logLabeled(`collaboration could not apply a frame for ${docId}`, 'error', thrown);
        terminate('apply-failed', {
          reason: thrown instanceof Error ? thrown.message : `${docId} could not apply a frame`,
        });
      }
    };

    socket.onclose = (event): void => {
      if (isStale(generation)) {
        return;
      }

      handleClose(event.code, event.reason);
    };

    // A transport error is always followed by a close; the close handler decides.
    socket.onerror = (): void => undefined;
  };

  const openGeneration = (): void => {
    if (state.destroyed) {
      return;
    }

    // Words typed on the new connection would be moved out with the refused ones.
    if (rejoins && state.settingAside !== null) {
      void state.settingAside.then(() => {
        if (state.phase === 'offline' && state.reconnectTimer === null) {
          openGeneration();
        }
      });

      return;
    }

    state.generation += 1;
    state.phase = 'connecting';

    // At CONNECT, not at handshake: the seam drops setAwarenessField silently
    // while awareness is off, so presence set during the handshake window would
    // be lost. Idempotent, and still lazy — no provider means no Awareness.
    yjs.enableAwareness();

    const generation = state.generation;
    const forceRefresh = state.forceTicketRefresh;

    state.forceTicketRefresh = false;
    report('connecting');

    if (ticketSource === undefined) {
      openSocket(generation, null);

      return;
    }

    void ticketSource(forceRefresh ? { forceRefresh: true } : undefined).then(
      (token) => {
        if (isStale(generation)) {
          return;
        }

        openSocket(generation, token);
      },
      (error: unknown) => {
        if (isStale(generation)) {
          return;
        }

        state.phase = 'offline';
        scheduleReconnect(undefined, error instanceof Error ? error.message : 'the ticket could not be minted');
      }
    );
  };

  cycle.open = openGeneration;

  // Another tab's commit is the only outbox change this provider does not cause
  // itself; its own tab's appends are woken by `drain()` from the module.
  const unhookCommitted = options.outbox?.onCommitted(() => {
    checkOtherTabs();
    drain();
  }) ?? null;

  return {
    connect: (): void => {
      if (state.destroyed || state.phase === 'terminal') {
        return;
      }

      // Idempotent: a live or pending connection is left alone.
      if (state.phase !== 'idle' && state.phase !== 'offline') {
        return;
      }

      if (state.reconnectTimer !== null && !state.reportingOffline) {
        return;
      }

      state.reconnectTimer = clearTimer(state.reconnectTimer);
      openGeneration();
    },
    connectNow: (): CollaborationConnectResult => {
      if (state.destroyed || state.phase === 'terminal') {
        return 'stopped';
      }

      if (state.synced) {
        return 'connected';
      }

      // No timer after the first try: one runs, or starts by itself once the
      // edits that must leave the document are aside.
      if (state.phase !== 'idle' && state.reconnectTimer === null) {
        return 'running';
      }

      // `firstSyncsMissed` and `attempt` stay: they hold the waits reached so far.
      state.reconnectTimer = clearTimer(state.reconnectTimer);
      openGeneration();

      return 'started';
    },
    sendUnsent,
    announceDeparture: (): void => {
      announceDeparture();
    },
    sendActivity: (): boolean => sendActivity(),
    destroy: (): void => {
      if (state.destroyed) {
        return;
      }

      // Before the teardown unhooks the seam and closes the socket — the only
      // moment this client can still tell the room it is going.
      announceDeparture();

      // Set first: every continuation and every report checks it.
      state.destroyed = true;
      unhookCommitted?.();
      teardownGeneration(true);
      state.reconnectTimer = clearTimer(state.reconnectTimer);
      state.phase = 'terminal';
    },
    get status(): CollabStatus {
      return state.status;
    },
    get tag(): WorkingSetTag | null {
      return state.tag;
    },
    get protocol(): SessionProtocol {
      return state.protocol;
    },
    drain: (): void => {
      drain();
    },
  };
}
