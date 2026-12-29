import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import * as Y from 'yjs';
import { UndoHistory } from '../../../../../src/components/modules/yjs/undo-history';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';

interface FakeBlock {
  id: string;
  inputs: HTMLElement[];
  currentInput: HTMLElement;
  currentInputIndex: number;
  parentId: string | null;
  selected: boolean;
  holder: HTMLElement;
}

const makeBlock = (id: string, text: string): FakeBlock => {
  const holder = document.createElement('div');
  const input = document.createElement('div');

  holder.setAttribute('data-blok-id', id);
  input.contentEditable = 'true';
  input.textContent = text;
  holder.appendChild(input);
  document.body.appendChild(holder);

  return { id, inputs: [input], currentInput: input, currentInputIndex: 0, parentId: null, selected: false, holder };
};

const textNode = (block: FakeBlock): Node => {
  const node = block.inputs[0].firstChild;

  if (node === null) {
    throw new Error(`block ${block.id} has no text`);
  }

  return node;
};

const putCaret = (block: FakeBlock, offset: number, end = offset): void => {
  const node = textNode(block);

  window.getSelection()?.setBaseAndExtent(node, offset, node, end);
};

describe('UndoHistory: the selection at the undo press', () => {
  let ydoc: Y.Doc;
  let ydata: Y.Map<unknown>;
  let history: UndoHistory;
  let blocks: FakeBlock[];
  let blok: BlokModules;
  let caret: { setToInput: ReturnType<typeof vi.fn>; setToBlock: ReturnType<typeof vi.fn>; positions: Record<string, string> };
  let selectBlock: Mock<(block: FakeBlock) => void>;
  let toolbar: { opened: boolean; close: ReturnType<typeof vi.fn>; tryToShow: ReturnType<typeof vi.fn>; followRestoredRange: ReturnType<typeof vi.fn> };

  const blockOf = (node: Node): FakeBlock | undefined =>
    blocks.find((block) => block.inputs.some((input) => input === node || input.contains(node)));

  const write = (value: string): void => {
    ydoc.transact(() => ydata.set('text', value), 'local');
  };

  beforeEach(() => {
    vi.clearAllMocks();
    ydoc = new Y.Doc();
    ydata = ydoc.getMap('data');
    blocks = [makeBlock('a', 'Alpha'), makeBlock('b', 'Beta'), makeBlock('c', 'Gamma')];

    caret = {
      // Moves the real selection, so a later press reads where the restore left it.
      setToInput: vi.fn((input: HTMLElement, _position: string, offset: number) => {
        const node = input.firstChild;

        if (node !== null) {
          window.getSelection()?.setBaseAndExtent(node, offset, node, offset);
        }
      }),
      setToBlock: vi.fn(),
      positions: { START: 'start', END: 'end', DEFAULT: 'default' },
    };
    selectBlock = vi.fn((block: FakeBlock) => {
      window.getSelection()?.removeAllRanges();
      Object.assign(block, { selected: true });
    });
    toolbar = { opened: false, close: vi.fn(), tryToShow: vi.fn(), followRestoredRange: vi.fn() };

    blok = {
      BlockManager: {
        currentBlock: undefined,
        getBlockById: (id: string) => blocks.find((block) => block.id === id),
        getBlockByChildNode: (node: Node) => blockOf(node),
        setCurrentBlockByChildNode: vi.fn(),
      },
      BlockSelection: {
        get selectedBlocks() {
          return blocks.filter((block) => block.selected);
        },
        get anyBlockSelected() {
          return blocks.some((block) => block.selected);
        },
        clearSelection: vi.fn(() => blocks.forEach((block) => Object.assign(block, { selected: false }))),
        clearSelectionExcept: vi.fn((kept: ReadonlySet<FakeBlock>) => {
          blocks.filter((block) => !kept.has(block)).forEach((block) => Object.assign(block, { selected: false }));
        }),
        selectBlock,
        // As the module does: the first one always, the others if they need it.
        selectBlocks: vi.fn((found: readonly FakeBlock[]) => {
          found.filter((block, at) => at === 0 || !block.selected).forEach((block) => selectBlock(block));
        }),
        adoptSelectionIntoNavigationMode: vi.fn(() => false),
        disableNavigationMode: vi.fn(),
      },
      InlineToolbar: toolbar,
      Caret: caret,
    } as unknown as BlokModules;

    history = new UndoHistory([ydata], blok);
  });

  afterEach(() => {
    history.destroy();
    blocks.forEach((block) => block.holder.remove());
    window.getSelection()?.removeAllRanges();
    vi.restoreAllMocks();
  });

  it('a key in the text does not look through the blocks for selected ones', () => {
    const lookedThrough = vi.spyOn(blok.BlockSelection, 'selectedBlocks', 'get');

    putCaret(blocks[0], 5);
    history.beginGesture('typing');
    write('Alpha one');
    putCaret(blocks[2], 5);

    expect(lookedThrough).not.toHaveBeenCalled();
  });

  it('redo puts the caret where it was at the matching undo press, not at the end of the edit', () => {
    putCaret(blocks[0], 5);
    history.beginGesture('typing');
    write('Alpha one');
    putCaret(blocks[2], 5);

    history.undo();
    caret.setToInput.mockClear();
    history.redo();

    expect(caret.setToInput).toHaveBeenLastCalledWith(blocks[2].inputs[0], 'default', 5);
  });

  it('redo gives back the block selection that was live at the undo press, with no caret', () => {
    putCaret(blocks[0], 5);
    history.beginGesture('typing');
    write('Alpha x');
    window.getSelection()?.removeAllRanges();
    blocks[0].selected = true;

    history.undo();
    caret.setToInput.mockClear();
    selectBlock.mockClear();
    history.redo();

    expect(selectBlock).toHaveBeenCalledWith(blocks[0]);
    expect(blocks.filter((block) => block.selected).map((block) => block.id)).toEqual(['a']);
    expect(caret.setToInput).not.toHaveBeenCalled();
  });

  it('redo falls back to the step\'s own caret when the undo press had no selection in the editor', () => {
    putCaret(blocks[0], 5);
    history.beginGesture('typing');
    write('Alpha one');
    window.getSelection()?.removeAllRanges();

    history.undo();
    window.getSelection()?.removeAllRanges();
    caret.setToInput.mockClear();
    history.redo();

    expect(caret.setToInput).toHaveBeenLastCalledWith(blocks[0].inputs[0], 'default', 5);
  });

  // Notion U047, U048: a redo pressed after an undo pressed with nothing live leaves nothing live.
  it('a redo restores nothing when the undo key press had no selection in the editor', () => {
    putCaret(blocks[0], 5);
    history.beginGesture('typing');
    write('Alpha one');
    window.getSelection()?.removeAllRanges();

    history.undo(undefined, true);
    window.getSelection()?.removeAllRanges();
    caret.setToInput.mockClear();
    selectBlock.mockClear();
    history.redo();

    expect(caret.setToInput).not.toHaveBeenCalled();
    expect(selectBlock).not.toHaveBeenCalled();
  });

  // Notion U109: the Trash toast's Restore is the user's own undo, like the key.
  it('a redo restores nothing after a step undone by a user press with no selection in the editor', () => {
    putCaret(blocks[0], 5);
    history.beginGesture('typing');
    write('Alpha one');
    window.getSelection()?.removeAllRanges();
    const [step] = (history as unknown as { caretUndoStack: unknown[] }).caretUndoStack;

    expect(history.undoStep(step as Parameters<UndoHistory['undoStep']>[0], true)).toBe(true);
    window.getSelection()?.removeAllRanges();
    caret.setToInput.mockClear();
    selectBlock.mockClear();
    history.redo();

    expect(caret.setToInput).not.toHaveBeenCalled();
    expect(selectBlock).not.toHaveBeenCalled();
  });

  it('a redo puts the caret at the step end when the undo key press had nothing live but a caret is live at the redo press', () => {
    putCaret(blocks[0], 5);
    history.beginGesture('typing');
    write('Alpha one');
    window.getSelection()?.removeAllRanges();

    history.undo(undefined, true);
    // The replay moved the caret the undo gave; the step ended at 5.
    putCaret(blocks[0], 0);
    caret.setToInput.mockClear();
    history.redo();

    expect(caret.setToInput).toHaveBeenLastCalledWith(blocks[0].inputs[0], 'default', 5);
  });

  // Notion U047: the undo press selected the block the redo deletes again.
  it('a redo restores nothing when the blocks selected at the undo key press are gone', () => {
    putCaret(blocks[0], 5);
    history.beginGesture('discrete');
    write('deleted b');
    window.getSelection()?.removeAllRanges();
    blocks[1].selected = true;

    history.undo(undefined, true);
    // In the page the undo gives a block selection back, not a caret.
    window.getSelection()?.removeAllRanges();
    const [gone] = blocks.splice(1, 1);

    gone.holder.remove();
    caret.setToInput.mockClear();
    selectBlock.mockClear();
    history.redo();

    expect(caret.setToInput).not.toHaveBeenCalled();
    expect(selectBlock).not.toHaveBeenCalled();
  });

  it('undo of a step made on a block selection gives that block selection back, with no caret', () => {
    window.getSelection()?.removeAllRanges();
    blocks[1].selected = true;
    history.beginGesture('discrete');
    write('deleted b');
    blocks[1].selected = false;
    putCaret(blocks[0], 0);

    caret.setToInput.mockClear();
    history.undo();

    expect(blocks.filter((block) => block.selected).map((block) => block.id)).toEqual(['b']);
    expect(caret.setToInput).not.toHaveBeenCalled();
  });

  it('undo leaves the blocks that are still selected as they are', () => {
    window.getSelection()?.removeAllRanges();
    blocks.forEach((block) => Object.assign(block, { selected: true }));
    history.beginGesture('discrete');
    write('checked');
    // A block selected or cleared since then is still put right.
    blocks[1].selected = false;
    selectBlock.mockClear();

    history.undo();

    expect(blocks.map((block) => block.selected)).toEqual([true, true, true]);
    // The first one tells the module that a selection stands; the second one was missing.
    expect(selectBlock.mock.calls.map(([block]) => block.id)).toEqual(['a', 'b']);
    expect(blok.BlockSelection.clearSelection).not.toHaveBeenCalled();
  });

  it('undo of a step marked as made on picked-up blocks (a drag) selects them, not the caret the gesture began with', () => {
    putCaret(blocks[0], 3);
    history.beginGesture('discrete');
    history.markBlocksBefore(['c']);
    write('moved c');
    putCaret(blocks[0], 0);

    caret.setToInput.mockClear();
    history.undo();

    expect(blocks.filter((block) => block.selected).map((block) => block.id)).toEqual(['c']);
    expect(caret.setToInput).not.toHaveBeenCalled();
  });

  it('undo selects a block that has no text input instead of dropping the caret nowhere', () => {
    const bare = { ...makeBlock('x', ''), inputs: [] };

    blocks.push(bare);
    putCaret(blocks[0], 5);
    history.beginGesture('discrete');
    write('colour');
    (history as unknown as { caretUndoStack: Array<{ before: unknown }> }).caretUndoStack[0].before = { blockId: 'x', inputIndex: 0, offset: 0 };

    history.undo();

    expect(selectBlock).toHaveBeenCalledWith(bare);
    expect(caret.setToBlock).not.toHaveBeenCalled();
  });

  it('keeps focus on a block\'s own control, like a to-do checkbox, through undo and redo', () => {
    const checkbox = document.createElement('input');

    checkbox.type = 'checkbox';
    blocks[0].holder.prepend(checkbox);
    putCaret(blocks[0], 5);
    checkbox.focus();
    history.beginGesture('discrete');
    write('checked');

    history.undo();
    expect(checkbox).toHaveFocus();
    expect(caret.setToInput).not.toHaveBeenCalled();

    history.redo();
    expect(checkbox).toHaveFocus();
    expect(caret.setToInput).not.toHaveBeenCalled();
  });

  it('undo of typing puts the caret back in the text even when the block\'s checkbox has focus', () => {
    const checkbox = document.createElement('input');

    checkbox.type = 'checkbox';
    blocks[0].holder.prepend(checkbox);
    putCaret(blocks[0], 5);
    history.beginGesture('typing');
    write('Alpha one');
    blocks[0].inputs[0].textContent = 'Alpha one';
    putCaret(blocks[0], 9);
    checkbox.focus();

    history.undo();

    expect(caret.setToInput).toHaveBeenLastCalledWith(blocks[0].inputs[0], 'default', 5);
  });

  it('puts the restored caret back into a block the replay rebuilt after the restore', () => {
    putCaret(blocks[0], 5);
    history.beginGesture('typing');
    write('Alpha one');
    history.undo();

    // The rebuild swaps in a new block with the same id, and focus drops.
    const rebuilt = makeBlock('a', 'Alpha one');

    blocks[0].holder.remove();
    blocks[0] = rebuilt;
    window.getSelection()?.removeAllRanges();
    caret.setToInput.mockClear();

    history.reapplyCaretAfterRebuild('a');

    expect(caret.setToInput).toHaveBeenLastCalledWith(rebuilt.inputs[0], 'default', 5);
  });

  it('puts the restored caret back when the replay rebuilt the block\'s container', () => {
    blocks[1].parentId = 'a';
    putCaret(blocks[1], 4);
    history.beginGesture('discrete');
    write('container colour');
    history.undo();
    window.getSelection()?.removeAllRanges();
    caret.setToInput.mockClear();

    history.reapplyCaretAfterRebuild('a');

    expect(caret.setToInput).toHaveBeenLastCalledWith(blocks[1].inputs[0], 'default', 4);
  });

  it('selects a block again when the replay rebuilt it after its block selection was restored', () => {
    window.getSelection()?.removeAllRanges();
    blocks[1].selected = true;
    history.beginGesture('discrete');
    write('turned into a heading');
    history.undo();
    expect(blocks[1].selected).toBe(true);

    // The rebuild swaps in a new, unselected block with the same id.
    const rebuilt = makeBlock('b', 'Beta');

    blocks[1].holder.remove();
    blocks[1] = rebuilt;

    history.reapplyCaretAfterRebuild('b');

    expect(rebuilt.selected).toBe(true);
    expect(caret.setToInput).not.toHaveBeenCalled();
  });

  /** Undoes a step made with these blocks selected, then rebuilds block b as a new, unselected block. */
  const undoAndRebuild = (selected: string[]): FakeBlock => {
    window.getSelection()?.removeAllRanges();
    blocks.forEach((block) => Object.assign(block, { selected: selected.includes(block.id) }));
    history.beginGesture('discrete');
    write('indented');
    history.undo();

    const rebuilt = makeBlock('b', 'Beta');

    blocks[1].holder.remove();
    blocks[1] = rebuilt;
    selectBlock.mockClear();
    vi.mocked(blok.BlockSelection.clearSelection).mockClear();

    return rebuilt;
  };

  it('selects only the rebuilt block again when the rest of the selection still stands', () => {
    const rebuilt = undoAndRebuild(['a', 'b', 'c']);

    history.reapplyCaretAfterRebuild('b');

    expect(blocks.map((block) => block.selected)).toEqual([true, true, true]);
    expect(selectBlock.mock.calls).toEqual([[rebuilt]]);
    expect(blok.BlockSelection.clearSelection).not.toHaveBeenCalled();
    expect(blok.BlockManager.currentBlock).toBe(blocks[0]);
  });

  it('restores the whole selection after a rebuild when another block got selected', () => {
    undoAndRebuild(['a', 'b']);
    blocks[2].selected = true;

    history.reapplyCaretAfterRebuild('b');

    expect(blocks.map((block) => block.selected)).toEqual([true, true, false]);
  });

  it('selects the other blocks again too when a rebuild finds them unselected', () => {
    undoAndRebuild(['a', 'b', 'c']);
    blocks[2].selected = false;

    history.reapplyCaretAfterRebuild('b');

    expect(blocks.map((block) => block.selected)).toEqual([true, true, true]);
  });

  it('leaves the caret alone after a rebuild when the user has moved it', () => {
    putCaret(blocks[0], 5);
    history.beginGesture('typing');
    write('Alpha one');
    history.undo();
    putCaret(blocks[2], 2);
    history.beginGesture('discrete');
    caret.setToInput.mockClear();

    history.reapplyCaretAfterRebuild('a');

    expect(caret.setToInput).not.toHaveBeenCalled();
  });

  it('a caret restore still clears a block selection left from before', () => {
    putCaret(blocks[0], 5);
    history.beginGesture('typing');
    write('Alpha one');
    window.getSelection()?.removeAllRanges();
    blocks[2].selected = true;

    history.undo();

    expect(blocks.some((block) => block.selected)).toBe(false);
    expect(caret.setToInput).toHaveBeenLastCalledWith(blocks[0].inputs[0], 'default', 5);
  });

  it('keeps an open inline toolbar open over a restored range and refreshes its active states', () => {
    putCaret(blocks[0], 0, 5);
    history.beginGesture('discrete');
    write('bold');
    toolbar.opened = true;

    history.undo();

    expect(toolbar.close).not.toHaveBeenCalled();
    expect(toolbar.followRestoredRange).toHaveBeenCalled();
  });

  it('starts a restored range inside the mark it covers, so the toolbar reads the mark', () => {
    const input = blocks[0].inputs[0];

    input.innerHTML = 'Hello <i>brave</i> world';
    const word = input.querySelector('i')?.firstChild ?? null;

    if (word === null) {
      throw new Error('no mark');
    }
    window.getSelection()?.setBaseAndExtent(word, 0, word, 5);
    history.beginGesture('discrete');
    write('italic');
    putCaret(blocks[1], 0);

    history.undo();

    expect(window.getSelection()?.getRangeAt(0).startContainer).toBe(word);
    expect(window.getSelection()?.toString()).toBe('brave');
  });

  it('opens the inline toolbar for a restored non-collapsed range', () => {
    putCaret(blocks[0], 0, 5);
    history.beginGesture('discrete');
    write('deleted range');
    putCaret(blocks[0], 0);

    history.undo();

    const selection = window.getSelection();

    expect(selection?.isCollapsed).toBe(false);
    expect(toolbar.tryToShow).toHaveBeenCalled();
  });
});
