/**
 * Two people editing the same block with real editors: nothing typed is lost
 * or doubled, both screens match, and the person typing keeps their caret.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { repaintBlocks } from '../../../../../src/components/utils/repaint-blocks';
import { caretTo, closeRooms, exchange, installEditable, linesOf, openRoom, screenOf, settle, storeOf, type, type Person, type Room } from './two-editors-harness';

const paragraph = (id: string, text: string): { id: string; type: string; data: { text: string } } => ({ id, type: 'paragraph', data: { text } });

/** Both editors, both screens and the server hold the same lines. */
const expectEverywhere = (room: Room, lines: string[]): void => {
  expect({ a: linesOf(storeOf(room.a)), b: linesOf(storeOf(room.b)), server: linesOf(room.server) })
    .toEqual({ a: lines, b: lines, server: lines });
  const shown = lines.map((line) => line.slice(line.indexOf(':') + 1));

  expect({ a: screenOf(room.a), b: screenOf(room.b) }).toEqual({ a: shown, b: shown });
};

const merge = async (person: Person, target: string, source: string): Promise<void> => {
  const { BlockManager } = person.core.moduleInstances;
  const into = BlockManager.getBlockById(target);
  const from = BlockManager.getBlockById(source);

  if (into === undefined || from === undefined) {
    throw new Error('nothing to merge');
  }
  await BlockManager.mergeBlocks(into, from);
};

const split = (person: Person, id: string, offset: number): string => {
  caretTo(person, id, offset);

  return person.core.moduleInstances.BlockManager.split().id;
};

const convert = async (person: Person, id: string, tool: string): Promise<void> => {
  const { BlockManager } = person.core.moduleInstances;
  const block = BlockManager.getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }
  await BlockManager.convert(block, tool);
};

describe('two people editing one block', { timeout: 60000 }, () => {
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

  // Firefox reports a typed letter to the editor only after the page's own input handlers ran.
  describe('a page that reacts to a letter in its input handler', () => {
    it.each([
      ['turns editing off and on', async (person: Person) => {
        const { ReadOnly } = person.core.moduleInstances;

        await ReadOnly.toggle(true);
        await settle();
        await ReadOnly.toggle(false);
      }],
      ['redraws the blocks', (person: Person) => repaintBlocks(person.core.moduleInstances)],
    ] as const)('%s: the letter still reaches the other person', async (_name, react) => {
      const room = await openRoom([paragraph('p1', 'hello')]);
      const reaction: { done: Promise<unknown> } = { done: Promise.resolve() };

      document.addEventListener('input', () => {
        reaction.done = react(room.a);
      }, { once: true });
      caretTo(room.a, 'p1', -1);
      expect(type(room.a, 'X')).toBe(true);
      await reaction.done;
      await settle();
      await exchange(room, 'a');

      expectEverywhere(room, ['paragraph:helloX']);
    });
  });

  describe('merge into the block above', () => {
    it.each(['a', 'b'] as const)('keeps offline text typed into the merged block (%s arrives first)', async (first) => {
      const room = await openRoom([paragraph('p1', 'First'), paragraph('p2', 'Second')]);

      caretTo(room.b, 'p2', -1);
      expect(type(room.b, ' offline')).toBe(true);
      await settle();
      await merge(room.a, 'p1', 'p2');
      await settle();
      await exchange(room, first);

      expectEverywhere(room, ['paragraph:FirstSecond offline']);
    });

    it('lets the other person keep typing after the merge arrives', async () => {
      const room = await openRoom([paragraph('p1', 'First'), paragraph('p2', 'Second')]);

      await merge(room.a, 'p1', 'p2');
      await settle();
      caretTo(room.b, 'p2', -1);
      type(room.b, ' 12');
      await settle();
      await exchange(room);

      expect(type(room.b, '34')).toBe(true);
      await settle();
      await exchange(room);
      expectEverywhere(room, ['paragraph:FirstSecond 1234']);
    });
  });

  describe('turn into another type', () => {
    it.each(['header', 'list'])('lets the other person keep typing when the block becomes a %s', async (tool) => {
      const room = await openRoom([paragraph('p1', 'Second')]);

      await convert(room.a, 'p1', tool);
      await settle();
      caretTo(room.b, 'p1', -1);
      type(room.b, ' 12');
      await settle();
      await exchange(room);

      expect(type(room.b, '34')).toBe(true);
      await settle();
      await exchange(room);
      expectEverywhere(room, [`${tool}:Second 1234`]);
    });
  });

  describe('split', () => {
    it.each(['a', 'b'] as const)('keeps offline text after the half it follows (%s arrives first)', async (first) => {
      const room = await openRoom([paragraph('p1', 'HeadTail')]);

      caretTo(room.b, 'p1', -1);
      type(room.b, ' offB');
      await settle();
      split(room.a, 'p1', 4);
      await settle();
      await exchange(room, first);

      expectEverywhere(room, ['paragraph:Head', 'paragraph:Tail offB']);
    });

    it('moves the caret of the person typing to the new block', async () => {
      const room = await openRoom([paragraph('p1', 'HeadTail')]);

      split(room.a, 'p1', 4);
      await settle();
      caretTo(room.b, 'p1', -1);
      type(room.b, ' 12');
      await settle();
      await exchange(room);

      expect(type(room.b, '34')).toBe(true);
      await settle();
      await exchange(room);
      expectEverywhere(room, ['paragraph:Head', 'paragraph:Tail 1234']);
    });
  });

  describe('Enter at the same point', () => {
    it.each(['a', 'b'] as const)('shows the second half once (%s arrives first)', async (first) => {
      const room = await openRoom([paragraph('p1', 'HeadTail')]);

      split(room.a, 'p1', 4);
      split(room.b, 'p1', 4);
      await settle();
      await exchange(room, first);

      expectEverywhere(room, ['paragraph:Head', 'paragraph:Tail']);
    });
  });

  describe('undo and redo take back only what that person did', () => {
    const undo = async (room: Room, person: Person): Promise<void> => {
      person.core.moduleInstances.YjsManager.undo();
      await settle();
      await exchange(room);
    };
    const redo = async (room: Room, person: Person): Promise<void> => {
      person.core.moduleInstances.YjsManager.redo();
      await settle();
      await exchange(room);
    };
    /** B types at the end of `id`, A does `act`, both unseen by the other. */
    const meet = async (room: Room, id: string, text: string, act: () => unknown): Promise<void> => {
      caretTo(room.b, id, -1);
      type(room.b, text);
      await settle();
      await act();
      await settle();
      await exchange(room);
    };

    it('the typist takes back text that a merge carried', async () => {
      const room = await openRoom([paragraph('p1', 'First'), paragraph('p2', 'Second')]);

      await meet(room, 'p2', ' offline', () => merge(room.a, 'p1', 'p2'));
      await undo(room, room.b);
      expectEverywhere(room, ['paragraph:FirstSecond']);
      await redo(room, room.b);
      expectEverywhere(room, ['paragraph:FirstSecond offline']);
    });

    it('the one who merged gets the block back with the typed text in it', async () => {
      const room = await openRoom([paragraph('p1', 'First'), paragraph('p2', 'Second')]);

      await meet(room, 'p2', ' offline', () => merge(room.a, 'p1', 'p2'));
      await undo(room, room.a);
      expectEverywhere(room, ['paragraph:First', 'paragraph:Second offline']);
    });

    it.each([
      { redone: false, asState: false, lines: ['paragraph:First', 'paragraph:Second offline'] },
      { redone: false, asState: true, lines: ['paragraph:First', 'paragraph:Second offline'] },
      { redone: true, asState: false, lines: ['paragraph:FirstSecond offline'] },
      { redone: true, asState: true, lines: ['paragraph:FirstSecond offline'] },
    ])('text typed meanwhile stays when the other person merged and undid it: %o', async ({ redone, asState, lines }) => {
      const room = await openRoom([paragraph('p1', 'First'), paragraph('p2', 'Second')]);

      caretTo(room.b, 'p2', -1);
      type(room.b, ' offline');
      await settle();
      await merge(room.a, 'p1', 'p2');
      await settle();
      room.a.core.moduleInstances.YjsManager.undo();
      await settle();
      if (redone) {
        room.a.core.moduleInstances.YjsManager.redo();
        await settle();
      }
      if (asState) {
        room.a.takeSent().forEach((update) => room.server.applyRemoteUpdate(update));
        room.b.receive(room.server.encodeStateAsUpdate());
        await settle();
      }
      await exchange(room);

      expectEverywhere(room, lines);
    });

    it('redo of a merge waits while the block holds text of the other person', async () => {
      const room = await openRoom([paragraph('p1', 'First'), paragraph('p2', 'Second')]);

      await merge(room.a, 'p1', 'p2');
      await settle();
      await exchange(room);
      await undo(room, room.a);
      caretTo(room.b, 'p2', -1);
      type(room.b, ' new');
      await settle();
      await exchange(room);
      await redo(room, room.a);
      expectEverywhere(room, ['paragraph:First', 'paragraph:Second new']);

      await undo(room, room.b);
      await redo(room, room.a);
      expectEverywhere(room, ['paragraph:FirstSecond']);
    });

    it('the typist takes back text that a split carried', async () => {
      const room = await openRoom([paragraph('p1', 'HeadTail')]);

      await meet(room, 'p1', ' offB', () => split(room.a, 'p1', 4));
      await undo(room, room.b);
      expectEverywhere(room, ['paragraph:Head', 'paragraph:Tail']);
      await redo(room, room.b);
      expectEverywhere(room, ['paragraph:Head', 'paragraph:Tail offB']);
    });

    // Undo never removes a block that holds a peer's words, so they keep a line of their own.
    it('the one who split gets their line back and the typed text stays', async () => {
      const room = await openRoom([paragraph('p1', 'HeadTail')]);

      await meet(room, 'p1', ' offB', () => split(room.a, 'p1', 4));
      await undo(room, room.a);
      expectEverywhere(room, ['paragraph:HeadTail', 'paragraph: offB']);
    });

    it.each(['a', 'b'] as const)('after Enter at the same point, undo by %s doubles nothing', async (who) => {
      const room = await openRoom([paragraph('p1', 'HeadTail')]);

      split(room.a, 'p1', 4);
      split(room.b, 'p1', 4);
      await settle();
      await exchange(room);
      await undo(room, room[who]);

      expect(linesOf(room.server).map((line) => line.slice('paragraph:'.length)).join('')).toBe('HeadTail');
      expect(linesOf(storeOf(room.a))).toEqual(linesOf(room.server));
      expect(linesOf(storeOf(room.b))).toEqual(linesOf(room.server));
    });
  });

  describe('a new table', () => {
    it('added without cells by something that never fills it gets one block per cell', async () => {
      const room = await openRoom([paragraph('p1', 'x')]);
      const update: Uint8Array[] = [];
      const stop = room.server.onUpdate((bytes) => update.push(bytes));

      room.server.addBlockAt({ id: 't1', type: 'table', data: { withHeadings: false, content: [] } }, { parentId: null, afterId: null });
      stop();
      update.forEach((bytes) => [room.a, room.b].forEach((person) => person.receive(bytes)));
      await settle(10);
      await exchange(room);
      await settle(10);
      await exchange(room);

      const blocks = room.server.toJSON();
      const cells = (blocks[0].data as { content: Array<Array<{ blocks: string[] }>> }).content.flat().flatMap((cell) => cell.blocks);

      expect(cells).toHaveLength(9);
      expect(blocks.filter((block) => block.parent === 't1').map((block) => block.id).sort()).toEqual([...cells].sort());
      expect(room.b.core.moduleInstances.BlockManager.getBlockById('t1')?.holder.querySelectorAll('[data-blok-table-cell-blocks] [contenteditable="true"]')).toHaveLength(9);
    });

    it('gets one block per cell while a second person has the page open', async () => {
      const room = await openRoom([paragraph('p1', '')]);

      room.a.core.moduleInstances.BlockManager.insert({ tool: 'table', index: 0, replace: true });
      await settle();
      await exchange(room);
      await settle();
      await exchange(room);

      const blocks = room.server.toJSON();
      const table = blocks.find((block) => block.type === 'table');
      const cells = (table?.data as { content: Array<Array<{ blocks: string[] }>> }).content.flat().flatMap((cell) => cell.blocks);

      expect(cells).toHaveLength(9);
      expect(blocks.filter((block) => block.parent === table?.id).map((block) => block.id).sort()).toEqual([...cells].sort());
    });
  });
});
