/**
 * One mark over the text of many blocks, in real editors in one room: one
 * undo step, and nothing of the other person's typing is lost.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BlockChanged } from '../../../../../src/components/events/BlockChanged';
import { applyMark } from '../../../../../src/components/marks/mark-engine';
import type { MarkSpec } from '../../../../../types/api/marks';
import { caretTo, closeRooms, editableOf, exchange, installEditable, openRoom, screenOf, settle, storeOf, type, type Person } from './two-editors-harness';

const strong: MarkSpec = { tag: 'strong', aliasTags: ['b'] };

const idsOf = (count: number): string[] => Array.from({ length: count }, (_, index) => `p${index}`);
const documentOf = (count: number): Array<{ id: string; type: string; data: { text: string } }> =>
  idsOf(count).map((id) => ({ id, type: 'paragraph', data: { text: `Line of ${id}` } }));

const pointIn = (person: Person, node: Node, offset: number): string => {
  const block = person.core.moduleInstances.BlockManager.getBlockByChildNode(node);
  const input = block?.inputs[0];

  if (block === undefined || input === undefined) {
    return 'outside';
  }
  const before = document.createRange();

  before.setStart(input, 0);
  before.setEnd(node, offset);

  return `${block.id}:${before.toString().length}`;
};

/** Both ends of the page selection as `block:characters`. */
const selected = (person: Person): string[] => {
  const range = window.getSelection()?.getRangeAt(0);

  return range === undefined ? [] : [pointIn(person, range.startContainer, range.startOffset), pointIn(person, range.endContainer, range.endOffset)];
};

/** Makes the text bold from the first block's third letter to the last one's fourth, and leaves the saves under way. */
const startBoldOver = (person: Person, count: number): void => {
  const range = document.createRange();
  const [first, last] = [editableOf(person, 'p0'), editableOf(person, `p${count - 1}`)];

  caretTo(person, 'p0', 2);
  range.setStart(first.firstChild ?? first, 2);
  range.setEnd(last.firstChild ?? last, 4);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  person.core.moduleInstances.YjsManager.stopCapturing();
  applyMark(strong, undefined, range);
};

/** Waits by microtasks only: a timer would let the saves end. */
const untilSaving = async (person: Person, rounds = 50): Promise<void> => {
  if (rounds > 0 && !person.core.moduleInstances.YjsManager.hasPendingBlockWrites()) {
    await Promise.resolve();
    await untilSaving(person, rounds - 1);
  }
};

const boldOver = async (person: Person, count: number): Promise<void> => {
  startBoldOver(person, count);
  await settle();
};

const savedOf = (person: Person): string => JSON.stringify(storeOf(person).toJSON().map(({ id, data }) => ({ id, data })));

describe('one mark over many blocks in a room', { timeout: 120000 }, () => {
  let removeEditable = (): void => undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    removeEditable = installEditable();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    closeRooms();
    removeEditable();
    vi.restoreAllMocks();
  });

  it('gives the other person the same document', async () => {
    const room = await openRoom(documentOf(5));

    await exchange(room);
    await boldOver(room.a, 5);

    room.a.takeSent().forEach((update) => {
      room.server.applyRemoteUpdate(update);
      room.b.receive(update);
    });
    await settle();

    expect(savedOf(room.b)).toBe(savedOf(room.a));
    expect(editableOf(room.b, 'p2').querySelector('strong')?.textContent).toBe('Line of p2');
    expect(savedOf(room.a)).toContain('<strong>');
  });

  it('is one undo step and one redo step, with the exact content and selection', async () => {
    const room = await openRoom(documentOf(5));
    const { YjsManager } = room.a.core.moduleInstances;
    const before = savedOf(room.a);

    await boldOver(room.a, 5);
    const bold = savedOf(room.a);

    expect(bold).not.toBe(before);
    expect(selected(room.a)).toEqual(['p0:2', 'p4:4']);

    YjsManager.undo();
    await settle();
    expect(savedOf(room.a)).toBe(before);
    expect(room.a.core.moduleInstances.UI.nodes.redactor.querySelector('strong')).toBeNull();
    expect(selected(room.a)).toEqual(['p0:2', 'p4:4']);
    expect(YjsManager.canUndo()).toBe(false);

    YjsManager.redo();
    await settle();
    expect(savedOf(room.a)).toBe(bold);
    expect(selected(room.a)).toEqual(['p0:2', 'p4:4']);
    expect(YjsManager.canRedo()).toBe(false);
  });

  it('is in the document before anyone who waited for the saves goes on', async () => {
    const room = await openRoom(documentOf(5));
    const { YjsManager } = room.a.core.moduleInstances;
    const seen: string[] = [];

    startBoldOver(room.a, 5);
    await untilSaving(room.a);
    expect(YjsManager.hasPendingBlockWrites()).toBe(true);
    idsOf(5).forEach((id) => YjsManager.runAfterSavesOf(id, () => seen.push(id + savedOf(room.a).includes(`Line of ${id}</strong>`))));
    YjsManager.onPendingBlockWritesSettled(() => seen.push(savedOf(room.a)));
    await settle();

    // The mark starts and ends inside the two outer texts.
    expect(seen.slice(1, 4)).toEqual(['p1true', 'p2true', 'p3true']);
    expect(seen.at(-1)).toBe(savedOf(room.a));
    expect(seen).toHaveLength(6);
  });

  it('parses the texts of a block only to compare two that differ', async () => {
    const room = await openRoom(documentOf(5));
    const { YjsManager } = room.a.core.moduleInstances;

    await boldOver(room.a, 5);

    const parse = vi.spyOn(YjsManager, 'richSegmentsOf');

    // The replay's own rewrite comes back once more, with the same text on both sides.
    YjsManager.undo();
    await settle();
    expect(parse).toHaveBeenCalledTimes(10);

    parse.mockClear();
    YjsManager.redo();
    await settle();
    expect(parse).toHaveBeenCalledTimes(10);
  });

  it('tells the host about each block once, in document order', async () => {
    const room = await openRoom(documentOf(5));
    const told: string[] = [];

    room.a.core.moduleInstances.UI['eventsDispatcher'].on(BlockChanged, ({ event }) => told.push(`${event.type} ${event.detail.target.id}`));
    await boldOver(room.a, 5);

    expect(told).toEqual(idsOf(5).map((id) => `block-changed ${id}`));
  });

  it.each(['a', 'b'] as const)('keeps what the other person typed in one of the blocks at the same moment (%s arrives first)', async (first) => {
    const room = await openRoom(documentOf(5));

    caretTo(room.b, 'p2', 4);
    expect(type(room.b, 'XY')).toBe(true);
    await settle();
    await boldOver(room.a, 5);
    await exchange(room, first);

    expect(screenOf(room.a)).toEqual(screenOf(room.b));
    expect(screenOf(room.a)[2]).toBe('LineXY of p2');
    expect(savedOf(room.a)).toBe(savedOf(room.b));
    expect(editableOf(room.b, 'p3').querySelector('strong')?.textContent).toBe('Line of p3');
  });
});
