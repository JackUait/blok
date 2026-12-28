/**
 * A right to write that changes while the page is open: the editor goes to
 * reading and back, and the document, the scroll and the caret stay.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  caretTo, closeRooms, editableOf, exchange, installEditable, linesOf, openAsReader, openRoom, screenOf, settle, storeOf, type,
} from './two-editors-harness';

const line = (id: string, text: string): { id: string; type: string; data: { text: string } } => ({ id, type: 'paragraph', data: { text } });

describe('a right to write that changes while the page is open', { timeout: 60000 }, () => {
  let removeEditable = (): void => undefined;

  beforeEach(() => {
    removeEditable = installEditable();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    closeRooms();
    removeEditable();
    vi.restoreAllMocks();
  });

  it('goes to reading and back, with the caret where it was', async () => {
    const room = await openRoom([line('p1', 'First'), line('p2', 'Second')]);
    const { ReadOnly } = room.a.core.moduleInstances;

    caretTo(room.a, 'p2', 3);
    room.a.mayWrite(false);
    await settle();
    expect(ReadOnly.isEnabled).toBe(true);
    expect(screenOf(room.a)).toEqual(['First', 'Second']);

    room.a.mayWrite(true);
    await settle();
    expect(ReadOnly.isEnabled).toBe(false);
    expect(room.a.connections()).toBe(1);
    expect(editableOf(room.a, 'p2').contains(document.getSelection()?.anchorNode ?? null)).toBe(true);
    expect(type(room.a, '+')).toBe(true);
    await settle();
    await exchange(room);
    expect(linesOf(room.server)).toEqual(['paragraph:First', 'paragraph:Sec+ond']);
  });

  it('still shows what others write while it only reads', async () => {
    const room = await openRoom([line('p1', 'First')]);

    room.a.mayWrite(false);
    await settle();
    caretTo(room.b, 'p1', -1);
    expect(type(room.b, '!')).toBe(true);
    await settle();
    await exchange(room);

    expect(room.a.core.moduleInstances.UI.nodes.wrapper.textContent).toContain('First!');
  });

  it('sends the last typed words before it only reads', async () => {
    const room = await openRoom([line('p1', 'First')]);

    caretTo(room.a, 'p1', -1);
    expect(type(room.a, ' one')).toBe(true);
    expect(type(room.a, ' two')).toBe(true);
    await Promise.resolve();
    room.a.mayWrite(false);
    expect(room.a.core.moduleInstances.ReadOnly.isEnabled).toBe(true);
    await settle();
    await exchange(room);

    expect(linesOf(storeOf(room.b))).toEqual(['paragraph:First one two']);
  });

  it('stays in reading for a host that asked for it', async () => {
    const room = await openRoom([line('p1', 'First')]);
    const { ReadOnly, API } = room.a.core.moduleInstances;

    room.a.mayWrite(false);
    await settle();
    expect(ReadOnly.isEnabled).toBe(true);
    await API.methods.readOnly.set(true);
    room.a.mayWrite(true);
    await settle();

    expect(ReadOnly.isEnabled).toBe(true);
  });

  it('gives an empty document its first line once the reader may write', async () => {
    const reader = await openAsReader([]);

    expect(reader.core.moduleInstances.ReadOnly.isEnabled).toBe(true);
    expect(storeOf(reader).toJSON()).toEqual([]);

    reader.mayWrite(true);
    await settle();

    expect(reader.core.moduleInstances.ReadOnly.isEnabled).toBe(false);
    expect(storeOf(reader).toJSON()).toHaveLength(1);
  });
});
