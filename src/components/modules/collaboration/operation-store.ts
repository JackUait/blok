import * as Y from 'yjs';

import * as idb from './idb';
import type { HeldReplacement, QuarantineFilter, SessionProtocol, WorkingSetTag } from './types';

/**
 * Lineage is compared by EQUALITY and must look like the server's: 32 lower-hex
 * characters. Mirrors the pattern the wire codec validates with.
 */
const LINEAGE_PATTERN = /^[0-9a-f]{32}$/;

/** The only CRDT schema these stored updates can be replayed into. */
export const SUPPORTED_FORMAT = 2;

/** What an outbox row without a `format` field was written in: the build before the stamp. */
const UNSTAMPED_FORMAT = 1;

/**
 * A row that waits behind a refused change. Any number but the supported one:
 * a build that knows no held rows then quarantines the row and never sends it.
 * A server parks a change without its base and still acknowledges it.
 */
const HELD_FORMAT = 1002;

/** `meta` key that tells a tab, by its writer name, that one of its changes was refused. */
const refusedKey = (writer: string): string => `refused:${writer}`;

const tabLock = (writer: string): string => `blok-ops-tab:${writer.split('.')[0]}`;

/** Rows under one lineage before they are merged into a single update. */
const DEFAULT_COMPACTION_THRESHOLD = 500;

const META_STORE = 'meta';
const UPDATES_STORE = 'updates';
const OUTBOX_STORE = 'outbox';
const QUARANTINE_STORE = 'quarantine';
const META_KEY = 'meta';
const BY_OPERATION_ID = 'by-operation-id';

/** How many random bytes an operation id carries: 128 bits. */
const OPERATION_ID_BYTES = 16;

export type { SessionProtocol };

/**
 * The slice of the Web Locks API compaction needs. Injected so the caller can
 * supply one in an environment that has none — `navigator.locks` is absent in
 * jsdom and in older browsers.
 */
export interface OfflineCacheLocks {
  request: (
    name: string,
    options: { ifAvailable: boolean },
    callback: (lock: unknown) => Promise<void>
  ) => Promise<void>;
}

export interface OperationStoreOptions {
  /** Canonical server URL. */
  url: string;

  /** Document id. Two servers can host the same id with unrelated histories. */
  doc: string;

  /**
   * Opaque, stable partition for the signed-in identity. `null` puts the queue
   * in memory and opens no database at all.
   */
  offlineScope: string | null;

  /** Rows under one lineage before compaction merges them. */
  compactionThreshold?: number;

  /** Defaults to `navigator.locks` when the environment has it. */
  locks?: OfflineCacheLocks;
}

/**
 * Escapes one segment of the partition name, whose parts are joined with `|`.
 *
 * `%` MUST be escaped before `|`: the other order turns `a|b` and the literal
 * `a%7Cb` into the same string, so two partitions share one database.
 * @param segment - one of the url, doc or scope parts
 */
export const escapePartitionSegment = (segment: string): string =>
  segment.replace(/%/g, '%25').replace(/\|/g, '%7C');

/**
 * The store's own record of the session that wrote it. The write verdict,
 * headless origin, and protocol let a reload decide whether editing can start
 * and how to route local edits.
 */
export interface StoredSessionMeta {
  format: number;
  epoch: number;
  lineage: string;
  writeDenied: boolean;
  headlessDownload: boolean;
  protocol: SessionProtocol;
  savedAt: number;
}

/** An adoptable copy: the meta that gated it, its rows, and what is still owed. */
export interface StoredDocument {
  meta: StoredSessionMeta;
  updates: Uint8Array[];
  pendingOperations: number;
}

/** One local edit waiting for its acknowledgement. */
export interface PendingOperation {
  /** 32 lowercase hex characters. */
  operationId: string;
  lineage: string;
  /** The CRDT format the bytes were written in. The drain sends only its own. */
  format: number;
  localOrder: number;
  bytes: Uint8Array;
  createdAt: number;
}

export interface OperationStoreStats {
  pendingOperations: number;
  pendingBytes: number;
  quarantinedOperations: number;
  appendInFlight: boolean;

  /**
   * Offline was asked for and the database could not be opened. The queue runs
   * in memory so the tab's work survives until it is exported, but nothing in
   * it is durable, so nothing in it is sendable either. False in memory mode by
   * consent (`offlineScope: null`), which drains like any other queue.
   */
  storageUnavailable: boolean;

  /**
   * A write failed after the store was open, so an update the document already
   * shows is not in the cache. Every append is refused until `clearAdoptable()`
   * has dropped the copy; the caller blocks editing and offers a recovery
   * export. A rejected append says the same thing once — this says it whenever
   * asked, and without matching on an error message.
   */
  updateLost: boolean;
}

export interface OperationStore {
  /** Opens the database and returns what is adoptable, or null. */
  open: () => Promise<StoredDocument | null>;

  /**
   * Records a VALIDATED control frame — the gate every adoption goes through.
   *
   * `snapshot` seeds the lineage's history in the SAME call, because rows can
   * only be stamped once the meta names a lineage.
   */
  recordSession: (
    tag: WorkingSetTag,
    writeDenied: boolean,
    protocol: SessionProtocol,
    snapshot?: Uint8Array,
    signal?: AbortSignal,
    headlessDownload?: boolean
  ) => Promise<void>;

  /** Local edit on a v2 session: one transaction writes `updates` + `outbox`. */
  appendLocal: (update: Uint8Array) => Promise<PendingOperation>;

  /** Local edit on a v1 session: `updates` only, no outbox row, no receipt. */
  appendCached: (update: Uint8Array) => Promise<void>;

  /** Inbound server update: `updates` only. */
  appendRemote: (update: Uint8Array) => Promise<void>;

  oldestPending: () => Promise<PendingOperation | null>;

  /** See `CollabOutbox.unsent`. */
  unsent: () => PendingOperation[];

  /** Resolves on transaction completion; an aborted delete keeps the row. */
  acknowledge: (operationId: string) => Promise<void>;

  /**
   * One transaction: every outbox row of `lineage` plus the recovery snapshot
   * move to `quarantine`. Returns the number of quarantined outbox rows.
   * With `keepFormat`, rows written in that format stay and the session is kept.
   */
  quarantineLineage: (
    lineage: string,
    reason: string,
    snapshot: Uint8Array,
    filter?: QuarantineFilter
  ) => Promise<number>;

  /** See `CollabOutbox.refuseOne`. Also drops the cached copy, which holds the refused change. */
  refuseOne: (operationId: string, reason: string, snapshot: Uint8Array | null) => Promise<boolean>;

  /** See `CollabOutbox.heldRows`. */
  heldRows: () => PendingOperation[];

  /** See `CollabOutbox.replaceHeld`. */
  replaceHeld: (replacements: readonly HeldReplacement[], reason: string) => Promise<void>;

  /** See `CollabOutbox.wasRefusedElsewhere`. */
  wasRefusedElsewhere: () => Promise<Uint8Array | null>;

  stats: () => Promise<OperationStoreStats>;

  /**
   * Payload-free hint that another tab committed a change. Listeners must
   * re-read; the hint is lossy by design.
   */
  onCommitted: (listener: () => void) => () => void;

  /** Drops `updates` and `meta`. Never touches `outbox` or `quarantine`. */
  clearAdoptable: () => Promise<void>;

  close: () => Promise<void>;
}

/** What an `updates` row carries: the bytes, and the lineage they belong to. */
interface CachedRow {
  lineage: string;
  bytes: Uint8Array;
}

/** Carries the reason a transaction was aborted out to the awaiting caller. */
interface Failure {
  error?: unknown;
}

/**
 * Normalizes what storage hands back into update bytes yjs will accept.
 *
 * `instanceof Uint8Array` is NOT enough: a structured-clone deserializer may
 * build the view in another realm, where the constructor is a different object
 * and the check is false for a genuine byte array.
 * @param value - a `bytes` field straight out of IndexedDB
 */
const toBytes = (value: unknown): Uint8Array | null => {
  if (value instanceof Uint8Array) {
    return value;
  }

  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }

  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }

  return null;
};

/**
 * Whether yjs can decode these bytes.
 *
 * A full struct walk, not `Y.mergeUpdates([bytes])`, which hands a single
 * update back untouched.
 * @param bytes - a row's bytes
 */
const isReplayable = (bytes: Uint8Array): boolean => {
  try {
    Y.decodeUpdate(bytes);

    return true;
  } catch {
    return false;
  }
};

/**
 * Whether a stored meta can be replayed into this client's document. Format,
 * lineage and protocol are all checked on the way OUT: another tab running a
 * different build writes into the same database.
 * @param value - the stored meta record, straight out of IndexedDB
 */
const toAdoptableMeta = (value: unknown): StoredSessionMeta | null => {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const { format, epoch, lineage, writeDenied, headlessDownload, protocol, savedAt } = value as Record<string, unknown>;

  if (format !== SUPPORTED_FORMAT || typeof lineage !== 'string' || !LINEAGE_PATTERN.test(lineage)) {
    return null;
  }

  if (protocol !== 'v1' && protocol !== 'v2') {
    return null;
  }

  return {
    format,
    epoch: typeof epoch === 'number' ? epoch : 0,
    lineage,
    writeDenied: writeDenied === true,
    headlessDownload: headlessDownload === true,
    protocol,
    savedAt: typeof savedAt === 'number' ? savedAt : 0,
  };
};

/**
 * Rebuilds one outbox row, or null when it is not one this build wrote.
 * @param key - the row's auto-increment key, which IS its localOrder
 * @param value - the stored row
 */
const toPendingOperation = (key: IDBValidKey, value: unknown): PendingOperation | null => {
  if (typeof key !== 'number' || typeof value !== 'object' || value === null) {
    return null;
  }

  const { operationId, lineage, format, bytes, createdAt } = value as Record<string, unknown>;
  const payload = toBytes(bytes);

  if (typeof operationId !== 'string' || typeof lineage !== 'string' || payload === null) {
    return null;
  }

  // Never null for a missing format: a null head row would hide every row behind it.
  return {
    operationId,
    lineage,
    format: typeof format === 'number' ? format : UNSTAMPED_FORMAT,
    localOrder: key,
    bytes: payload,
    createdAt: typeof createdAt === 'number' ? createdAt : 0,
  };
};

/** Which tab wrote a stored row; null for a build that did not say. */
const writerOf = (value: unknown): string | null => {
  const writer = typeof value === 'object' && value !== null ? (value as Record<string, unknown>).writer : undefined;

  return typeof writer === 'string' ? writer : null;
};

/** One CSPRNG-drawn 128-bit id, lowercase hex. Never regenerated on retry. */
const newOperationId = (): string => {
  const bytes = new Uint8Array(OPERATION_ID_BYTES);

  crypto.getRandomValues(bytes);

  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

/** `abort()` throws once a transaction has finished or already aborted itself. */
const abortQuietly = (transaction: IDBTransaction): void => {
  try {
    transaction.abort();
  } catch {
    // Already finished: nothing left to roll back.
  }
};

/**
 * One IndexedDB read as a typed promise. Rejects with the request's own error.
 * @param request - the request to await
 */
const read = <T>(request: IDBRequest<T>): Promise<T> => new Promise<T>((resolve, reject) => {
  request.addEventListener('success', () => resolve(request.result));
  request.addEventListener('error', () => reject(request.error ?? new Error('the IndexedDB request failed')));
});

/**
 * Runs one batch of requests and resolves when the TRANSACTION COMMITS — never
 * on request success. This is the whole durability rule: an operation that
 * resolved on request success has not reached disk, and sending it would let
 * the outbox claim work it could lose on a crash.
 *
 * `issue` creates every request synchronously — awaiting one before issuing the
 * next lets the transaction go inactive. Anything that throws on the way in (or
 * inside a cursor callback, through `fail`) aborts the batch by hand, because
 * requests already queued would otherwise still auto-commit.
 * @param transaction - the transaction the batch runs on
 * @param issue - creates the requests, in order
 */
const commitTogether = async (
  transaction: IDBTransaction,
  issue: (fail: (error: unknown) => void) => void
): Promise<void> => {
  const failure: Failure = {};
  const settled = new Promise<void>((resolve, reject) => {
    const rejectWith = (): void => {
      reject(failure.error ?? transaction.error ?? new Error('the IndexedDB transaction did not commit'));
    };

    transaction.addEventListener('complete', () => resolve());
    transaction.addEventListener('abort', rejectWith);
    transaction.addEventListener('error', rejectWith);
  });

  const fail = (error: unknown): void => {
    failure.error = error;
    abortQuietly(transaction);
  };

  try {
    issue(fail);
  } catch (error) {
    fail(error);
  }

  await settled;
};

/**
 * Commits a batch that asks for nothing more. Otherwise the commit waits until
 * the page has heard of every success, which a page being left may never do.
 * @param transaction - the transaction, with all its requests made
 */
const commitNow = (transaction: IDBTransaction): void => {
  const { commit }: { commit?: () => void } = transaction;

  // Old browsers have no `commit`.
  commit?.call(transaction);
};

/**
 * The lock manager to compact under, or null when the environment has none.
 * @param supplied - a lock manager the caller injected
 */
const resolveLocks = (supplied: OfflineCacheLocks | undefined): OfflineCacheLocks | null => {
  if (supplied !== undefined) {
    return supplied;
  }

  const manager = typeof navigator === 'undefined'
    ? undefined
    : (navigator as Navigator & { locks?: LockManager }).locks;

  if (manager === undefined) {
    return null;
  }

  return {
    request: async (name, options, callback) => {
      await manager.request(name, options, callback);
    },
  };
};

/**
 * The collaboration operation store: the offline cache and the durable outbox
 * that makes an exact acknowledgement possible.
 *
 * Three rules carry the design.
 *
 * METADATA IS THE GATE. Rows alone are never adoptable — meta is written only
 * after a control frame validated, so a session that never reached the server
 * cannot fabricate a copy that later boots EDITABLE.
 *
 * EVERY ROW IS STAMPED WITH ITS LINEAGE. A reset mints a new lineage, and rows
 * from the old one are not this document's history.
 *
 * A WRITE RESOLVES ON COMMIT. Every method here awaits
 * `IDBTransaction.oncomplete`, so an operation is offered for sending only once
 * it would survive a crash.
 * @param options - what to store, and where
 */
export const createOperationStore = (options: OperationStoreOptions): OperationStore => {
  const dbName = `blok-ops-${escapePartitionSegment(options.url)}|${escapePartitionSegment(options.doc)}|${escapePartitionSegment(options.offlineScope ?? '')}`;
  const threshold = options.compactionThreshold ?? DEFAULT_COMPACTION_THRESHOLD;
  const locks = resolveLocks(options.locks);

  const state: {
    db: IDBDatabase | null;
    channel: BroadcastChannel | null;
    lineage: string | null;
    protocol: SessionProtocol | null;
    rows: number;
    memory: PendingOperation[];
    /** This tab's edits without an acknowledgement, from before they are stored. */
    own: PendingOperation[];
    /** Rows of a closed tab that this one took over, to hold with its own. */
    takenOver: PendingOperation[];
    /** A change of this tab was refused: its rows wait for `replaceHeld`. */
    holding: boolean;
    /** Names this tab's rows. A new name after each refusal, so a late row of the old document is told apart. */
    writer: string;
    writers: number;
    /** Writers whose later rows may build on a refused change. */
    refusedWriters: Set<string>;
    /** Lets go of the lock that says this tab is open. */
    leaveTab: (() => void) | null;
    /** The outbox starts with a row from before this tab, or nobody looked yet. */
    olderWaits: boolean;
    /** Bytes of each outbox row by its key, null for a row that is not an edit. A stored row never changes. */
    sizes: Map<IDBValidKey, number | null>;
    memoryOrder: number;
    memoryQuarantined: number;
    retained: PendingOperation[];
    appends: number;
    poisoned: boolean;
    storageUnavailable: boolean;
    closed: boolean;
    queue: Promise<unknown>;
    listeners: Set<() => void>;
  } = {
    db: null,
    channel: null,
    lineage: null,
    protocol: null,
    rows: 0,
    memory: [],
    own: [],
    takenOver: [],
    holding: false,
    writer: newOperationId(),
    writers: 0,
    refusedWriters: new Set(),
    leaveTab: null,
    olderWaits: true,
    sizes: new Map(),
    memoryOrder: 0,
    memoryQuarantined: 0,
    retained: [],
    appends: 0,
    poisoned: false,
    storageUnavailable: false,
    closed: false,
    queue: Promise.resolve(),
    listeners: new Set(),
  };

  /**
   * Runs one write after the last, and hands its outcome back to the caller.
   * Serial, because appends stamp rows with the lineage a `recordSession` sets.
   * @param work - the write to run
   */
  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const result = state.queue.then(work);

    state.queue = result.catch(() => undefined);

    return result;
  };

  /** Tells the other tabs that something committed. Never notifies this one. */
  const notify = (): void => {
    state.channel?.postMessage(1);
  };

  /**
   * The lineage local edits are stamped with.
   *
   * There is none only before the first sync or a cache adoption, and editing
   * is blocked until then — so this is impossible by construction upstream and
   * throws rather than dropping the edit. The old cache dropped it silently.
   */
  const requireLineage = (): string => {
    if (state.poisoned) {
      throw new Error('Blok collaboration: an update was lost, so editing stays blocked until the cache is dropped');
    }

    if (state.lineage === null) {
      throw new Error('Blok collaboration: a local edit arrived before the session named a lineage');
    }

    return state.lineage;
  };

  /** Holds a lock for as long as this tab is open, so another tab knows whose rows still have an owner. */
  const enterTab = (): void => {
    if (state.leaveTab !== null || locks === null) {
      return;
    }

    const left = new Promise<void>((resolve) => {
      state.leaveTab = resolve;
    });

    void locks.request(tabLock(state.writer), { ifAvailable: true }, () => left).catch(() => undefined);
  };

  /** Whether the tab behind a writer name is still open. Without locks nobody can say, so it counts as closed. */
  const isTabOpen = async (writer: string): Promise<boolean> => {
    if (locks === null) {
      return false;
    }

    const answer = { open: false };

    await locks.request(tabLock(writer), { ifAvailable: true }, async (lock) => {
      answer.open = lock === null;
    });

    return answer.open;
  };

  /** The writers for which `isTabOpen` says no. */
  const closedAmong = async (writers: Iterable<string>): Promise<Set<string>> => {
    const closed = new Set<string>();

    for (const writer of new Set(writers)) {
      if (writer.split('.')[0] !== state.writer.split('.')[0] && !(await isTabOpen(writer))) {
        closed.add(writer);
      }
    }

    return closed;
  };

  const quarantineRow = (store: IDBObjectStore, row: PendingOperation, reason: string, bytes = row.bytes): void => {
    store.add({
      kind: 'operation',
      lineage: row.lineage,
      reason,
      operationId: row.operationId,
      localOrder: row.localOrder,
      bytes,
      quarantinedAt: Date.now(),
    });
  };

  /**
   * Walks every outbox row inside one transaction.
   * @param store - the outbox of that transaction
   * @param fail - aborts it
   * @param visit - sees one row; writes must be issued before it returns
   * @param done - runs once behind the last row
   */
  const walkRows = (
    store: IDBObjectStore,
    fail: (error: unknown) => void,
    visit: (row: PendingOperation, cursor: IDBCursorWithValue) => void,
    done: () => void = () => undefined
  ): void => {
    const walk = store.openCursor();

    walk.onsuccess = () => {
      try {
        const cursor = walk.result;

        if (cursor === null) {
          done();

          return;
        }

        const row = toPendingOperation(cursor.key, cursor.value);

        if (row !== null) {
          visit(row, cursor);
        }
        cursor.continue();
      } catch (error) {
        fail(error);
      }
    };
  };

  /** Rows a closed tab left held can no longer be written anew: only it had the document. */
  const sweepHeld = async (db: IDBDatabase): Promise<void> => {
    const [reading] = idb.transact(db, [OUTBOX_STORE], 'readonly');
    const pairs = await idb.getAllKeysValues(reading);
    const held = pairs.filter(({ v }) => (v as { format?: unknown } | null)?.format === HELD_FORMAT);

    if (held.length === 0) {
      return;
    }

    const closed = await closedAmong(held.flatMap(({ v }) => writerOf(v) ?? []));
    const [outboxStore, quarantineStore, metaStore] = idb.transact(db, [OUTBOX_STORE, QUARANTINE_STORE, META_STORE]);

    await commitTogether(outboxStore.transaction, (fail) => {
      walkRows(outboxStore, fail, (row, cursor) => {
        const writer = writerOf(cursor.value);

        if (row.format === HELD_FORMAT && (writer === null || closed.has(writer))) {
          quarantineRow(quarantineStore, row, 'refused-before-reload');
          cursor.delete();
        }
      });
      closed.forEach((writer) => metaStore.delete(refusedKey(writer)));
    });
  };

  /** Forgets the session. Editing resumes at the next `recordSession`. */
  const dropSession = (): void => {
    state.lineage = null;
    state.protocol = null;
  };

  /**
   * A storage failure leaves a hole in the history, and the hole OUTLIVES the
   * session that made it: the lineage goes, and the next `recordSession` must
   * not bring editing back. Yjs integration needs per-client clock continuity,
   * so every later struct from this client depends on the lost one — and
   * `Y.decodeUpdate` validates structure, not dependencies, so nothing
   * downstream would ever notice. Only dropping the cached copy clears it —
   * and no later `recordSession` hands the lineage back, so the remote path,
   * which reads the lineage directly, stays shut too.
   */
  const poison = (): void => {
    dropSession();
    state.poisoned = true;
  };

  /** A closed store has no database; without this it would look like memory mode. */
  const requireOpen = (): void => {
    if (state.closed) {
      throw new Error('Blok collaboration: the operation store is closed');
    }
  };

  /**
   * Rows currently stored under one lineage, with their keys. A row under
   * another lineage is a stranger. A row under THIS lineage that yjs cannot
   * decode is reported apart: the copy it belongs to has a hole in it.
   * @param store - the updates object store to read
   * @param under - the lineage to match
   */
  const rowsUnder = async (
    store: IDBObjectStore,
    under: string
  ): Promise<{ keys: IDBValidKey[]; bytes: Uint8Array[]; strangers: IDBValidKey[]; undecodable: number }> => {
    const keys: IDBValidKey[] = [];
    const bytes: Uint8Array[] = [];
    const strangers: IDBValidKey[] = [];
    const counter = { undecodable: 0 };

    for (const pair of await idb.getAllKeysValues(store)) {
      const key = pair.k;
      const row = pair.v as Partial<CachedRow> | null;
      const rowBytes = toBytes(row?.bytes);

      if (row?.lineage !== under) {
        strangers.push(key);
      } else if (rowBytes !== null && isReplayable(rowBytes)) {
        keys.push(key);
        bytes.push(rowBytes);
      } else {
        counter.undecodable += 1;
        strangers.push(key);
      }
    }

    return {
      keys,
      bytes,
      strangers,
      undecodable: counter.undecodable,
    };
  };

  /**
   * Merges every `updates` row under the current lineage into one. Reads and
   * writes ONLY that store: an outbox row is a distinct durable operation, and
   * merging or sweeping one would destroy the receipt it is waiting for.
   *
   * The one non-idempotent sequence here — read, merge, write, delete — which
   * is why it is the only thing that takes a lock. The merged row is written
   * BEFORE the originals are deleted: a crash in between leaves a duplicate,
   * which CRDT updates absorb, while the other order loses history.
   */
  const compactUnderLock = async (): Promise<void> => {
    const current = state.lineage;
    const db = state.db;

    if (db === null || current === null) {
      return;
    }

    const [readStore] = idb.transact(db, [UPDATES_STORE], 'readonly');
    const { keys, bytes } = await rowsUnder(readStore, current);

    if (bytes.length < 2) {
      state.rows = bytes.length;

      return;
    }

    const merged = Y.mergeUpdates(bytes);
    const [writeStore] = idb.transact(db, [UPDATES_STORE]);

    await commitTogether(writeStore.transaction, () => {
      writeStore.add({
        lineage: current,
        bytes: merged,
      });
    });

    const [deleteStore] = idb.transact(db, [UPDATES_STORE]);

    await commitTogether(deleteStore.transaction, () => {
      keys.forEach((key) => deleteStore.delete(key));
    });

    state.rows = 1;
  };

  /**
   * Compacts, under the Web Lock when there is one. A lock held by another tab
   * means that tab is compacting: skipping costs nothing, because rows are only
   * ever merged, never dropped.
   */
  const compact = async (): Promise<void> => {
    if (locks === null) {
      await compactUnderLock();

      return;
    }

    await locks.request(`blok-ops-compact-${dbName}`, { ifAvailable: true }, async (lock) => {
      if (lock === null) {
        return;
      }

      await compactUnderLock();
    });
  };

  /** Compacts when the threshold is due. Never fails an append: rows only merge. */
  const compactIfDue = async (): Promise<void> => {
    if (state.rows < threshold) {
      return;
    }

    try {
      await compact();
    } catch {
      // Retried on the next append.
    }
  };

  /**
   * Stores one update in `updates` alone — a v1 local edit or an inbound one.
   * @param db - the open database
   * @param lineage - the stamp for the row
   * @param update - the bytes to store
   */
  const writeCacheRow = async (db: IDBDatabase, lineage: string, update: Uint8Array): Promise<void> => {
    const [store] = idb.transact(db, [UPDATES_STORE]);

    await commitTogether(store.transaction, () => {
      store.add({
        lineage,
        bytes: update,
      });
      commitNow(store.transaction);
    });

    state.rows += 1;
  };

  /**
   * The cache row and the outbox row for one v2 local edit, in ONE transaction:
   * a document that renders an edit it cannot send, or sends one it cannot
   * render, is the split-brain this pairing exists to prevent.
   * @param db - the open database
   * @param operation - the operation to store, without its localOrder
   */
  const writeLocalRows = async (db: IDBDatabase, operation: PendingOperation): Promise<number> => {
    const [updatesStore, outboxStore] = idb.transact(db, [UPDATES_STORE, OUTBOX_STORE]);
    const allocated: { request: IDBRequest<IDBValidKey> | null } = { request: null };

    await commitTogether(updatesStore.transaction, () => {
      // The copy was dropped with the refused change, and this one builds on it.
      if (!state.holding) {
        updatesStore.add({
          lineage: operation.lineage,
          bytes: operation.bytes,
        });
      }
      allocated.request = outboxStore.add({
        operationId: operation.operationId,
        lineage: operation.lineage,
        format: operation.format,
        bytes: operation.bytes,
        createdAt: operation.createdAt,
        writer: state.writer,
      });
      commitNow(updatesStore.transaction);
    });

    state.rows += state.holding ? 0 : 1;

    const key = allocated.request?.result;

    if (key !== undefined) {
      state.sizes.set(key, operation.bytes.byteLength);
    }

    return typeof key === 'number' ? key : 0;
  };

  /**
   * The byte sizes of the edits that wait. Runs after every edit, so it reads
   * the keys alone and the content only of rows other tabs wrote: reading every
   * waiting row each time makes a burst of edits quadratic.
   * @param db - the open database
   */
  const pendingSizes = async (db: IDBDatabase): Promise<number[]> => {
    const [store] = idb.transact(db, [OUTBOX_STORE], 'readonly');
    const keys = await read(store.getAllKeys());

    await Promise.all(keys.filter((key) => !state.sizes.has(key)).map(async (key) => {
      const value: unknown = await read(store.get(key));

      state.sizes.set(key, toPendingOperation(key, value)?.bytes.byteLength ?? null);
    }));

    const waiting = new Set(keys);
    const newest = keys.at(-1) ?? 0;

    // A newer row may be stored since the keys were read.
    state.sizes.forEach((_size, key) => {
      if (!waiting.has(key) && Number(key) < Number(newest)) {
        state.sizes.delete(key);
      }
    });

    return keys.flatMap((key) => state.sizes.get(key) ?? []);
  };

  /**
   * Every outbox row, oldest first. The auto-increment key IS `localOrder`, so
   * two tabs allocate distinct values with no lock, leader or lease.
   * @param db - the open database
   */
  const outboxRows = async (db: IDBDatabase): Promise<PendingOperation[]> => {
    const [store] = idb.transact(db, [OUTBOX_STORE], 'readonly');
    const pairs = await idb.getAllKeysValues(store);
    const rows: PendingOperation[] = [];

    for (const pair of pairs) {
      const row = toPendingOperation(pair.k, pair.v);

      if (row !== null) {
        rows.push(row);
      }
    }

    return rows;
  };

  /** The oldest row that does not wait behind a refused change. */
  const firstSendable = (store: IDBObjectStore): Promise<PendingOperation | null> => new Promise((resolve, reject) => {
    const walk = store.openCursor();

    walk.onerror = () => reject(walk.error ?? new Error('the outbox could not be read'));
    walk.onsuccess = () => {
      const cursor = walk.result;

      if (cursor === null) {
        resolve(null);

        return;
      }

      const row = toPendingOperation(cursor.key, cursor.value);

      if (row === null || (row.format !== HELD_FORMAT && !state.refusedWriters.has(writerOf(cursor.value) ?? ''))) {
        resolve(row);

        return;
      }
      cursor.continue();
    };
  });

  /** This tab's rows wait from now on. Runs inside the queue. */
  const startHolding = (): void => {
    state.holding = true;
    state.rows = 0;
    state.refusedWriters.add(state.writer);
  };

  return {
    open: async () => {
      if (options.offlineScope === null) {
        return null;
      }

      // The only other lineage restore. Re-opening a poisoned store would hand
      // the lineage back and reopen the remote path onto a copy missing an
      // update — the door `recordSession`'s gate closes, reached the other way.
      if (state.poisoned) {
        return null;
      }

      try {
        state.db = await idb.openDB(dbName, (created) => {
          created.createObjectStore(META_STORE);
          created.createObjectStore(UPDATES_STORE, { autoIncrement: true });
          created
            .createObjectStore(OUTBOX_STORE, { autoIncrement: true })
            .createIndex(BY_OPERATION_ID, 'operationId');
          created.createObjectStore(QUARANTINE_STORE, { autoIncrement: true });
        });
      } catch {
        // No database means no durability, but the queue still runs in memory:
        // an edit the user already made must not be dropped on the floor. The
        // caller asked for offline and cannot have it, so it is told — a null
        // here is otherwise indistinguishable from an empty cache.
        state.db = null;
        state.storageUnavailable = true;

        return null;
      }

      await sweepHeld(state.db).catch(() => undefined);

      if (typeof BroadcastChannel !== 'undefined') {
        state.channel = new BroadcastChannel(dbName);
        state.channel.onmessage = () => state.listeners.forEach((listener) => listener());
      }

      try {
        const [metaStore] = idb.transact(state.db, [META_STORE], 'readonly');
        const meta = toAdoptableMeta(await read(metaStore.get(META_KEY) as IDBRequest<unknown>));

        if (meta === null) {
          return null;
        }

        const [readStore] = idb.transact(state.db, [UPDATES_STORE], 'readonly');
        const { bytes, strangers, undecodable } = await rowsUnder(readStore, meta.lineage);

        // A row of this copy that will not decode means the copy is not whole.
        // Adopting the rest would boot a document with a hole in it — an empty
        // one, when the hole is the snapshot — as editable. The outbox is left
        // alone: those rows are still operations the server owes a receipt for.
        if (undecodable > 0) {
          const [updatesStore, metaWriteStore] = idb.transact(state.db, [UPDATES_STORE, META_STORE]);

          await commitTogether(updatesStore.transaction, () => {
            updatesStore.clear();
            metaWriteStore.delete(META_KEY);
          });

          return null;
        }

        if (strangers.length > 0) {
          const [sweepStore] = idb.transact(state.db, [UPDATES_STORE]);

          await commitTogether(sweepStore.transaction, () => {
            strangers.forEach((key) => sweepStore.delete(key));
          });
        }

        const pending = (await outboxRows(state.db)).filter((row) => row.lineage === meta.lineage);

        state.lineage = meta.lineage;
        state.protocol = meta.protocol;
        state.rows = bytes.length;

        return {
          meta,
          updates: bytes,
          pendingOperations: pending.length,
        };
      } catch {
        return null;
      }
    },

    recordSession: async (tag, writeDenied, protocol, snapshot, signal, headlessDownload = false) => {
      await enqueue(async () => {
        if (signal?.aborted) {
          throw signal.reason ?? new Error('Offline download aborted');
        }

        // Inside the queue like every other state write: a rejected tag must
        // not null the lineage from under an append already queued ahead.
        if (tag.format !== SUPPORTED_FORMAT || !LINEAGE_PATTERN.test(tag.lineage)) {
          dropSession();

          return;
        }

        const db = state.db;

        if (db === null) {
          state.lineage = tag.lineage;
          state.protocol = protocol;

          return;
        }

        // The document still holds the refused change, so a copy of it must not be stored.
        if (state.holding) {
          state.lineage = tag.lineage;
          state.protocol = protocol;

          return;
        }

        // Counted up front, on its own transaction: the write below must not
        // await anything between its requests.
        const [countStore] = idb.transact(db, [UPDATES_STORE], 'readonly');
        const rows = tag.lineage === state.lineage
          ? state.rows
          : (await rowsUnder(countStore, tag.lineage)).bytes.length;

        if (signal?.aborted) {
          throw signal.reason ?? new Error('Offline download aborted');
        }

        const [updatesStore, metaStore] = idb.transact(db, [UPDATES_STORE, META_STORE]);
        const transaction = metaStore.transaction;
        const abort = (): void => abortQuietly(transaction);

        signal?.addEventListener('abort', abort, { once: true });

        try {
          // Meta first, then the snapshot, in one transaction. Meta is the
          // adoption gate, and a meta with no snapshot behind it would adopt an
          // EMPTY document as editable.
          await commitTogether(transaction, () => {
            metaStore.put({
              format: tag.format,
              epoch: tag.epoch,
              lineage: tag.lineage,
              writeDenied,
              headlessDownload,
              protocol,
              savedAt: Date.now(),
            }, META_KEY);

            if (snapshot !== undefined) {
              updatesStore.add({
                lineage: tag.lineage,
                bytes: snapshot,
              });
            }
          });
        } catch (error) {
          dropSession();
          throw error;
        } finally {
          signal?.removeEventListener('abort', abort);
        }

        state.rows = rows + (snapshot === undefined ? 0 : 1);
        notify();

        // A poisoned store takes no lineage back. The meta above is still the
        // server's own word and worth recording, but every write path here
        // stamps rows with this lineage, and there is nothing left to stamp
        // onto: `appendRemote` reads it directly, so without this a reconnect
        // would resume stacking remote rows onto a copy with a gap in it.
        if (state.poisoned) {
          return;
        }

        state.lineage = tag.lineage;
        state.protocol = protocol;
      });
    },

    appendLocal: async (update) => {
      requireOpen();
      state.appends += 1;

      // Made before the queue, so a page that closes can still send it.
      const operation: PendingOperation = {
        operationId: newOperationId(),
        lineage: state.lineage ?? '',
        format: SUPPORTED_FORMAT,
        localOrder: 0,
        bytes: update,
        createdAt: Date.now(),
      };

      state.own.push(operation);

      try {
        return await enqueue(async () => {
          const lineage = requireLineage();

          if (state.protocol !== 'v2') {
            throw new Error('Blok collaboration: a v2 operation was appended on a session that is not v2');
          }

          operation.lineage = lineage;
          operation.format = state.holding ? HELD_FORMAT : SUPPORTED_FORMAT;
          const db = state.db;

          if (db === null) {
            state.memoryOrder += 1;
            operation.localOrder = state.memoryOrder;
            state.memory.push(operation);

            return operation;
          }
          enterTab();

          try {
            operation.localOrder = await writeLocalRows(db, operation);
          } catch (error) {
            // The edit is already visible in the document, so it is kept here
            // for export or recovery — but it is never handed to the drain,
            // because it did not reach disk.
            state.retained.push(operation);
            poison();
            throw error;
          }

          notify();
          await compactIfDue();

          return operation;
        });
      } catch (error) {
        state.own = state.own.filter((one) => one !== operation);
        throw error;
      } finally {
        state.appends -= 1;
      }
    },

    appendCached: async (update) => {
      requireOpen();
      state.appends += 1;

      try {
        await enqueue(async () => {
          const lineage = requireLineage();
          const db = state.db;

          if (db === null) {
            return;
          }

          try {
            await writeCacheRow(db, lineage, update);
          } catch (error) {
            poison();
            throw error;
          }

          notify();
          await compactIfDue();
        });
      } finally {
        state.appends -= 1;
      }
    },

    appendRemote: async (update) => {
      requireOpen();

      await enqueue(async () => {
        const lineage = state.lineage;
        const db = state.db;

        // Unlike a local edit, an inbound update legitimately arrives with no
        // lineage — between a reset and the control frame that names the next
        // one — and there is nothing to stamp it with.
        if (lineage === null || db === null || state.holding) {
          return;
        }

        try {
          await writeCacheRow(db, lineage, update);
        } catch (error) {
          poison();
          throw error;
        }

        await compactIfDue();
      });
    },

    oldestPending: async () => {
      // Kept in memory for export, never handed to the drain: none of it
      // reached disk, and the drain's whole contract is that it did.
      if (state.storageUnavailable) {
        return null;
      }

      const db = state.db;

      if (db === null) {
        return state.holding ? null : state.memory[0] ?? null;
      }

      // Taken before the read: a row stored while it runs is not in its answer.
      const stored = new Set(state.own.filter((one) => one.localOrder > 0));
      const [store] = idb.transact(db, [OUTBOX_STORE], 'readonly');
      const oldest = await firstSendable(store);
      const before = oldest?.localOrder ?? Infinity;

      state.olderWaits = oldest !== null && !state.own.some((one) => one.operationId === oldest.operationId);
      // A stored row that is no longer there was sent by another tab.
      state.own = state.holding ? state.own : state.own.filter((one) => !stored.has(one) || one.localOrder >= before);

      return oldest;
    },

    unsent: () => (state.holding || state.storageUnavailable || state.poisoned || (state.db !== null && state.olderWaits) ? [] : [ ...state.own ]),

    acknowledge: async (operationId) => {
      state.own = state.own.filter((one) => one.operationId !== operationId);
      await enqueue(async () => {
        const db = state.db;

        if (db === null) {
          state.memory = state.memory.filter((row) => row.operationId !== operationId);

          return;
        }

        const [store] = idb.transact(db, [OUTBOX_STORE]);

        await commitTogether(store.transaction, (fail) => {
          // The delete is issued from the lookup's own success handler: an
          // `await` between the two would let the transaction go inactive.
          const lookup = store.index(BY_OPERATION_ID).getKey(operationId);

          lookup.onsuccess = () => {
            try {
              const key = lookup.result;

              // An acknowledgement for a row another tab already deleted is a
              // no-op, not a failure.
              if (key !== undefined) {
                store.delete(key);
              }
            } catch (error) {
              fail(error);
            }
          };
        });

        notify();
      });
    },

    quarantineLineage: async (lineage, reason, snapshot, filter) => enqueue(async () => {
      const keepFormat = filter?.keepFormat;
      const moves = (row: PendingOperation): boolean =>
        row.lineage === lineage && row.format !== keepFormat;

      state.own = state.own.filter((row) => !moves(row));

      // A quarantined lineage can take no further rows; the caller records the
      // next session before editing resumes. A stale-format sweep keeps the
      // lineage live: nothing reconnects after it, so dropping the session here
      // would block every later edit.
      if (state.lineage === lineage && keepFormat === undefined) {
        dropSession();
      }
      if (keepFormat === undefined) {
        state.holding = false;
        state.takenOver = [];
      }

      const db = state.db;

      if (db === null) {
        const moved = state.memory.filter(moves).length;

        state.memory = state.memory.filter((row) => !moves(row));
        state.memoryQuarantined += moved;

        return moved;
      }

      const [outboxStore, quarantineStore] = idb.transact(db, [OUTBOX_STORE, QUARANTINE_STORE]);
      const quarantinedAt = Date.now();
      const counter = { moved: 0 };

      await commitTogether(outboxStore.transaction, (fail) => {
        const walk = outboxStore.openCursor();

        walk.onsuccess = () => {
          try {
            const cursor = walk.result;

            if (cursor === null) {
              // The recovery snapshot rides the SAME transaction as the rows it
              // is the recovery for: a snapshot without them, or them without
              // it, is an unrecoverable half-move.
              quarantineStore.add({
                kind: 'snapshot',
                lineage,
                reason,
                bytes: snapshot,
                quarantinedAt,
              });

              return;
            }

            const row = toPendingOperation(cursor.key, cursor.value);

            if (row !== null && moves(row)) {
              quarantineStore.add({
                kind: 'operation',
                lineage,
                reason,
                operationId: row.operationId,
                localOrder: row.localOrder,
                bytes: row.bytes,
                quarantinedAt,
              });
              cursor.delete();
              counter.moved += 1;
            }

            cursor.continue();
          } catch (error) {
            fail(error);
          }
        };
      });

      notify();

      return counter.moved;
    }),

    refuseOne: async (operationId, reason, snapshot) => {
      state.own = state.own.filter((row) => row.operationId !== operationId);

      return enqueue(async () => {
        const db = state.db;

        if (db === null) {
          const refused = state.memory.filter((row) => row.operationId === operationId).length;

          state.memory = state.memory.filter((row) => row.operationId !== operationId);
          state.memoryQuarantined += refused;
          state.holding = true;

          return true;
        }

        const [reading] = idb.transact(db, [OUTBOX_STORE], 'readonly');
        const value: unknown = await read(reading.index(BY_OPERATION_ID).get(operationId));
        const writer = writerOf(value);

        // Another tab got the same refusal first, and has done the rest.
        if (value === undefined) {
          return false;
        }

        const isClosed = writer !== null && writer !== state.writer && (await closedAmong([writer])).has(writer);
        const isMine = writer === null || writer === state.writer || isClosed;
        const takenOver: PendingOperation[] = [];
        const [outboxStore, quarantineStore, updatesStore, metaStore] =
          idb.transact(db, [OUTBOX_STORE, QUARANTINE_STORE, UPDATES_STORE, META_STORE]);

        await commitTogether(outboxStore.transaction, (fail) => {
          const seen = { refused: false };

          walkRows(outboxStore, fail, (row, cursor) => {
            const from = writerOf(cursor.value);

            if (row.operationId === operationId) {
              seen.refused = true;
              quarantineRow(quarantineStore, row, reason);
              cursor.delete();
            } else if (seen.refused && from === null && writer === null) {
              // A build without writer names: nobody can say whose document has it.
              quarantineRow(quarantineStore, row, reason);
              cursor.delete();
            } else if (seen.refused && row.format !== HELD_FORMAT && (from === writer || (isMine && from === state.writer))) {
              const holder = isMine ? state.writer : writer;

              if (from !== state.writer && isMine) {
                takenOver.push({ ...row, format: HELD_FORMAT });
              }
              cursor.update({ ...(cursor.value as Record<string, unknown>), format: HELD_FORMAT, writer: holder });
            }
          }, () => {
            if (snapshot !== null) {
              quarantineStore.add({ kind: 'snapshot', lineage: (value as PendingOperation).lineage, reason, bytes: snapshot, quarantinedAt: Date.now() });
            }
            // The copy holds the refused change. Adopted, it would be sent again.
            updatesStore.clear();
            metaStore.delete(META_KEY);
            if (!isMine && writer !== null) {
              metaStore.put((value as PendingOperation).bytes, refusedKey(writer));
            }
          });
        });

        if (isMine) {
          state.takenOver = takenOver;
          startHolding();
          enterTab();
        } else if (writer !== null) {
          state.refusedWriters.add(writer);
        }
        notify();

        return isMine;
      });
    },

    heldRows: () => (state.holding ? [...state.takenOver, ...state.own] : []),

    replaceHeld: async (replacements, reason) => {
      // The rows that follow are written on the new document.
      const written = replacements.flatMap(({ moved }) => (moved === null ? [] : [{
        operationId: newOperationId(),
        lineage: state.lineage ?? '',
        format: SUPPORTED_FORMAT,
        localOrder: 0,
        bytes: moved,
        createdAt: Date.now(),
      }]));
      const rewritten = new Map(replacements.filter(({ moved }) => moved !== null).map(({ operationId }, index) => [operationId, written[index]]));

      await enqueue(async () => {
        const db = state.db;
        const answered = new Set(replacements.map(({ operationId }) => operationId));

        if (db === null) {
          state.memory = [...written, ...state.memory.filter((row) => !answered.has(row.operationId))];
          state.memoryQuarantined += replacements.filter(({ aside }) => aside !== null).length;
          state.own = [...written, ...state.own.filter((row) => !answered.has(row.operationId))];
          state.holding = false;

          return;
        }

        const nextWriter = `${state.writer.split('.')[0]}.${state.writers + 1}`;
        const [outboxStore, quarantineStore] = idb.transact(db, [OUTBOX_STORE, QUARANTINE_STORE]);
        const added: { row: PendingOperation; request: IDBRequest<IDBValidKey> }[] = [];
        const present = new Set<string>();

        await commitTogether(outboxStore.transaction, (fail) => {
          walkRows(outboxStore, fail, (row, cursor) => {
            if (row.format === HELD_FORMAT && answered.has(row.operationId)) {
              present.add(row.operationId);
              cursor.delete();
            }
          }, () => {
            // In the order they were made. A row that another tab set aside is offered already.
            replacements.filter(({ operationId }) => present.has(operationId)).forEach(({ operationId, aside }) => {
              const row = rewritten.get(operationId);

              if (row !== undefined) {
                added.push({ row, request: outboxStore.add({ operationId: row.operationId, lineage: row.lineage, format: row.format, bytes: row.bytes, createdAt: row.createdAt, writer: nextWriter }) });
              }
              if (aside !== null) {
                quarantineRow(quarantineStore, { operationId, lineage: state.lineage ?? '', format: SUPPORTED_FORMAT, localOrder: 0, bytes: aside, createdAt: 0 }, reason);
              }
            });
          });
        });

        state.writers += 1;
        state.writer = nextWriter;
        state.holding = false;
        state.takenOver = [];
        state.own = [
          ...added.map(({ row, request }) => ({ ...row, localOrder: Number(request.result) })),
          ...state.own.filter((row) => !answered.has(row.operationId)),
        ];
        notify();
      });
    },

    wasRefusedElsewhere: async () => enqueue(async () => {
      const db = state.db;

      if (db === null || state.holding) {
        return null;
      }

      const [reading] = idb.transact(db, [META_STORE], 'readonly');

      const refused = toBytes(await read(reading.get(refusedKey(state.writer)) as IDBRequest<unknown>));

      if (refused === null) {
        return null;
      }

      const [outboxStore, metaStore] = idb.transact(db, [OUTBOX_STORE, META_STORE]);
      const waiting = new Set<string>();

      await commitTogether(outboxStore.transaction, (fail) => {
        walkRows(outboxStore, fail, (row, cursor) => {
          if (writerOf(cursor.value) === state.writer) {
            waiting.add(row.operationId);
            cursor.update({ ...(cursor.value as Record<string, unknown>), format: HELD_FORMAT });
          }
        }, () => {
          metaStore.delete(refusedKey(state.writer));
        });
      });
      // A stored row that is not there is the refused one, or was sent.
      state.own = state.own.filter((row) => row.localOrder === 0 || waiting.has(row.operationId));
      startHolding();

      return refused;
    }),

    stats: async () => {
      const db = state.db;
      const retainedBytes = state.retained.reduce((total, row) => total + row.bytes.byteLength, 0);

      if (db === null) {
        return {
          pendingOperations: state.memory.length + state.retained.length,
          pendingBytes: state.memory.reduce((total, row) => total + row.bytes.byteLength, 0) + retainedBytes,
          quarantinedOperations: state.memoryQuarantined,
          appendInFlight: state.appends > 0,
          storageUnavailable: state.storageUnavailable,
          updateLost: state.poisoned,
        };
      }

      const pending = await pendingSizes(db);
      const [quarantineStore] = idb.transact(db, [QUARANTINE_STORE], 'readonly');
      const quarantined: unknown[] = await idb.getAll(quarantineStore);

      return {
        pendingOperations: pending.length + state.retained.length,
        pendingBytes: pending.reduce((total, bytes) => total + bytes, 0) + retainedBytes,
        quarantinedOperations: quarantined.filter(
          (row) => (row as { kind?: unknown } | null)?.kind === 'operation'
        ).length,
        appendInFlight: state.appends > 0,
        storageUnavailable: state.storageUnavailable,
        updateLost: state.poisoned,
      };
    },

    onCommitted: (listener) => {
      state.listeners.add(listener);

      return () => state.listeners.delete(listener);
    },

    clearAdoptable: async () => {
      await enqueue(async () => {
        // Reset HERE, not before the queue: a recordSession already queued
        // ahead of this one sets the lineage from inside its own turn, so
        // clearing it up front would let that write restore it and leave later
        // rows stamped into a store this call is about to empty.
        dropSession();
        state.rows = 0;

        const db = state.db;

        if (db === null) {
          // Nothing was on disk, so there is no copy left to block editing on.
          state.poisoned = false;

          return;
        }

        const [updatesStore, metaStore] = idb.transact(db, [UPDATES_STORE, META_STORE]);

        await commitTogether(updatesStore.transaction, () => {
          updatesStore.clear();
          metaStore.delete(META_KEY);
        });

        // ONLY here: this is the call the caller makes to recover from a lost
        // write, and the fault that lost it is the fault that fails this clear.
        // Clearing the poison above the transaction would announce that the
        // copy is gone while it is still on disk — and then editing resumes on
        // it and the next operation, which depends on the lost one, is sent.
        state.poisoned = false;
        notify();
      });
    },

    close: async () => {
      // Shut first, drain second: writes already scheduled still run — the last
      // thing a session does is often the snapshot that makes the next boot
      // adoptable — but nothing new joins them.
      state.closed = true;

      await state.queue.catch(() => undefined);

      const db = state.db;
      const channel = state.channel;

      state.db = null;
      state.channel = null;
      state.leaveTab?.();
      state.listeners.clear();

      db?.close();
      channel?.close();
    },
  };
};
