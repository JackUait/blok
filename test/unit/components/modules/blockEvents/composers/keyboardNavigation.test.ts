import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeyboardNavigation } from '../../../../../../src/components/modules/blockEvents/composers/keyboardNavigation';
import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';
import type { Block } from '../../../../../../src/components/block';
import { keyCodes } from '../../../../../../src/components/utils';
import * as caretUtils from '../../../../../../src/components/utils/caret/index';
import { SelectionUtils } from '../../../../../../src/components/selection';

const createKeyboardEvent = (options: Partial<KeyboardEvent> = {}): KeyboardEvent => {
  let defaultPrevented = false;
  const preventDefaultFn = vi.fn(() => {
    defaultPrevented = true;
  });

  const mockEvent = {
    keyCode: options.keyCode ?? 0,
    key: options.key ?? '',
    code: options.code ?? '',
    ctrlKey: options.ctrlKey ?? false,
    metaKey: options.metaKey ?? false,
    altKey: options.altKey ?? false,
    shiftKey: options.shiftKey ?? false,
    target: options.target ?? null,
    get defaultPrevented() {
      return defaultPrevented;
    },
    preventDefault: preventDefaultFn,
    stopPropagation: vi.fn(),
    stopImmediatePropagation: vi.fn(),
    ...options,
  };

  return mockEvent as unknown as KeyboardEvent;
};

const createBlock = (overrides: Partial<Block> = {}): Block => {
  const input = document.createElement('div');
  input.contentEditable = 'true';
  input.textContent = '';

  const holder = document.createElement('div');
  holder.appendChild(input);

  return {
    id: 'test-block',
    name: 'paragraph',
    holder,
    currentInput: input,
    inputs: [input],
    firstInput: input,
    lastInput: input,
    tool: {
      isDefault: true,
      isLineBreaksEnabled: false,
      name: 'paragraph',
    },
    isEmpty: false,
    hasMedia: false,
    mergeable: true, // Blocks are mergeable by default in tests
    parentId: null,
    contentIds: [],
    updateCurrentInput: vi.fn(),
    save: vi.fn(() => Promise.resolve({})),
    render: vi.fn(),
    ...overrides,
  } as unknown as Block;
};

const createBlokModules = (overrides: Partial<BlokModules> = {}): BlokModules => {
  const mockBlock = createBlock();
  const mockPreviousBlock = createBlock({ id: 'prev-block' });
  const mockNextBlock = createBlock({ id: 'next-block' });

  const defaults: Partial<BlokModules> = {
    BlockManager: {
      currentBlock: mockBlock,
      previousBlock: mockPreviousBlock,
      nextBlock: mockNextBlock,
      blocks: [mockPreviousBlock, mockBlock, mockNextBlock],
      currentBlockIndex: 1,
      insertDefaultBlockAtIndex: vi.fn(() => mockBlock),
      split: vi.fn(() => mockBlock),
      removeBlock: vi.fn(),
      setCurrentBlockByChildNode: vi.fn(),
      mergeBlocks: vi.fn(() => Promise.resolve()),
      setBlockParent: vi.fn(),
      getBlockById: vi.fn(() => undefined),
    } as unknown as BlokModules['BlockManager'],
    Caret: {
      positions: { START: 'start', END: 'end', DEFAULT: 'default' },
      setToBlock: vi.fn(),
      navigateNext: vi.fn(() => false),
      navigatePrevious: vi.fn(() => false),
      navigateVerticalNext: vi.fn(() => false),
      navigateVerticalPrevious: vi.fn(() => false),
    } as unknown as BlokModules['Caret'],
    Toolbar: {
      opened: false,
      close: vi.fn(),
      moveAndOpen: vi.fn(),
      hideBlockActions: vi.fn(),
    } as unknown as BlokModules['Toolbar'],
    InlineToolbar: {
      opened: false,
      close: vi.fn(),
    } as unknown as BlokModules['InlineToolbar'],
    UI: {
      someToolbarOpened: false,
      someFlipperButtonFocused: false,
      closeAllToolbars: vi.fn(),
      isRtl: false,
    } as unknown as BlokModules['UI'],
    BlockSelection: {
      anyBlockSelected: false,
      clearSelection: vi.fn(),
      selectBlock: vi.fn(),
    } as unknown as BlokModules['BlockSelection'],
    CrossBlockSelection: {
      toggleBlockSelectedState: vi.fn(),
    } as unknown as BlokModules['CrossBlockSelection'],
    YjsManager: {
      stopCapturing: vi.fn(),
      markCaretBeforeChange: vi.fn(),
      updateLastCaretAfterPosition: vi.fn(),
    } as unknown as BlokModules['YjsManager'],
  };

  const mergedState: Partial<BlokModules> = { ...defaults };

  for (const [moduleName, moduleOverrides] of Object.entries(overrides) as Array<[keyof BlokModules, unknown]>) {
    const defaultModule = defaults[moduleName];

    if (
      defaultModule !== undefined &&
      defaultModule !== null &&
      typeof defaultModule === 'object' &&
      moduleOverrides !== null &&
      typeof moduleOverrides === 'object'
    ) {
      (mergedState as unknown as Record<keyof BlokModules, BlokModules[keyof BlokModules]>)[moduleName] = {
        ...(defaultModule as unknown as Record<string, unknown>),
        ...(moduleOverrides as Record<string, unknown>),
      } as unknown as BlokModules[typeof moduleName];
    } else if (moduleOverrides !== undefined) {
      (mergedState as Record<keyof BlokModules, BlokModules[keyof BlokModules]>)[moduleName] =
        moduleOverrides as BlokModules[typeof moduleName];
    }
  }

  // Sibling lookups read the flat list, so it must follow the overridden neighbours.
  const manager = mergedState.BlockManager as unknown as Record<string, unknown> & {
    previousBlock?: Block | null;
    currentBlock?: Block;
    nextBlock?: Block | null;
  };
  const blockManagerOverrides = (overrides.BlockManager ?? {}) as Record<string, unknown>;

  if (!('blocks' in blockManagerOverrides)) {
    manager.blocks = [manager.previousBlock, manager.currentBlock, manager.nextBlock]
      .filter((block): block is Block => block !== null && block !== undefined);
  }

  const flat = (): Block[] => (manager.blocks as Block[] | undefined) ?? [];

  manager.getBlockIndex ??= (block: Block): number => flat().indexOf(block);
  manager.getBlockByIndex ??= (index: number): Block | undefined => flat()[index];

  return mergedState as BlokModules;
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('KeyboardNavigation', () => {
  describe('handleTab', () => {
    /**
     * Builds modules whose BlockManager can resolve preceding/following siblings
     * and reparent — the structural Tab nesting reads the flat blocks array and
     * the parent's contentIds.
     */
    const tabModules = (
      blocks: Block[],
      current: Block | undefined,
      caret: Partial<BlokModules['Caret']> = {}
    ): BlokModules => createBlokModules({
      BlockManager: {
        currentBlock: current,
        blocks,
        getBlockIndex: (block: Block) => blocks.indexOf(block),
        getBlockByIndex: (index: number) => blocks[index],
        getBlockById: (id: string) => blocks.find((block) => block.id === id),
        setBlockParent: vi.fn(),
      } as unknown as BlokModules['BlockManager'],
      Caret: {
        navigateNext: vi.fn(() => false),
        navigatePrevious: vi.fn(() => false),
        ...caret,
      } as unknown as BlokModules['Caret'],
    });

    it('nests the current block under its preceding sibling on Tab', () => {
      const previous = createBlock({ id: 'prev', parentId: null });
      const current = createBlock({ id: 'cur', parentId: null });
      const blok = tabModules([previous, current], current);
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const navigateNext = blok.Caret.navigateNext as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);

      keyboardNavigation.handleTab(createKeyboardEvent({ key: 'Tab', shiftKey: false }));

      expect(setBlockParent).toHaveBeenCalledWith(current, 'prev');
      expect(navigateNext).not.toHaveBeenCalled();
    });

    it('nests under the preceding SIBLING, skipping a deeper block between them', () => {
      const a = createBlock({ id: 'a', parentId: null });
      const child = createBlock({ id: 'child', parentId: 'a' });
      const current = createBlock({ id: 'cur', parentId: null });
      const blok = tabModules([a, child, current], current);
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);

      keyboardNavigation.handleTab(createKeyboardEvent({ key: 'Tab', shiftKey: false }));

      // The preceding sibling at the same level is `a`, not the deeper `child`.
      expect(setBlockParent).toHaveBeenCalledWith(current, 'a');
    });

    it('is a strict no-op when the block is the first child of a parent (no preceding sibling)', () => {
      const parent = createBlock({ id: 'p', parentId: null });
      const current = createBlock({ id: 'cur', parentId: 'p' });
      const navigateNext = vi.fn(() => true);
      const blok = tabModules([parent, current], current, { navigateNext });
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Tab', shiftKey: false });

      keyboardNavigation.handleTab(event);

      // Notion: Tab never relocates the caret to another block. When indent is
      // impossible (no preceding sibling) it does nothing — caret stays put — but
      // it still preventDefaults so native Tab never moves focus out of the editor.
      expect(setBlockParent).not.toHaveBeenCalled();
      expect(navigateNext).not.toHaveBeenCalled();
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    });

    it('is a strict no-op when the preceding sibling owns its children (a table)', () => {
      const table = createBlock({
        id: 'table',
        name: 'table',
        parentId: null,
        tool: { name: 'table', ownsChildren: true } as unknown as Block['tool'],
      });
      const current = createBlock({ id: 'cur', parentId: null });
      const blok = tabModules([table, current], current);
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Tab', shiftKey: false });

      keyboardNavigation.handleTab(event);

      // A table's contentIds ARE its cell blocks. Adopting the paragraph would
      // make it a rogue cell block, and the table renders it inside its first
      // cell — the block visibly teleports into the table. Tab is a no-op here.
      expect(setBlockParent).not.toHaveBeenCalled();
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    });

    it('is a strict no-op when the preceding sibling takes no children (a page)', () => {
      const page = createBlock({
        id: 'pg',
        name: 'page',
        parentId: null,
        tool: { name: 'page', acceptsChildren: false } as unknown as Block['tool'],
      });
      const current = createBlock({ id: 'cur', parentId: null });
      const blok = tabModules([page, current], current);
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Tab', shiftKey: false });

      keyboardNavigation.handleTab(event);

      expect(setBlockParent).not.toHaveBeenCalled();
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    });

    it('does not hand the following siblings to an outdented block that takes no children', () => {
      const parent = createBlock({ id: 'p', parentId: null, contentIds: ['pg', 'c'] });
      const page = createBlock({
        id: 'pg',
        name: 'page',
        parentId: 'p',
        tool: { name: 'page', acceptsChildren: false } as unknown as Block['tool'],
      });
      const c = createBlock({ id: 'c', parentId: 'p' });
      const blok = tabModules([parent, page, c], page);
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);

      keyboardNavigation.handleTab(createKeyboardEvent({ key: 'Tab', shiftKey: true }));

      expect(setBlockParent).not.toHaveBeenCalledWith(c, 'pg');
      expect(setBlockParent).toHaveBeenCalledWith(page, null);
    });

    it('still nests under a preceding sibling that merely HAS children (a toggle)', () => {
      const toggle = createBlock({ id: 'toggle', name: 'toggle', parentId: null, contentIds: ['kid'] });
      const kid = createBlock({ id: 'kid', parentId: 'toggle' });
      const current = createBlock({ id: 'cur', parentId: null });
      const blok = tabModules([toggle, kid, current], current);
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);

      keyboardNavigation.handleTab(createKeyboardEvent({ key: 'Tab', shiftKey: false }));

      // Only TOOL-OWNED children are off limits. Blocks whose children are plain
      // user content (toggle, callout, paragraph) still accept a Tab-nested child.
      expect(setBlockParent).toHaveBeenCalledWith(current, 'toggle');
    });

    it('outdents to the grandparent and adopts following siblings on Shift+Tab', () => {
      const parent = createBlock({ id: 'p', parentId: null, contentIds: ['a', 'b', 'c'] });
      const a = createBlock({ id: 'a', parentId: 'p' });
      const current = createBlock({ id: 'b', parentId: 'p' });
      const c = createBlock({ id: 'c', parentId: 'p' });
      const blok = tabModules([parent, a, current, c], current);
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const navigatePrevious = blok.Caret.navigatePrevious as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);

      keyboardNavigation.handleTab(createKeyboardEvent({ key: 'Tab', shiftKey: true }));

      // The following sibling `c` is adopted under `b`, then `b` moves up to root.
      expect(setBlockParent).toHaveBeenCalledWith(c, 'b');
      expect(setBlockParent).toHaveBeenCalledWith(current, null);
      expect(navigatePrevious).not.toHaveBeenCalled();
    });

    it('nests a list item structurally under its preceding sibling on Tab', () => {
      const previous = createBlock({ id: 'prev', parentId: null, name: 'list' });
      const current = createBlock({ id: 'cur', parentId: null, name: 'list' });
      const navigateNext = vi.fn(() => true);
      const blok = tabModules([previous, current], current, { navigateNext });
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);

      keyboardNavigation.handleTab(createKeyboardEvent({ key: 'Tab', shiftKey: false }));

      // List nesting is structural now — identical to text/headers — so the item
      // is reparented under its preceding sibling rather than mutating a flat depth.
      expect(setBlockParent).toHaveBeenCalledWith(current, 'prev');
      expect(navigateNext).not.toHaveBeenCalled();
    });

    it('outdents a list item structurally to the grandparent on Shift+Tab', () => {
      const parent = createBlock({ id: 'p', parentId: null, name: 'list', contentIds: ['cur'] });
      const current = createBlock({ id: 'cur', parentId: 'p', name: 'list' });
      const blok = tabModules([parent, current], current);
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);

      keyboardNavigation.handleTab(createKeyboardEvent({ key: 'Tab', shiftKey: true }));

      expect(setBlockParent).toHaveBeenCalledWith(current, null);
    });

    it('is a strict no-op when there is no preceding block on Tab', () => {
      const current = createBlock({ id: 'cur', parentId: null });
      const navigateNext = vi.fn(() => true);
      const blok = tabModules([current], current, { navigateNext });
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Tab', shiftKey: false });

      keyboardNavigation.handleTab(event);

      expect(setBlockParent).not.toHaveBeenCalled();
      expect(navigateNext).not.toHaveBeenCalled();
      // No-op Tab still preventDefaults so focus stays inside the editor.
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    });

    it('is a strict no-op when block is already at root on Shift+Tab', () => {
      const current = createBlock({ id: 'cur', parentId: null });
      const navigatePrevious = vi.fn(() => true);
      const blok = tabModules([current], current, { navigatePrevious });
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Tab', shiftKey: true });

      keyboardNavigation.handleTab(event);

      expect(setBlockParent).not.toHaveBeenCalled();
      expect(navigatePrevious).not.toHaveBeenCalled();
      // No-op Shift+Tab still preventDefaults so focus stays inside the editor.
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    });

    it('does not navigate when InlineToolbar is opened', () => {
      const previous = createBlock({ id: 'prev', parentId: null });
      const current = createBlock({ id: 'cur', parentId: null });
      const navigateNext = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: current,
          blocks: [previous, current],
          getBlockIndex: (block: Block) => [previous, current].indexOf(block),
          getBlockByIndex: (index: number) => [previous, current][index],
          getBlockById: vi.fn(),
          setBlockParent: vi.fn(),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          navigateNext,
        } as unknown as BlokModules['Caret'],
        InlineToolbar: {
          opened: true,
        } as unknown as BlokModules['InlineToolbar'],
      });
      const setBlockParent = blok.BlockManager.setBlockParent as ReturnType<typeof vi.fn>;
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Tab' });

      keyboardNavigation.handleTab(event);

      expect(navigateNext).not.toHaveBeenCalled();
      expect(setBlockParent).not.toHaveBeenCalled();
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    describe('caret across the reparent', () => {
      const textBlock = (id: string, text: string, overrides: Partial<Block> = {}): Block => {
        const block = createBlock({ id, parentId: null, ...overrides });

        block.inputs[0].textContent = text;
        document.body.appendChild(block.holder);

        return block;
      };

      const caretAt = (block: Block, offset: number): void => {
        const text = block.inputs[0].firstChild;

        if (text === null) {
          throw new Error('block has no text');
        }
        window.getSelection()?.setPosition(text, offset);
      };

      const caretOffsetIn = (block: Block): number | null => {
        const selection = window.getSelection();
        const text = block.inputs[0].firstChild;

        return selection?.anchorNode === text ? selection?.anchorOffset ?? null : null;
      };

      // A real reparent re-inserts the holder; the DOM collapses a selection inside a removed node.
      const movingReparent = (parent: Block, current: Block) => vi.fn((block: Block, parentId: string | null) => {
        Object.assign(block, { parentId });
        current.holder.remove();
        parent.holder.appendChild(current.holder);
      });

      afterEach(() => {
        document.body.replaceChildren();
        window.getSelection()?.removeAllRanges();
      });

      it('keeps the caret offset when Tab moves the holder', () => {
        const previous = textBlock('prev', 'one', { name: 'list' });
        const current = textBlock('cur', 'two', { name: 'list' });
        const blok = tabModules([previous, current], current);

        Object.assign(blok.BlockManager, { setBlockParent: movingReparent(previous, current) });
        caretAt(current, 3);

        new KeyboardNavigation(blok).handleTab(createKeyboardEvent({ key: 'Tab', shiftKey: false }));

        expect(caretOffsetIn(current)).toBe(3);
      });

      it('keeps the caret offset when Shift+Tab moves the holder', () => {
        const parent = textBlock('p', 'one', { name: 'list', contentIds: ['cur'] });
        const current = textBlock('cur', 'two', { name: 'list', parentId: 'p' });
        const blok = tabModules([parent, current], current);

        Object.assign(blok.BlockManager, { setBlockParent: vi.fn((block: Block, parentId: string | null) => {
          Object.assign(block, { parentId });
          current.holder.remove();
          document.body.appendChild(current.holder);
        }) });
        caretAt(current, 2);

        new KeyboardNavigation(blok).handleTab(createKeyboardEvent({ key: 'Tab', shiftKey: true }));

        expect(caretOffsetIn(current)).toBe(2);
      });

      it('opens a closed toggle it nests into, before the caret comes back', () => {
        const toggle = textBlock('toggle', 'Tog', { name: 'toggle', contentIds: [] });
        const marker = document.createElement('div');

        marker.setAttribute('data-blok-toggle-open', 'false');
        toggle.holder.prepend(marker);
        const order: string[] = [];
        const call = vi.fn((method: string) => {
          order.push(`call:${method}`);
          marker.setAttribute('data-blok-toggle-open', 'true');
        });

        Object.assign(toggle, { call });
        const current = textBlock('cur', 'move me');
        const blok = tabModules([toggle, current], current);

        Object.assign(blok.BlockManager, { setBlockParent: movingReparent(toggle, current) });
        caretAt(current, 7);
        const setBaseAndExtent = Selection.prototype.setBaseAndExtent;

        vi.spyOn(Selection.prototype, 'setBaseAndExtent').mockImplementation(function (this: Selection, ...args) {
          order.push('selection');
          setBaseAndExtent.apply(this, args);
        });

        new KeyboardNavigation(blok).handleTab(createKeyboardEvent({ key: 'Tab', shiftKey: false }));

        expect(call).toHaveBeenCalledWith('expand');
        expect(caretOffsetIn(current)).toBe(7);
        expect(order).toEqual(['call:expand', 'selection']);
      });

      it('leaves an open parent alone', () => {
        const toggle = textBlock('toggle', 'Tog', { name: 'toggle', contentIds: [] });
        const marker = document.createElement('div');

        marker.setAttribute('data-blok-toggle-open', 'true');
        toggle.holder.prepend(marker);
        const call = vi.fn();

        Object.assign(toggle, { call });
        const current = textBlock('cur', 'move me');
        const blok = tabModules([toggle, current], current);

        Object.assign(blok.BlockManager, { setBlockParent: movingReparent(toggle, current) });
        caretAt(current, 4);

        new KeyboardNavigation(blok).handleTab(createKeyboardEvent({ key: 'Tab', shiftKey: false }));

        expect(call).not.toHaveBeenCalled();
        expect(caretOffsetIn(current)).toBe(4);
      });
    });

    it('preventDefaults when indent is impossible so focus never tabs out of the editor', () => {
      const current = createBlock({ id: 'cur', parentId: null });
      const navigateNext = vi.fn(() => false);
      const blok = tabModules([current], current, { navigateNext });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Tab', shiftKey: false });

      keyboardNavigation.handleTab(event);

      // No indent target and no caret relocation: this is a strict no-op, but Notion
      // never tabs focus out of the editor, so preventDefault IS called.
      expect(navigateNext).not.toHaveBeenCalled();
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    });
  });

  describe('handleEnter', () => {
    it('returns early when there is no current block', () => {
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: undefined,
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      keyboardNavigation.handleEnter(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('returns early when tool has line breaks enabled', () => {
      const mockBlock = createBlock({
        tool: {
          isLineBreaksEnabled: true,
          isDefault: true,
          name: 'code',
        } as unknown as Block['tool'],
      });
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      keyboardNavigation.handleEnter(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('returns early when toolbar is open with focused button', () => {
      const blok = createBlokModules({
        UI: {
          someToolbarOpened: true,
          someFlipperButtonFocused: true,
        } as unknown as BlokModules['UI'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      keyboardNavigation.handleEnter(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('returns early for Shift+Enter (line break)', () => {
      const blok = createBlokModules();
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter', shiftKey: true });

      keyboardNavigation.handleEnter(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('creates new block and prevents default for regular Enter', () => {
      const moveAndOpen = vi.fn();
      const setToBlock = vi.fn();
      const stopCapturing = vi.fn();
      const mockBlock = createBlock();
      const insertedBlock = createBlock({ id: 'inserted-block' });
      const insertDefaultBlockAtIndex = vi.fn(() => insertedBlock);
      const split = vi.fn(() => insertedBlock);
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          split,
          insertDefaultBlockAtIndex,
          currentBlockIndex: 0,
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          moveAndOpen,
        } as unknown as BlokModules['Toolbar'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        YjsManager: {
          stopCapturing,
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      keyboardNavigation.handleEnter(event);

      // Verify that a block operation was performed (either split or insert)
      const blockOperationCalled = split.mock.calls.length > 0 || insertDefaultBlockAtIndex.mock.calls.length > 0;
      expect(blockOperationCalled).toBe(true);
      // Verify the returned block was focused
      expect(setToBlock).toHaveBeenCalled();
      expect(moveAndOpen).toHaveBeenCalled();
      // Verify default browser behavior was prevented
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    });

    it('replaces an empty heading with a paragraph in place on Enter and focuses it', () => {
      const setToBlock = vi.fn();
      const headingInput = document.createElement('div');
      headingInput.contentEditable = 'true';
      const headingBlock = createBlock({
        id: 'heading-block',
        name: 'header',
        isEmpty: true,
        parentId: null,
        currentInput: headingInput,
        tool: {
          isDefault: false,
          isLineBreaksEnabled: false,
          name: 'header',
        } as unknown as Block['tool'],
      });
      const paragraphBlock = createBlock({ id: 'paragraph-in-place' });
      const replace = vi.fn(() => paragraphBlock);
      const insertDefaultBlockAtIndex = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: headingBlock,
          currentBlockIndex: 1,
          replace,
          insertDefaultBlockAtIndex,
          split: vi.fn(),
          setBlockParent: vi.fn(),
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Tools: {
          defaultTool: { name: 'paragraph' },
        } as unknown as BlokModules['Tools'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          moveAndOpen: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
        YjsManager: {
          stopCapturing: vi.fn(),
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const startSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);
      const endSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      // The heading is converted to a paragraph IN PLACE — no extra block inserted.
      expect(replace).toHaveBeenCalledWith(headingBlock, 'paragraph', { text: '' });
      expect(insertDefaultBlockAtIndex).not.toHaveBeenCalled();
      // Focus moves into the replacement paragraph.
      expect(setToBlock).toHaveBeenCalledWith(paragraphBlock);

      startSpy.mockRestore();
      endSpy.mockRestore();
    });

    it('keeps the new block at the same nesting level (inherits parent) when Enter is pressed at the end of a nested paragraph', () => {
      const nestedBlock = createBlock({ id: 'nested', parentId: 'parent-x' });
      const newBlock = createBlock({ id: 'new-block', parentId: null });
      const insertDefaultBlockAtIndex = vi.fn(() => newBlock);
      const setBlockParent = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: nestedBlock,
          currentBlockIndex: 1,
          insertDefaultBlockAtIndex,
          setBlockParent,
          split: vi.fn(),
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const startSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);
      const endSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      expect(insertDefaultBlockAtIndex).toHaveBeenCalled();
      // The new sibling inherits the source block's parent so it stays nested at
      // the same structural level (Notion keeps the new line indented).
      expect(setBlockParent).toHaveBeenCalledWith(newBlock, 'parent-x');

      startSpy.mockRestore();
      endSpy.mockRestore();
    });

    it('keeps the block inserted above at the same nesting level when Enter is pressed at the start of a nested paragraph', () => {
      const nestedBlock = createBlock({ id: 'nested', parentId: 'parent-x', isEmpty: false });
      const newBlock = createBlock({ id: 'inserted-above', parentId: null });
      const insertDefaultBlockAtIndex = vi.fn(() => newBlock);
      const setBlockParent = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: nestedBlock,
          currentBlockIndex: 1,
          insertDefaultBlockAtIndex,
          setBlockParent,
          split: vi.fn(),
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const startSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);
      const endSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(false);

      keyboardNavigation.handleEnter(event);

      expect(setBlockParent).toHaveBeenCalledWith(newBlock, 'parent-x');

      startSpy.mockRestore();
      endSpy.mockRestore();
    });

    it('outdents an empty nested block one level on Enter instead of creating a sibling (stepwise outdent)', () => {
      const grandparentId = 'gp';
      const parentId = 'p';

      const parentBlock = createBlock({ id: parentId, parentId: grandparentId, contentIds: ['cur'] });
      const emptyNested = createBlock({
        id: 'cur',
        parentId,
        isEmpty: true,
        currentInput: (() => {
          const input = document.createElement('div');
          input.contentEditable = 'true';
          return input;
        })(),
      });

      const insertDefaultBlockAtIndex = vi.fn();
      const setBlockParent = vi.fn();
      const setToBlock = vi.fn();
      const getBlockById = vi.fn((id: string) => {
        if (id === parentId) return parentBlock;
        if (id === grandparentId) return createBlock({ id: grandparentId, parentId: null });
        return undefined;
      });

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyNested,
          currentBlockIndex: 1,
          insertDefaultBlockAtIndex,
          setBlockParent,
          getBlockById,
          split: vi.fn(),
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
          setToBlock,
        } as unknown as BlokModules['Caret'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const startSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);
      const endSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      // The empty block itself is promoted to its grandparent; no new sibling block
      // is created and the caret stays in the (now-outdented) block.
      expect(setBlockParent).toHaveBeenCalledWith(emptyNested, grandparentId);
      expect(insertDefaultBlockAtIndex).not.toHaveBeenCalled();
      expect(setToBlock).toHaveBeenCalledWith(emptyNested);

      startSpy.mockRestore();
      endSpy.mockRestore();
    });

    it('creates a new child inside the toggle when Enter is pressed on an empty last child', () => {
      const toggleParentId = 'toggle-parent';
      const childBlockId = 'child-block';

      const toggleHolder = document.createElement('div');
      const toggleWrapper = document.createElement('div');
      toggleWrapper.setAttribute('data-blok-toggle-open', 'true');
      toggleHolder.appendChild(toggleWrapper);

      const toggleParent = createBlock({
        id: toggleParentId,
        contentIds: [childBlockId],
        holder: toggleHolder,
      });

      const emptyChildBlock = createBlock({
        id: childBlockId,
        isEmpty: true,
        parentId: toggleParentId,
        currentInput: (() => {
          const input = document.createElement('div');
          input.contentEditable = 'true';
          return input;
        })(),
      });

      const newBlock = createBlock({ id: 'new-block' });
      const setBlockParent = vi.fn();
      const insertDefaultBlockAtIndex = vi.fn((_index: number, ..._rest: boolean[]): Block => newBlock);
      const getBlockById = vi.fn((id: string) => {
        if (id === toggleParentId) return toggleParent;
        if (id === childBlockId) return emptyChildBlock;
        return undefined;
      });
      const setToBlock = vi.fn();
      const moveAndOpen = vi.fn();

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyChildBlock,
          currentBlockIndex: 1,
          insertDefaultBlockAtIndex,
          split: vi.fn(),
          setBlockParent,
          move: vi.fn(),
          getBlockById,
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          moveAndOpen,
        } as unknown as BlokModules['Toolbar'],
        YjsManager: {
          stopCapturing: vi.fn(),
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);
      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      // The block should NOT be promoted out — it should stay inside the toggle.
      // setBlockParent should NOT be called with null (no un-parenting).
      expect(setBlockParent).not.toHaveBeenCalledWith(emptyChildBlock, null);
      // A new block should be created inside the toggle at currentBlockIndex + 1
      expect(insertDefaultBlockAtIndex.mock.calls[0][0]).toBe(2);
      // The new block should inherit the toggle parent
      expect(setBlockParent).toHaveBeenCalledWith(newBlock, toggleParentId);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      isCaretAtStartOfInputSpy.mockRestore();
      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('exits empty callout on Enter by inserting a block after it, preserving the callout', () => {
      const calloutParentId = 'callout-parent';
      const childBlockId = 'child-block';

      const calloutHolder = document.createElement('div');
      const childContainer = document.createElement('div');
      childContainer.setAttribute('data-blok-toggle-children', '');
      calloutHolder.appendChild(childContainer);

      const calloutParent = createBlock({
        id: calloutParentId,
        contentIds: [childBlockId],
        holder: calloutHolder,
        parentId: null,
      });

      const emptyChildBlock = createBlock({
        id: childBlockId,
        isEmpty: true,
        parentId: calloutParentId,
        currentInput: (() => {
          const input = document.createElement('div');
          input.contentEditable = 'true';
          return input;
        })(),
      });

      const newBlock = createBlock({ id: 'new-block' });
      const setBlockParent = vi.fn();
      const move = vi.fn();
      const removeBlock = vi.fn();
      const insertDefaultBlockAtIndex = vi.fn(() => newBlock);
      const getBlockIndex = vi.fn((block: Block) => {
        if (block === calloutParent) return 0;
        if (block === emptyChildBlock) return 1;
        return -1;
      });
      const getBlockById = vi.fn((id: string) => {
        if (id === calloutParentId) return calloutParent;
        if (id === childBlockId) return emptyChildBlock;
        return undefined;
      });
      const setToBlock = vi.fn();

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyChildBlock,
          currentBlockIndex: 1,
          insertDefaultBlockAtIndex,
          split: vi.fn(),
          setBlockParent,
          move,
          removeBlock,
          getBlockIndex,
          getBlockById,
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          moveAndOpen: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
        YjsManager: {
          stopCapturing: vi.fn(),
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);
      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      // Should NOT promote the child or remove the callout
      expect(setBlockParent).not.toHaveBeenCalledWith(emptyChildBlock, null);
      expect(move).not.toHaveBeenCalled();
      expect(removeBlock).not.toHaveBeenCalled();
      /**
       * The exit block must clear the callout's whole flat-array span. Children
       * follow their container in the flat array, so the callout's own child
       * sits at parentIndex + 1 — inserting there put the new ROOT block before
       * it, an order that survives into save() output ([callout, newBlock,
       * child]) even though the DOM shows the child inside the callout. The
       * child's index + 1 is the first slot past the container.
       * `forceTopLevel` anchors the holder at workingArea root: without it, a
       * callout with no following block falls back to `afterend previous`,
       * which is the empty child INSIDE the panel.
       */
      expect(insertDefaultBlockAtIndex).toHaveBeenCalledWith(2, false, false, true);
      // New block should NOT be parented to the callout
      expect(setBlockParent).not.toHaveBeenCalled();
      // Focus should move to the new block
      expect(setToBlock).toHaveBeenCalledWith(newBlock);

      isCaretAtStartOfInputSpy.mockRestore();
      isCaretAtEndOfInputSpy.mockRestore();
    });

    /**
     * A HOST container (a `steps` block from an app, a React `<BlockChildren>`
     * slot) must be able to keep Enter inside itself the same way Blok's own
     * column does — by declaring `static keepsChildrenOnEnter`, not by being
     * named in a core if-chain. Without the declaration being consulted, the
     * empty trailing line escapes: with siblings present it is outdented to the
     * grandparent, so it renders as a bare line beside the container.
     */
    it('keeps the new line inside a container that declares keepsChildrenOnEnter (with siblings)', () => {
      const containerId = 'steps-1';
      const firstChildId = 'step-a';
      const lastChildId = 'step-b';

      const containerHolder = document.createElement('div');
      const childSlot = document.createElement('div');

      childSlot.setAttribute('data-blok-nested-blocks', '');
      containerHolder.appendChild(childSlot);

      const container = createBlock({
        id: containerId,
        name: 'steps',
        contentIds: [firstChildId, lastChildId],
        holder: containerHolder,
        parentId: null,
        tool: { name: 'steps', keepsChildrenOnEnter: true } as unknown as Block['tool'],
      });

      const firstChild = createBlock({ id: firstChildId, parentId: containerId });
      const emptyLastChild = createBlock({
        id: lastChildId,
        isEmpty: true,
        parentId: containerId,
        currentInput: (() => {
          const input = document.createElement('div');

          input.contentEditable = 'true';

          return input;
        })(),
      });

      const newBlock = createBlock({ id: 'new-block' });
      const setBlockParent = vi.fn();
      const move = vi.fn();
      const removeBlock = vi.fn();
      const insertDefaultBlockAtIndex = vi.fn((_index: number, ..._rest: boolean[]): Block => newBlock);
      const getBlockIndex = vi.fn((block: Block) => {
        if (block === container) return 0;
        if (block === firstChild) return 1;
        if (block === emptyLastChild) return 2;

        return -1;
      });
      const getBlockById = vi.fn((id: string) => {
        if (id === containerId) return container;
        if (id === firstChildId) return firstChild;
        if (id === lastChildId) return emptyLastChild;

        return undefined;
      });

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyLastChild,
          currentBlockIndex: 2,
          blocks: [container, firstChild, emptyLastChild],
          insertDefaultBlockAtIndex,
          split: vi.fn(),
          setBlockParent,
          move,
          removeBlock,
          getBlockIndex,
          getBlockById,
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock: vi.fn(),
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          moveAndOpen: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
        YjsManager: {
          stopCapturing: vi.fn(),
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);
      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      // A new sibling is created right below, INSIDE the container.
      expect(insertDefaultBlockAtIndex.mock.calls[0][0]).toBe(3);
      expect(setBlockParent).toHaveBeenCalledWith(newBlock, containerId);
      // The empty line the user was on must not be promoted out.
      expect(setBlockParent).not.toHaveBeenCalledWith(emptyLastChild, null);
      expect(move).not.toHaveBeenCalled();
      expect(removeBlock).not.toHaveBeenCalled();

      isCaretAtStartOfInputSpy.mockRestore();
      isCaretAtEndOfInputSpy.mockRestore();
    });

    /**
     * Same declaration, the only-child case: without it the empty sole line is
     * left behind and a fresh block is stamped AFTER the container.
     */
    it('keeps the new line inside a container that declares keepsChildrenOnEnter (sole child)', () => {
      const containerId = 'steps-1';
      const childBlockId = 'step-a';

      const containerHolder = document.createElement('div');
      const childSlot = document.createElement('div');

      childSlot.setAttribute('data-blok-nested-blocks', '');
      containerHolder.appendChild(childSlot);

      const container = createBlock({
        id: containerId,
        name: 'steps',
        contentIds: [childBlockId],
        holder: containerHolder,
        parentId: null,
        tool: { name: 'steps', keepsChildrenOnEnter: true } as unknown as Block['tool'],
      });

      const emptyChild = createBlock({
        id: childBlockId,
        isEmpty: true,
        parentId: containerId,
        currentInput: (() => {
          const input = document.createElement('div');

          input.contentEditable = 'true';

          return input;
        })(),
      });

      const newBlock = createBlock({ id: 'new-block' });
      const setBlockParent = vi.fn();
      const insertDefaultBlockAtIndex = vi.fn((_index: number, ..._rest: boolean[]): Block => newBlock);
      const getBlockIndex = vi.fn((block: Block) => {
        if (block === container) return 0;
        if (block === emptyChild) return 1;

        return -1;
      });
      const getBlockById = vi.fn((id: string) => {
        if (id === containerId) return container;
        if (id === childBlockId) return emptyChild;

        return undefined;
      });

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyChild,
          currentBlockIndex: 1,
          blocks: [container, emptyChild],
          insertDefaultBlockAtIndex,
          split: vi.fn(),
          setBlockParent,
          move: vi.fn(),
          removeBlock: vi.fn(),
          getBlockIndex,
          getBlockById,
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock: vi.fn(),
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          moveAndOpen: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
        YjsManager: {
          stopCapturing: vi.fn(),
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);
      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      // The new line is a sibling INSIDE the container, never anchored at root.
      expect(setBlockParent).toHaveBeenCalledWith(newBlock, containerId);
      expect(insertDefaultBlockAtIndex).toHaveBeenCalledWith(2, false, false, false);

      isCaretAtStartOfInputSpy.mockRestore();
      isCaretAtEndOfInputSpy.mockRestore();
    });

    /**
     * The stepwise-outdent gate runs BEFORE the container-escape gate, and it
     * used to exempt containers by DOM marker plus the same 'column' name list.
     * A declaring container that mounts its children through its own slot (no
     * `data-blok-nested-blocks`) must be exempt too, or Enter shifts the empty
     * line up one structural level before the escape rule is ever consulted.
     */
    it('does not stepwise-outdent out of a container that declares keepsChildrenOnEnter without the nested-blocks marker', () => {
      const containerId = 'card-1';
      const firstChildId = 'line-a';
      const lastChildId = 'line-b';

      const container = createBlock({
        id: containerId,
        name: 'card',
        contentIds: [firstChildId, lastChildId],
        holder: document.createElement('div'),
        parentId: null,
        tool: { name: 'card', keepsChildrenOnEnter: true } as unknown as Block['tool'],
      });

      const firstChild = createBlock({ id: firstChildId, parentId: containerId });
      const emptyLastChild = createBlock({
        id: lastChildId,
        isEmpty: true,
        parentId: containerId,
        currentInput: (() => {
          const input = document.createElement('div');

          input.contentEditable = 'true';

          return input;
        })(),
      });

      const newBlock = createBlock({ id: 'new-block' });
      const setBlockParent = vi.fn();
      const insertDefaultBlockAtIndex = vi.fn((_index: number, ..._rest: boolean[]): Block => newBlock);
      const getBlockIndex = vi.fn((block: Block) => {
        if (block === container) return 0;
        if (block === firstChild) return 1;
        if (block === emptyLastChild) return 2;

        return -1;
      });
      const getBlockById = vi.fn((id: string) => {
        if (id === containerId) return container;
        if (id === firstChildId) return firstChild;
        if (id === lastChildId) return emptyLastChild;

        return undefined;
      });

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyLastChild,
          currentBlockIndex: 2,
          blocks: [container, firstChild, emptyLastChild],
          insertDefaultBlockAtIndex,
          split: vi.fn(),
          setBlockParent,
          move: vi.fn(),
          removeBlock: vi.fn(),
          getBlockIndex,
          getBlockById,
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock: vi.fn(),
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          moveAndOpen: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
        YjsManager: {
          stopCapturing: vi.fn(),
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);
      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      expect(setBlockParent).not.toHaveBeenCalledWith(emptyLastChild, null);
      expect(setBlockParent).toHaveBeenCalledWith(newBlock, containerId);

      isCaretAtStartOfInputSpy.mockRestore();
      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('does not promote the empty sole child of a column out to root — re-parents the new block into the same column', () => {
      const columnId = 'c1';
      const childBlockId = 'p1';

      const columnHolder = document.createElement('div');
      // A column is NOT a toggle: no data-blok-toggle-open marker. It keeps its
      // children on Enter through the tool declaration, not through its name.
      const column = createBlock({
        id: columnId,
        name: 'column',
        contentIds: [childBlockId],
        holder: columnHolder,
        tool: { name: 'column', keepsChildrenOnEnter: true } as unknown as Block['tool'],
      });

      const emptyChild = createBlock({
        id: childBlockId,
        name: 'paragraph',
        isEmpty: true,
        parentId: columnId,
        currentInput: (() => {
          const input = document.createElement('div');
          input.contentEditable = 'true';
          return input;
        })(),
      });

      const newBlock = createBlock({ id: 'new-block' });
      const setBlockParent = vi.fn();
      const move = vi.fn();
      const removeBlock = vi.fn();
      const insertDefaultBlockAtIndex = vi.fn((_index: number, ..._rest: boolean[]): Block => newBlock);
      const getBlockIndex = vi.fn((block: Block) => {
        if (block === column) return 1;
        if (block === emptyChild) return 2;
        return -1;
      });
      const getBlockById = vi.fn((id: string) => {
        if (id === columnId) return column;
        if (id === childBlockId) return emptyChild;
        return undefined;
      });

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyChild,
          currentBlockIndex: 2,
          insertDefaultBlockAtIndex,
          split: vi.fn(),
          setBlockParent,
          move,
          removeBlock,
          getBlockIndex,
          getBlockById,
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock: vi.fn(),
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          moveAndOpen: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
        YjsManager: {
          stopCapturing: vi.fn(),
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);
      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      // Must NOT promote out of the column: the new block is inserted right after
      // the empty child (index 2 + 1 = 3), NOT after the column (which would be root).
      expect(insertDefaultBlockAtIndex.mock.calls[0][0]).toBe(3);
      // New block re-parented INTO the same column — never to root (null).
      expect(setBlockParent).toHaveBeenCalledWith(newBlock, columnId);
      expect(setBlockParent).not.toHaveBeenCalledWith(newBlock, null);
      expect(move).not.toHaveBeenCalled();
      expect(removeBlock).not.toHaveBeenCalled();

      isCaretAtStartOfInputSpy.mockRestore();
      isCaretAtEndOfInputSpy.mockRestore();
    });

    /**
     * Notion parity: Enter on the empty LAST line of a callout leaves the
     * callout. The exit used to be gated on the callout having exactly ONE
     * child, so every callout that actually had content trapped the caret —
     * each Enter fell through to the generic sibling insert and stamped one
     * more empty paragraph INSIDE the panel (measured in a real browser:
     * children 1 → 2 → 3 → 4, panel 52 → 91 → 130 → 169px). Those empty
     * children are saved, so the callout reloads with its text pinned to the
     * top of a panel padded out by invisible blank lines, and Backspace was
     * the only way out.
     *
     * The empty line already sits at the end of the container's flat-array
     * span, so exiting is a one-level outdent of that very block — no insert,
     * no delete, and the caret never leaves the block it was in.
     */
    it('exits the callout on Enter when the empty last child has siblings', () => {
      const calloutParentId = 'callout-parent';
      const firstChildId = 'first-child';
      const lastChildId = 'last-child';

      const calloutHolder = document.createElement('div');
      const childContainer = document.createElement('div');
      childContainer.setAttribute('data-blok-toggle-children', '');
      calloutHolder.appendChild(childContainer);

      const calloutParent = createBlock({
        id: calloutParentId,
        contentIds: [firstChildId, lastChildId],
        holder: calloutHolder,
        parentId: null,
      });

      const firstChild = createBlock({
        id: firstChildId,
        parentId: calloutParentId,
      });

      const emptyLastChild = createBlock({
        id: lastChildId,
        isEmpty: true,
        parentId: calloutParentId,
        currentInput: (() => {
          const input = document.createElement('div');
          input.contentEditable = 'true';
          return input;
        })(),
      });

      const newBlock = createBlock({ id: 'new-block' });
      const setBlockParent = vi.fn();
      const move = vi.fn();
      const removeBlock = vi.fn();
      const insertDefaultBlockAtIndex = vi.fn((_index: number, ..._rest: boolean[]): Block => newBlock);
      const getBlockIndex = vi.fn((block: Block) => {
        if (block === calloutParent) return 0;
        if (block === firstChild) return 1;
        if (block === emptyLastChild) return 2;
        return -1;
      });
      const getBlockById = vi.fn((id: string) => {
        if (id === calloutParentId) return calloutParent;
        if (id === firstChildId) return firstChild;
        if (id === lastChildId) return emptyLastChild;
        return undefined;
      });
      const setToBlock = vi.fn();

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyLastChild,
          currentBlockIndex: 2,
          blocks: [calloutParent, firstChild, emptyLastChild],
          insertDefaultBlockAtIndex,
          split: vi.fn(),
          setBlockParent,
          move,
          removeBlock,
          getBlockIndex,
          getBlockById,
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          moveAndOpen: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
        YjsManager: {
          stopCapturing: vi.fn(),
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);
      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      // The empty line leaves the callout — it becomes the block after it.
      expect(setBlockParent).toHaveBeenCalledWith(emptyLastChild, null);
      // and nothing new is stamped inside the panel.
      expect(insertDefaultBlockAtIndex).not.toHaveBeenCalled();
      expect(setBlockParent).not.toHaveBeenCalledWith(newBlock, calloutParentId);
      // The caret stays in the block the user was already in.
      expect(setToBlock).toHaveBeenCalledWith(emptyLastChild);
      // The callout keeps its remaining content.
      expect(removeBlock).not.toHaveBeenCalled();

      isCaretAtStartOfInputSpy.mockRestore();
      isCaretAtEndOfInputSpy.mockRestore();
    });

    /**
     * A callout nested in a column must hand the exit block to the COLUMN, not
     * to the document root: `forceTopLevel` anchors holders at workingArea
     * root, which would strand the new paragraph outside the column layout.
     */
    it('keeps the exit block in the container\'s own parent when the callout is nested', () => {
      const columnId = 'col-1';
      const calloutId = 'callout-nested';
      const childBlockId = 'child-block';

      const calloutHolder = document.createElement('div');
      const childContainer = document.createElement('div');
      childContainer.setAttribute('data-blok-toggle-children', '');
      calloutHolder.appendChild(childContainer);

      const column = createBlock({ id: columnId, name: 'column', contentIds: [calloutId] });
      const callout = createBlock({
        id: calloutId,
        name: 'callout',
        parentId: columnId,
        contentIds: [childBlockId],
        holder: calloutHolder,
      });
      const emptyChild = createBlock({
        id: childBlockId,
        isEmpty: true,
        parentId: calloutId,
        currentInput: (() => {
          const input = document.createElement('div');
          input.contentEditable = 'true';
          return input;
        })(),
      });

      const newBlock = createBlock({ id: 'new-block' });
      const setBlockParent = vi.fn();
      const insertDefaultBlockAtIndex = vi.fn((_index: number, ..._rest: boolean[]): Block => newBlock);
      const getBlockIndex = vi.fn((block: Block) => {
        if (block === column) return 0;
        if (block === callout) return 1;
        if (block === emptyChild) return 2;
        return -1;
      });
      const getBlockById = vi.fn((id: string) => {
        if (id === columnId) return column;
        if (id === calloutId) return callout;
        if (id === childBlockId) return emptyChild;
        return undefined;
      });

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyChild,
          currentBlockIndex: 2,
          blocks: [column, callout, emptyChild],
          insertDefaultBlockAtIndex,
          split: vi.fn(),
          setBlockParent,
          move: vi.fn(),
          getBlockIndex,
          getBlockById,
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock: vi.fn(),
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          moveAndOpen: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
        YjsManager: {
          stopCapturing: vi.fn(),
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);
      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      // Inserted past the callout's span, but NOT forced to workingArea root…
      expect(insertDefaultBlockAtIndex).toHaveBeenCalledWith(3, false, false, false);
      // …and adopted by the column the callout itself lives in.
      expect(setBlockParent).toHaveBeenCalledWith(newBlock, columnId);

      isCaretAtStartOfInputSpy.mockRestore();
      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('inserts block below (not above) when the current block is empty', () => {
      // Nested: an empty top-level paragraph takes the insert-above path on purpose.
      const toggleHolder = document.createElement('div');
      const toggleChildren = document.createElement('div');

      toggleChildren.setAttribute('data-blok-toggle-children', '');
      toggleHolder.appendChild(toggleChildren);

      const toggle = createBlock({
        id: 'toggle',
        name: 'toggle',
        holder: toggleHolder,
        contentIds: ['empty-child', 'last-child'],
        tool: { isDefault: false, isLineBreaksEnabled: false, name: 'toggle', keepsChildrenOnEnter: true },
      } as unknown as Partial<Block>);
      const emptyBlock = createBlock({ id: 'empty-child', isEmpty: true, parentId: 'toggle' });
      const insertedBlock = createBlock({ id: 'inserted-block' });
      const insertDefaultBlockAtIndex = vi.fn((_index: number, ..._rest: boolean[]): Block => insertedBlock);
      const split = vi.fn(() => insertedBlock);
      const setBlockParent = vi.fn();
      const setToBlock = vi.fn();
      const moveAndOpen = vi.fn();
      const stopCapturing = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyBlock,
          split,
          insertDefaultBlockAtIndex,
          setBlockParent,
          getBlockById: vi.fn((id: string) => (id === 'toggle' ? toggle : undefined)),
          currentBlockIndex: 1,
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          moveAndOpen,
        } as unknown as BlokModules['Toolbar'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        YjsManager: {
          stopCapturing,
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      // When a block is empty, both isCaretAtStartOfInput and isCaretAtEndOfInput return true.
      // The isEmpty guard should prevent the "insert above" branch and fall through to "insert below".
      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);
      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      // Block should be inserted below (currentBlockIndex + 1), not above (currentBlockIndex)
      expect(insertDefaultBlockAtIndex.mock.calls[0][0]).toBe(2);
      expect(setBlockParent).toHaveBeenCalledWith(insertedBlock, 'toggle');
      expect(split).not.toHaveBeenCalled();
      expect(setToBlock).toHaveBeenCalledWith(insertedBlock);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      isCaretAtStartOfInputSpy.mockRestore();
      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('skips redundant setBlockParent when new block already has the correct parentId (table cell)', () => {
      const tableBlockId = 'table-block';

      const currentBlock = createBlock({
        id: 'cell-block',
        parentId: tableBlockId,
      });

      // The new block returned by insertDefaultBlockAtIndex already has parentId set
      // because handleBlockMutation -> claimBlockForCell sets it during the insert
      const newBlock = createBlock({
        id: 'new-cell-block',
        parentId: tableBlockId,
      });

      const setBlockParent = vi.fn();
      const insertDefaultBlockAtIndex = vi.fn((_index: number, ..._rest: boolean[]): Block => newBlock);

      const blok = createBlokModules({
        BlockManager: {
          currentBlock,
          currentBlockIndex: 1,
          insertDefaultBlockAtIndex,
          split: vi.fn(() => newBlock),
          setBlockParent,
          transactForTool: vi.fn((fn: () => void) => fn()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock: vi.fn(),
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          moveAndOpen: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
        YjsManager: {
          markCaretBeforeChange: vi.fn(),
          updateLastCaretAfterPosition: vi.fn(),
        } as unknown as BlokModules['YjsManager'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Enter' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);
      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleEnter(event);

      // insertDefaultBlockAtIndex should be called (block inserted below)
      expect(insertDefaultBlockAtIndex.mock.calls[0][0]).toBe(2);

      // setBlockParent should NOT be called because newBlock.parentId already matches currentBlock.parentId
      expect(setBlockParent).not.toHaveBeenCalled();
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      isCaretAtStartOfInputSpy.mockRestore();
      isCaretAtEndOfInputSpy.mockRestore();
    });
    describe('Enter in the middle of a styled block', () => {
      const splitAt = (name: string, holderMarkup = ''): ReturnType<typeof vi.fn> => {
        const input = document.createElement('div');

        input.contentEditable = 'true';
        input.textContent = 'Big title';
        const holder = document.createElement('div');

        holder.innerHTML = holderMarkup;
        holder.appendChild(input);
        const currentBlock = createBlock({
          id: 'styled',
          name,
          holder,
          currentInput: input,
          tool: { isDefault: name === 'paragraph', isLineBreaksEnabled: false, name } as unknown as Block['tool'],
        });
        const split = vi.fn(() => createBlock({ id: 'tail' }));
        const blok = createBlokModules({
          BlockManager: {
            currentBlock,
            currentBlockIndex: 0,
            split,
            insertDefaultBlockAtIndex: vi.fn(),
            transactForTool: vi.fn((fn: () => void) => fn()),
          } as unknown as BlokModules['BlockManager'],
          Tools: { defaultTool: { name: 'paragraph' } } as unknown as BlokModules['Tools'],
          Caret: { setToBlock: vi.fn(), positions: { START: 'start', END: 'end', DEFAULT: 'default' } } as unknown as BlokModules['Caret'],
          Toolbar: { moveAndOpen: vi.fn() } as unknown as BlokModules['Toolbar'],
          YjsManager: { markCaretBeforeChange: vi.fn(), updateLastCaretAfterPosition: vi.fn() } as unknown as BlokModules['YjsManager'],
        });
        const startSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);
        const endSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(false);

        new KeyboardNavigation(blok).handleEnter(createKeyboardEvent({ key: 'Enter' }));
        startSpy.mockRestore();
        endSpy.mockRestore();

        return split;
      };

      it('U093: splits a heading so the second half is a default text block', () => {
        expect(splitAt('header')).toHaveBeenCalledWith('paragraph');
      });

      it('U145: splits a quote so the second half is a default text block', () => {
        expect(splitAt('quote')).toHaveBeenCalledWith('paragraph');
      });

      it('keeps the kind when splitting a paragraph', () => {
        const split = splitAt('paragraph');

        expect(split).toHaveBeenCalledOnce();
        expect(split.mock.calls[0][0]).toBeUndefined();
      });

      it('keeps the kind when splitting a toggle heading (no Notion entry)', () => {
        const split = splitAt('header', '<div data-blok-toggle-open="true"></div>');

        expect(split).toHaveBeenCalledOnce();
        expect(split.mock.calls[0][0]).toBeUndefined();
      });
    });
  });

  describe('handleBackspace', () => {
    it('returns early when there is no current block', () => {
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: undefined,
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      keyboardNavigation.handleBackspace(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('returns early when selection is not collapsed', () => {
      vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(false);

      const mockBlock = createBlock();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          previousBlock: createBlock({ id: 'previous-block' }),
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      expect(event.preventDefault).not.toHaveBeenCalled();

      isCaretAtStartOfInputSpy.mockRestore();
    });

    it('returns early when caret is not at start of input', () => {
      const mockBlock = createBlock();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          previousBlock: createBlock({ id: 'previous-block' }),
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);

      keyboardNavigation.handleBackspace(event);

      expect(event.preventDefault).not.toHaveBeenCalled();

      isCaretAtStartOfInputSpy.mockRestore();
    });

    const createHeadingBlock = (html: string, overrides: Partial<Block> = {}): Block => {
      const headingInput = document.createElement('div');
      headingInput.contentEditable = 'true';
      headingInput.innerHTML = html;

      const holder = document.createElement('div');
      holder.appendChild(headingInput);

      return createBlock({
        id: 'heading-block',
        name: 'header',
        parentId: null,
        holder,
        currentInput: headingInput,
        firstInput: headingInput,
        lastInput: headingInput,
        inputs: [headingInput],
        tool: {
          isDefault: false,
          isLineBreaksEnabled: false,
          name: 'header',
        } as unknown as Block['tool'],
        ...overrides,
      });
    };

    it('merges a non-empty paragraph into an empty styled previous block (text adopts its type) instead of deleting it', () => {
      vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(true);

      const convertible = { export: 'text', import: 'text' };
      const paragraphInput = document.createElement('div');
      paragraphInput.contentEditable = 'true';
      paragraphInput.innerHTML = 'hello';
      const paragraphHolder = document.createElement('div');
      paragraphHolder.appendChild(paragraphInput);

      const currentParagraph = createBlock({
        id: 'current-paragraph',
        name: 'paragraph',
        isEmpty: false,
        mergeable: true,
        currentInput: paragraphInput,
        firstInput: paragraphInput,
        lastInput: paragraphInput,
        inputs: [paragraphInput],
        holder: paragraphHolder,
        tool: { isDefault: true, isLineBreaksEnabled: false, name: 'paragraph', conversionConfig: convertible } as unknown as Block['tool'],
      });

      const emptyHeading = createHeadingBlock('', {
        id: 'empty-heading',
        isEmpty: true,
        mergeable: true,
        tool: { isDefault: false, isLineBreaksEnabled: false, name: 'header', conversionConfig: convertible } as unknown as Block['tool'],
      });

      const mergeBlocks = vi.fn(() => Promise.resolve());
      const removeBlock = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: currentParagraph,
          previousBlock: emptyHeading,
          mergeBlocks,
          removeBlock,
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      // Notion: the text is absorbed into the empty heading and adopts its style.
      expect(mergeBlocks).toHaveBeenCalledWith(emptyHeading, currentParagraph);
      expect(removeBlock).not.toHaveBeenCalledWith(emptyHeading);

      isCaretAtStartOfInputSpy.mockRestore();
    });

    const headingBackspace = (previousBlock: Block | null): { replace: ReturnType<typeof vi.fn>; mergeBlocks: ReturnType<typeof vi.fn>; setToBlock: ReturnType<typeof vi.fn>; headingBlock: Block; paragraphBlock: Block } => {
      const convertible = { export: 'text', import: 'text' };
      const headingBlock = createHeadingBlock('Hello <b>world</b>', {
        isEmpty: false,
        tool: { isDefault: false, isLineBreaksEnabled: false, name: 'header', conversionConfig: convertible } as unknown as Block['tool'],
      });
      const paragraphBlock = createBlock({ id: 'paragraph-block' });
      const replace = vi.fn(() => paragraphBlock);
      const mergeBlocks = vi.fn(() => Promise.resolve());
      const setToBlock = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: headingBlock,
          previousBlock,
          replace,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Tools: {
          defaultTool: { name: 'paragraph' },
        } as unknown as BlokModules['Tools'],
        Toolbar: { close: vi.fn() } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const spy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(createKeyboardEvent({ key: 'Backspace' }));
      spy.mockRestore();

      return { replace, mergeBlocks, setToBlock, headingBlock, paragraphBlock };
    };

    it('U098: merges a heading straight into the text block above on Backspace at start', () => {
      const previous = createBlock({
        id: 'prev-block',
        isEmpty: false,
        parentId: null,
        tool: { isDefault: true, isLineBreaksEnabled: false, name: 'paragraph', conversionConfig: { export: 'text', import: 'text' } } as unknown as Block['tool'],
      });
      const { replace, mergeBlocks, headingBlock } = headingBackspace(previous);

      expect(mergeBlocks).toHaveBeenCalledWith(previous, headingBlock);
      expect(replace).not.toHaveBeenCalled();
    });

    it('resets a first-block heading to a paragraph on Backspace at start (no Notion entry)', () => {
      const { replace, mergeBlocks, setToBlock, headingBlock, paragraphBlock } = headingBackspace(null);

      expect(replace).toHaveBeenCalledWith(headingBlock, 'paragraph', { text: 'Hello <b>world</b>' });
      expect(mergeBlocks).not.toHaveBeenCalled();
      expect(setToBlock).toHaveBeenCalledWith(paragraphBlock, 'start');
    });

    it('resets a heading to a paragraph when the block above cannot take its text (no Notion entry)', () => {
      const { replace, mergeBlocks } = headingBackspace(createBlock({ id: 'image-block', name: 'image', isEmpty: false, mergeable: false }));

      expect(replace).toHaveBeenCalled();
      expect(mergeBlocks).not.toHaveBeenCalled();
    });

    it('resets a heading to a paragraph when the block above is not text, e.g. code (no Notion entry)', () => {
      const code = createBlock({
        id: 'code-block',
        name: 'code',
        isEmpty: false,
        tool: { isDefault: false, isLineBreaksEnabled: true, name: 'code', conversionConfig: { export: 'code', import: 'code' } } as unknown as Block['tool'],
      });
      const { replace, mergeBlocks } = headingBackspace(code);

      expect(replace).toHaveBeenCalled();
      expect(mergeBlocks).not.toHaveBeenCalled();
    });

    it('resets a heading to a paragraph when the text above sits in another parent (no Notion entry)', () => {
      const toggleChild = createBlock({
        id: 'toggle-child',
        isEmpty: false,
        parentId: 'toggle',
        tool: { isDefault: true, isLineBreaksEnabled: false, name: 'paragraph', conversionConfig: { export: 'text', import: 'text' } } as unknown as Block['tool'],
      });
      const { replace, mergeBlocks } = headingBackspace(toggleChild);

      expect(replace).toHaveBeenCalled();
      expect(mergeBlocks).not.toHaveBeenCalled();
    });

    it('resets a heading to a paragraph when the block above is empty (no Notion entry)', () => {
      const { replace, mergeBlocks } = headingBackspace(createBlock({ id: 'prev-block', isEmpty: true }));

      expect(replace).toHaveBeenCalled();
      expect(mergeBlocks).not.toHaveBeenCalled();
    });

    it('resets a quote to a paragraph instead of merging on Backspace at start, matching Notion', () => {
      const quoteInput = document.createElement('div');
      quoteInput.contentEditable = 'true';
      quoteInput.innerHTML = 'A quote';

      const holder = document.createElement('div');
      holder.appendChild(quoteInput);

      const quoteBlock = createBlock({
        id: 'quote-block',
        name: 'quote',
        parentId: null,
        isEmpty: false,
        holder,
        currentInput: quoteInput,
        firstInput: quoteInput,
        lastInput: quoteInput,
        inputs: [quoteInput],
        tool: { isDefault: false, isLineBreaksEnabled: false, name: 'quote' } as unknown as Block['tool'],
      });
      const paragraphBlock = createBlock({ id: 'paragraph-block' });
      const replace = vi.fn(() => paragraphBlock);
      const mergeBlocks = vi.fn(() => Promise.resolve());
      const setToBlock = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: quoteBlock,
          previousBlock: createBlock({ id: 'prev-block', isEmpty: false }),
          replace,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Tools: {
          defaultTool: { name: 'paragraph' },
        } as unknown as BlokModules['Tools'],
        Toolbar: { close: vi.fn() } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });
      const spy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      expect(replace).toHaveBeenCalledWith(quoteBlock, 'paragraph', { text: 'A quote' });
      expect(mergeBlocks).not.toHaveBeenCalled();
      expect(setToBlock).toHaveBeenCalledWith(paragraphBlock, 'start');

      spy.mockRestore();
    });

    it('resets an empty heading to an empty paragraph instead of deleting it on Backspace', () => {
      const headingBlock = createHeadingBlock('', { isEmpty: true });
      const paragraphBlock = createBlock({ id: 'paragraph-block' });
      const replace = vi.fn(() => paragraphBlock);
      const removeBlock = vi.fn();
      const setToBlock = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: headingBlock,
          previousBlock: createBlock({ id: 'prev-block', isEmpty: false }),
          replace,
          removeBlock,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Tools: {
          defaultTool: { name: 'paragraph' },
        } as unknown as BlokModules['Tools'],
        Toolbar: { close: vi.fn() } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });
      const spy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      expect(replace).toHaveBeenCalledWith(headingBlock, 'paragraph', { text: '' });
      expect(removeBlock).not.toHaveBeenCalled();

      spy.mockRestore();
    });

    it('resets a first-in-document heading to a paragraph on Backspace instead of doing nothing', () => {
      const headingBlock = createHeadingBlock('Title', { isEmpty: false });
      const paragraphBlock = createBlock({ id: 'paragraph-block' });
      const replace = vi.fn(() => paragraphBlock);
      const setToBlock = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: headingBlock,
          previousBlock: null,
          replace,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Tools: {
          defaultTool: { name: 'paragraph' },
        } as unknown as BlokModules['Tools'],
        Toolbar: { close: vi.fn() } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });
      const spy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      expect(replace).toHaveBeenCalledWith(headingBlock, 'paragraph', { text: 'Title' });
      expect(setToBlock).toHaveBeenCalledWith(paragraphBlock, 'start');

      spy.mockRestore();
    });

    it('navigates to previous input when not at first input', () => {
      const firstInput = document.createElement('div');
      firstInput.contentEditable = 'true';
      const secondInput = document.createElement('div');
      secondInput.contentEditable = 'true';

      const mockBlock = createBlock({
        inputs: [firstInput, secondInput],
        firstInput,
        lastInput: secondInput,
        currentInput: secondInput,
      });

      let navigationOccurred = false;
      const navigatePrevious = vi.fn(() => {
        navigationOccurred = true;
        return true;
      });
      const close = vi.fn();
      const removeBlock = vi.fn();
      const mergeBlocks = vi.fn();
      const setToBlock = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          previousBlock: createBlock({ id: 'previous-block' }),
          removeBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          navigatePrevious,
          setToBlock,
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      // Mock isCaretAtStartOfInput to simulate caret at start of input
      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      // Verify toolbar was closed (observable side effect)
      expect(close).toHaveBeenCalled();
      // Verify navigation occurred (caret moved to previous input)
      expect(navigationOccurred).toBe(true);
      // Verify default browser behavior was prevented (custom behavior occurred)
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
      // Verify no block state changes occurred (navigation only within same block)
      expect(removeBlock).not.toHaveBeenCalled();
      expect(mergeBlocks).not.toHaveBeenCalled();
      expect(setToBlock).not.toHaveBeenCalled();

      isCaretAtStartOfInputSpy.mockRestore();
    });

    it('returns early when at first block with no previous block', () => {
      const mockBlock = createBlock();
      const close = vi.fn();
      const removeBlock = vi.fn();
      const mergeBlocks = vi.fn(() => Promise.resolve());
      const setToBlock = vi.fn();
      const navigatePrevious = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          previousBlock: null,
          removeBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          navigatePrevious,
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      // Toolbar is closed (observable side effect)
      expect(close).toHaveBeenCalled();
      // Default behavior is prevented - verify observable DOM event state
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
      // No block state changes occur when at first block (observable: no mutations)
      expect(removeBlock).not.toHaveBeenCalled();
      expect(mergeBlocks).not.toHaveBeenCalled();
      expect(setToBlock).not.toHaveBeenCalled();
      expect(navigatePrevious).not.toHaveBeenCalled();

      isCaretAtStartOfInputSpy.mockRestore();
    });

    it('removes previous empty block', () => {
      const emptyPreviousBlock = createBlock({ id: 'empty-previous', isEmpty: true });
      const mockBlock = createBlock();
      const close = vi.fn();
      const removeBlock = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          previousBlock: emptyPreviousBlock,
          removeBlock,
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      expect(close).toHaveBeenCalled();
      expect(removeBlock).toHaveBeenCalledWith(emptyPreviousBlock);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      isCaretAtStartOfInputSpy.mockRestore();
    });

    it('removes current empty block and sets caret to end of previous block', () => {
      const previousBlock = createBlock({ id: 'previous-block', isEmpty: false });
      const emptyCurrentBlock = createBlock({ id: 'empty-current', isEmpty: true });
      const close = vi.fn();
      const removeBlock = vi.fn();
      const setToBlock = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyCurrentBlock,
          previousBlock,
          removeBlock,
          currentBlockIndex: 1,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      expect(close).toHaveBeenCalled();
      expect(removeBlock).toHaveBeenCalledWith(emptyCurrentBlock);
      expect(setToBlock).toHaveBeenCalled();
      const setToBlockCall = setToBlock.mock.calls[0] as [Block, string];
      expect(setToBlockCall[1]).toBe('end');
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      isCaretAtStartOfInputSpy.mockRestore();
    });

    it('merges blocks when both are mergeable', () => {
      const previousBlock = createBlock({ id: 'previous-block', isEmpty: false, mergeable: true });
      Object.defineProperty(previousBlock, 'lastInput', {
        value: document.createElement('div'),
        writable: false,
      });
      const mockBlock = createBlock({ id: 'current-block', isEmpty: false, mergeable: true });
      const close = vi.fn();
      const mergeBlocks = vi.fn(() => Promise.resolve());
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          previousBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      expect(close).toHaveBeenCalled();
      expect(mergeBlocks).toHaveBeenCalledWith(previousBlock, mockBlock);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      isCaretAtStartOfInputSpy.mockRestore();
    });

    it('does nothing when Backspace is pressed at start of a toggle child with no previous sibling in same parent', () => {
      // Previously this test verified that the block was promoted (un-nested) out of the toggle.
      // The behaviour was changed: pressing Backspace at the start of a toggle child with no
      // previous sibling in the same parent should do nothing (keep the block inside the toggle).
      const toggleParentId = 'toggle-parent';
      const childBlockId = 'child-block';

      const toggleHolder = document.createElement('div');
      const toggleChildren = document.createElement('div');
      // Real toggles render a [data-blok-toggle-children] container; this marker
      // tags the parent as a container (not a plain nested parent).
      toggleChildren.setAttribute('data-blok-toggle-children', '');
      toggleHolder.appendChild(toggleChildren);

      const toggleParent = createBlock({
        id: toggleParentId,
        contentIds: [childBlockId],
        holder: toggleHolder,
      });

      const childBlock = createBlock({
        id: childBlockId,
        isEmpty: false,
        parentId: toggleParentId,
      });

      const setBlockParent = vi.fn();
      const move = vi.fn();
      const getBlockIndex = vi.fn((block: Block) => {
        if (block === toggleParent) return 0;
        if (block === childBlock) return 1;
        return -1;
      });
      const getBlockById = vi.fn((id: string) => {
        if (id === toggleParentId) return toggleParent;
        if (id === childBlockId) return childBlock;
        return undefined;
      });
      const close = vi.fn();
      const setToBlock = vi.fn();

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: childBlock,
          // previousBlock is the toggle parent (different parentId) — no sibling in same parent
          previousBlock: toggleParent,
          currentBlockIndex: 1,
          setBlockParent,
          move,
          getBlockIndex,
          getBlockById,
          removeBlock: vi.fn(),
          mergeBlocks: vi.fn(() => Promise.resolve()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          navigatePrevious: vi.fn(),
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      // Block must NOT be un-nested — setBlockParent and move must not be called
      expect(setBlockParent).not.toHaveBeenCalled();
      expect(move).not.toHaveBeenCalled();
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      // Observable state: block remains nested inside toggle parent
      expect(childBlock.parentId).toBe(toggleParentId);
      expect(toggleParent.contentIds).toContain(childBlockId);

      isCaretAtStartOfInputSpy.mockRestore();
    });

    it('removes empty first toggle child and focuses next sibling when next sibling exists in same parent', () => {
      const toggleParentId = 'toggle-parent';
      const childBlockId = 'child-block';
      const nextChildId = 'next-child';

      const toggleHolder = document.createElement('div');
      const toggleChildren = document.createElement('div');
      toggleChildren.setAttribute('data-blok-toggle-children', '');
      toggleHolder.appendChild(toggleChildren);

      const toggleParent = createBlock({
        id: toggleParentId,
        contentIds: [childBlockId, nextChildId],
        holder: toggleHolder,
      });

      const childBlock = createBlock({
        id: childBlockId,
        isEmpty: true,
        parentId: toggleParentId,
      });

      const nextChild = createBlock({
        id: nextChildId,
        isEmpty: false,
        parentId: toggleParentId,
      });

      const removeBlock = vi.fn();
      const setToBlock = vi.fn();
      const getBlockIndex = vi.fn((block: Block) => {
        if (block === toggleParent) return 0;
        if (block === childBlock) return 1;
        if (block === nextChild) return 2;
        return -1;
      });
      const getBlockById = vi.fn((id: string) => {
        if (id === toggleParentId) return toggleParent;
        if (id === childBlockId) return childBlock;
        if (id === nextChildId) return nextChild;
        return undefined;
      });

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: childBlock,
          previousBlock: toggleParent,
          nextBlock: nextChild,
          currentBlockIndex: 1,
          removeBlock,
          setBlockParent: vi.fn(),
          move: vi.fn(),
          getBlockIndex,
          getBlockById,
          mergeBlocks: vi.fn(() => Promise.resolve()),
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          navigatePrevious: vi.fn(),
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      // Empty first child must be removed and focus set to next sibling
      expect(removeBlock).toHaveBeenCalledWith(childBlock);
      expect(setToBlock).toHaveBeenCalledWith(nextChild, 'start');

      isCaretAtStartOfInputSpy.mockRestore();
    });

    it('merges with previous sibling when Backspace is pressed at start of a toggle child that has a previous sibling in same parent', () => {
      const toggleParentId = 'toggle-parent';
      const prevChildId = 'prev-child';
      const currentChildId = 'current-child';

      const toggleParent = createBlock({
        id: toggleParentId,
        contentIds: [prevChildId, currentChildId],
      });

      const prevChild = createBlock({
        id: prevChildId,
        isEmpty: false,
        parentId: toggleParentId,
        mergeable: true,
      });

      const currentChild = createBlock({
        id: currentChildId,
        isEmpty: false,
        parentId: toggleParentId,
        mergeable: true,
      });

      const mergeBlocks = vi.fn(() => Promise.resolve());
      const setBlockParent = vi.fn();
      const move = vi.fn();

      const blok = createBlokModules({
        BlockManager: {
          currentBlock: currentChild,
          // previousBlock is prevChild — same parentId as currentChild
          previousBlock: prevChild,
          currentBlockIndex: 2,
          setBlockParent,
          move,
          getBlockById: vi.fn((id: string) => {
            if (id === toggleParentId) return toggleParent;
            return undefined;
          }),
          removeBlock: vi.fn(),
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock: vi.fn(),
          navigatePrevious: vi.fn(),
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      // Block must NOT be un-nested from the toggle
      expect(setBlockParent).not.toHaveBeenCalled();
      expect(move).not.toHaveBeenCalled();
      // Instead, mergeBlocks should be called (merge with previous sibling inside toggle)
      expect(mergeBlocks).toHaveBeenCalledWith(prevChild, currentChild);

      isCaretAtStartOfInputSpy.mockRestore();
    });

    it('selects the previous block when it is not mergeable (so a second Backspace deletes it)', () => {
      const previousBlock = createBlock({ id: 'previous-block', isEmpty: false, mergeable: false });
      const mockBlock = createBlock({ id: 'current-block', isEmpty: false });
      const close = vi.fn();
      const setToBlock = vi.fn();
      const selectBlock = vi.fn();
      const mergeBlocks = vi.fn(() => Promise.resolve());
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          previousBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        BlockSelection: {
          anyBlockSelected: false,
          clearSelection: vi.fn(),
          selectBlock,
        } as unknown as BlokModules['BlockSelection'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Backspace' });

      const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      expect(close).toHaveBeenCalled();
      expect(mergeBlocks).not.toHaveBeenCalled();
      // Notion parity: a non-mergeable previous block (e.g. an image) is SELECTED,
      // not parked-at-end, so the next Backspace removes it.
      expect(selectBlock).toHaveBeenCalledWith(previousBlock);
      expect(setToBlock).not.toHaveBeenCalled();
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      isCaretAtStartOfInputSpy.mockRestore();
    });

    /**
     * Callout parity: the Backspace-at-start-of-nested-child guard is written
     * to be generic (parentId-based, not container-specific). This suite locks
     * that invariant for callouts so a future refactor of the guard cannot
     * silently ship an ejection regression for any nested-container tool.
     *
     * These tests mirror the toggle coverage above — the expected behaviour is
     * identical, and that is exactly the point.
     */
    describe('handleBackspace - nested container parity (callout)', () => {
      it('does nothing when Backspace is pressed at start of a callout first child with no previous sibling in same parent', () => {
        const calloutParentId = 'callout-parent';
        const childBlockId = 'callout-child';

        const calloutHolder = document.createElement('div');
        const calloutNested = document.createElement('div');
        // Real callouts render a [data-blok-nested-blocks] child container; this
        // marker is what tags the parent as a container (not a plain nested parent).
        calloutNested.setAttribute('data-blok-nested-blocks', '');
        calloutHolder.appendChild(calloutNested);

        const calloutParent = createBlock({
          id: calloutParentId,
          name: 'callout',
          contentIds: [childBlockId],
          holder: calloutHolder,
        });

        const childBlock = createBlock({
          id: childBlockId,
          isEmpty: false,
          parentId: calloutParentId,
        });

        const setBlockParent = vi.fn();
        const move = vi.fn();
        const removeBlock = vi.fn();
        const mergeBlocks = vi.fn(() => Promise.resolve());

        const blok = createBlokModules({
          BlockManager: {
            currentBlock: childBlock,
            // previousBlock is the callout parent — no sibling in same parent
            previousBlock: calloutParent,
            currentBlockIndex: 1,
            setBlockParent,
            move,
            getBlockById: vi.fn((id: string) => (id === calloutParentId ? calloutParent : undefined)),
            removeBlock,
            mergeBlocks,
          } as unknown as BlokModules['BlockManager'],
          Caret: {
            setToBlock: vi.fn(),
            navigatePrevious: vi.fn(),
            positions: { START: 'start', END: 'end', DEFAULT: 'default' },
          } as unknown as BlokModules['Caret'],
          Toolbar: {
            close: vi.fn(),
          } as unknown as BlokModules['Toolbar'],
        });

        const keyboardNavigation = new KeyboardNavigation(blok);
        const event = createKeyboardEvent({ key: 'Backspace' });

        const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

        keyboardNavigation.handleBackspace(event);

        // Block must NOT be ejected from the callout — no reparent, no move, no merge, no remove.
        expect(setBlockParent).not.toHaveBeenCalled();
        expect(move).not.toHaveBeenCalled();
        expect(mergeBlocks).not.toHaveBeenCalled();
        expect(removeBlock).not.toHaveBeenCalled();
        expect(event.preventDefault).toHaveBeenCalledTimes(1);

        // Observable state: block remains nested inside callout parent.
        expect(childBlock.parentId).toBe(calloutParentId);
        expect(calloutParent.contentIds).toContain(childBlockId);

        isCaretAtStartOfInputSpy.mockRestore();
      });

      it('does not merge across sibling callouts when Backspace is pressed at start of the first child of a later callout', () => {
        const firstCalloutId = 'callout-first';
        const secondCalloutId = 'callout-second';
        const firstCalloutChildId = 'first-callout-child';
        const secondCalloutChildId = 'second-callout-child';

        const makeCalloutHolder = (): HTMLDivElement => {
          const holder = document.createElement('div');
          const nested = document.createElement('div');
          nested.setAttribute('data-blok-nested-blocks', '');
          holder.appendChild(nested);

          return holder;
        };

        const firstCallout = createBlock({
          id: firstCalloutId,
          name: 'callout',
          contentIds: [firstCalloutChildId],
          holder: makeCalloutHolder(),
        });

        const secondCallout = createBlock({
          id: secondCalloutId,
          name: 'callout',
          contentIds: [secondCalloutChildId],
          holder: makeCalloutHolder(),
        });

        // previousBlock belongs to a DIFFERENT callout container — this is the
        // cross-container drift scenario. We must not merge across the boundary.
        const previousChild = createBlock({
          id: firstCalloutChildId,
          isEmpty: false,
          parentId: firstCalloutId,
        });

        const currentChild = createBlock({
          id: secondCalloutChildId,
          isEmpty: false,
          parentId: secondCalloutId,
        });

        const setBlockParent = vi.fn();
        const move = vi.fn();
        const removeBlock = vi.fn();
        const mergeBlocks = vi.fn(() => Promise.resolve());

        const blok = createBlokModules({
          BlockManager: {
            currentBlock: currentChild,
            previousBlock: previousChild,
            currentBlockIndex: 3,
            setBlockParent,
            move,
            getBlockById: vi.fn((id: string) => {
              if (id === firstCalloutId) return firstCallout;
              if (id === secondCalloutId) return secondCallout;

              return undefined;
            }),
            removeBlock,
            mergeBlocks,
          } as unknown as BlokModules['BlockManager'],
          Caret: {
            setToBlock: vi.fn(),
            navigatePrevious: vi.fn(),
            positions: { START: 'start', END: 'end', DEFAULT: 'default' },
          } as unknown as BlokModules['Caret'],
          Toolbar: {
            close: vi.fn(),
          } as unknown as BlokModules['Toolbar'],
        });

        const keyboardNavigation = new KeyboardNavigation(blok);
        const event = createKeyboardEvent({ key: 'Backspace' });

        const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

        keyboardNavigation.handleBackspace(event);

        // No cross-container merge, no reparent, no ejection.
        expect(setBlockParent).not.toHaveBeenCalled();
        expect(move).not.toHaveBeenCalled();
        expect(mergeBlocks).not.toHaveBeenCalled();
        // removeBlock only happens if the current block is empty; it is not.
        expect(removeBlock).not.toHaveBeenCalled();

        // Observable state: both children remain inside their respective callouts.
        expect(currentChild.parentId).toBe(secondCalloutId);
        expect(previousChild.parentId).toBe(firstCalloutId);

        isCaretAtStartOfInputSpy.mockRestore();
      });
    });

    describe('handleBackspace - indent removal (plain nested parent)', () => {
      it('removes one indent level (outdents to grandparent) on Backspace at start of a non-empty block nested under a plain parent', () => {
        vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(true);

        const grandparentId = 'gp';
        const parentId = 'p';

        const grandparent = createBlock({ id: grandparentId, parentId: null, contentIds: [parentId] });
        const parentBlock = createBlock({ id: parentId, parentId: grandparentId, contentIds: ['cur'] });
        const childBlock = createBlock({
          id: 'cur',
          name: 'paragraph',
          parentId,
          isEmpty: false,
        });

        const setBlockParent = vi.fn();
        const setToBlock = vi.fn();
        const moveAndOpen = vi.fn();
        const getBlockById = vi.fn((id: string) => {
          if (id === parentId) return parentBlock;
          if (id === grandparentId) return grandparent;

          return undefined;
        });

        const blok = createBlokModules({
          BlockManager: {
            currentBlock: childBlock,
            // The block immediately above is the PARENT (not a same-level sibling).
            previousBlock: parentBlock,
            currentBlockIndex: 1,
            setBlockParent,
            getBlockById,
            removeBlock: vi.fn(),
            mergeBlocks: vi.fn(() => Promise.resolve()),
          } as unknown as BlokModules['BlockManager'],
          Caret: {
            setToBlock,
            positions: { START: 'start', END: 'end', DEFAULT: 'default' },
          } as unknown as BlokModules['Caret'],
          Toolbar: {
            close: vi.fn(),
            moveAndOpen,
          } as unknown as BlokModules['Toolbar'],
          YjsManager: {
            transactMoves: vi.fn((fn: () => void) => fn()),
          } as unknown as BlokModules['YjsManager'],
        });

        const keyboardNavigation = new KeyboardNavigation(blok);
        const event = createKeyboardEvent({ key: 'Backspace' });
        const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

        keyboardNavigation.handleBackspace(event);

        // The block is re-parented to its grandparent (one indent level removed),
        // its content preserved, and the caret stays at its start.
        expect(setBlockParent).toHaveBeenCalledWith(childBlock, grandparentId);
        expect(setToBlock).toHaveBeenCalledWith(childBlock, 'start');
        expect(event.preventDefault).toHaveBeenCalled();

        isCaretAtStartOfInputSpy.mockRestore();
      });

      it('outdents a non-empty block to ROOT (null grandparent) when its plain parent is top-level', () => {
        vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(true);

        const parentId = 'p';
        const parentBlock = createBlock({ id: parentId, parentId: null, contentIds: ['cur'] });
        const childBlock = createBlock({
          id: 'cur',
          name: 'paragraph',
          parentId,
          isEmpty: false,
        });

        const setBlockParent = vi.fn();
        const setToBlock = vi.fn();
        const getBlockById = vi.fn((id: string) => (id === parentId ? parentBlock : undefined));

        const blok = createBlokModules({
          BlockManager: {
            currentBlock: childBlock,
            previousBlock: parentBlock,
            currentBlockIndex: 1,
            setBlockParent,
            getBlockById,
            removeBlock: vi.fn(),
            mergeBlocks: vi.fn(() => Promise.resolve()),
          } as unknown as BlokModules['BlockManager'],
          Caret: {
            setToBlock,
            positions: { START: 'start', END: 'end', DEFAULT: 'default' },
          } as unknown as BlokModules['Caret'],
          Toolbar: { close: vi.fn(), moveAndOpen: vi.fn() } as unknown as BlokModules['Toolbar'],
          YjsManager: {
            transactMoves: vi.fn((fn: () => void) => fn()),
          } as unknown as BlokModules['YjsManager'],
        });

        const keyboardNavigation = new KeyboardNavigation(blok);
        const event = createKeyboardEvent({ key: 'Backspace' });
        const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

        keyboardNavigation.handleBackspace(event);

        expect(setBlockParent).toHaveBeenCalledWith(childBlock, null);

        isCaretAtStartOfInputSpy.mockRestore();
      });

      it('does NOT outdent when the block has a same-level sibling above it (falls through to merge)', () => {
        vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(true);

        const parentId = 'p';
        const parentBlock = createBlock({ id: parentId, parentId: null, contentIds: ['a', 'cur'] });
        const siblingAbove = createBlock({ id: 'a', name: 'paragraph', parentId, isEmpty: false });
        const childBlock = createBlock({ id: 'cur', name: 'paragraph', parentId, isEmpty: false });

        const setBlockParent = vi.fn();
        const mergeBlocks = vi.fn(() => Promise.resolve());
        const getBlockById = vi.fn((id: string) => {
          if (id === parentId) return parentBlock;
          if (id === 'a') return siblingAbove;

          return undefined;
        });

        const blok = createBlokModules({
          BlockManager: {
            currentBlock: childBlock,
            // Same-parent sibling sits directly above — this is a merge, not an outdent.
            previousBlock: siblingAbove,
            currentBlockIndex: 2,
            setBlockParent,
            getBlockById,
            mergeBlocks,
            removeBlock: vi.fn(),
          } as unknown as BlokModules['BlockManager'],
          Caret: {
            setToBlock: vi.fn(),
            positions: { START: 'start', END: 'end', DEFAULT: 'default' },
          } as unknown as BlokModules['Caret'],
          Toolbar: { close: vi.fn(), moveAndOpen: vi.fn() } as unknown as BlokModules['Toolbar'],
        });

        const keyboardNavigation = new KeyboardNavigation(blok);
        const event = createKeyboardEvent({ key: 'Backspace' });
        const isCaretAtStartOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

        keyboardNavigation.handleBackspace(event);

        // Not an indent removal — it merges into the same-level block above.
        expect(setBlockParent).not.toHaveBeenCalled();
        expect(mergeBlocks).toHaveBeenCalledWith(siblingAbove, childBlock);

        isCaretAtStartOfInputSpy.mockRestore();
      });
    });
  });

  describe('handleDelete', () => {
    it('returns early when there is no current block', () => {
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: undefined,
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Delete' });

      keyboardNavigation.handleDelete(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('returns early when selection is not collapsed', () => {
      vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(false);

      const mockBlock = createBlock();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          nextBlock: createBlock({ id: 'next-block' }),
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Delete' });

      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      expect(event.preventDefault).not.toHaveBeenCalled();

      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('returns early when caret is not at end of input', () => {
      const mockBlock = createBlock();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          nextBlock: createBlock({ id: 'next-block' }),
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Delete' });

      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(false);

      keyboardNavigation.handleDelete(event);

      expect(event.preventDefault).not.toHaveBeenCalled();

      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('navigates to next input when not at last input', () => {
      const firstInput = document.createElement('div');
      firstInput.contentEditable = 'true';
      const secondInput = document.createElement('div');
      secondInput.contentEditable = 'true';

      const mockBlock = createBlock({
        inputs: [firstInput, secondInput],
        firstInput,
        lastInput: secondInput,
        currentInput: firstInput,
      });

      let navigationOccurred = false;
      const navigateNext = vi.fn(() => {
        navigationOccurred = true;
        return true;
      });
      const close = vi.fn();
      const removeBlock = vi.fn();
      const mergeBlocks = vi.fn();
      const setToBlock = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          nextBlock: createBlock({ id: 'next-block' }),
          removeBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          navigateNext,
          setToBlock,
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Delete' });

      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      expect(close).toHaveBeenCalled();
      expect(navigationOccurred).toBe(true);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
      expect(removeBlock).not.toHaveBeenCalled();
      expect(mergeBlocks).not.toHaveBeenCalled();
      expect(setToBlock).not.toHaveBeenCalled();

      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('returns early when at last block with no next block', () => {
      const mockBlock = createBlock();
      const close = vi.fn();
      const removeBlock = vi.fn();
      const mergeBlocks = vi.fn(() => Promise.resolve());
      const setToBlock = vi.fn();
      const navigateNext = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          nextBlock: null,
          removeBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          navigateNext,
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Delete' });

      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      // Toolbar is closed (observable side effect)
      expect(close).toHaveBeenCalled();
      // Default behavior is prevented - verify observable DOM event state
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
      // No block state changes occur when at last block (observable: no mutations)
      expect(removeBlock).not.toHaveBeenCalled();
      expect(mergeBlocks).not.toHaveBeenCalled();
      expect(setToBlock).not.toHaveBeenCalled();
      expect(navigateNext).not.toHaveBeenCalled();

      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('removes next empty block', () => {
      const emptyNextBlock = createBlock({ id: 'empty-next', isEmpty: true });
      const mockBlock = createBlock();
      const close = vi.fn();
      const removeBlock = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          nextBlock: emptyNextBlock,
          removeBlock,
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Delete' });

      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      expect(close).toHaveBeenCalled();
      expect(removeBlock).toHaveBeenCalledWith(emptyNextBlock);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('removes current empty block and sets caret to start of a non-mergeable next block', () => {
      // A non-mergeable next block (e.g. an image — a different, non-convertible
      // type) can't absorb the empty block, so forward-Delete falls through to the
      // line-break removal path. (When the next block IS mergeable, the upper block
      // wins via a merge — covered in the parity suite.)
      const nextBlock = createBlock({ id: 'next-block', name: 'image', isEmpty: false, mergeable: false });
      const emptyCurrentBlock = createBlock({ id: 'empty-current', isEmpty: true });
      const close = vi.fn();
      const setToBlock = vi.fn();
      let currentBlockValue = emptyCurrentBlock;
      const removeBlock = vi.fn((block: Block) => {
        if (block === emptyCurrentBlock) {
          currentBlockValue = nextBlock;
        }
      });
      const blok = createBlokModules({
        BlockManager: {
          nextBlock,
          removeBlock,
          currentBlockIndex: 0,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });

      // Define getter after merge to override the static property
      Object.defineProperty(blok.BlockManager, 'currentBlock', {
        get() {
          return currentBlockValue;
        },
        configurable: true,
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Delete' });

      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      expect(close).toHaveBeenCalled();
      expect(removeBlock).toHaveBeenCalledWith(emptyCurrentBlock);
      expect(setToBlock).toHaveBeenCalledWith(nextBlock, 'start');
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('merges blocks when both are mergeable', () => {
      const nextBlock = createBlock({ id: 'next-block', isEmpty: false, mergeable: true });
      Object.defineProperty(nextBlock, 'lastInput', {
        value: document.createElement('div'),
        writable: false,
      });
      const mockBlock = createBlock({ id: 'current-block', isEmpty: false, mergeable: true });
      const close = vi.fn();
      const mergeBlocks = vi.fn(() => Promise.resolve());
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          nextBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Delete' });

      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      expect(close).toHaveBeenCalled();
      expect(mergeBlocks).toHaveBeenCalledWith(mockBlock, nextBlock);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('navigates to next block when blocks are not mergeable', () => {
      const nextBlock = createBlock({ id: 'next-block', isEmpty: false, name: 'other-tool' });
      const mockBlock = createBlock({ id: 'current-block', isEmpty: false, mergeable: false });
      const close = vi.fn();
      const setToBlock = vi.fn();
      const mergeBlocks = vi.fn(() => Promise.resolve());
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          nextBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Delete' });

      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      expect(close).toHaveBeenCalled();
      expect(mergeBlocks).not.toHaveBeenCalled();
      expect(setToBlock).toHaveBeenCalledWith(nextBlock, 'start');
      expect(event.preventDefault).toHaveBeenCalledTimes(1);

      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('removes the empty container child instead of absorbing the next sibling (m2 is top-level only)', () => {
      // A forward-Delete on an EMPTY child of a container (toggle/callout/column)
      // that HAS a previous sibling must remove THAT child and keep focus in the
      // container — never pull the next sibling's text up (the m2 root-paragraph
      // merge branch must not hijack container children).
      const nextBlock = createBlock({ id: 'child-next', parentId: 'p', isEmpty: false, mergeable: true });
      const emptyCurrentBlock = createBlock({ id: 'child-current', parentId: 'p', isEmpty: true, mergeable: true });
      const prevSibling = createBlock({ id: 'child-prev', parentId: 'p', isEmpty: false });
      const close = vi.fn();
      const setToBlock = vi.fn();
      const mergeBlocks = vi.fn(() => Promise.resolve());
      let currentBlockValue = emptyCurrentBlock;
      const removeBlock = vi.fn((block: Block) => {
        if (block === emptyCurrentBlock) {
          currentBlockValue = nextBlock;
        }
      });
      const blok = createBlokModules({
        BlockManager: {
          nextBlock,
          previousBlock: prevSibling,
          removeBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });

      Object.defineProperty(blok.BlockManager, 'currentBlock', {
        get() {
          return currentBlockValue;
        },
        configurable: true,
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Delete' });

      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      // The empty child is removed; the next sibling is NOT absorbed.
      expect(removeBlock).toHaveBeenCalledWith(emptyCurrentBlock);
      expect(mergeBlocks).not.toHaveBeenCalledWith(emptyCurrentBlock, nextBlock);
      expect(setToBlock).toHaveBeenCalledWith(nextBlock, 'start');

      isCaretAtEndOfInputSpy.mockRestore();
    });

    it('does nothing when the empty container child is the FIRST child (no previous sibling)', () => {
      // A forward-Delete on the empty FIRST child of a non-column container must
      // be a no-op — the m2 merge branch must not absorb the next sibling here.
      const nextBlock = createBlock({ id: 'child-next', parentId: 'toggle', isEmpty: false, mergeable: true });
      const emptyCurrentBlock = createBlock({ id: 'child-current', parentId: 'toggle', isEmpty: true, mergeable: true });
      const toggleBlock = createBlock({ id: 'toggle', name: 'toggle', parentId: null, contentIds: ['child-current', 'child-next'] });
      const close = vi.fn();
      const setToBlock = vi.fn();
      const mergeBlocks = vi.fn(() => Promise.resolve());
      const removeBlock = vi.fn();
      const getBlockById = vi.fn((id: string) => (id === 'toggle' ? toggleBlock : undefined));
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: emptyCurrentBlock,
          nextBlock,
          previousBlock: null,
          removeBlock,
          mergeBlocks,
          getBlockById,
        } as unknown as BlokModules['BlockManager'],
        Caret: {
          setToBlock,
          positions: { START: 'start', END: 'end', DEFAULT: 'default' },
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          close,
        } as unknown as BlokModules['Toolbar'],
      });

      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'Delete' });

      const isCaretAtEndOfInputSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      // No block is merged or removed — the caret stays put inside the toggle.
      expect(mergeBlocks).not.toHaveBeenCalled();
      expect(removeBlock).not.toHaveBeenCalled();

      isCaretAtEndOfInputSpy.mockRestore();
    });
  });

  describe('handleArrowRightAndDown', () => {
    it('returns early when keyCode is null', () => {
      const blok = createBlokModules();
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'F1', code: 'F1' }); // Unknown key

      keyboardNavigation.handleArrowRightAndDown(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('returns early for block movement shortcut Cmd+Shift+Down', () => {
      const blok = createBlokModules();
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        key: 'ArrowDown',
        shiftKey: true,
        metaKey: true,
      });

      keyboardNavigation.handleArrowRightAndDown(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('does not handle when toolbar is open with flipper combination', () => {
      const blok = createBlokModules({
        UI: {
          someToolbarOpened: true,
        } as unknown as BlokModules['UI'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        key: 'ArrowDown',
        keyCode: keyCodes.DOWN,
      });

      keyboardNavigation.handleArrowRightAndDown(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('does not cross the block boundary on Cmd+ArrowRight (native line-end, no-op at edge)', () => {
      const navigateNext = vi.fn(() => true);
      const blok = createBlokModules({
        Caret: {
          navigateNext,
          navigatePrevious: vi.fn(() => false),
          navigateVerticalNext: vi.fn(() => false),
          navigateVerticalPrevious: vi.fn(() => false),
        } as unknown as BlokModules['Caret'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        key: 'ArrowRight',
        keyCode: keyCodes.RIGHT,
        metaKey: true,
      });

      const endSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      keyboardNavigation.handleArrowRightAndDown(event);

      // Cmd+ArrowRight is macOS line-end; it must stay native (never cross blocks).
      expect(navigateNext).not.toHaveBeenCalled();
      expect(event.preventDefault).not.toHaveBeenCalled();

      endSpy.mockRestore();
    });

    it('hides the block-action gutter instead of popping it when arrow navigation crosses a block', () => {
      const moveAndOpen = vi.fn();
      const hideBlockActions = vi.fn();
      const navigateVerticalNext = vi.fn(() => true);
      const blok = createBlokModules({
        Caret: {
          navigateVerticalNext,
          navigateNext: vi.fn(() => false),
          navigatePrevious: vi.fn(() => false),
          navigateVerticalPrevious: vi.fn(() => false),
        } as unknown as BlokModules['Caret'],
        Toolbar: {
          moveAndOpen,
          hideBlockActions,
          close: vi.fn(),
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'ArrowDown', keyCode: keyCodes.DOWN });

      const endSpy = vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(false);

      keyboardNavigation.handleArrowRightAndDown(event);

      expect(navigateVerticalNext).toHaveBeenCalled();
      // Gutter (plus/settings handles) must not pop on caret navigation — Notion
      // shows it on hover only.
      expect(hideBlockActions).toHaveBeenCalled();

      endSpy.mockRestore();
    });
  });

  describe('a plain arrow passes blocks with no text (RULES E30)', () => {
    const setup = (moves: boolean[]): { blok: BlokModules; move: ReturnType<typeof vi.fn>; from: Block } => {
      const from = createBlock({ id: 'from', focusable: true } as Partial<Block>);
      const divider = createBlock({ id: 'divider', focusable: false } as Partial<Block>);
      const state: { blok?: BlokModules } = {};
      const move = vi.fn(() => {
        const moved = moves.shift() ?? false;
        const caret = state.blok?.Caret;

        // The first move stops on the divider, as Caret does while arrowPass is set.
        if (moved && caret?.arrowPass !== null && caret?.arrowPass !== undefined && move.mock.calls.length === 1) {
          caret.arrowPass.stopped = true;
          if (state.blok !== undefined) {
            state.blok.BlockManager.currentBlock = divider;
          }
        }

        return moved;
      });
      const blok = createBlokModules({
        BlockManager: { currentBlock: from } as unknown as BlokModules['BlockManager'],
        Caret: { navigateVerticalNext: move, arrowPass: null } as unknown as BlokModules['Caret'],
      });

      state.blok = blok;

      return { blok, move, from };
    };

    it('moves again past the block with no text and takes the key', () => {
      const { blok, move } = setup([true, true]);
      const event = createKeyboardEvent({ key: 'ArrowDown', keyCode: keyCodes.DOWN });

      new KeyboardNavigation(blok).handleArrowRightAndDown(event);

      expect(move).toHaveBeenCalledTimes(2);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(blok.Caret.arrowPass).toBeNull();
    });

    it('keeps the caret\'s block when nothing with text lies past it', () => {
      const { blok, move, from } = setup([true, false]);
      const event = createKeyboardEvent({ key: 'ArrowDown', keyCode: keyCodes.DOWN });

      new KeyboardNavigation(blok).handleArrowRightAndDown(event);

      expect(move).toHaveBeenCalledTimes(2);
      expect(blok.BlockManager.currentBlock).toBe(from);
      expect(event.preventDefault).toHaveBeenCalled();
    });
  });

  describe('handleArrowLeftAndUp', () => {
    it('returns early when keyCode is null', () => {
      const blok = createBlokModules();
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({ key: 'F1', code: 'F1' }); // Unknown key

      keyboardNavigation.handleArrowLeftAndUp(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('returns early for block movement shortcut Cmd+Shift+Up', () => {
      const blok = createBlokModules();
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        key: 'ArrowUp',
        shiftKey: true,
        metaKey: true,
      });

      keyboardNavigation.handleArrowLeftAndUp(event);

      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('does not cross the block boundary on Cmd+ArrowLeft (native line-start, no-op at edge)', () => {
      const navigatePrevious = vi.fn(() => true);
      const blok = createBlokModules({
        Caret: {
          navigatePrevious,
          navigateNext: vi.fn(() => false),
          navigateVerticalNext: vi.fn(() => false),
          navigateVerticalPrevious: vi.fn(() => false),
        } as unknown as BlokModules['Caret'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        key: 'ArrowLeft',
        keyCode: keyCodes.LEFT,
        metaKey: true,
      });

      keyboardNavigation.handleArrowLeftAndUp(event);

      // Cmd+ArrowLeft is macOS line-start; it must stay native (never cross blocks).
      expect(navigatePrevious).not.toHaveBeenCalled();
      expect(event.preventDefault).not.toHaveBeenCalled();
    });
  });

  describe('table cell toolbar preservation', () => {
    /**
     * Wraps a block's holder inside a table cell DOM structure,
     * simulating a paragraph block rendered inside a table cell.
     */
    const wrapBlockInTableCell = (block: Block): void => {
      const cellBlocks = document.createElement('div');
      cellBlocks.setAttribute('data-blok-table-cell-blocks', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.appendChild(cellBlocks);
      cellBlocks.appendChild(block.holder);
    };

    it('does not close toolbar on ArrowRight inside table cell', () => {
      vi.spyOn(SelectionUtils, 'get').mockReturnValue(null);
      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(false);

      const mockBlock = createBlock({ parentId: 'table-block-1' });
      wrapBlockInTableCell(mockBlock);

      const hideBlockActions = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          hideBlockActions,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        keyCode: keyCodes.RIGHT,
        key: 'ArrowRight',
        code: 'ArrowRight',
      });

      keyboardNavigation.handleArrowRightAndDown(event);

      expect(hideBlockActions).not.toHaveBeenCalled();
    });

    it('does not close toolbar on ArrowLeft inside table cell', () => {
      const mockBlock = createBlock({ parentId: 'table-block-1' });
      wrapBlockInTableCell(mockBlock);

      const hideBlockActions = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          hideBlockActions,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        keyCode: keyCodes.LEFT,
        key: 'ArrowLeft',
        code: 'ArrowLeft',
      });

      keyboardNavigation.handleArrowLeftAndUp(event);

      expect(hideBlockActions).not.toHaveBeenCalled();
    });

    it('does not close all toolbars on ArrowLeft inside table cell when toolbar is open', () => {
      const mockBlock = createBlock({ parentId: 'table-block-1' });
      wrapBlockInTableCell(mockBlock);

      const closeAllToolbars = vi.fn();
      const hideBlockActions = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
        } as unknown as BlokModules['BlockManager'],
        UI: {
          someToolbarOpened: true,
          closeAllToolbars,
        } as unknown as BlokModules['UI'],
        Toolbar: {
          hideBlockActions,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        keyCode: keyCodes.LEFT,
        key: 'ArrowLeft',
        code: 'ArrowLeft',
        shiftKey: true,
      });

      keyboardNavigation.handleArrowLeftAndUp(event);

      expect(closeAllToolbars).not.toHaveBeenCalled();
    });

    it('does not close toolbar on Backspace at boundary inside table cell', () => {
      const mockBlock = createBlock({ parentId: 'table-block-1' });
      wrapBlockInTableCell(mockBlock);

      const hideBlockActions = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          previousBlock: createBlock({ id: 'prev-block' }),
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          hideBlockActions,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        keyCode: keyCodes.BACKSPACE,
        key: 'Backspace',
        code: 'Backspace',
      });

      vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);
      vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      expect(hideBlockActions).not.toHaveBeenCalled();
    });

    it('does not close toolbar on Delete at boundary inside table cell', () => {
      const mockBlock = createBlock({ parentId: 'table-block-1' });
      wrapBlockInTableCell(mockBlock);

      const hideBlockActions = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          nextBlock: createBlock({ id: 'next-block' }),
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          hideBlockActions,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        keyCode: keyCodes.DELETE,
        key: 'Delete',
        code: 'Delete',
      });

      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);
      vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      expect(hideBlockActions).not.toHaveBeenCalled();
    });

    it('does not merge blocks when Backspace is pressed inside a table cell', () => {
      const previousBlock = createBlock({ id: 'prev-block', isEmpty: false, mergeable: true });
      Object.defineProperty(previousBlock, 'lastInput', {
        value: document.createElement('div'),
        writable: false,
      });
      const mockBlock = createBlock({ id: 'current-block', isEmpty: false, mergeable: true, parentId: 'table-block-1' });
      wrapBlockInTableCell(mockBlock);

      const hideBlockActions = vi.fn();
      const mergeBlocks = vi.fn(() => Promise.resolve());
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          previousBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          hideBlockActions,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        keyCode: keyCodes.BACKSPACE,
        key: 'Backspace',
        code: 'Backspace',
      });

      vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);
      vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      // Table cell boundary must not merge blocks across cells
      expect(mergeBlocks).not.toHaveBeenCalled();
      expect(hideBlockActions).not.toHaveBeenCalled();
    });

    it('does not merge blocks when Delete is pressed at end of last input inside a table cell', () => {
      const mockBlock = createBlock({ id: 'current-block', isEmpty: false, mergeable: true, parentId: 'table-block-1' });
      wrapBlockInTableCell(mockBlock);

      const nextBlock = createBlock({ id: 'next-block', isEmpty: false, mergeable: true, parentId: 'table-block-1' });
      const mergeBlocks = vi.fn(() => Promise.resolve());
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          nextBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        keyCode: keyCodes.DELETE,
        key: 'Delete',
        code: 'Delete',
      });

      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);
      vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      // Table cell boundary must not merge blocks across cells
      expect(mergeBlocks).not.toHaveBeenCalled();
    });

    /**
     * Wrap two blocks inside the SAME table-cell-blocks container. Mirrors the
     * real DOM when a cell holds multiple paragraph blocks (e.g. after the user
     * pressed Enter to split text inside a cell).
     */
    const wrapBlocksInSameTableCell = (...blocks: Block[]): void => {
      const cellBlocks = document.createElement('div');
      cellBlocks.setAttribute('data-blok-table-cell-blocks', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.appendChild(cellBlocks);
      blocks.forEach((b) => cellBlocks.appendChild(b.holder));
    };

    it('MERGES blocks when Backspace is pressed with previous block in the SAME table cell', () => {
      const previousBlock = createBlock({ id: 'prev-in-same-cell', isEmpty: false, mergeable: true, parentId: 'table-block-1' });
      const mockBlock = createBlock({ id: 'current-in-same-cell', isEmpty: false, mergeable: true, parentId: 'table-block-1' });
      wrapBlocksInSameTableCell(previousBlock, mockBlock);

      const mergeBlocks = vi.fn(() => Promise.resolve());
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          previousBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        keyCode: keyCodes.BACKSPACE,
        key: 'Backspace',
        code: 'Backspace',
      });

      vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);
      vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(true);

      keyboardNavigation.handleBackspace(event);

      // Regression: previously this returned no-op; now it must merge within the same cell.
      expect(mergeBlocks).toHaveBeenCalledWith(previousBlock, mockBlock);
    });

    it('MERGES blocks when Delete is pressed with next block in the SAME table cell', () => {
      const mockBlock = createBlock({ id: 'current-in-same-cell', isEmpty: false, mergeable: true, parentId: 'table-block-1' });
      const nextBlock = createBlock({ id: 'next-in-same-cell', isEmpty: false, mergeable: true, parentId: 'table-block-1' });
      wrapBlocksInSameTableCell(mockBlock, nextBlock);

      const mergeBlocks = vi.fn(() => Promise.resolve());
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
          nextBlock,
          mergeBlocks,
        } as unknown as BlokModules['BlockManager'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        keyCode: keyCodes.DELETE,
        key: 'Delete',
        code: 'Delete',
      });

      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);
      vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(true);

      keyboardNavigation.handleDelete(event);

      // Regression: previously this returned no-op; now it must merge within the same cell.
      expect(mergeBlocks).toHaveBeenCalledWith(mockBlock, nextBlock);
    });

    it('does not hide block actions on ArrowRight for regular block', () => {
      const mockBlock = createBlock();
      const hideBlockActions = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          hideBlockActions,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        keyCode: keyCodes.RIGHT,
        key: 'ArrowRight',
        code: 'ArrowRight',
      });

      vi.spyOn(SelectionUtils, 'get').mockReturnValue(null);
      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(false);

      keyboardNavigation.handleArrowRightAndDown(event);

      expect(hideBlockActions).not.toHaveBeenCalled();
      expect(mockBlock.holder.closest('[data-blok-table-cell-blocks]')).toBeNull();
    });

    it('does not hide block actions on ArrowLeft for regular block', () => {
      const mockBlock = createBlock();
      const hideBlockActions = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
        } as unknown as BlokModules['BlockManager'],
        Toolbar: {
          hideBlockActions,
        } as unknown as BlokModules['Toolbar'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);
      const event = createKeyboardEvent({
        keyCode: keyCodes.LEFT,
        key: 'ArrowLeft',
        code: 'ArrowLeft',
      });

      keyboardNavigation.handleArrowLeftAndUp(event);

      expect(hideBlockActions).not.toHaveBeenCalled();
      expect(mockBlock.holder.closest('[data-blok-table-cell-blocks]')).toBeNull();
    });
  });

  describe('cross-block selection is inert inside a table cell', () => {
    /**
     * Wraps a block's holder inside a table cell DOM structure,
     * simulating a paragraph block rendered inside a table cell.
     */
    const wrapBlockInTableCell = (block: Block): void => {
      const cellBlocks = document.createElement('div');

      cellBlocks.setAttribute('data-blok-table-cell-blocks', '');

      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.appendChild(cellBlocks);
      cellBlocks.appendChild(block.holder);
    };

    const setupInCell = (
      caretAtBoundary: boolean,
      anyBlockSelected: boolean
    ): { toggleBlockSelectedState: ReturnType<typeof vi.fn>; keyboardNavigation: KeyboardNavigation } => {
      vi.spyOn(SelectionUtils, 'get').mockReturnValue(null);
      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(caretAtBoundary);
      vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(caretAtBoundary);

      const mockBlock = createBlock();

      wrapBlockInTableCell(mockBlock);

      const toggleBlockSelectedState = vi.fn();
      const blok = createBlokModules({
        BlockManager: {
          currentBlock: mockBlock,
        } as unknown as BlokModules['BlockManager'],
        BlockSelection: {
          anyBlockSelected,
        } as unknown as BlokModules['BlockSelection'],
        CrossBlockSelection: {
          toggleBlockSelectedState,
        } as unknown as BlokModules['CrossBlockSelection'],
        // Shift+Down / Shift+Up fall through to the inline toolbar when CBS is
        // declined, so this path needs the real method surface.
        InlineToolbar: {
          close: vi.fn(),
          tryToShow: vi.fn(),
        } as unknown as BlokModules['InlineToolbar'],
      });

      return { toggleBlockSelectedState, keyboardNavigation: new KeyboardNavigation(blok) };
    };

    it.each([
      ['ArrowDown', keyCodes.DOWN],
      ['ArrowRight', keyCodes.RIGHT],
    ] as const)(
      'Shift+%s from a caret in a cell does not start a cross-block selection',
      (key, keyCode) => {
        const { toggleBlockSelectedState, keyboardNavigation } = setupInCell(true, false);

        keyboardNavigation.handleArrowRightAndDown(
          createKeyboardEvent({ keyCode, key, code: key, shiftKey: true })
        );

        expect(toggleBlockSelectedState).not.toHaveBeenCalled();
      }
    );

    it.each([
      ['ArrowUp', keyCodes.UP],
      ['ArrowLeft', keyCodes.LEFT],
    ] as const)(
      'Shift+%s from a caret in a cell does not start a cross-block selection',
      (key, keyCode) => {
        const { toggleBlockSelectedState, keyboardNavigation } = setupInCell(true, false);

        keyboardNavigation.handleArrowLeftAndUp(
          createKeyboardEvent({ keyCode, key, code: key, shiftKey: true })
        );

        expect(toggleBlockSelectedState).not.toHaveBeenCalled();
      }
    );

    it('still extends an EXISTING in-cell block (line) selection with Shift+ArrowUp', () => {
      const { toggleBlockSelectedState, keyboardNavigation } = setupInCell(false, true);

      keyboardNavigation.handleArrowLeftAndUp(
        createKeyboardEvent({ keyCode: keyCodes.UP, key: 'ArrowUp', code: 'ArrowUp', shiftKey: true })
      );

      expect(toggleBlockSelectedState).toHaveBeenCalledWith(false);
    });

    it('still starts a cross-block selection OUTSIDE a table cell', () => {
      vi.spyOn(SelectionUtils, 'get').mockReturnValue(null);
      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      const toggleBlockSelectedState = vi.fn();
      const blok = createBlokModules({
        CrossBlockSelection: {
          toggleBlockSelectedState,
        } as unknown as BlokModules['CrossBlockSelection'],
      });
      const keyboardNavigation = new KeyboardNavigation(blok);

      keyboardNavigation.handleArrowRightAndDown(
        createKeyboardEvent({ keyCode: keyCodes.DOWN, key: 'ArrowDown', code: 'ArrowDown', shiftKey: true })
      );

      expect(toggleBlockSelectedState).toHaveBeenCalled();
    });
  });
});
