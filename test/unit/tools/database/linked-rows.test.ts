import { describe, expect, it, vi } from 'vitest';

import type { DatabaseLinkedRows, DatabaseRow } from '../../../../src/tools/database/types';
import { LinkedRows } from '../../../../src/tools/database/linked-rows';
import type { History, HistoryValueChange } from '../../../../types/api/history';

const ref = { documentId: 'doc-2', databaseId: 'remote-db' };
const row = (id: string, position: string, text = ''): DatabaseRow => ({ id, position, properties: { text } });

const setup = (withRestore = true, failing = false) => {
  const state = { rows: [row('a', 'a0', 'one'), row('b', 'a1', 'two')], ref: { ...ref } };
  const tracked: { value: unknown; replay: (value: unknown, source: HistoryValueChange['source']) => void } = { value: undefined, replay: () => undefined };
  const send = async (): Promise<void> => { if (failing) throw new Error('offline'); };
  const lever = {
    create: vi.fn<DatabaseLinkedRows['create']>(send),
    update: vi.fn<DatabaseLinkedRows['update']>(send),
    delete: vi.fn<DatabaseLinkedRows['delete']>(send),
    ...(withRestore ? { restore: vi.fn<NonNullable<DatabaseLinkedRows['restore']>>(send) } : {}),
  } satisfies DatabaseLinkedRows;
  const history = {
    track: (_key: string, onChange: (value: unknown, change: HistoryValueChange) => void) => {
      tracked.replay = (value, source) => {
        tracked.value = value;
        onChange(value, { source });
      };

      return { get: () => tracked.value, set: (value: unknown) => { tracked.value = value; } };
    },
  } as unknown as History;
  const host = {
    ref: () => state.ref,
    lever: () => lever,
    rows: () => state.rows,
    show: vi.fn((rows: DatabaseRow[]) => { state.rows = rows; }),
    failed: vi.fn(),
    settled: vi.fn(),
    history: () => history,
    historyKey: () => 'k',
  };
  const texts = (): Record<string, unknown> => Object.fromEntries(state.rows.map((entry) => [entry.id, entry.properties.text]));

  return { linked: new LinkedRows(host), state, tracked, lever, host, texts };
};

const idle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('LinkedRows', () => {
  it('undo and redo of an edit write the old and the new value to the source', async () => {
    const s = setup();

    s.linked.update([{ id: 'a', properties: { text: 'new' } }]);
    const step = s.tracked.value;

    s.tracked.replay(undefined, 'undo');
    expect(s.texts()).toEqual({ a: 'one', b: 'two' });
    s.tracked.replay(step, 'redo');
    expect(s.texts()).toEqual({ a: 'new', b: 'two' });
    await idle();

    expect(s.lever.update.mock.calls.map(([input]) => input)).toEqual([
      { ...ref, rows: [{ id: 'a', properties: { text: 'new' } }] },
      { ...ref, rows: [{ id: 'a', properties: { text: 'one' } }] },
      { ...ref, rows: [{ id: 'a', properties: { text: 'new' } }] },
    ]);
  });

  it('undo gives a value that was never set back as null', async () => {
    const s = setup();

    s.linked.update([{ id: 'a', properties: { other: 5 } }]);
    s.tracked.replay(undefined, 'undo');
    await idle();

    expect(s.lever.update).toHaveBeenLastCalledWith({ ...ref, rows: [{ id: 'a', properties: { other: null } }] });
  });

  // The tracked value is in the shared document: a reader of this page may have no access to the source.
  it('puts no row value into the history', () => {
    const s = setup();

    s.linked.update([{ id: 'a', properties: { text: 'secret' } }]);

    expect(JSON.stringify(s.tracked.value)).not.toContain('secret');
  });

  it('undo of a new row deletes it, redo restores it', async () => {
    const s = setup();

    s.linked.create([row('c', 'a2', 'three')]);
    const step = s.tracked.value;

    s.tracked.replay(undefined, 'undo');
    await idle();
    expect(s.lever.delete).toHaveBeenCalledWith({ ...ref, rowIds: ['c'] });
    s.tracked.replay(step, 'redo');
    await idle();
    expect(s.lever.restore).toHaveBeenCalledWith({ ...ref, rowIds: ['c'] });
    expect(s.texts()).toEqual({ a: 'one', b: 'two', c: 'three' });
  });

  it('undo of a delete restores the row; without that lever there is no step', async () => {
    const s = setup();

    s.linked.delete(['a']);
    s.tracked.replay(undefined, 'undo');
    await idle();
    expect(s.lever.restore).toHaveBeenCalledWith({ ...ref, rowIds: ['a'] });
    expect(s.texts()).toEqual({ a: 'one', b: 'two' });

    const without = setup(false);

    without.linked.delete(['a']);
    expect(without.tracked.value).toBeUndefined();
  });

  it('never replays a step on another source, or a change of a peer', async () => {
    const s = setup();

    s.linked.update([{ id: 'a', properties: { text: 'new' } }]);
    s.tracked.replay(undefined, 'remote');
    expect(s.texts().a).toBe('new');

    const moved = setup();

    moved.linked.update([{ id: 'a', properties: { text: 'new' } }]);
    moved.state.ref = { documentId: 'doc-3', databaseId: 'other' };
    moved.tracked.replay(undefined, 'undo');
    await idle();
    expect(moved.lever.update).toHaveBeenCalledTimes(1);
  });

  it('a failed write is told, asks for the source again, and leaves no step to undo', async () => {
    const s = setup(true, true);

    s.linked.update([{ id: 'a', properties: { text: 'new' } }]);
    expect(s.linked.busy).toBe(true);
    await idle();

    expect(s.host.failed).toHaveBeenCalledTimes(1);
    expect(s.host.settled).toHaveBeenCalledWith(true);
    expect(s.linked.busy).toBe(false);
    s.tracked.replay(undefined, 'undo');
    await idle();
    expect(s.lever.update).toHaveBeenCalledTimes(1);
  });
});
