import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Caret } from '../../../../src/components/modules/caret';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import type { BlokEventMap } from '../../../../src/components/events';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';
import type { Block } from '../../../../src/components/block';
import { SelectionUtils as Selection } from '../../../../src/components/selection';
import * as caretUtils from '../../../../src/components/utils/caret/index';

type BlockManagerStub = {
  currentBlock?: Block;
  nextBlock: Block | null;
  previousBlock: Block | null;
  nextVisibleBlock: Block | null;
  previousVisibleBlock: Block | null;
  lastBlock?: Block;
  blocks: Block[];
  insertAtEnd: ReturnType<typeof vi.fn>;
  setCurrentBlockByChildNode: ReturnType<typeof vi.fn>;
  getBlockById: ReturnType<typeof vi.fn>;
};

type BlockSelectionStub = {
  clearSelection: ReturnType<typeof vi.fn>;
  selectBlock: ReturnType<typeof vi.fn>;
};

type CaretSetup = {
  caret: Caret;
  blockManager: BlockManagerStub;
  blockSelection: BlockSelectionStub;
};

type BlockOptions = {
  id?: string;
  focusable?: boolean;
  isEmpty?: boolean;
  hidden?: boolean;
  parentId?: string | null;
  tool?: { isDefault: boolean };
  inputs?: {
    first?: HTMLElement;
    last?: HTMLElement;
    current?: HTMLElement;
    next?: HTMLElement;
    previous?: HTMLElement;
  };
};

const createContentEditable = (html = 'text'): HTMLElement => {
  const element = document.createElement('div');

  element.contentEditable = 'true';
  element.innerHTML = html;

  return element;
};

const attachInput = (holder: HTMLElement, input?: HTMLElement): HTMLElement | undefined => {
  if (!input) {
    return undefined;
  }

  if (!holder.contains(input)) {
    holder.appendChild(input);
  }

  return input;
};

const createBlock = (options: BlockOptions = {}): Block => {
  const holder = document.createElement('div');

  holder.setAttribute('data-blok-testid', 'block-element');

  if (options.hidden) {
    holder.classList.add('hidden');
  }

  const defaultInput = attachInput(holder, options.inputs?.current) ?? createContentEditable();

  attachInput(holder, options.inputs?.first);
  attachInput(holder, options.inputs?.last);

  const blockStub = {
    holder,
    id: options.id ?? `block-${Math.random().toString(36).slice(2)}`,
    focusable: options.focusable ?? true,
    isEmpty: options.isEmpty ?? false,
    parentId: options.parentId ?? null,
    tool: options.tool ?? { isDefault: true },
    firstInput: options.inputs?.first ?? defaultInput,
    lastInput: options.inputs?.last ?? defaultInput,
    currentInput: defaultInput,
    nextInput: options.inputs?.next,
    previousInput: options.inputs?.previous,
  };

  return blockStub as unknown as Block;
};

const createCaret = (overrides: Partial<BlokModules> = {}): CaretSetup => {
  const blockManager: BlockManagerStub = {
    currentBlock: undefined,
    nextBlock: null,
    previousBlock: null,
    nextVisibleBlock: null,
    previousVisibleBlock: null,
    lastBlock: undefined,
    blocks: [],
    insertAtEnd: vi.fn(),
    setCurrentBlockByChildNode: vi.fn(),
    getBlockById: vi.fn(),
  };

  const blockSelection: BlockSelectionStub = {
    clearSelection: vi.fn(),
    selectBlock: vi.fn(),
  };

  const defaults: Partial<BlokModules> = {
    BlockManager: blockManager as unknown as BlokModules['BlockManager'],
    BlockSelection: blockSelection as unknown as BlokModules['BlockSelection'],
  };

  const caret = new Caret({
    config: { sanitizer: {} },
    eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
  });

  caret.state = {
    ...defaults,
    ...overrides,
  } as BlokModules;

  return {
    caret,
    blockManager,
    blockSelection,
  };
};

const setCollapsedSelection = (node: Node, offset: number): void => {
  const selection = window.getSelection();
  const range = document.createRange();

  range.setStart(node, offset);
  range.setEnd(node, offset);

  selection?.removeAllRanges();
  selection?.addRange(range);
};

describe('Caret module', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.getSelection()?.removeAllRanges();
  });

  describe('setToBlock', () => {
    it('highlights non focusable block instead of moving caret', () => {
      const { caret, blockSelection, blockManager } = createCaret();
      const block = createBlock({ focusable: false });
      const focusedInput = createContentEditable();
      const removeAllRanges = vi.fn();

      focusedInput.tabIndex = 0;
      document.body.appendChild(focusedInput);
      focusedInput.focus();
      expect(focusedInput).toHaveFocus();
      const blur = vi.spyOn(focusedInput, 'blur');

      vi.spyOn(window, 'getSelection').mockReturnValue({
        removeAllRanges,
      } as unknown as globalThis.Selection | null);

      caret.setToBlock(block);

      expect(blockSelection.clearSelection).toHaveBeenCalledTimes(1);
      expect(removeAllRanges).toHaveBeenCalledTimes(1);
      expect(blur).toHaveBeenCalledTimes(1);
      expect(blockSelection.selectBlock).toHaveBeenCalledWith(block);
      expect(blockManager.currentBlock).toBe(block);
    });

    it('places caret at the start of the first input', () => {
      const { caret, blockManager } = createCaret();
      const input = createContentEditable('Hello');
      const textNode = input.firstChild as Text;
      const block = createBlock({
        inputs: { first: input,
          current: input },
      });
      const setSpy = vi.spyOn(caret, 'set').mockImplementation(() => undefined);

      blockManager.setCurrentBlockByChildNode.mockImplementation(() => {
        blockManager.currentBlock = block;
      });

      caret.setToBlock(block, caret.positions.START);

      expect(setSpy).toHaveBeenCalledTimes(1);
      const [node, offset] = setSpy.mock.calls[0];

      expect(node).toBe(textNode);
      expect(offset).toBe(0);
      expect(blockManager.currentBlock?.currentInput).toBe(input);
    });

    it('prefers last meaningful nested text node when setting caret to the end', () => {
      const { caret, blockManager } = createCaret();
      const lastMeaningful = document.createElement('strong');

      lastMeaningful.textContent = 'Hello';

      const trailingPunctuation = document.createElement('span');

      trailingPunctuation.textContent = '!!!';

      const input = createContentEditable('');

      input.append(lastMeaningful, trailingPunctuation);

      const block = createBlock({
        inputs: { last: input,
          current: input },
      });
      const setSpy = vi.spyOn(caret, 'set').mockImplementation(() => undefined);

      blockManager.setCurrentBlockByChildNode.mockImplementation(() => {
        blockManager.currentBlock = block;
      });

      caret.setToBlock(block, caret.positions.END);

      expect(setSpy).toHaveBeenCalledTimes(1);
      const [node, offset] = setSpy.mock.calls[0];

      expect(node?.textContent).toBe('Hello');
      expect(offset).toBe(5);
    });
  });

  describe('arrowPass (RULES E30)', () => {
    it('makes a block with no text current without selecting it while an arrow passes', () => {
      const { caret, blockSelection, blockManager } = createCaret();
      const divider = createBlock({ focusable: false });
      const paragraph = document.createElement('div');

      paragraph.textContent = 'text';
      document.body.appendChild(paragraph);
      setCollapsedSelection(paragraph.firstChild as Node, 2);
      caret.arrowPass = { stopped: false };

      caret.setToBlock(divider);
      caret.setToBlockAtXPosition(divider, null, true);

      expect(blockSelection.selectBlock).not.toHaveBeenCalled();
      expect(caret.arrowPass.stopped).toBe(true);
      expect(blockManager.currentBlock).toBe(divider);
      expect(window.getSelection()?.focusNode).toBe(paragraph.firstChild);
      expect(window.getSelection()?.focusOffset).toBe(2);
    });

    it('passes a block with no text reached from another one without selecting it', () => {
      const { caret, blockSelection, blockManager } = createCaret();
      const first = createBlock({ focusable: false });
      const second = createBlock({ focusable: false });

      blockManager.currentBlock = first;
      blockManager.nextVisibleBlock = second;
      caret.arrowPass = { stopped: false };

      expect(caret.navigateVerticalNext(false)).toBe(true);
      expect(blockSelection.selectBlock).not.toHaveBeenCalled();
      expect(blockManager.currentBlock).toBe(second);
    });

    it.each([
      ['Down', 'nextVisibleBlock', 'navigateVerticalNext'],
      ['Up', 'previousVisibleBlock', 'navigateVerticalPrevious'],
    ] as const)('%s from a block with no text in a row page never reaches a block behind it', (_key, neighbour, method) => {
      const { caret, blockSelection, blockManager } = createCaret();
      const drawer = document.createElement('div');
      const divider = createBlock({ focusable: false });
      const out = createBlock();

      drawer.setAttribute('data-blok-database-drawer', '');
      drawer.appendChild(divider.holder);
      document.body.append(drawer, out.holder);
      blockManager.currentBlock = divider;
      blockManager[neighbour] = out;
      vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      for (const pass of [{ stopped: false }, null]) {
        caret.arrowPass = pass;

        expect(caret[method]()).toBe(false);
        expect(blockSelection.selectBlock).not.toHaveBeenCalled();
        expect(caret.setToBlockAtXPosition).not.toHaveBeenCalled();
        expect(blockManager.currentBlock).toBe(divider);
      }
    });

    it('selects a block with no text when no arrow is passing, as before', () => {
      const { caret, blockSelection } = createCaret();
      const divider = createBlock({ focusable: false });

      caret.setToBlock(divider);

      expect(blockSelection.selectBlock).toHaveBeenCalledWith(divider);
    });
  });

  describe('setToBlockAtXPosition', () => {
    it('blurs stale focused input when highlighting a non-focusable block', () => {
      const { caret, blockSelection, blockManager } = createCaret();
      const block = createBlock({ focusable: false });
      const focusedInput = createContentEditable();
      const removeAllRanges = vi.fn();

      focusedInput.tabIndex = 0;
      document.body.appendChild(focusedInput);
      focusedInput.focus();
      expect(focusedInput).toHaveFocus();
      const blur = vi.spyOn(focusedInput, 'blur');

      vi.spyOn(window, 'getSelection').mockReturnValue({
        removeAllRanges,
      } as unknown as globalThis.Selection | null);

      caret.setToBlockAtXPosition(block, null, false);

      expect(blockSelection.clearSelection).toHaveBeenCalledTimes(1);
      expect(removeAllRanges).toHaveBeenCalledTimes(1);
      expect(blur).toHaveBeenCalledTimes(1);
      expect(blockSelection.selectBlock).toHaveBeenCalledWith(block);
      expect(blockManager.currentBlock).toBe(block);
    });
  });

  describe('setToInput', () => {
    it('moves caret to requested position and updates current input reference', () => {
      const { caret, blockManager } = createCaret();
      const input = createContentEditable('Sample text');
      const textNode = input.firstChild as Text;
      const block = createBlock({
        inputs: { current: input },
      });

      blockManager.currentBlock = block;

      const setSpy = vi.spyOn(caret, 'set').mockImplementation(() => undefined);

      caret.setToInput(input, caret.positions.END);

      expect(setSpy).toHaveBeenCalledTimes(1);
      const [node, offset] = setSpy.mock.calls[0];

      expect(node).toBe(textNode);
      expect(offset).toBe(textNode.length);
      expect(block.currentInput).toBe(input);
    });

    it('uses provided offset only for default position', () => {
      const { caret } = createCaret();
      const input = createContentEditable('abc');
      const setSpy = vi.spyOn(caret, 'set').mockImplementation(() => undefined);

      caret.setToInput(input, caret.positions.DEFAULT, 2);

      expect(setSpy).toHaveBeenCalledWith(input.firstChild, 2);
    });
  });

  describe('navigateNext', () => {
    it('focuses next input when caret is at the end', () => {
      const { caret, blockManager } = createCaret();
      const currentInput = createContentEditable('A');
      const nextInput = createContentEditable('B');
      const block = createBlock({
        inputs: {
          current: currentInput,
          next: nextInput,
        },
      });

      blockManager.currentBlock = block;
      const setToInput = vi.spyOn(caret, 'setToInput').mockImplementation(() => undefined);

      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      const result = caret.navigateNext();

      expect(result).toBe(true);
      expect(setToInput).toHaveBeenCalledWith(nextInput, caret.positions.START);
    });

    it('creates a default block when there is no next block', () => {
      const { caret, blockManager } = createCaret();
      const block = createBlock({
        tool: { isDefault: false },
        inputs: { current: createContentEditable('text') },
      });

      blockManager.currentBlock = block;
      blockManager.nextBlock = null;

      const insertedBlock = createBlock();

      blockManager.insertAtEnd.mockReturnValue(insertedBlock);
      const setToBlock = vi.spyOn(caret, 'setToBlock').mockImplementation(() => undefined);

      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      const result = caret.navigateNext();

      expect(result).toBe(true);
      expect(blockManager.insertAtEnd).toHaveBeenCalledTimes(1);
      expect(setToBlock).toHaveBeenCalledWith(insertedBlock, caret.positions.START);
    });

    it('does not move caret when navigation is not allowed', () => {
      const { caret, blockManager } = createCaret();
      const block = createBlock({
        tool: { isDefault: true },
        inputs: { current: createContentEditable('text') },
      });

      blockManager.currentBlock = block;
      blockManager.nextBlock = null;

      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(false);

      expect(caret.navigateNext()).toBe(false);
      expect(blockManager.insertAtEnd).not.toHaveBeenCalled();
    });

    it('does not create a trailing block when block creation is disallowed (arrow navigation)', () => {
      const { caret, blockManager } = createCaret();
      const block = createBlock({
        tool: { isDefault: false },
        inputs: { current: createContentEditable('text') },
      });

      blockManager.currentBlock = block;
      blockManager.nextBlock = null;

      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      const result = caret.navigateNext(false, false);

      expect(result).toBe(false);
      expect(blockManager.insertAtEnd).not.toHaveBeenCalled();
    });
  });

  describe('navigatePrevious', () => {
    it('focuses previous input when caret is at the start', () => {
      const { caret, blockManager } = createCaret();
      const previousInput = createContentEditable('previous');
      const currentInput = createContentEditable('current');
      const block = createBlock({
        inputs: {
          current: currentInput,
          previous: previousInput,
        },
      });

      blockManager.currentBlock = block;

      const setToInput = vi.spyOn(caret, 'setToInput').mockImplementation(() => undefined);

      vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      const result = caret.navigatePrevious();

      expect(result).toBe(true);
      expect(setToInput).toHaveBeenCalledWith(previousInput, caret.positions.END);
    });

    it('moves to previous block when available', () => {
      const { caret, blockManager } = createCaret();
      const currentBlock = createBlock({
        inputs: { current: createContentEditable('content') },
      });
      const previousBlock = createBlock({
        inputs: { current: createContentEditable('prev') },
      });

      blockManager.currentBlock = currentBlock;
      blockManager.previousBlock = previousBlock;
      blockManager.previousVisibleBlock = previousBlock;

      const setToBlock = vi.spyOn(caret, 'setToBlock').mockImplementation(() => undefined);

      vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      const result = caret.navigatePrevious();

      expect(result).toBe(true);
      expect(setToBlock).toHaveBeenCalledWith(previousBlock, caret.positions.END);
    });

    it('stays on current block when caret is not at the start', () => {
      const { caret, blockManager } = createCaret();
      const currentBlock = createBlock({
        inputs: { current: createContentEditable('content') },
      });

      blockManager.currentBlock = currentBlock;
      blockManager.previousBlock = null;

      vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(false);

      expect(caret.navigatePrevious()).toBe(false);
    });
  });

  describe('navigateNext skips hidden blocks', () => {
    it('skips hidden block and navigates to the next visible block', () => {
      const { caret, blockManager } = createCaret();
      const currentBlock = createBlock({
        inputs: { current: createContentEditable('text') },
      });
      const hiddenBlock = createBlock({ hidden: true });
      const visibleBlock = createBlock();

      blockManager.currentBlock = currentBlock;
      blockManager.nextBlock = hiddenBlock;
      blockManager.nextVisibleBlock = visibleBlock;

      const setToBlock = vi.spyOn(caret, 'setToBlock').mockImplementation(() => undefined);

      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      const result = caret.navigateNext();

      expect(result).toBe(true);
      expect(setToBlock).toHaveBeenCalledWith(visibleBlock, caret.positions.START);
    });

    it('returns false when all subsequent blocks are hidden', () => {
      const { caret, blockManager } = createCaret();
      const currentBlock = createBlock({
        tool: { isDefault: true },
        inputs: { current: createContentEditable('text') },
      });

      blockManager.currentBlock = currentBlock;
      blockManager.nextBlock = createBlock({ hidden: true });
      blockManager.nextVisibleBlock = null;

      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      expect(caret.navigateNext()).toBe(false);
    });
  });

  describe('navigatePrevious skips hidden blocks', () => {
    it('skips hidden block and navigates to the previous visible block', () => {
      const { caret, blockManager } = createCaret();
      const currentBlock = createBlock({
        inputs: { current: createContentEditable('content') },
      });
      const hiddenBlock = createBlock({ hidden: true });
      const visibleBlock = createBlock();

      blockManager.currentBlock = currentBlock;
      blockManager.previousBlock = hiddenBlock;
      blockManager.previousVisibleBlock = visibleBlock;

      const setToBlock = vi.spyOn(caret, 'setToBlock').mockImplementation(() => undefined);

      vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      const result = caret.navigatePrevious();

      expect(result).toBe(true);
      expect(setToBlock).toHaveBeenCalledWith(visibleBlock, caret.positions.END);
    });

    it('returns false when all preceding blocks are hidden', () => {
      const { caret, blockManager } = createCaret();
      const currentBlock = createBlock({
        inputs: { current: createContentEditable('content') },
      });

      blockManager.currentBlock = currentBlock;
      blockManager.previousBlock = createBlock({ hidden: true });
      blockManager.previousVisibleBlock = null;

      vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      expect(caret.navigatePrevious()).toBe(false);
    });
  });

  describe('navigateVerticalNext skips hidden blocks', () => {
    it('skips hidden block and navigates to the next visible block', () => {
      const { caret, blockManager } = createCaret();
      const currentInput = createContentEditable('text');
      const currentBlock = createBlock({
        inputs: { current: currentInput },
      });
      const hiddenBlock = createBlock({ hidden: true });
      const visibleBlock = createBlock();

      blockManager.currentBlock = currentBlock;
      blockManager.nextBlock = hiddenBlock;
      blockManager.nextVisibleBlock = visibleBlock;

      vi.spyOn(caretUtils, 'isCaretAtLastLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(100);

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      const result = caret.navigateVerticalNext();

      expect(result).toBe(true);
      expect(setToBlockAtXPosition).toHaveBeenCalledWith(visibleBlock, 100, true);
    });

    it('does not navigate when all subsequent blocks are hidden', () => {
      const { caret, blockManager } = createCaret();
      const currentInput = createContentEditable('text');
      const currentBlock = createBlock({
        tool: { isDefault: true },
        inputs: { current: currentInput },
      });

      blockManager.currentBlock = currentBlock;
      blockManager.nextBlock = createBlock({ hidden: true });
      blockManager.nextVisibleBlock = null;

      vi.spyOn(caretUtils, 'isCaretAtLastLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(100);

      expect(caret.navigateVerticalNext()).toBe(false);
    });

    it('does not create a trailing block on Arrow Down when block creation is disallowed', () => {
      const { caret, blockManager } = createCaret();
      const currentInput = createContentEditable('text');
      const currentBlock = createBlock({
        tool: { isDefault: false },
        inputs: { current: currentInput },
      });

      blockManager.currentBlock = currentBlock;
      blockManager.nextBlock = null;
      blockManager.nextVisibleBlock = null;

      vi.spyOn(caretUtils, 'isCaretAtLastLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(100);

      const result = caret.navigateVerticalNext(false);

      expect(result).toBe(false);
      expect(blockManager.insertAtEnd).not.toHaveBeenCalled();
    });

    it('skips multiple hidden blocks to find next visible block', () => {
      const { caret, blockManager } = createCaret();
      const currentInput = createContentEditable('text');
      const currentBlock = createBlock({
        inputs: { current: currentInput },
      });
      const visibleBlock = createBlock();

      // Multiple hidden blocks between current and visible
      blockManager.currentBlock = currentBlock;
      blockManager.nextBlock = createBlock({ hidden: true });
      blockManager.nextVisibleBlock = visibleBlock;

      vi.spyOn(caretUtils, 'isCaretAtLastLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(50);

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      const result = caret.navigateVerticalNext();

      expect(result).toBe(true);
      expect(setToBlockAtXPosition).toHaveBeenCalledWith(visibleBlock, 50, true);
    });
  });

  describe('navigateVerticalPrevious skips hidden blocks', () => {
    it('skips hidden block and navigates to the previous visible block', () => {
      const { caret, blockManager } = createCaret();
      const currentInput = createContentEditable('text');
      const currentBlock = createBlock({
        inputs: { current: currentInput },
      });
      const hiddenBlock = createBlock({ hidden: true });
      const visibleBlock = createBlock();

      blockManager.currentBlock = currentBlock;
      blockManager.previousBlock = hiddenBlock;
      blockManager.previousVisibleBlock = visibleBlock;

      vi.spyOn(caretUtils, 'isCaretAtFirstLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(100);

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      const result = caret.navigateVerticalPrevious();

      expect(result).toBe(true);
      expect(setToBlockAtXPosition).toHaveBeenCalledWith(visibleBlock, 100, false);
    });

    it('does not navigate when all preceding blocks are hidden', () => {
      const { caret, blockManager } = createCaret();
      const currentInput = createContentEditable('text');
      const currentBlock = createBlock({
        inputs: { current: currentInput },
      });

      blockManager.currentBlock = currentBlock;
      blockManager.previousBlock = createBlock({ hidden: true });
      blockManager.previousVisibleBlock = null;

      vi.spyOn(caretUtils, 'isCaretAtFirstLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(100);

      expect(caret.navigateVerticalPrevious()).toBe(false);
    });
  });

  describe('navigateVerticalPrevious from the first block with a page title', () => {
    const setupFirstBlock = (readOnly: boolean): { caret: Caret; focusAtX: ReturnType<typeof vi.fn> } => {
      const focusAtX = vi.fn();
      const { caret, blockManager } = createCaret({
        PageTitle: { isEnabled: true, focusAtX } as unknown as BlokModules['PageTitle'],
        ReadOnly: { isEnabled: readOnly } as unknown as BlokModules['ReadOnly'],
      });

      blockManager.currentBlock = createBlock({ inputs: { current: createContentEditable('text') } });
      vi.spyOn(caretUtils, 'isCaretAtFirstLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(100);

      return { caret, focusAtX };
    };

    it('moves the caret into the title at the same x', () => {
      const { caret, focusAtX } = setupFirstBlock(false);

      expect(caret.navigateVerticalPrevious()).toBe(true);
      expect(focusAtX).toHaveBeenCalledWith(100);
    });

    it('stays put in read-only mode', () => {
      const { caret, focusAtX } = setupFirstBlock(true);

      expect(caret.navigateVerticalPrevious()).toBe(false);
      expect(focusAtX).not.toHaveBeenCalled();
    });

    it('stays put when the title is not enabled', () => {
      const focusAtX = vi.fn();
      const { caret, blockManager } = createCaret({
        PageTitle: { isEnabled: false, focusAtX } as unknown as BlokModules['PageTitle'],
        ReadOnly: { isEnabled: false } as unknown as BlokModules['ReadOnly'],
      });

      blockManager.currentBlock = createBlock({ inputs: { current: createContentEditable('text') } });
      vi.spyOn(caretUtils, 'isCaretAtFirstLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(100);

      expect(caret.navigateVerticalPrevious()).toBe(false);
      expect(focusAtX).not.toHaveBeenCalled();
    });

    it('moves into the title from an empty first block', () => {
      const focusAtX = vi.fn();
      const { caret, blockManager } = createCaret({
        PageTitle: { isEnabled: true, focusAtX } as unknown as BlokModules['PageTitle'],
        ReadOnly: { isEnabled: false } as unknown as BlokModules['ReadOnly'],
      });

      blockManager.currentBlock = createBlock({ isEmpty: true });
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(40);

      expect(caret.navigateVerticalPrevious()).toBe(true);
      expect(focusAtX).toHaveBeenCalledWith(40);
    });

    it('moves into the title from a non-focusable first block, at the title end', () => {
      const focusAtX = vi.fn();
      const { caret, blockManager, blockSelection } = createCaret({
        PageTitle: { isEnabled: true, focusAtX } as unknown as BlokModules['PageTitle'],
        ReadOnly: { isEnabled: false } as unknown as BlokModules['ReadOnly'],
      });

      blockManager.currentBlock = createBlock({ focusable: false });

      expect(caret.navigateVerticalPrevious()).toBe(true);
      expect(blockSelection.clearSelection).toHaveBeenCalled();
      expect(focusAtX).toHaveBeenCalledWith(null);
    });

    it('without a title, an empty first block still stays put', () => {
      const { caret, blockManager } = createCaret();

      blockManager.currentBlock = createBlock({ isEmpty: true });

      expect(caret.navigateVerticalPrevious()).toBe(false);
    });

    it('an empty block with a block above still goes to that block, not the title', () => {
      const focusAtX = vi.fn();
      const { caret, blockManager } = createCaret({
        PageTitle: { isEnabled: true, focusAtX } as unknown as BlokModules['PageTitle'],
        ReadOnly: { isEnabled: false } as unknown as BlokModules['ReadOnly'],
      });
      const above = createBlock();

      blockManager.currentBlock = createBlock({ isEmpty: true });
      blockManager.previousVisibleBlock = above;
      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      expect(caret.navigateVerticalPrevious()).toBe(true);
      expect(setToBlockAtXPosition).toHaveBeenCalledWith(above, null, false);
      expect(focusAtX).not.toHaveBeenCalled();
    });
  });

  describe('navigateVerticalNext navigates within same cell container', () => {
    it('navigates to the next block in the same cell instead of exiting the table', () => {
      const { caret, blockManager } = createCaret();

      const cellContainer = document.createElement('div');

      cellContainer.setAttribute('data-blok-table-cell-blocks', '');
      document.body.appendChild(cellContainer);

      const currentInput = createContentEditable('line one');
      const currentBlock = createBlock({
        parentId: 'table-1',
        inputs: { current: currentInput },
      });

      const nextInput = createContentEditable('line two');
      const nextBlock = createBlock({
        parentId: 'table-1',
        inputs: { current: nextInput, first: nextInput },
      });

      // Place both holders in the same cell container
      cellContainer.appendChild(currentBlock.holder);
      cellContainer.appendChild(nextBlock.holder);

      blockManager.currentBlock = currentBlock;
      blockManager.nextVisibleBlock = nextBlock;

      vi.spyOn(caretUtils, 'isCaretAtLastLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(50);

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      const result = caret.navigateVerticalNext();

      expect(result).toBe(true);
      expect(setToBlockAtXPosition).toHaveBeenCalledWith(nextBlock, 50, true);
    });

    it('exits the table when the next block is in a different cell container', () => {
      const { caret, blockManager } = createCaret();

      const cell1 = document.createElement('div');
      const cell2 = document.createElement('div');

      cell1.setAttribute('data-blok-table-cell-blocks', '');
      cell2.setAttribute('data-blok-table-cell-blocks', '');
      document.body.appendChild(cell1);
      document.body.appendChild(cell2);

      const currentInput = createContentEditable('cell 1 text');
      const currentBlock = createBlock({
        parentId: 'table-1',
        inputs: { current: currentInput },
      });

      const nextBlock = createBlock({
        parentId: 'table-1',
      });

      const blockAfterTable = createBlock();

      // Different cell containers
      cell1.appendChild(currentBlock.holder);
      cell2.appendChild(nextBlock.holder);

      blockManager.currentBlock = currentBlock;
      blockManager.nextVisibleBlock = nextBlock;

      vi.spyOn(caretUtils, 'isCaretAtLastLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(50);

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- private method spy
      const findFirstBlockAfterParent = vi.spyOn(caret as any, 'findFirstBlockAfterParent')
        .mockReturnValue(blockAfterTable);

      const result = caret.navigateVerticalNext();

      expect(result).toBe(true);
      expect(findFirstBlockAfterParent).toHaveBeenCalledWith('table-1');
      expect(setToBlockAtXPosition).toHaveBeenCalledWith(blockAfterTable, 50, true);
    });
  });

  describe('navigateVerticalPrevious navigates within same container', () => {
    it('navigates to the previous block in the same cell instead of exiting the table', () => {
      const { caret, blockManager } = createCaret();

      const cellContainer = document.createElement('div');

      cellContainer.setAttribute('data-blok-table-cell-blocks', '');
      document.body.appendChild(cellContainer);

      const previousInput = createContentEditable('line one');
      const previousBlock = createBlock({
        parentId: 'table-1',
        inputs: { current: previousInput, last: previousInput },
      });

      const currentInput = createContentEditable('line two');
      const currentBlock = createBlock({
        parentId: 'table-1',
        inputs: { current: currentInput },
      });

      cellContainer.appendChild(previousBlock.holder);
      cellContainer.appendChild(currentBlock.holder);

      blockManager.currentBlock = currentBlock;
      blockManager.previousVisibleBlock = previousBlock;

      vi.spyOn(caretUtils, 'isCaretAtFirstLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(50);

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      const result = caret.navigateVerticalPrevious();

      expect(result).toBe(true);
      expect(setToBlockAtXPosition).toHaveBeenCalledWith(previousBlock, 50, false);
    });

    it('exits the container UPWARDS to the block before the parent when the previous block is in a different cell', () => {
      const { caret, blockManager } = createCaret();

      const cell1 = document.createElement('div');
      const cell2 = document.createElement('div');

      cell1.setAttribute('data-blok-table-cell-blocks', '');
      cell2.setAttribute('data-blok-table-cell-blocks', '');
      document.body.appendChild(cell1);
      document.body.appendChild(cell2);

      const previousBlock = createBlock({
        parentId: 'table-1',
      });

      const currentInput = createContentEditable('cell 2 text');
      const currentBlock = createBlock({
        parentId: 'table-1',
        inputs: { current: currentInput },
      });

      const blockBeforeTable = createBlock();

      cell1.appendChild(previousBlock.holder);
      cell2.appendChild(currentBlock.holder);

      blockManager.currentBlock = currentBlock;
      blockManager.previousVisibleBlock = previousBlock;

      vi.spyOn(caretUtils, 'isCaretAtFirstLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(50);

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- private method spy
      const findFirstBlockBeforeParent = vi.spyOn(caret as any, 'findFirstBlockBeforeParent')
        .mockReturnValue(blockBeforeTable);

      const result = caret.navigateVerticalPrevious();

      expect(result).toBe(true);
      expect(findFirstBlockBeforeParent).toHaveBeenCalledWith('table-1');
      expect(setToBlockAtXPosition).toHaveBeenCalledWith(blockBeforeTable, 50, false);
    });
  });

  describe('navigation across a two-level column_list > column nest exits the whole layout', () => {
    /**
     * Builds the canonical column layout in document order:
     *   column_list (cl1) > [ column c1 > paragraph l1, column c2 > paragraph r1 ]
     * optionally bracketed by root paragraphs above/below. Wires the manager
     * stub's flat `blocks` array and `getBlockById` registry so the caret module
     * can climb the parentId chain to the column_list.
     */
    const buildColumnLayout = (
      options: { above?: boolean; below?: boolean } = {}
    ): {
      l1: Block;
      r1: Block;
      above: Block | null;
      below: Block | null;
      blocks: Block[];
      getBlockById: (id: string) => Block | undefined;
    } => {
      const columnsRoot = document.createElement('div');

      columnsRoot.setAttribute('data-blok-columns', '');
      document.body.appendChild(columnsRoot);

      const c1Inner = document.createElement('div');
      const c2Inner = document.createElement('div');

      columnsRoot.appendChild(c1Inner);
      columnsRoot.appendChild(c2Inner);

      const cl1 = createBlock({ id: 'cl1', focusable: false });
      const c1 = createBlock({ id: 'c1', parentId: 'cl1', focusable: false });
      const c2 = createBlock({ id: 'c2', parentId: 'cl1', focusable: false });
      const l1 = createBlock({ id: 'l1', parentId: 'c1', inputs: { current: createContentEditable('left') } });
      const r1 = createBlock({ id: 'r1', parentId: 'c2', inputs: { current: createContentEditable('right') } });

      // Each paragraph holder lives in its own column DOM container.
      c1Inner.appendChild(l1.holder);
      c2Inner.appendChild(r1.holder);

      const above = options.above ? createBlock({ id: 'above', inputs: { current: createContentEditable('above') } }) : null;
      const below = options.below ? createBlock({ id: 'below', inputs: { current: createContentEditable('below') } }) : null;

      const ordered: Block[] = [];

      if (above) {
        ordered.push(above);
      }
      ordered.push(cl1, c1, l1, c2, r1);
      if (below) {
        ordered.push(below);
      }

      const registry = new Map(ordered.map(b => [ b.id, b ]));

      return {
        l1,
        r1,
        above,
        below,
        blocks: ordered,
        getBlockById: (id: string): Block | undefined => registry.get(id),
      };
    };

    it('ArrowDown from the last block of a column exits past the column_list, never into the sibling column', () => {
      const { caret, blockManager } = createCaret();
      const { l1, r1, below, blocks, getBlockById } = buildColumnLayout({ below: true });

      blockManager.blocks = blocks;
      blockManager.getBlockById.mockImplementation(getBlockById);
      blockManager.currentBlock = l1;
      // Flat-array next block is the sibling column c2.
      blockManager.nextVisibleBlock = getBlockById('c2') ?? null;

      vi.spyOn(caretUtils, 'isCaretAtLastLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(50);

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      const result = caret.navigateVerticalNext();

      expect(result).toBe(true);
      // Lands at the root block BELOW the whole layout — not in the right column.
      expect(setToBlockAtXPosition).toHaveBeenCalledWith(below, 50, true);
      expect(setToBlockAtXPosition).not.toHaveBeenCalledWith(r1, expect.anything(), expect.anything());
    });

    it.each([
      ['Down', 'nextVisibleBlock', 'navigateVerticalNext', 'c2', 'below'],
      ['Up', 'previousVisibleBlock', 'navigateVerticalPrevious', 'l1', 'above'],
    ] as const)('%s from a block with no text in a column exits past the column_list', (_key, neighbour, method, flatNeighbour, landing) => {
      const { caret, blockManager, blockSelection } = createCaret();
      const layout = buildColumnLayout({ above: true, below: true });
      const divider = createBlock({ id: 'd', parentId: method === 'navigateVerticalNext' ? 'c1' : 'c2', focusable: false });
      const host = method === 'navigateVerticalNext' ? layout.l1 : layout.r1;

      host.holder.parentElement?.appendChild(divider.holder);
      if (method === 'navigateVerticalPrevious') {
        host.holder.parentElement?.prepend(divider.holder);
      }
      const blocks = [ ...layout.blocks ];

      blocks.splice(blocks.indexOf(host) + (method === 'navigateVerticalNext' ? 1 : 0), 0, divider);
      blockManager.blocks = blocks;
      blockManager.getBlockById.mockImplementation((id: string) => id === 'd' ? divider : layout.getBlockById(id));
      blockManager.currentBlock = divider;
      blockManager[neighbour] = layout.getBlockById(flatNeighbour) ?? null;

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      expect(caret[method]()).toBe(true);
      expect(setToBlockAtXPosition).toHaveBeenCalledWith(layout[landing], null, method === 'navigateVerticalNext');
      expect(blockSelection.selectBlock).not.toHaveBeenCalled();
    });

    it('ArrowUp from the first block of a column exits past the column_list to the root above', () => {
      const { caret, blockManager } = createCaret();
      const { r1, above, blocks, getBlockById } = buildColumnLayout({ above: true });

      blockManager.blocks = blocks;
      blockManager.getBlockById.mockImplementation(getBlockById);
      blockManager.currentBlock = r1;
      // Flat-array previous block is the left column's paragraph l1.
      blockManager.previousVisibleBlock = getBlockById('l1') ?? null;

      vi.spyOn(caretUtils, 'isCaretAtFirstLine').mockReturnValue(true);
      vi.spyOn(caretUtils, 'getCaretXPosition').mockReturnValue(50);

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      const result = caret.navigateVerticalPrevious();

      expect(result).toBe(true);
      expect(setToBlockAtXPosition).toHaveBeenCalledWith(above, 50, false);
    });

    it('ArrowRight at end of a column block slides into the adjacent sibling column', () => {
      const { caret, blockManager } = createCaret();
      const { l1, r1, below, blocks, getBlockById } = buildColumnLayout({ below: true });

      blockManager.blocks = blocks;
      blockManager.getBlockById.mockImplementation(getBlockById);
      blockManager.currentBlock = l1;
      blockManager.nextVisibleBlock = getBlockById('c2') ?? null;

      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(true);

      const setToBlock = vi.spyOn(caret, 'setToBlock').mockImplementation(() => undefined);

      const result = caret.navigateNext();

      expect(result).toBe(true);
      // Crosses into the right column's edge block, not out to the root below.
      expect(setToBlock).toHaveBeenCalledWith(r1, caret.positions.START);
      expect(setToBlock).not.toHaveBeenCalledWith(below, expect.anything());
    });

    it('ArrowLeft at start of a column block slides into the adjacent sibling column', () => {
      const { caret, blockManager } = createCaret();
      const { l1, r1, above, blocks, getBlockById } = buildColumnLayout({ above: true });

      blockManager.blocks = blocks;
      blockManager.getBlockById.mockImplementation(getBlockById);
      blockManager.currentBlock = r1;
      blockManager.previousVisibleBlock = getBlockById('l1') ?? null;

      vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);

      const setToBlock = vi.spyOn(caret, 'setToBlock').mockImplementation(() => undefined);

      const result = caret.navigatePrevious();

      expect(result).toBe(true);
      // Crosses into the left column's edge block, not out to the root above.
      expect(setToBlock).toHaveBeenCalledWith(l1, caret.positions.END);
      expect(setToBlock).not.toHaveBeenCalledWith(above, expect.anything());
    });
  });

  describe('sticky goal column (vertical navigation)', () => {
    it('reuses the goal column captured on the first vertical move when passing through shorter lines', () => {
      const { caret, blockManager } = createCaret();
      const blockA = createBlock({ inputs: { current: createContentEditable('a long first line of text') } });
      const shortBlock = createBlock({ inputs: { current: createContentEditable('hi') } });
      const thirdBlock = createBlock({ inputs: { current: createContentEditable('another line of text') } });

      blockManager.currentBlock = blockA;
      blockManager.nextVisibleBlock = shortBlock;

      vi.spyOn(caretUtils, 'isCaretAtLastLine').mockReturnValue(true);

      /**
       * Simulate horizontal drift: the first read is far to the right (200), but
       * after landing on the short line the live caret X collapses to the line end (30).
       */
      const getX = vi.spyOn(caretUtils, 'getCaretXPosition');

      getX.mockReturnValueOnce(200).mockReturnValue(30);

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      // First vertical move captures the goal column (200)
      caret.navigateVerticalNext();
      expect(setToBlockAtXPosition).toHaveBeenLastCalledWith(shortBlock, 200, true);

      // Now the caret sits on the short line; a fresh read would drift to 30
      blockManager.currentBlock = shortBlock;
      blockManager.nextVisibleBlock = thirdBlock;

      // Second consecutive vertical move must STILL use the sticky goal (200), not 30
      caret.navigateVerticalNext();
      expect(setToBlockAtXPosition).toHaveBeenLastCalledWith(thirdBlock, 200, true);
    });

    it('reuses the goal column across consecutive ArrowUp moves through shorter lines', () => {
      const { caret, blockManager } = createCaret();
      const blockA = createBlock({ inputs: { current: createContentEditable('a long bottom line of text') } });
      const shortBlock = createBlock({ inputs: { current: createContentEditable('hi') } });
      const topBlock = createBlock({ inputs: { current: createContentEditable('top line of text') } });

      blockManager.currentBlock = blockA;
      blockManager.previousVisibleBlock = shortBlock;

      vi.spyOn(caretUtils, 'isCaretAtFirstLine').mockReturnValue(true);

      const getX = vi.spyOn(caretUtils, 'getCaretXPosition');

      getX.mockReturnValueOnce(200).mockReturnValue(30);

      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      caret.navigateVerticalPrevious();
      expect(setToBlockAtXPosition).toHaveBeenLastCalledWith(shortBlock, 200, false);

      blockManager.currentBlock = shortBlock;
      blockManager.previousVisibleBlock = topBlock;

      caret.navigateVerticalPrevious();
      expect(setToBlockAtXPosition).toHaveBeenLastCalledWith(topBlock, 200, false);
    });

    it('recomputes the goal column after a horizontal navigation resets it', () => {
      const { caret, blockManager } = createCaret();
      const blockA = createBlock({ inputs: { current: createContentEditable('first long line') } });
      const blockB = createBlock({ inputs: { current: createContentEditable('second') } });
      const blockC = createBlock({ inputs: { current: createContentEditable('third') } });

      vi.spyOn(caretUtils, 'isCaretAtLastLine').mockReturnValue(true);

      const getX = vi.spyOn(caretUtils, 'getCaretXPosition');
      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      // First vertical move captures 200
      getX.mockReturnValue(200);
      blockManager.currentBlock = blockA;
      blockManager.nextVisibleBlock = blockB;
      caret.navigateVerticalNext();
      expect(setToBlockAtXPosition).toHaveBeenLastCalledWith(blockB, 200, true);

      // A horizontal navigation (ArrowLeft/Right) must reset the sticky goal
      blockManager.currentBlock = blockB;
      vi.spyOn(caretUtils, 'isCaretAtEndOfInput').mockReturnValue(false);
      caret.navigateNext();

      // Next vertical move recomputes from the fresh (drifted) X
      getX.mockReturnValue(75);
      blockManager.nextVisibleBlock = blockC;
      caret.navigateVerticalNext();
      expect(setToBlockAtXPosition).toHaveBeenLastCalledWith(blockC, 75, true);
    });

    it('resetGoalColumn() forces the next vertical move to recompute the column', () => {
      const { caret, blockManager } = createCaret();
      const blockA = createBlock({ inputs: { current: createContentEditable('first long line') } });
      const blockB = createBlock({ inputs: { current: createContentEditable('second') } });
      const blockC = createBlock({ inputs: { current: createContentEditable('third') } });

      vi.spyOn(caretUtils, 'isCaretAtLastLine').mockReturnValue(true);

      const getX = vi.spyOn(caretUtils, 'getCaretXPosition');
      const setToBlockAtXPosition = vi.spyOn(caret, 'setToBlockAtXPosition').mockImplementation(() => undefined);

      getX.mockReturnValue(200);
      blockManager.currentBlock = blockA;
      blockManager.nextVisibleBlock = blockB;
      caret.navigateVerticalNext();
      expect(setToBlockAtXPosition).toHaveBeenLastCalledWith(blockB, 200, true);

      // An external edit/click hook resets the sticky goal
      caret.resetGoalColumn();

      getX.mockReturnValue(75);
      blockManager.currentBlock = blockB;
      blockManager.nextVisibleBlock = blockC;
      caret.navigateVerticalNext();
      expect(setToBlockAtXPosition).toHaveBeenLastCalledWith(blockC, 75, true);
    });
  });

  describe('setToTheLastBlock', () => {
    it('moves caret to the last default empty block', () => {
      const { caret, blockManager } = createCaret();
      const lastBlock = createBlock({
        tool: { isDefault: true },
        isEmpty: true,
      });
      const setToBlock = vi.spyOn(caret, 'setToBlock').mockImplementation(() => undefined);

      blockManager.lastBlock = lastBlock;

      caret.setToTheLastBlock();

      expect(setToBlock).toHaveBeenCalledWith(lastBlock);
    });

    it('appends new block when the last one is filled or custom', () => {
      const { caret, blockManager } = createCaret();
      const lastBlock = createBlock({
        tool: { isDefault: false },
        isEmpty: false,
      });
      const newBlock = createBlock();
      const setToBlock = vi.spyOn(caret, 'setToBlock').mockImplementation(() => undefined);

      blockManager.lastBlock = lastBlock;
      blockManager.insertAtEnd.mockReturnValue(newBlock);

      caret.setToTheLastBlock();

      expect(blockManager.insertAtEnd).toHaveBeenCalledTimes(1);
      expect(setToBlock).toHaveBeenCalledWith(newBlock);
    });
  });

  describe('extractFragmentFromCaretPosition', () => {
    it('returns fragment from native inputs and updates value', () => {
      const { caret, blockManager } = createCaret();
      const input = document.createElement('input');

      input.value = 'HelloWorld';
      input.selectionStart = 5;
      input.selectionEnd = 5;

      const block = createBlock();

      block.currentInput = input;
      blockManager.currentBlock = block;

      const selection = {
        rangeCount: 1,
        getRangeAt: vi.fn(() => ({
          deleteContents: vi.fn(),
        })),
      } as unknown as globalThis.Selection;

      vi.spyOn(Selection, 'get').mockReturnValue(selection);

      const fragment = caret.extractFragmentFromCaretPosition();

      expect(fragment?.textContent).toBe('World');
      expect(input.value).toBe('Hello');
    });

    it('extracts contenteditable fragment starting from caret', () => {
      const { caret, blockManager } = createCaret();
      const input = createContentEditable('abcdef');
      const textNode = input.firstChild as Text;
      const block = createBlock({
        inputs: { current: input },
      });

      document.body.appendChild(input);
      setCollapsedSelection(textNode, 2);

      blockManager.currentBlock = block;

      const fragment = caret.extractFragmentFromCaretPosition();

      expect(fragment).toBeInstanceOf(DocumentFragment);
      expect(fragment?.textContent).toBe('cdef');
      expect(input).toHaveTextContent('ab');
    });
  });

  describe('insertContentAtCaretPosition', () => {
    it('inserts provided html fragment and updates selection', () => {
      const { caret } = createCaret();
      const container = createContentEditable('Hello');
      const textNode = container.firstChild as Text;

      document.body.appendChild(container);
      setCollapsedSelection(textNode, textNode.length);

      caret.insertContentAtCaretPosition('<span>!</span>');

      expect(container.innerHTML).toBe('Hello<span>!</span>');

      const selection = window.getSelection();

      expect(selection?.focusNode?.textContent).toBe('!');
      expect(selection?.focusOffset).toBe(1);
    });

    it('puts the caret at the end of the text inside nested inline marks', () => {
      const { caret } = createCaret();
      const container = createContentEditable('H');
      const textNode = container.firstChild as Text;

      document.body.appendChild(container);
      setCollapsedSelection(textNode, textNode.length);

      caret.insertContentAtCaretPosition('<sub>2</sub>O <s><u>both</u></s>');

      const inner = container.querySelector('u')?.firstChild;
      const selection = window.getSelection();

      expect(inner).toBeInstanceOf(Text);
      expect(selection?.focusNode).toBe(inner);
      expect(selection?.focusOffset).toBe(4);
    });

    it('replaces the placeholder <br> of an emptied editable, like native typing', () => {
      const { caret } = createCaret();
      const container = createContentEditable('<br>');

      document.body.appendChild(container);
      setCollapsedSelection(container, 0);

      caret.insertContentAtCaretPosition('/');

      expect(container.querySelector('br')).toBeNull();
      expect(container.innerHTML).toBe('/');
      expect(window.getSelection()?.focusOffset).toBe(1);
    });

    it('replaces the placeholder <br> that follows a blank line but keeps the line break', () => {
      const { caret } = createCaret();
      const container = createContentEditable('a<br><br>');

      document.body.appendChild(container);
      setCollapsedSelection(container, 2);

      caret.insertContentAtCaretPosition('/');

      expect(container.innerHTML).toBe('a<br>/');
    });

    it('keeps a <br> that has content after it', () => {
      const { caret } = createCaret();
      const container = createContentEditable('a<br>b');
      const lastText = container.lastChild as Text;

      document.body.appendChild(container);
      setCollapsedSelection(lastText, 0);

      caret.insertContentAtCaretPosition('/');

      expect(container.innerHTML).toBe('a<br>/b');
    });

    it('keeps the placeholder <br> when nothing is inserted', () => {
      const { caret } = createCaret();
      const container = createContentEditable('<br>');

      document.body.appendChild(container);
      setCollapsedSelection(container, 0);

      caret.insertContentAtCaretPosition('');

      expect(container.querySelector('br')).not.toBeNull();
    });

    it('appends empty text node when fragment has no nodes', () => {
      const { caret } = createCaret();
      const container = createContentEditable('Hello');
      const textNode = container.firstChild as Text;

      document.body.appendChild(container);
      setCollapsedSelection(textNode, textNode.length);

      caret.insertContentAtCaretPosition('');

      const lastChild = container.lastChild as Text;

      expect(lastChild).toBeInstanceOf(Text);
      expect(lastChild).toHaveTextContent('');
    });
  });

  describe('shadow-sm caret helpers', () => {
    it('creates and removes shadow-sm caret element', () => {
      const { caret } = createCaret();
      const container = createContentEditable('text');

      document.body.appendChild(container);

      caret.createShadow(container);

      const shadow = container.querySelector('[data-blok-testid="shadow-caret"]');

      expect(shadow).not.toBeNull();

      caret.restoreCaret(container);

      expect(container.querySelector('[data-blok-testid="shadow-caret"]')).toBeNull();
    });
  });

  describe('resolveEndPositionNode', () => {
    it('returns native input node with its content length', () => {
      const { caret } = createCaret();
      const input = document.createElement('textarea');

      input.value = 'text';

      const resolver = (caret as unknown as {
        resolveEndPositionNode: (el: HTMLElement) => { node: Node | null; offset: number };
      }).resolveEndPositionNode;

      const { node, offset } = resolver(input);

      expect(node).toBe(input);
      expect(offset).toBe(4);
    });

    it('returns last text node when punctuation is at the root level', () => {
      const { caret } = createCaret();
      const element = createContentEditable('');
      const firstText = document.createTextNode('Hello');
      const punctuation = document.createTextNode('!!!');

      element.append(firstText, punctuation);

      const resolver = (caret as unknown as {
        resolveEndPositionNode: (el: HTMLElement) => { node: Node | null; offset: number };
      }).resolveEndPositionNode;

      const { node, offset } = resolver(element);

      expect(node).toBe(punctuation);
      expect(offset).toBe(3);
    });

    it('treats unicode punctuation as meaningful text', () => {
      const { caret } = createCaret();
      const element = createContentEditable('');
      const first = document.createTextNode('Hi');
      const unicodePunctuation = document.createTextNode('—');

      element.append(first, unicodePunctuation);

      const resolver = (caret as unknown as {
        resolveEndPositionNode: (el: HTMLElement) => { node: Node | null; offset: number };
      }).resolveEndPositionNode;

      const { node, offset } = resolver(element);

      expect(node).toBe(unicodePunctuation);
      expect(offset).toBe(1);
    });
  });
});
