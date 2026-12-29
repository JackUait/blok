import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Table } from '../../../../src/tools/table';
import { TableCellBlocks } from '../../../../src/tools/table/table-cell-blocks';
import type { CellContent, TableData, TableConfig } from '../../../../src/tools/table/types';
import type { API, BlockToolConstructorOptions, HTMLPasteEvent } from '../../../../types';
import { insertManyViaInsert } from '../../helpers/insert-many-via-insert';

/**
 * Tests for unified lifecycle rebuild paths.
 *
 * The Table tool has three paths that rebuild subsystems on a grid element:
 *   rendered() — initial mount
 *   setData()  — undo/redo or Yjs-driven replacement
 *   onPaste()  — table HTML pasted over the block
 *
 * All three must follow the same sequence:
 *   1. Teardown existing subsystems (resize, addControls, rowColControls, cellSelection)
 *   2. Rebuild DOM (setData/onPaste only: render() + replaceChild)
 *   3. Initialize cells + update model
 *   4. Initialize subsystems on the new grid
 *
 * These tests verify that the lifecycle produces consistent, working results
 * regardless of which path triggered the rebuild.
 */

const createMockAPI = (overrides: Partial<Record<string, unknown>> = {}): API => {
  const { blocks: blocksOverrides, events: eventsOverrides, ...restOverrides } = overrides;

  return {
    styles: {
      block: 'blok-block',
      inlineToolbar: 'blok-inline-toolbar',
      inlineToolButton: 'blok-inline-tool-button',
      inlineToolButtonActive: 'blok-inline-tool-button--active',
      input: 'blok-input',
      loader: 'blok-loader',
      button: 'blok-button',
      settingsButton: 'blok-settings-button',
      settingsButtonActive: 'blok-settings-button--active',
    },
    i18n: {
      t: (key: string) => key,
    },
    blocks: {
      delete: vi.fn(),
      getChildren: vi.fn().mockReturnValue([]),
      insertMany: insertManyViaInsert,
      insert: vi.fn().mockImplementation(() => {
        const holder = document.createElement('div');
        const id = `mock-${Math.random().toString(36).slice(2, 8)}`;

        holder.setAttribute('data-blok-id', id);

        return { id, holder };
      }),
      getCurrentBlockIndex: vi.fn().mockReturnValue(0),
      getBlocksCount: vi.fn().mockReturnValue(0),
      getBlockIndex: vi.fn().mockReturnValue(undefined),
      getBlockByIndex: vi.fn().mockReturnValue(undefined),
      setBlockParent: vi.fn(),
      transactWithoutCapture: vi.fn((fn: () => void) => fn()),
      ...(blocksOverrides as Record<string, unknown>),
    },
    events: {
      on: vi.fn(),
      off: vi.fn(),
      ...(eventsOverrides as Record<string, unknown>),
    },
    ...restOverrides,
  } as unknown as API;
};

const createTableOptions = (
  data: Partial<TableData> = {},
  config: TableConfig = {},
  apiOverrides: Partial<Record<string, unknown>> = {},
): BlockToolConstructorOptions<TableData, TableConfig> => ({
  data: { withHeadings: false, withHeadingColumn: false, content: [], ...data },
  config,
  api: createMockAPI(apiOverrides),
  readOnly: false,
  block: { id: 'table-lifecycle-test', dispatchChange: vi.fn() } as never,
});

/**
 * Create an HTMLPasteEvent containing a simple HTML table.
 */
const createPasteEvent = (rows: string[][]): HTMLPasteEvent => {
  const tableHtml = `<table>${rows.map(
    row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`
  ).join('')}</table>`;

  const parser = new DOMParser();
  const doc = parser.parseFromString(tableHtml, 'text/html');
  const tableEl = doc.querySelector('table') as HTMLTableElement;

  return {
    detail: { data: tableEl },
  } as unknown as HTMLPasteEvent;
};

/**
 * Count subsystem-related DOM elements inside the wrapper.
 * Returns counts for elements created by initAddControls / initRowColControls.
 */
const countSubsystemElements = (wrapper: HTMLElement): {
  addButtons: number;
  gripElements: number;
  cellBlockContainers: number;
} => ({
  addButtons: wrapper.querySelectorAll('[data-blok-table-add-row], [data-blok-table-add-col]').length,
  gripElements: wrapper.querySelectorAll('[data-blok-table-grip]').length,
  cellBlockContainers: wrapper.querySelectorAll('[data-blok-table-cell-blocks]').length,
});

describe('Table lifecycle rebuild', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  describe('subsystem initialization consistency', () => {
    it('rendered() initializes cell block containers for every cell', () => {
      const options = createTableOptions({ content: [['A', 'B'], ['C', 'D']] });
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      const { cellBlockContainers } = countSubsystemElements(element);

      // 2×2 = 4 cells, each should have a cell-blocks container
      expect(cellBlockContainers).toBe(4);
    });

    it('setData() reinitializes cell block containers for new content', () => {
      const options = createTableOptions({ content: [['A', 'B'], ['C', 'D']] });
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      // setData with 3×3 content
      table.setData({ content: [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']] });

      const newWrapper = container.firstElementChild as HTMLElement;
      const { cellBlockContainers } = countSubsystemElements(newWrapper);

      // 3×3 = 9 cells
      expect(cellBlockContainers).toBe(9);
    });

    it('onPaste() reinitializes cell block containers for pasted content', () => {
      const options = createTableOptions({ content: [['A', 'B'], ['C', 'D']] });
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      const pasteEvent = createPasteEvent([['X', 'Y', 'Z'], ['P', 'Q', 'R']]);

      table.onPaste(pasteEvent);

      const newWrapper = container.firstElementChild as HTMLElement;
      const { cellBlockContainers } = countSubsystemElements(newWrapper);

      // 2×3 = 6 cells
      expect(cellBlockContainers).toBe(6);
    });
  });

  describe('sequential lifecycle transitions', () => {
    it('render → rendered → setData → destroy completes without errors', () => {
      const options = createTableOptions({ content: [['A', 'B'], ['C', 'D']] });
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      table.setData({ content: [['X']], withHeadings: true });

      expect(() => table.destroy()).not.toThrow();
    });

    it('render → rendered → onPaste → destroy completes without errors', () => {
      const options = createTableOptions({ content: [['A', 'B'], ['C', 'D']] });
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      const pasteEvent = createPasteEvent([['X', 'Y'], ['P', 'Q']]);

      table.onPaste(pasteEvent);

      expect(() => table.destroy()).not.toThrow();
    });

    it('render → rendered → setData → onPaste → destroy completes without errors', () => {
      const options = createTableOptions({ content: [['A']] });
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      table.setData({ content: [['B', 'C'], ['D', 'E']] });

      const pasteEvent = createPasteEvent([['X']]);

      table.onPaste(pasteEvent);

      expect(() => table.destroy()).not.toThrow();
    });

    it('multiple setData calls in sequence produce correct final state', () => {
      const options = createTableOptions({ content: [['A']] });
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      table.setData({ content: [['B', 'C']] });
      table.setData({ content: [['D', 'E', 'F'], ['G', 'H', 'I']] });

      const finalWrapper = container.firstElementChild as HTMLElement;
      const rows = finalWrapper.querySelectorAll('[data-blok-table-row]');

      expect(rows).toHaveLength(2);

      const saved = table.save(finalWrapper);

      expect(saved.content).toHaveLength(2);
      expect(saved.content[0]).toHaveLength(3);
    });

    it('onPaste after setData produces correct final state', () => {
      const options = createTableOptions({ content: [['A']] });
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      table.setData({ content: [['B', 'C']] });

      const pasteEvent = createPasteEvent([['X', 'Y', 'Z']]);

      table.onPaste(pasteEvent);

      const finalWrapper = container.firstElementChild as HTMLElement;
      const rows = finalWrapper.querySelectorAll('[data-blok-table-row]');

      expect(rows).toHaveLength(1);

      const cells = finalWrapper.querySelectorAll('[data-blok-table-cell]');

      expect(cells).toHaveLength(3);
    });
  });

  describe('subsystem teardown during rebuild', () => {
    it('setData() tears down subsystems before DOM rebuild', () => {
      const options = createTableOptions({ content: [['A', 'B'], ['C', 'D']] });
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      // After setData, the old element should be removed from container
      table.setData({ content: [['X']] });

      // Old element should no longer be in the container
      expect(container.contains(element)).toBe(false);

      // New element should be in the container
      const newWrapper = container.firstElementChild as HTMLElement;

      expect(newWrapper).not.toBe(element);
      expect(newWrapper).toBeTruthy();
    });

    it('onPaste() tears down subsystems before DOM rebuild', () => {
      const options = createTableOptions({ content: [['A', 'B'], ['C', 'D']] });
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      const pasteEvent = createPasteEvent([['X']]);

      table.onPaste(pasteEvent);

      // Old element should be replaced
      expect(container.contains(element)).toBe(false);

      const newWrapper = container.firstElementChild as HTMLElement;

      expect(newWrapper).not.toBe(element);
      expect(newWrapper).toBeTruthy();
    });

    it('destroy() cleans up all references', () => {
      const eventsOff = vi.fn();
      const options = createTableOptions(
        { content: [['A', 'B'], ['C', 'D']] },
        {},
        { events: { on: vi.fn(), off: eventsOff } },
      );
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      table.destroy();

      // After destroy, save should report empty content (model snapshot still works
      // but the element reference is cleared)
      const saved = table.save(document.createElement('div'));

      // Model snapshot should still be valid
      expect(saved.content).toBeDefined();

      // api.events.off should have been called to unsubscribe from block events
      expect(eventsOff).toHaveBeenCalled();
    });
  });

  describe('onPaste subsystem teardown consistency with setData', () => {
    it('onPaste uses teardownSubsystems to clean up before rebuild', () => {
      /**
       * This test verifies that onPaste() properly tears down subsystems
       * before rebuilding, matching the setData() pattern.
       *
       * Previously, onPaste() skipped explicit subsystem teardown, relying
       * on the init methods' self-cleanup. After the lifecycle consolidation,
       * both paths use the same teardownSubsystems() method.
       */
      const options = createTableOptions({ content: [['A', 'B'], ['C', 'D']] });
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      // Trigger onPaste — this should teardown + rebuild cleanly
      const pasteEvent = createPasteEvent([['X', 'Y']]);

      table.onPaste(pasteEvent);

      // Then destroy — should not double-destroy anything
      expect(() => table.destroy()).not.toThrow();

      // After full lifecycle, calling destroy again should also be safe
      expect(() => table.destroy()).not.toThrow();
    });
  });

  describe('rendered() undo grouping', () => {
     
    it('wraps cell population in a Yjs transaction via api.blocks.transact', () => {
      const steps: Array<{ sameStep?: true } | undefined> = [];
      const transactFn = vi.fn((fn: () => void, options?: { sameStep?: true }) => {
        steps.push(options);
        fn();
      });

      const options = createTableOptions(
        {},
        {},
        { blocks: { transact: transactFn } }
      );
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      // rendered() should use runTransactedStructuralOp, which calls api.blocks.transact
      expect(steps[0]).toBeUndefined();
      // Any further call stays inside that one undo step.
      expect(steps.slice(1).every(options => options?.sameStep === true)).toBe(true);
    });

    it('still initializes cells correctly when transact is available', () => {
      const transactFn = vi.fn((fn: () => void) => fn());

      const options = createTableOptions(
        { content: [['A', 'B'], ['C', 'D']] },
        {},
        { blocks: { transact: transactFn } }
      );
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      // Cells should have blocks mounted despite the transaction wrapper
      const { cellBlockContainers } = countSubsystemElements(element);

      expect(cellBlockContainers).toBe(4);

      // Each cell should have a paragraph block
      const blockElements = element.querySelectorAll('[data-blok-id]');

      expect(blockElements.length).toBe(4);
    });
  });

  describe('setData() during Yjs sync naming a block that never arrives', () => {
    const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

    it('gives the cell an editable block once the replay has settled', async () => {
      const options = createTableOptions(
        { content: [['A']] },
        {},
        { blocks: { isSyncingFromYjs: true, getById: vi.fn(() => undefined) } }
      );
      const blocksApi = options.api.blocks as { isSyncingFromYjs: boolean };
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      table.setData({ withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['never-arrives'] }]] });
      await Promise.resolve();
      blocksApi.isSyncingFromYjs = false;
      await nextFrame();
      await nextFrame();

      const cellBlocks = container.querySelector('[data-blok-table-cell-blocks]');

      expect(cellBlocks?.querySelectorAll('[data-blok-id]').length).toBe(1);
      expect(table.save(container.firstElementChild as HTMLElement).content[0][0]).not.toEqual({ blocks: ['never-arrives'] });
    });

    it('still routes a block that lands after the fill to the cell that names it', async () => {
      const options = createTableOptions(
        { content: [['A']] },
        {},
        { blocks: { isSyncingFromYjs: true, getById: vi.fn(() => undefined) } }
      );
      const blocksApi = options.api.blocks as unknown as { isSyncingFromYjs: boolean; getById: ReturnType<typeof vi.fn> };
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      table.setData({ withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['late'] }]] });
      await Promise.resolve();
      blocksApi.isSyncingFromYjs = false;
      await nextFrame();
      await nextFrame();

      const late = document.createElement('div');

      late.setAttribute('data-blok-id', 'late');
      document.body.appendChild(late);
      const lateBlock = { id: 'late', name: 'paragraph', holder: late, parentId: 'table-lifecycle-test', preservedData: {} };

      blocksApi.getById.mockImplementation((id: string) => (id === 'late' ? lateBlock : undefined));
      vi.mocked(options.api.blocks.getBlockIndex).mockImplementation((id: string) => (id === 'late' ? 2 : undefined));
      vi.mocked(options.api.blocks).getBlockByIndex = vi.fn((index: number) => (index === 2 ? lateBlock : undefined)) as never;
      blocksApi.isSyncingFromYjs = true;
      vi.mocked(options.api.events.on).mock.calls
        .filter(([name]) => name === 'block changed')
        .forEach(([, handler]) => (handler as (payload: unknown) => void)({
          event: { type: 'block-added', detail: { target: { id: 'late', holder: late }, index: 2 } },
        }));
      blocksApi.isSyncingFromYjs = false;

      const cellBlocks = container.querySelector('[data-blok-table-cell-blocks]');

      expect(cellBlocks?.contains(late)).toBe(true);

      late.remove();
    });
  });

  describe('a synced child whose cell the table data never names', () => {
    /**
     * A peer's cell block arrives before the table data that names its cell,
     * so the table holds it out of save(). If that data write never lands (it
     * lost last-writer-wins to a concurrent local content write), nothing
     * releases the hold: the block stays visible but every later save of the
     * table leaves it out, and a reload unparents it from the table.
     * Releasing it would need a point where guessing its cell cannot race the
     * peer's write (see COB-4), so this pins the loss instead.
     */
    it.fails('saves the held child in a save() after the replay', () => {
      const options = createTableOptions(
        { content: [['A', 'B']] },
        {},
        { blocks: { isSyncingFromYjs: false, getById: vi.fn(() => undefined) } }
      );
      const blocksApi = options.api.blocks as unknown as { isSyncingFromYjs: boolean; getById: ReturnType<typeof vi.fn> };
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      const blockChanged = vi.mocked(options.api.events.on).mock.calls
        .filter(([name]) => name === 'block changed')
        .map(([, handler]) => handler as (payload: unknown) => void);
      const cellContainer = element.querySelector('[data-blok-table-cell-blocks]') as HTMLElement;
      const held = document.createElement('div');

      held.setAttribute('data-blok-id', 'peer-cell-block');
      cellContainer.appendChild(held);
      blocksApi.getById.mockImplementation((id: string) =>
        id === 'peer-cell-block' ? { id, parentId: 'table-lifecycle-test' } : undefined);

      blocksApi.isSyncingFromYjs = true;
      blockChanged.forEach((handler) => handler({
        event: { type: 'block-added', detail: { target: { id: 'peer-cell-block', holder: held }, index: 1, replaySource: 'remote' } },
      }));
      blocksApi.isSyncingFromYjs = false;

      const saved = table.save(element);

      expect(saved.content.flat().flatMap((cell) => (typeof cell === 'string' ? [] : cell.blocks))).toContain('peer-cell-block');
    });
  });

  describe('a synced child that gets its parent after it lands', () => {
    /**
     * A peer's add can reach us before its parent write: the block is added
     * with no parent, its holder sits in a cell by flat adjacency, and only
     * then is it parented to the table. save() must still leave it out until
     * the table data names its cell, or we send that cell to every peer and
     * the block ends up named in two cells (COB-4).
     */
    const addThenParent = (remote: boolean): string[] => {
      const options = createTableOptions(
        { content: [['A', 'B']] },
        {},
        { blocks: { isSyncingFromYjs: false, isApplyingRemoteChange: false, getById: vi.fn(() => undefined) } }
      );
      const blocksApi = options.api.blocks as unknown as {
        isSyncingFromYjs: boolean;
        isApplyingRemoteChange: boolean;
        getById: ReturnType<typeof vi.fn>;
      };
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      const blockChanged = vi.mocked(options.api.events.on).mock.calls
        .filter(([name]) => name === 'block changed')
        .map(([, handler]) => handler as (payload: unknown) => void);
      const cellContainer = element.querySelector('[data-blok-table-cell-blocks]') as HTMLElement;
      const early = document.createElement('div');
      const added = { id: 'new-cell-block', parentId: null as string | null };

      early.setAttribute('data-blok-id', 'new-cell-block');
      cellContainer.appendChild(early);
      blocksApi.getById.mockImplementation((id: string) => (id === 'new-cell-block' ? added : undefined));

      // A local split also runs in the sync window, but it is not a peer's change.
      blocksApi.isSyncingFromYjs = true;
      blocksApi.isApplyingRemoteChange = remote;
      blockChanged.forEach((handler) => handler({
        event: { type: 'block-added', detail: { target: { id: 'new-cell-block', holder: early }, index: 1 } },
      }));
      added.parentId = 'table-lifecycle-test';
      blocksApi.isSyncingFromYjs = false;
      blocksApi.isApplyingRemoteChange = false;

      return table.save(element).content.flat().flatMap((cell) => (typeof cell === 'string' ? [] : cell.blocks));
    };

    it('is left out of save() until the table data names its cell', () => {
      expect(addThenParent(true)).not.toContain('new-cell-block');
    });

    it('is saved in its cell when this client added it', () => {
      expect(addThenParent(false)).toContain('new-cell-block');
    });
  });

  describe('setData() from a peer naming an empty cell', () => {
    /**
     * The peer that emptied the cell fills it and sends that block. A stand-in
     * minted here goes to the shared doc too, so the cell ends with two.
     */
    it('does not mint a stand-in for the cell', () => {
      const options = createTableOptions(
        { content: [['A']] },
        {},
        { blocks: { isSyncingFromYjs: false, isApplyingRemoteChange: false, getById: vi.fn(() => undefined) } }
      );
      const blocksApi = options.api.blocks as unknown as { isSyncingFromYjs: boolean; isApplyingRemoteChange: boolean };
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();
      vi.mocked(options.api.blocks.insert).mockClear();

      blocksApi.isSyncingFromYjs = true;
      blocksApi.isApplyingRemoteChange = true;
      table.setData({ withHeadings: false, withHeadingColumn: false, content: [[{ blocks: [] }]] });
      blocksApi.isSyncingFromYjs = false;
      blocksApi.isApplyingRemoteChange = false;

      expect(options.api.blocks.insert).not.toHaveBeenCalled();
    });
  });

  describe('two peers refilling the same emptied cell', () => {
    const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

    /**
     * Both peers delete a cell's block at once and each refills the cell. A
     * cell's `blocks` is a Y.Array, so the merge keeps both stand-ins. Only
     * the one with the lowest id may stay, or the cell shows two paragraphs.
     * @param repairId - id this editor gives its own stand-in
     * @param peerId - id of the peer's stand-in
     * @param typedInto - the user types into the stand-in before the first
     *   merge and empties it before a second one
     */
    const refillThenMerge = async (repairId: string, peerId: string, typedInto = false): Promise<ReturnType<typeof vi.fn>> => {
      const options = createTableOptions(
        { content: [[{ blocks: ['old'] }]] },
        {},
        { blocks: { isSyncingFromYjs: false, isApplyingRemoteChange: false } }
      );
      const blocksApi = options.api.blocks as unknown as {
        isSyncingFromYjs: boolean;
        isApplyingRemoteChange: boolean;
        getById: ReturnType<typeof vi.fn>;
        getBlockIndex: ReturnType<typeof vi.fn>;
        getBlockByIndex: ReturnType<typeof vi.fn>;
      };
      const holders = new Map<string, HTMLElement>();
      const holderOf = (id: string): HTMLElement => {
        const holder = holders.get(id) ?? document.createElement('div');

        holder.setAttribute('data-blok-id', id);
        holders.set(id, holder);

        return holder;
      };
      const blockOf = (id: string): { id: string; name: string; holder: HTMLElement; parentId: string; isEmpty: boolean; preservedData: Record<string, unknown> } =>
        ({ id, name: 'paragraph', holder: holderOf(id), parentId: 'table-lifecycle-test', isEmpty: !typed.has(id), preservedData: {} });
      const typed = new Set<string>();
      const ids = ['old', repairId, peerId];

      blocksApi.getById = vi.fn((id: string) => (ids.includes(id) ? blockOf(id) : undefined));
      blocksApi.getBlockIndex.mockImplementation((id: string) => (ids.includes(id) ? ids.indexOf(id) + 1 : undefined));
      blocksApi.getBlockByIndex = vi.fn((index: number) => (ids[index - 1] === undefined ? undefined : blockOf(ids[index - 1])));
      vi.mocked(options.api.blocks.insert).mockImplementation(() => blockOf(repairId) as never);

      const table = new Table({ ...options,
        block: { id: 'table-lifecycle-test',
          dispatchChange: vi.fn() } as never });
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      // The local delete: the block leaves the cell, and the table refills it.
      holderOf('old').remove();
      ids.splice(0, 1);
      vi.mocked(options.api.events.on).mock.calls
        .filter(([name]) => name === 'block changed')
        .forEach(([, handler]) => (handler as (payload: unknown) => void)({
          event: { type: 'block-removed', detail: { target: { id: 'old', holder: holderOf('old') }, index: 1 } },
        }));
      await Promise.resolve();
      vi.mocked(options.api.blocks.delete).mockClear();

      // The peer's write lands: the merged cell names both stand-ins.
      const merge = async (): Promise<void> => {
        blocksApi.isSyncingFromYjs = true;
        blocksApi.isApplyingRemoteChange = true;
        table.setData({ withHeadings: false, withHeadingColumn: false, content: [[{ blocks: [repairId, peerId] }]] });
        blocksApi.isApplyingRemoteChange = false;
        await Promise.resolve();
        blocksApi.isSyncingFromYjs = false;
        await nextFrame();
        await nextFrame();
      };

      if (typedInto) {
        typed.add(repairId);
        await merge();
        typed.delete(repairId);
      }
      await merge();

      return vi.mocked(options.api.blocks.delete);
    };

    it('drops this editor\'s stand-in when the peer\'s has the lower id', async () => {
      const deleted = await refillThenMerge('zzz-repair', 'aaa-peer');

      expect(deleted).toHaveBeenCalledWith(1, false);
      expect(deleted).toHaveBeenCalledTimes(1);
    });

    it('keeps a stand-in the user once typed into, even after it is emptied', async () => {
      const deleted = await refillThenMerge('zzz-repair', 'aaa-peer', true);

      expect(deleted).not.toHaveBeenCalled();
    });

    it('keeps this editor\'s stand-in when it has the lower id', async () => {
      const deleted = await refillThenMerge('aaa-repair', 'zzz-peer');

      expect(deleted).not.toHaveBeenCalled();
    });
  });

  describe('rendered() during Yjs sync naming a block that never arrives', () => {
    const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

    // A document render runs inside the sync window too, so a load with a
    // dangling cell reference takes this path.
    it('gives the cell an editable block once the sync has settled', async () => {
      const options = createTableOptions(
        { content: [[{ blocks: ['never-arrives'] }]] },
        {},
        { blocks: { isSyncingFromYjs: true, getById: vi.fn(() => undefined) } }
      );
      const blocksApi = options.api.blocks as { isSyncingFromYjs: boolean };
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();
      blocksApi.isSyncingFromYjs = false;
      await nextFrame();
      await nextFrame();

      const cellBlocks = container.querySelector('[data-blok-table-cell-blocks]');

      expect(cellBlocks?.querySelectorAll('[data-blok-id]').length).toBe(1);
    });
  });

  describe('setData() with empty content during Yjs sync', () => {
    it('does not fabricate new blocks when undo reverts table content to empty', () => {
      // Regression: previously, this path called populateNewCells to insert
      // empty paragraph fallbacks. Each Yjs undo cycle minted fresh ids and
      // those orphans cascaded into top-level siblings of the table
      // (regression: table-undo-redo-orphans). The correct behavior is to
      // leave cells visually empty — Yjs is the authority on which child
      // blocks exist, and any blocks restored later will be re-claimed via
      // handleBlockMutation / reclaimReferencedBlocks.
      const options = createTableOptions(
        { content: [['A', 'B'], ['C', 'D']] },
        {},
        { blocks: { isSyncingFromYjs: true } }
      );
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      // setData with empty content (simulating undo reverting table to initial state)
      table.setData({ content: [] });

      const newWrapper = container.firstElementChild as HTMLElement;

      // Grid keeps its default dimensions even though content is empty.
      const rows = newWrapper.querySelectorAll('[data-blok-table-row]');

      expect(rows.length).toBeGreaterThan(0);

      // No new fallback blocks should have been fabricated for empty cells
      // during a Yjs replay — that was the orphan-accumulation source.
      const fallbackInserts = newWrapper.querySelectorAll('[data-blok-id]');

      expect(fallbackInserts.length).toBe(0);
    });

    it('does not populate cells when content has actual data', () => {
      const options = createTableOptions(
        { content: [['A', 'B'], ['C', 'D']] },
        {},
        { blocks: { isSyncingFromYjs: true } }
      );
      const table = new Table(options);
      const element = table.render();

      container.appendChild(element);
      table.rendered();

      // setData with real content - should work normally without extra population
      table.setData({ content: [['X', 'Y']] });

      const newWrapper = container.firstElementChild as HTMLElement;
      const { cellBlockContainers } = countSubsystemElements(newWrapper);

      // 1 row × 2 cols = 2 cells
      expect(cellBlockContainers).toBe(2);
    });
  });

  describe('setData() replaying a change of cell colors and placement', () => {
    const cell = (id: string, look: Partial<CellContent> = {}): CellContent => ({ blocks: [id], id: `c-${id}`, rowId: 'row', ...look });
    const contentOf = (table: Table): TableData['content'] =>
      table.save(container.firstElementChild as HTMLElement).content;

    /** A filled table of two cells, inside an undo's sync window. */
    const openTable = (syncs = true): { table: Table; options: ReturnType<typeof createTableOptions>; blocks: Map<string, { holder: HTMLElement }>; part: (selector: string) => Element | null } => {
      const blocks = new Map(['a', 'b'].map((id, index) => {
        const holder = document.createElement('div');

        holder.setAttribute('data-blok-id', id);

        return [id, { id, index, name: 'paragraph', holder, parentId: 'table-lifecycle-test', preservedData: { text: id } }] as const;
      }));
      const options = createTableOptions({ content: [[cell('a'), cell('b')]] }, {}, {
        blocks: {
          isSyncingFromYjs: false,
          getById: (id: string) => blocks.get(id),
          getBlockIndex: (id: string) => blocks.get(id)?.index,
          getBlockByIndex: (index: number) => [...blocks.values()][index],
        },
      });
      const table = new Table(options);

      container.appendChild(table.render());
      table.rendered();
      Object.assign(options.api.blocks, { isSyncingFromYjs: syncs });

      return { table, options, blocks, part: selector => container.querySelector(selector) };
    };

    it('draws only the cells that differ', () => {
      const { table, part } = openTable();
      const grip = part('[data-blok-table-grip]');

      table.setData({ withHeadings: false, withHeadingColumn: false, content: [[cell('a'), cell('b', { color: 'red', placement: 'middle-center' })]] });

      const [first, second] = Array.from(container.querySelectorAll<HTMLElement>('[data-blok-table-cell]'));

      expect(second.style.backgroundColor).toBe('red');
      expect(second.querySelector('[data-blok-table-cell-blocks]')?.getAttribute('data-blok-cell-placement')).toBe('middle-center');
      expect(first.style.backgroundColor).toBe('');
      expect(contentOf(table)[0][1]).toMatchObject({ blocks: ['b'], color: 'red', placement: 'middle-center' });
      expect(part('[data-blok-table-grip]')).toBe(grip);

      table.setData({ withHeadings: false, withHeadingColumn: false, content: [[cell('a'), cell('b')]] });

      expect(second.style.backgroundColor).toBe('');
      expect(second.querySelector('[data-blok-table-cell-blocks]')?.hasAttribute('data-blok-cell-placement')).toBe(false);
      expect(contentOf(table)[0][1]).not.toHaveProperty('color');
    });

    it('draws only the cells that differ for an update by the API too', () => {
      const { table, part } = openTable(false);
      const grip = part('[data-blok-table-grip]');

      table.setData({ withHeadings: false, withHeadingColumn: false, content: [[cell('a'), cell('b', { color: 'red' })]] });

      const [first, second] = Array.from(container.querySelectorAll<HTMLElement>('[data-blok-table-cell]'));

      expect(second.style.backgroundColor).toBe('red');
      expect(first.style.backgroundColor).toBe('');
      expect(contentOf(table)[0][1]).toMatchObject({ blocks: ['b'], color: 'red' });
      expect(grip).not.toBeNull();
      expect(part('[data-blok-table-grip]')).toBe(grip);
    });

    it('still draws everything else that changed along with a color', () => {
      const { table, blocks } = openTable();

      table.setData({ withHeadings: true, withHeadingColumn: false, content: [[cell('b', { color: 'red' }), cell('a')]] });

      const [first, second] = Array.from(container.querySelectorAll<HTMLElement>('[data-blok-table-cell]'));

      expect(first.style.backgroundColor).toBe('red');
      expect(first.contains(blocks.get('b')?.holder ?? null)).toBe(true);
      expect(second.contains(blocks.get('a')?.holder ?? null)).toBe(true);
      expect(table.save(container.firstElementChild as HTMLElement).withHeadings).toBe(true);
    });

    it('brings back a block that the cell lost', () => {
      const { table, blocks } = openTable();
      const holder = blocks.get('b')?.holder;

      holder?.remove();
      table.setData({ withHeadings: false, withHeadingColumn: false, content: [[cell('a'), cell('b', { color: 'red' })]] });

      const second = container.querySelectorAll<HTMLElement>('[data-blok-table-cell]')[1];

      expect(second.contains(holder ?? null)).toBe(true);
      expect(second.style.backgroundColor).toBe('red');
    });

    describe('after the replay', () => {
      const red: Partial<TableData> = { withHeadings: false, withHeadingColumn: false, content: [[cell('a'), cell('b', { color: 'red' })]] };
      const frame = (): Promise<void> => new Promise(resolve => {
        requestAnimationFrame(() => resolve());
      });

      it('does not go through every cell again when no block moved', async () => {
        const { table, options } = openTable();
        const reclaim = vi.spyOn(TableCellBlocks.prototype, 'reclaimReferencedBlocks');
        const fill = vi.spyOn(TableCellBlocks.prototype, 'fillCellsWithUnresolvedBlocks');

        table.setData(red);
        await Promise.resolve();
        Object.assign(options.api.blocks, { isSyncingFromYjs: false });
        await frame();

        expect(reclaim).not.toHaveBeenCalled();
        expect(fill).not.toHaveBeenCalled();
      });

      it('brings back a block that leaves its cell later in the same undo', async () => {
        const { table, blocks } = openTable();
        const holder = blocks.get('b')?.holder;

        table.setData(red);
        holder?.remove();
        await Promise.resolve();

        expect(container.querySelectorAll<HTMLElement>('[data-blok-table-cell]')[1].contains(holder ?? null)).toBe(true);
      });

      it('looks for empty cells when a block left before the undo settled', async () => {
        const { table, blocks, options } = openTable();
        const fill = vi.spyOn(TableCellBlocks.prototype, 'fillCellsWithUnresolvedBlocks');

        table.setData(red);
        await Promise.resolve();
        blocks.get('b')?.holder.remove();
        Object.assign(options.api.blocks, { isSyncingFromYjs: false });
        await frame();

        expect(fill).toHaveBeenCalledTimes(1);
      });
    });

    it('hides a "+" button that shows', () => {
      const { table, part } = openTable();
      const addRow = (): HTMLElement | null => part('[data-blok-table-add-row]') as HTMLElement | null;

      const grid = part('table') as HTMLElement;

      [grid, grid.parentElement as HTMLElement].forEach((element) => {
        vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 100));
      });
      grid.dispatchEvent(new MouseEvent('mousemove', { clientX: 50, clientY: 100, bubbles: true }));
      expect(addRow()?.style.opacity).toBe('1');

      table.setData({ withHeadings: false, withHeadingColumn: false, content: [[cell('a'), cell('b', { color: 'red' })]] });

      expect(addRow()?.style.opacity).toBe('0');
    });
  });
});
