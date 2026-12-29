/**
 * One refused change, and the changes that wait behind it. They stay in the
 * outbox as held rows until they are written anew: no tab may send them,
 * because a server parks a change whose base it never got and still
 * acknowledges it.
 */
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as idb from '../../../../../src/components/modules/collaboration/idb';
import {
  createOperationStore,
  type OfflineCacheLocks,
  type OperationStore,
} from '../../../../../src/components/modules/collaboration/operation-store';

const LINEAGE = 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1';
const DB_NAME = 'blok-ops-wss://sync.test/api/sync|doc-1|user-7';
const TAG = { format: 2, epoch: 0, lineage: LINEAGE };

/** An empty update with one number in it, so each row can be told apart. */
const bytesOf = (mark: number): Uint8Array => new Uint8Array([0, 1, mark, 1, 0, 1]);
const markOf = (bytes: unknown): number => (bytes as Uint8Array)[2];

interface StoredRow { kind?: string; format?: number; bytes: Uint8Array; reason?: string }

const rowsIn = async (name: string): Promise<StoredRow[]> => {
  const db = await idb.openDB(DB_NAME, () => undefined);
  const [store] = idb.transact(db, [name], 'readonly');
  const rows = await idb.getAll(store) as StoredRow[];

  db.close();

  return rows;
};

const marksIn = async (name: string): Promise<number[]> =>
  (await rowsIn(name)).filter(({ kind }) => kind !== 'snapshot').map(({ bytes }) => markOf(bytes));

/** Locks as one browser has them: every tab of a test shares one of these. */
const browserLocks = (): OfflineCacheLocks => {
  const taken = new Set<string>();

  return {
    request: async (name, _options, callback) => {
      if (taken.has(name)) {
        await callback(null);

        return;
      }
      taken.add(name);
      try {
        await callback({ name });
      } finally {
        taken.delete(name);
      }
    },
  };
};

describe('one refused change in the outbox', () => {
  const opened: OperationStore[] = [];

  const openTab = async (locks?: OfflineCacheLocks, offlineScope: string | null = 'user-7'): Promise<OperationStore> => {
    const store = createOperationStore({ url: 'wss://sync.test/api/sync', doc: 'doc-1', offlineScope, locks });

    opened.push(store);
    await store.open();
    await store.recordSession(TAG, false, 'v2');

    return store;
  };

  /** Takes every row that may be sent, the way the drain does. */
  const sendAll = async (store: OperationStore): Promise<number[]> => {
    const sent: number[] = [];

    for (let row = await store.oldestPending(); row !== null; row = await store.oldestPending()) {
      expect(row.format, 'a held row was handed out').toBe(2);
      sent.push(markOf(row.bytes));
      await store.acknowledge(row.operationId);
    }

    return sent;
  };

  const append = async (store: OperationStore, ...marks: number[]): Promise<string[]> => {
    const ids: string[] = [];

    for (const mark of marks) {
      ids.push((await store.appendLocal(bytesOf(mark))).operationId);
    }

    return ids;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('indexedDB', new IDBFactory());
  });

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((store) => store.close()));
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(['user-7', null])('goes aside alone, and the later ones wait (scope: %s)', async (scope) => {
    const store = await openTab(browserLocks(), scope);
    const [refused] = await append(store, 1, 2, 3);

    await store.refuseOne(refused, 'invalid-update', bytesOf(9));

    expect(await store.oldestPending(), 'a change was sent on top of a refused one').toBeNull();
    expect(store.unsent(), 'a page that closes would send them').toEqual([]);
    expect((await store.heldRows()).map(({ bytes }) => markOf(bytes))).toEqual([2, 3]);
    expect(await store.stats()).toMatchObject({ pendingOperations: 2, quarantinedOperations: 1 });
  });

  it.each(['user-7', null])('takes edits while it waits, and holds them too (scope: %s)', async (scope) => {
    const store = await openTab(browserLocks(), scope);
    const [refused] = await append(store, 1);

    await store.refuseOne(refused, 'invalid-update', bytesOf(9));
    await append(store, 2);

    expect(await store.oldestPending()).toBeNull();
    expect((await store.heldRows()).map(({ bytes }) => markOf(bytes))).toEqual([2]);
  });

  it.each(['user-7', null])('sends what was written anew, in order, and nothing of the old rows (scope: %s)', async (scope) => {
    const store = await openTab(browserLocks(), scope);
    const [refused, second, third, fourth] = await append(store, 1, 2, 3, 4);

    await store.refuseOne(refused, 'invalid-update', bytesOf(9));
    await store.replaceHeld([
      { operationId: second, moved: bytesOf(12), aside: null },
      { operationId: third, moved: null, aside: bytesOf(13) },
      { operationId: fourth, moved: bytesOf(14), aside: bytesOf(24) },
    ], 'invalid-update');

    expect(await store.heldRows()).toEqual([]);
    expect(await sendAll(store)).toEqual([12, 14]);
    expect((await store.stats()).quarantinedOperations).toBe(3);
    await append(store, 5);
    expect(await sendAll(store), 'a new edit was held for good').toEqual([5]);
  });

  it('keeps the shape of a row that is put aside', async () => {
    const store = await openTab(browserLocks());
    const [refused, second] = await append(store, 1, 2);

    await store.refuseOne(refused, 'invalid-update', bytesOf(9));
    await store.replaceHeld([{ operationId: second, moved: null, aside: bytesOf(12) }], 'invalid-update');

    const rows = await rowsIn('quarantine');

    expect(rows.map(({ kind, reason, bytes }) => [kind, reason, markOf(bytes)])).toEqual([
      ['operation', 'invalid-update', 1],
      ['snapshot', 'invalid-update', 9],
      ['operation', 'invalid-update', 12],
    ]);
  });

  it('keeps one copy of the page for a chain of refusals', async () => {
    const store = await openTab(browserLocks());
    const [first, second, third] = await append(store, 1, 2, 3);

    await store.refuseOne(first, 'invalid-update', bytesOf(9));
    await store.replaceHeld([
      { operationId: second, moved: bytesOf(12), aside: null },
      { operationId: third, moved: bytesOf(13), aside: null },
    ], 'invalid-update');

    const again = await store.oldestPending();

    await store.refuseOne(again?.operationId ?? '', 'invalid-update', null);

    expect((await rowsIn('quarantine')).filter(({ kind }) => kind === 'snapshot')).toHaveLength(1);
    expect((await store.heldRows()).map(({ bytes }) => markOf(bytes))).toEqual([13]);
  });

  /** An older build knows no held rows. It sweeps every row of another format. */
  it('is offered or sent, never both, when a tab with an older build sweeps a held row', async () => {
    const locks = browserLocks();
    const store = await openTab(locks);
    const [refused, second, third] = await append(store, 1, 2, 3);

    await store.refuseOne(refused, 'invalid-update', bytesOf(9));
    expect((await rowsIn('outbox')).map(({ format }) => format), 'an older build would send these').not.toContain(2);

    const older = await openTab(locks);

    await older.quarantineLineage(LINEAGE, 'stale-format', bytesOf(9), { keepFormat: 2 });
    expect(await marksIn('quarantine'), 'the older build dropped the words').toEqual([1, 2, 3]);

    await store.replaceHeld([
      { operationId: second, moved: bytesOf(12), aside: null },
      { operationId: third, moved: bytesOf(13), aside: null },
    ], 'invalid-update');

    expect(await sendAll(store), 'words that are offered were sent as well').toEqual([]);
    expect(await marksIn('quarantine')).toEqual([1, 2, 3]);
  });

  it('holds back only the rows of the tab that wrote the refused one', async () => {
    const locks = browserLocks();
    const one = await openTab(locks);
    const two = await openTab(locks);
    const [refused] = await append(one, 1);

    await append(two, 50);
    await append(one, 2);
    await one.refuseOne(refused, 'invalid-update', bytesOf(9));

    expect(await sendAll(two)).toEqual([50]);
    expect((await one.heldRows()).map(({ bytes }) => markOf(bytes))).toEqual([2]);
    expect(await two.heldRows()).toEqual([]);
  });

  it('tells the tab that wrote a change when another tab got its refusal', async () => {
    const locks = browserLocks();
    const writer = await openTab(locks);
    const other = await openTab(locks);
    const [refused] = await append(writer, 1, 2);

    expect(await writer.wasRefusedElsewhere()).toBeNull();
    await other.refuseOne(refused, 'invalid-update', bytesOf(9));

    expect(markOf(await writer.wasRefusedElsewhere()), 'the refused change itself').toBe(1);
    expect((await writer.heldRows()).map(({ bytes }) => markOf(bytes))).toEqual([2]);
    await append(writer, 3);
    expect(await other.oldestPending(), 'an edit on top of a refused one was sent').toBeNull();
  });

  it('offers the held rows of a tab that is gone, and leaves those of a tab that is open', async () => {
    const locks = browserLocks();
    const gone = await openTab(locks);
    const [refused] = await append(gone, 1, 2);

    await gone.refuseOne(refused, 'invalid-update', bytesOf(9));

    await openTab(locks);
    expect(await marksIn('quarantine'), 'the first tab is still open').toEqual([1]);

    await gone.close();
    await openTab(locks);
    expect(await marksIn('quarantine')).toEqual([1, 2]);
    expect(await marksIn('outbox')).toEqual([]);
  });

  it('gives no copy of a page that holds a refused change to the next opening', async () => {
    const locks = browserLocks();
    const store = await openTab(locks);

    await store.recordSession(TAG, false, 'v2', bytesOf(7));

    const [refused] = await append(store, 1);

    await store.refuseOne(refused, 'invalid-update', bytesOf(9));
    await append(store, 2);
    await store.appendRemote(bytesOf(3));
    await store.close();

    const next = createOperationStore({ url: 'wss://sync.test/api/sync', doc: 'doc-1', offlineScope: 'user-7', locks });

    opened.push(next);
    expect(await next.open()).toBeNull();
    expect(await rowsIn('updates')).toEqual([]);
  });

  it('changes nothing when the disk is full', async () => {
    const store = await openTab(browserLocks());
    const [refused] = await append(store, 1, 2);
    const add = IDBObjectStore.prototype.add;

    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function fail(this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      if (this.name === 'quarantine') {
        throw new DOMException('quota', 'QuotaExceededError');
      }

      return add.call(this, value, key);
    });

    await expect(store.refuseOne(refused, 'invalid-update', bytesOf(9))).rejects.toThrow();
    vi.restoreAllMocks();

    expect(await marksIn('outbox')).toEqual([1, 2]);
    expect(await marksIn('quarantine')).toEqual([]);
  });

  it.each(['outbox', 'quarantine'])('keeps every waiting change when the %s takes no more while they are written anew', async (full) => {
    const store = await openTab(browserLocks());
    const [refused, second, third] = await append(store, 1, 2, 3);

    await store.refuseOne(refused, 'invalid-update', bytesOf(9));

    const add = IDBObjectStore.prototype.add;

    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function fail(this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      if (this.name === full) {
        throw new DOMException('quota', 'QuotaExceededError');
      }

      return add.call(this, value, key);
    });

    await expect(store.replaceHeld([
      { operationId: second, moved: bytesOf(12), aside: null },
      { operationId: third, moved: null, aside: bytesOf(13) },
    ], 'invalid-update')).rejects.toThrow();
    vi.restoreAllMocks();

    expect(await marksIn('outbox'), 'a change is in neither place').toEqual([2, 3]);
    expect(await marksIn('quarantine'), 'a change is in both places').toEqual([1]);
    expect(await store.oldestPending(), 'a waiting change was sent as it was').toBeNull();
  });
});
