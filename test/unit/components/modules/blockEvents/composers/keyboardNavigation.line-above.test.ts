import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeyboardNavigation } from '../../../../../../src/components/modules/blockEvents/composers/keyboardNavigation';
import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';
import type { Block } from '../../../../../../src/components/block';
import * as caretUtils from '../../../../../../src/components/utils/caret/index';
import { SelectionUtils } from '../../../../../../src/components/selection';

/**
 * Backspace picks "the line above" from the tree. Blocks the user cannot see
 * (a comment thread, a database's rows and layout) are never that line.
 */

interface Spec {
  id: string;
  name?: string;
  parentId?: string | null;
  contentIds?: string[];
  text?: string;
  /** Holder has the `hidden` class, like a collapsed child or an inactive tab. */
  hiddenClass?: boolean;
  /** A comment thread: hidden by core, no inputs. */
  annotation?: boolean;
}

const makeBlock = (spec: Spec): Block => {
  const holder = document.createElement('div');
  const inputs: HTMLElement[] = [];

  holder.setAttribute('data-blok-id', spec.id);
  // A real row, toggle or tab draws a child slot; a plain parent draws none.
  if ((spec.contentIds ?? []).length > 0) {
    const slot = document.createElement('div');

    slot.setAttribute('data-blok-nested-blocks', '');
    holder.appendChild(slot);
  }
  if (spec.hiddenClass === true) {
    holder.classList.add('hidden');
  }
  if (spec.annotation === true) {
    holder.hidden = true;
  } else {
    const input = document.createElement('div');

    input.contentEditable = 'true';
    input.textContent = spec.text ?? '';
    holder.appendChild(input);
    inputs.push(input);
  }

  return {
    id: spec.id,
    name: spec.name ?? 'paragraph',
    holder,
    inputs,
    currentInput: inputs[0],
    firstInput: inputs[0],
    lastInput: inputs[0],
    tool: { isDefault: (spec.name ?? 'paragraph') === 'paragraph', isLineBreaksEnabled: false, name: spec.name ?? 'paragraph' },
    isEmpty: (spec.text ?? '') === '' && (spec.contentIds ?? []).length === 0,
    isAnnotation: spec.annotation === true,
    mergeable: spec.annotation !== true,
    parentId: spec.parentId ?? null,
    contentIds: spec.contentIds ?? [],
  } as unknown as Block;
};

interface Harness {
  blok: BlokModules;
  removeBlock: ReturnType<typeof vi.fn>;
  mergeBlocks: ReturnType<typeof vi.fn>;
  selectBlock: ReturnType<typeof vi.fn>;
  setToBlock: ReturnType<typeof vi.fn>;
}

const harness = (blocks: Block[], current: string): Harness => {
  const byId = (id: string): Block | undefined => blocks.find(block => block.id === id);
  const currentBlock = byId(current);
  const index = blocks.findIndex(block => block.id === current);
  const removeBlock = vi.fn();
  const mergeBlocks = vi.fn(() => Promise.resolve());
  const selectBlock = vi.fn();
  const setToBlock = vi.fn();

  const blok = {
    BlockManager: {
      currentBlock,
      previousBlock: index > 0 ? blocks[index - 1] : null,
      nextBlock: blocks[index + 1] ?? null,
      blocks,
      currentBlockIndex: index,
      getBlockById: vi.fn(byId),
      getBlockIndex: (block: Block): number => blocks.indexOf(block),
      getBlockByIndex: (i: number): Block | undefined => blocks[i],
      removeBlock,
      mergeBlocks,
      setBlockParent: vi.fn(),
      move: vi.fn(),
    },
    Caret: {
      positions: { START: 'start', END: 'end', DEFAULT: 'default' },
      setToBlock,
      navigatePrevious: vi.fn(),
    },
    Toolbar: { close: vi.fn() },
    BlockSelection: { selectBlock, clearSelection: vi.fn(), anyBlockSelected: false },
    Tools: { defaultTool: { name: 'paragraph' } },
    YjsManager: { stopCapturing: vi.fn(), transact: (fn: () => void): void => fn() },
  } as unknown as BlokModules;

  return { blok, removeBlock, mergeBlocks, selectBlock, setToBlock };
};

const backspace = (h: Harness): void => {
  new KeyboardNavigation(h.blok).handleBackspace({
    key: 'Backspace',
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as KeyboardEvent);
};

const idsOf = (mock: ReturnType<typeof vi.fn>): string[] =>
  mock.mock.calls.map(call => (call[0] as Block | undefined)?.id ?? '');

describe('Backspace never treats a block the user cannot see as the line above', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(caretUtils, 'isCaretAtStartOfInput').mockReturnValue(true);
    vi.spyOn(SelectionUtils, 'isCollapsed', 'get').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a comment thread before a row body line is never deleted', () => {
    const h = harness([
      makeBlock({ id: 'r1', name: 'database-row', contentIds: ['c1', 'b1'] }),
      makeBlock({ id: 'c1', name: 'database-comment', parentId: 'r1', annotation: true }),
      makeBlock({ id: 'b1', parentId: 'r1', text: 'body' }),
    ], 'b1');

    backspace(h);

    expect(idsOf(h.removeBlock)).not.toContain('c1');
    expect(idsOf(h.selectBlock)).not.toContain('c1');
  });

  it('a comment thread with a reply before a row body line is never selected', () => {
    const h = harness([
      makeBlock({ id: 'r1', name: 'database-row', contentIds: ['c1', 'b1'] }),
      makeBlock({ id: 'c1', name: 'database-comment', parentId: 'r1', contentIds: ['c2'], annotation: true }),
      makeBlock({ id: 'c2', name: 'database-comment', parentId: 'c1', annotation: true }),
      makeBlock({ id: 'b1', parentId: 'r1', text: 'body' }),
    ], 'b1');

    backspace(h);

    expect(idsOf(h.selectBlock)).not.toContain('c1');
    expect(idsOf(h.removeBlock)).not.toContain('c1');
    expect(idsOf(h.mergeBlocks)).not.toContain('c1');
  });

  it('an empty line after a database whose row page is open selects the database', () => {
    const h = harness([
      makeBlock({ id: 'db', name: 'database', contentIds: ['r1', 'r2'] }),
      makeBlock({ id: 'r1', name: 'database-row', parentId: 'db', hiddenClass: true }),
      makeBlock({ id: 'r2', name: 'database-row', parentId: 'db', contentIds: ['b2'] }),
      makeBlock({ id: 'b2', parentId: 'r2', text: 'x' }),
      makeBlock({ id: 'P', text: '' }),
    ], 'P');

    backspace(h);

    expect(idsOf(h.selectBlock)).toEqual(['db']);
    expect(idsOf(h.setToBlock)).not.toContain('b2');
    expect(idsOf(h.removeBlock)).toEqual(['P']);
  });

  it('an empty line after a database with a page layout selects the database, not a layout tab', () => {
    const h = harness([
      makeBlock({ id: 'db', name: 'database', contentIds: ['r1', 'lt'] }),
      makeBlock({ id: 'r1', name: 'database-row', parentId: 'db', hiddenClass: true }),
      makeBlock({ id: 'lt', name: 'tabs', parentId: 'db', contentIds: ['tc', 'tv'] }),
      makeBlock({ id: 'tc', name: 'tab', parentId: 'lt' }),
      makeBlock({ id: 'tv', name: 'tab', parentId: 'lt', contentIds: ['lv'], hiddenClass: true }),
      makeBlock({ id: 'lv', name: 'database', parentId: 'tv' }),
      makeBlock({ id: 'P', text: '' }),
    ], 'P');

    backspace(h);

    expect(idsOf(h.selectBlock)).toEqual(['db']);
    expect(h.setToBlock).not.toHaveBeenCalled();
    expect(idsOf(h.removeBlock)).toEqual(['P']);
  });
});
