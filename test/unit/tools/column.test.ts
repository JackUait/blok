import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Column, type ColumnData } from '../../../src/tools/column';
import type { API, BlockToolConstructorOptions } from '../../../types';

const createMockAPI = (overrides: Partial<API> = {}): API => ({
  styles: { block: 'blok-block' },
  i18n: { t: (key: string) => key, has: () => false },
  blocks: {
    getChildren: vi.fn().mockReturnValue([]),
    getBlockIndex: vi.fn().mockReturnValue(0),
    insertAt: vi.fn(),
  },
  caret: { setToBlock: vi.fn() },
  ...overrides,
} as unknown as API);

const createColumnOptions = (
  data: Partial<ColumnData> = {},
  api: API = createMockAPI(),
  readOnly = false,
  origin?: BlockToolConstructorOptions<ColumnData>['origin']
): BlockToolConstructorOptions<ColumnData> => ({
  data: { ...data },
  config: {},
  api,
  readOnly,
  block: { id: 'col-1', holder: document.createElement('div') } as never,
  ...(origin !== undefined && { origin }),
});

describe('Column tool', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('renders a flex-item container with the column attribute', () => {
    const column = new Column(createColumnOptions());
    const el = column.render();
    expect(el).toHaveAttribute('data-blok-column');
  });

  it('mounts the children of a slotless block inside the column, right after their parent', () => {
    const p = { id: 'p', name: 'paragraph', holder: document.createElement('div') };
    const g = { id: 'g', name: 'paragraph', holder: document.createElement('div') };
    const tree: Record<string, typeof p[]> = { 'col-1': [p], p: [g] };
    const root = document.createElement('div');

    root.append(p.holder, g.holder);
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn((id: string) => tree[id] ?? []),
        getBlockIndex: vi.fn().mockReturnValue(0),
        insertAt: vi.fn(),
      },
    } as unknown as Partial<API>);
    const column = new Column(createColumnOptions({}, api));
    const el = column.render();

    column.rendered();

    const slot = el.querySelector('[data-blok-nested-blocks]');

    expect(g.holder.parentElement).toBe(slot);
    expect(p.holder.nextElementSibling).toBe(g.holder);
  });

  it('grows the holder evenly by default so columns split space equally', () => {
    // The flex item is the block holder, not the rendered wrapper. flex-grow
    // must land on the holder or columns collapse to their content width. The
    // holder only exists post-compose, so grow is applied in rendered().
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn().mockReturnValue([{ id: 'p', holder: document.createElement('div') }]),
        getBlockIndex: vi.fn().mockReturnValue(0),
        insertAt: vi.fn(),
      },
    } as unknown as Partial<API>);
    const options = createColumnOptions({}, api);
    const column = new Column(options);
    column.render();
    column.rendered();
    expect(options.block.holder.style.flexGrow).toBe('1');
  });

  it('grows the holder by widthRatio when set', () => {
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn().mockReturnValue([{ id: 'p', holder: document.createElement('div') }]),
        getBlockIndex: vi.fn().mockReturnValue(0),
        insertAt: vi.fn(),
      },
    } as unknown as Partial<API>);
    const options = createColumnOptions({ widthRatio: 2 }, api);
    const column = new Column(options);
    column.render();
    column.rendered();
    expect(options.block.holder.style.flexGrow).toBe('2');
  });

  it('leaves the shrink floor to CSS instead of writing it inline on the holder', () => {
    // A flex item defaults to min-width:auto, so the floor has to be declared
    // somewhere — but writing it INLINE made it unbeatable by any host rule
    // short of !important, and rendered() re-fires on every child mount so it
    // was rewritten continuously. columns.css declares
    // `min-width: var(--blok-column-min-width, 0)` on the same elements, which
    // keeps the 0 default and gives hosts a token to raise it.
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn().mockReturnValue([{ id: 'p', holder: document.createElement('div') }]),
        getBlockIndex: vi.fn().mockReturnValue(0),
        insertAt: vi.fn(),
      },
    } as unknown as Partial<API>);
    const options = createColumnOptions({}, api);
    const column = new Column(options);

    column.render();
    column.rendered();

    expect(options.block.holder.style.minWidth).toBe('');
  });

  it('saves widthRatio when set, empty object otherwise', () => {
    const withRatio = new Column(createColumnOptions({ widthRatio: 0.4 }));
    withRatio.render();
    expect(withRatio.save()).toEqual({ widthRatio: 0.4 });

    const without = new Column(createColumnOptions());
    without.render();
    expect(without.save()).toEqual({});
  });

  it('saves the live resized flex-grow from the holder', () => {
    // The resizer mutates the holder's flex-grow directly; save() must read it
    // back so a drag persists into the output without an api.blocks.update.
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn().mockReturnValue([{ id: 'p', holder: document.createElement('div') }]),
        getBlockIndex: vi.fn().mockReturnValue(0),
        insertAt: vi.fn(),
      },
    } as unknown as Partial<API>);
    const options = createColumnOptions({}, api);
    const column = new Column(options);
    column.render();
    column.rendered();

    // simulate a resize handle setting the grow
    options.block.holder.style.flexGrow = '1.6';

    expect(column.save()).toEqual({ widthRatio: 1.6 });
  });

  // The + and drag handle move into the column mid-resize, and that alone saves it.
  it.each(['previous', 'next'])('saves the width from before the drag while its %s resizer is dragged', (side) => {
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn().mockReturnValue([{ id: 'p', holder: document.createElement('div') }]),
        getBlockIndex: vi.fn().mockReturnValue(0),
        insertAt: vi.fn(),
      },
    } as unknown as Partial<API>);
    const options = createColumnOptions({ widthRatio: 1.2 }, api);
    const column = new Column(options);
    const { holder } = options.block;
    const resizer = document.createElement('div');

    column.render();
    column.rendered();
    document.createElement('div').append(...(side === 'previous' ? [resizer, holder] : [holder, resizer]));
    resizer.setAttribute('data-blok-column-resizer', '');
    resizer.setAttribute('data-dragging', '');
    holder.style.flexGrow = '1.6';

    expect(column.save()).toEqual({ widthRatio: 1.2 });

    resizer.removeAttribute('data-dragging');

    expect(column.save()).toEqual({ widthRatio: 1.6 });
  });

  it('saves an empty object when the holder grow is the default even split', () => {
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn().mockReturnValue([{ id: 'p', holder: document.createElement('div') }]),
        getBlockIndex: vi.fn().mockReturnValue(0),
        insertAt: vi.fn(),
      },
    } as unknown as Partial<API>);
    const options = createColumnOptions({}, api);
    const column = new Column(options);
    column.render();
    column.rendered(); // sets holder flex-grow to the default '1'

    expect(column.save()).toEqual({});
  });

  it('supports read-only mode', () => {
    expect(Column.isReadOnlySupported).toBe(true);
  });

  it('seeds an empty paragraph child when it has no children', () => {
    const insertAt = vi.fn().mockReturnValue({ id: 'p-1', holder: document.createElement('div') });
    const setToBlock = vi.fn();
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn().mockReturnValue([]),
        getBlockIndex: vi.fn().mockReturnValue(3),
        insertAt,
      },
      caret: { setToBlock },
    } as unknown as Partial<API>);

    const column = new Column(createColumnOptions({}, api));
    column.render();
    column.rendered();

    expect(insertAt).toHaveBeenCalledWith(undefined, undefined, { parentId: 'col-1', position: 'start' });
    expect(setToBlock).toHaveBeenCalledWith('p-1', 'start');
  });

  it('seeds the paragraph but does NOT claim the caret when data.noFocus is true', () => {
    const insertAt = vi.fn().mockReturnValue({ id: 'p-1', holder: document.createElement('div') });
    const setToBlock = vi.fn();
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn().mockReturnValue([]),
        getBlockIndex: vi.fn().mockReturnValue(3),
        insertAt,
      },
      caret: { setToBlock },
    } as unknown as Partial<API>);

    const column = new Column(createColumnOptions({ noFocus: true }, api));
    column.render();
    column.rendered();

    // The paragraph is still seeded so the column is never empty...
    expect(insertAt).toHaveBeenCalledWith(undefined, undefined, { parentId: 'col-1', position: 'start' });
    // ...but the caret is NOT moved here: a non-first seeded column must not win
    // the focus race over the first column.
    expect(setToBlock).not.toHaveBeenCalled();
  });

  it('does NOT seed a paragraph when data.noSeed is true', () => {
    const insertAt = vi.fn();
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn().mockReturnValue([]),
        getBlockIndex: vi.fn().mockReturnValue(3),
        insertAt,
      },
      caret: { setToBlock: vi.fn() },
    } as unknown as Partial<API>);

    const column = new Column(createColumnOptions({ noSeed: true }, api));
    column.render();
    column.rendered();

    expect(insertAt).not.toHaveBeenCalled();
  });

  it('deletes itself when emptied after being populated (a block dragged out leaves it childless)', async () => {
    // A column is pure layout. Once it has held content and then loses its last
    // block — e.g. the user drags its sole block out, which re-fires rendered()
    // with no children — it must NOT linger as an empty box. It removes itself so
    // the layout collapses cleanly instead of leaving a dead, uninteractable column.
    const insertAt = vi.fn();
    const deleteBlock = vi.fn().mockResolvedValue(undefined);
    const getChildren = vi.fn()
      .mockReturnValueOnce([{ id: 'child', holder: document.createElement('div') }]) // first render: populated
      .mockReturnValue([]); // every later read: emptied
    const api = createMockAPI({
      blocks: {
        getChildren,
        getBlockIndex: vi.fn().mockReturnValue(7),
        insertAt,
        delete: deleteBlock,
      },
      caret: { setToBlock: vi.fn() },
    } as unknown as Partial<API>);

    const column = new Column(createColumnOptions({}, api));
    column.render();

    // First render mounts the existing child — the column is now populated.
    column.rendered();

    // Second render finds it emptied: it schedules its own deletion (deferred to a
    // microtask so it never splices the flat array mid-render).
    column.rendered();
    await new Promise(resolve => setTimeout(resolve, 0));

    // It deletes by its CURRENT flat index, and never re-seeds a paragraph. A
    // layout cleanup must not move the caret: that would clear the dropped
    // block's selection.
    expect(deleteBlock).toHaveBeenCalledWith(7, false);
    expect(insertAt).not.toHaveBeenCalled();
  });

  it('does NOT delete itself on its first render when never populated — it seeds instead', async () => {
    // Preset columns are created empty and rely on the first render to seed a
    // paragraph. An empty FIRST render is a fresh column, not an emptied one, so
    // it must seed, not self-destruct.
    const insertAt = vi.fn().mockReturnValue({ id: 'p-1', holder: document.createElement('div') });
    const deleteBlock = vi.fn().mockResolvedValue(undefined);
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn().mockReturnValue([]),
        getBlockIndex: vi.fn().mockReturnValue(3),
        insertAt,
        delete: deleteBlock,
      },
      caret: { setToBlock: vi.fn() },
    } as unknown as Partial<API>);

    const column = new Column(createColumnOptions({}, api));
    column.render();
    column.rendered();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(insertAt).toHaveBeenCalledWith(undefined, undefined, { parentId: 'col-1', position: 'start' });
    expect(deleteBlock).not.toHaveBeenCalled();
  });

  it('never emits noSeed from save()', () => {
    const column = new Column(createColumnOptions({ noSeed: true }));
    column.render();

    expect(column.save()).not.toHaveProperty('noSeed');
  });

  it('does NOT seed when it already has children', () => {
    const insertAt = vi.fn();
    const existingChild = { id: 'p-existing', holder: document.createElement('div') };
    const api = createMockAPI({
      blocks: {
        getChildren: vi.fn().mockReturnValue([existingChild]),
        getBlockIndex: vi.fn().mockReturnValue(3),
        insertAt,
      },
      caret: { setToBlock: vi.fn() },
    } as unknown as Partial<API>);

    const column = new Column(createColumnOptions({}, api));
    column.render();
    column.rendered();

    expect(insertAt).not.toHaveBeenCalled();
  });

  it('applies a new width in place and saves it', () => {
    const options = createColumnOptions({ widthRatio: 1.5 }, createMockAPI(), false, 'load');
    const { holder } = options.block as unknown as { holder: HTMLElement };
    const column = new Column(options);

    column.render();
    column.rendered();

    expect(column.setData({})).toBe(true);
    expect(holder.style.flexGrow).toBe('1');
    expect(column.save()).toEqual({});

    column.setData({ widthRatio: 0.5 });

    expect(column.save()).toEqual({ widthRatio: 0.5 });
  });

  it('attempts to unwrap its parent column_list when removed', async () => {
    const getChildren = vi.fn()
      .mockReturnValueOnce([{ id: 'colA' }])  // column_list now has 1 column
      .mockReturnValueOnce([{ id: 'p1' }]);   // surviving column's child
    const setBlockParent = vi.fn();
    const remove = vi.fn().mockResolvedValue(undefined);
    const indexById: Record<string, number> = { colA: 2, 'cl-1': 1 };
    const api = createMockAPI({
      blocks: {
        getChildren,
        getBlockIndex: vi.fn().mockImplementation((id: string) => indexById[id] ?? 0),
        // Top-level list: its own parent is root, so survivors promote to null.
        getById: vi.fn().mockReturnValue({ name: 'column_list', parentId: null }),
        setBlockParent,
        delete: remove,
        insertAt: vi.fn(),
      },
      caret: { setToBlock: vi.fn() },
    } as unknown as Partial<API>);

    // parentId is needed so removed() knows which column_list to check
    const options = createColumnOptions({}, api);
    (options.block as unknown as { parentId: string }).parentId = 'cl-1';

    const column = new Column(options);
    column.render();
    column.removed();

    // removed() defers the unwrap to a microtask, which then awaits two chained
    // id-based deletes (the surviving column, then the column_list). A single
    // macrotask tick flushes the whole microtask chain so both deletes resolve,
    // regardless of how many ticks the defer + awaits add.
    await new Promise((resolve) => setTimeout(resolve, 0));

    // false: a layout cleanup must not move the caret (Notion U142).
    expect(remove).toHaveBeenCalledWith(1, false); // column_list index
  });

  describe('click on the empty space below the column content', () => {
    /**
     * Columns stretch to the height of the tallest one, so a short column has
     * dead space under its last block. Clicking it must behave like the editor's
     * bottom zone: append an empty text block and focus it.
     */
    const createTreeAPI = (
      tree: { [parentId: string]: { id: string; name?: string; isEmpty?: boolean }[] },
      indexes: { [blockId: string]: number },
      inserted: { id: string; holder: HTMLElement } = { id: 'new-p', holder: document.createElement('div') }
    ): { api: API; insertAt: ReturnType<typeof vi.fn>; setToBlock: ReturnType<typeof vi.fn> } => {
      const insertAt = vi.fn().mockReturnValue(inserted);
      const setToBlock = vi.fn();
      const holders: { [blockId: string]: HTMLElement } = {};
      const api = createMockAPI({
        blocks: {
          getChildren: vi.fn((parentId: string) => (tree[parentId] ?? []).map(child => ({
            ...child,
            holder: holders[child.id] ?? (holders[child.id] = document.createElement('div')),
          }))),
          getBlockIndex: vi.fn((blockId: string) => indexes[blockId]),
          insertAt,
        },
        caret: { setToBlock },
      } as unknown as Partial<API>);

      return { api,
        insertAt,
        setToBlock };
    };

    const mountColumn = (
      api: API,
      readOnly = false
    ): { column: Column; options: BlockToolConstructorOptions<ColumnData> } => {
      const options = createColumnOptions({}, api, readOnly);
      const column = new Column(options);

      options.block.holder.appendChild(column.render());
      column.rendered();

      return { column,
        options };
    };

    it('appends a paragraph at the end of the column and focuses it', () => {
      const { api, insertAt, setToBlock } = createTreeAPI(
        { 'col-1': [{ id: 'p-1',
          name: 'paragraph',
          isEmpty: false }] },
        { 'col-1': 3,
          'p-1': 4 }
      );
      const { options } = mountColumn(api);

      options.block.holder.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      // The new paragraph becomes the column's last child.
      expect(insertAt).toHaveBeenCalledWith(undefined, undefined, { parentId: 'col-1', position: 'end' });
      expect(setToBlock).toHaveBeenCalledWith('new-p', 'start');
    });

    it('focuses the trailing empty paragraph instead of stacking another one', () => {
      const { api, insertAt, setToBlock } = createTreeAPI(
        { 'col-1': [{ id: 'p-1',
          name: 'paragraph',
          isEmpty: true }] },
        { 'col-1': 3,
          'p-1': 4 }
      );
      const { options } = mountColumn(api);

      options.block.holder.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(insertAt).not.toHaveBeenCalled();
      expect(setToBlock).toHaveBeenCalledWith('p-1', 'end');
    });

    it('ignores clicks that land on a child block', () => {
      const { api, insertAt } = createTreeAPI(
        { 'col-1': [{ id: 'p-1',
          name: 'paragraph',
          isEmpty: false }] },
        { 'col-1': 3,
          'p-1': 4 }
      );
      const { options } = mountColumn(api);
      const childBlock = options.block.holder.querySelector('[data-blok-nested-blocks]');

      childBlock?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(insertAt).not.toHaveBeenCalled();
    });

    it('ignores clicks in read-only mode', () => {
      const { api, insertAt } = createTreeAPI(
        { 'col-1': [{ id: 'p-1',
          name: 'paragraph',
          isEmpty: false }] },
        { 'col-1': 3,
          'p-1': 4 }
      );
      const { options } = mountColumn(api, true);

      options.block.holder.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(insertAt).not.toHaveBeenCalled();
    });

    it('ignores the click that ends a text drag-selection', () => {
      // Releasing a selection drag in the dead space fires a click on the holder;
      // creating a block there would blow away the selection the user just made.
      const { api, insertAt } = createTreeAPI(
        { 'col-1': [{ id: 'p-1',
          name: 'paragraph',
          isEmpty: false }] },
        { 'col-1': 3,
          'p-1': 4 }
      );
      const { options } = mountColumn(api);

      vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: false } as Selection);

      options.block.holder.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(insertAt).not.toHaveBeenCalled();
    });
  });

  describe('setReadOnly (in-place read-only toggle)', () => {
    it('has setReadOnly method that does not throw', () => {
      const column = new Column(createColumnOptions());

      column.render();

      expect(() => column.setReadOnly(true)).not.toThrow();
      expect(() => column.setReadOnly(false)).not.toThrow();
    });
  });

  /**
   * C3: the seed decision is fixed at construction, so it belongs on `origin`,
   * not on "is the editor mid-replay right now?". A re-applied column renders as
   * a FRESH instance whose restored children's add events land AFTER this
   * rendered() call, so an empty getChildren() there is only transient — seeding
   * fabricates the pasted-columns trailing ghost.
   */
  describe('seeds only for a genuine creation (origin)', () => {
    const seedProbe = (): { insertAt: ReturnType<typeof vi.fn>; api: API } => {
      const insertAt = vi.fn().mockReturnValue({ id: 'p', holder: document.createElement('div') });
      const api = createMockAPI({
        blocks: {
          getChildren: vi.fn().mockReturnValue([]),
          getBlockIndex: vi.fn().mockReturnValue(3),
          // Deliberately settled: the guard must not depend on this flag.
          isSyncingFromYjs: false,
          insertAt,
        },
        caret: { setToBlock: vi.fn() },
      } as unknown as Partial<API>);

      return {
        insertAt,
        api,
      };
    };

    it.each(['load', 'replay', 'paste', 'probe'] as const)(
      'does NOT seed a paragraph when re-materialised with origin «%s»',
      (origin) => {
        const { insertAt, api } = seedProbe();
        const column = new Column(createColumnOptions({}, api, false, origin));

        column.render();
        column.rendered();

        expect(insertAt).not.toHaveBeenCalled();
      }
    );

    it.each(['user', 'api', 'convert'] as const)(
      'seeds a paragraph when created with origin «%s»',
      (origin) => {
        const { insertAt, api } = seedProbe();
        const column = new Column(createColumnOptions({}, api, false, origin));

        column.render();
        column.rendered();

        expect(insertAt).toHaveBeenCalledTimes(1);
      }
    );

    it('still defers the drag-out self-delete while the editor replays history', async () => {
      // `origin` cannot cover this one: emptiness AFTER the column has held
      // content is a later-in-life decision, and during an undo/redo replay the
      // children are only transiently gone. That part of the isSyncingFromYjs
      // guard has to stay.
      const deleteBlock = vi.fn().mockResolvedValue(undefined);
      const getChildren = vi.fn()
        .mockReturnValueOnce([{ id: 'child',
          holder: document.createElement('div') }])
        .mockReturnValue([]);
      const api = createMockAPI({
        blocks: {
          getChildren,
          getBlockIndex: vi.fn().mockReturnValue(7),
          isSyncingFromYjs: true,
          insertAt: vi.fn(),
          delete: deleteBlock,
        },
        caret: { setToBlock: vi.fn() },
      } as unknown as Partial<API>);

      const column = new Column(createColumnOptions({}, api, false, 'user'));

      column.render();
      column.rendered();
      column.rendered();
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(deleteBlock).not.toHaveBeenCalled();
    });
  });
});
