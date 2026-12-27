import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockSelectionKeys } from '../../../../../../src/components/modules/blockEvents/composers/blockSelectionKeys';
import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';
import { pageSelection } from '../../../../../../src/components/utils/page-selection';
import { PopoverRegistry } from '../../../../../../src/components/utils/popover/popover-registry';
import { usePlatform } from '../../../../helpers/platform';

vi.mock('../../../../../../src/components/utils/announcer', () => ({ announce: vi.fn() }));

interface FakeBlock {
  id: string;
  name: string;
  parentId: string | null;
  contentIds: string[];
  focusable: boolean;
  holder: HTMLElement;
  selected: boolean;
  tool: { isLineBreaksEnabled: boolean; isLayout: boolean; inlineTools: Map<string, unknown>; conversionConfig?: { export: string } };
  call: ReturnType<typeof vi.fn>;
  onNavigationEnter: ReturnType<typeof vi.fn>;
  onNavigationActivate: ReturnType<typeof vi.fn>;
  onNavigationFullScreen: ReturnType<typeof vi.fn>;
  onNavigationStep: ReturnType<typeof vi.fn>;
}

/** Ids of the selected fakes: a getter keeps the code's `block.selected` reads and writes real. */
const chosen = new Set<string>();

const block = (id: string, options: { text?: boolean; parentId?: string; lineBreaks?: boolean; todo?: boolean; toggle?: 'true' | 'false' } = {}): FakeBlock => {
  const holder = document.createElement('div');

  holder.setAttribute('data-blok-id', id);
  if (options.text !== false) {
    const input = document.createElement('div');

    input.setAttribute('contenteditable', 'true');
    input.textContent = id;
    holder.appendChild(input);
  }
  if (options.todo === true) {
    const box = document.createElement('input');

    box.type = 'checkbox';
    holder.appendChild(box);
  }
  if (options.toggle !== undefined) {
    const marker = document.createElement('div');

    marker.setAttribute('data-blok-toggle-open', options.toggle);
    holder.appendChild(marker);
  }

  return {
    id,
    name: options.todo === true ? 'list' : 'paragraph',
    parentId: options.parentId ?? null,
    contentIds: [],
    focusable: options.text !== false,
    holder,
    get selected(): boolean {
      return chosen.has(id);
    },
    set selected(value: boolean) {
      if (value) {
        chosen.add(id);
      } else {
        chosen.delete(id);
      }
    },
    tool: { isLineBreaksEnabled: options.lineBreaks === true, isLayout: false, inlineTools: new Map(), ...(options.text === false ? {} : { conversionConfig: { export: 'text' } }) },
    call: vi.fn(),
    onNavigationEnter: vi.fn(() => false),
    onNavigationActivate: vi.fn(() => false),
    onNavigationFullScreen: vi.fn(() => false),
    onNavigationStep: vi.fn(() => false),
  };
};

const extend = vi.fn();

const key = (init: KeyboardEventInit): KeyboardEvent => new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });

interface Harness {
  keys: BlockSelectionKeys;
  blocks: FakeBlock[];
  modules: BlokModules;
  select: (...ids: string[]) => void;
}

const harness = (blocks: FakeBlock[], extra: { readOnly?: boolean; dragging?: boolean; movingEnd?: string } = {}): Harness => {
  const wrapper = document.createElement('div');

  blocks.forEach((b) => wrapper.appendChild(b.holder));
  document.body.appendChild(wrapper);
  const byId = (id: string): FakeBlock | undefined => blocks.find((b) => b.id === id);
  const selected = (): FakeBlock[] => blocks.filter((b) => b.selected);
  const modules = {
    BlockSelection: {
      get anyBlockSelected() {
        return selected().length > 0;
      },
      get selectedBlocks() {
        return selected();
      },
      navigationFocusedBlock: undefined,
      clearSelection: vi.fn(() => chosen.clear()),
      selectInNavigationMode: vi.fn((target: FakeBlock) => {
        chosen.clear();
        chosen.add(target.id);
      }),
      selectNextStage: vi.fn(),
      navigateTo: vi.fn((target: FakeBlock) => {
        chosen.clear();
        chosen.add(target.id);
      }),
      clearCache: vi.fn(),
    },
    BlockManager: {
      blocks,
      getBlockById: vi.fn(byId),
      // Mirrors the real rule: a column is never a unit; the column list is (RULES C5).
      isSelectionUnit: vi.fn((target: FakeBlock) => target.name !== 'column'),
      insert: vi.fn(() => block('new-line')),
      update: vi.fn((target: FakeBlock) => Promise.resolve(target)),
      currentBlock: undefined,
    },
    Caret: {
      positions: { START: 'start', END: 'end', DEFAULT: 'default' },
      setToInput: vi.fn(),
      setToBlock: vi.fn(),
    },
    CrossBlockSelection: {
      textSelection: null,
      get movingEnd() {
        return extra.movingEnd === undefined ? null : byId(extra.movingEnd) ?? null;
      },
      toggleBlockSelectedState: vi.fn(),
    },
    ReadOnly: { isEnabled: extra.readOnly === true },
    DragManager: { isDragging: extra.dragging === true },
    BlockSettings: { opened: false, contains: vi.fn(() => false) },
    InlineToolbar: { opened: false },
    Toolbar: { toolbox: { opened: false } },
    UI: { nodes: { wrapper } },
    Tools: { defaultTool: { name: 'paragraph' }, blockTools: new Map() },
  } as unknown as BlokModules;

  return {
    keys: new BlockSelectionKeys(modules, extend),
    blocks,
    modules,
    select: (...ids) => {
      chosen.clear();
      ids.forEach((id) => chosen.add(id));
    },
  };
};

describe('BlockSelectionKeys.dispatch: one action table for keys on a block selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chosen.clear();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('typing does nothing (RULES K2)', () => {
    it.each([ 'x', '/', '7' ])('swallows %s and keeps the selection', (letter) => {
      const h = harness([ block('p1'), block('p2') ]);

      h.select('p2');
      const event = key({ key: letter });

      expect(h.keys.dispatch(event)).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      expect(h.blocks[1].selected).toBe(true);
      expect(h.modules.BlockManager.insert).not.toHaveBeenCalled();
      expect(h.modules.BlockSelection.clearSelection).not.toHaveBeenCalled();
    });

    it('lets Space scroll the page when focus is on the page', () => {
      const h = harness([ block('p1') ]);

      h.select('p1');
      const event = key({ key: ' ' });

      expect(h.keys.dispatch(event)).toBe(true);
      expect(event.defaultPrevented).toBe(false);
      expect(h.blocks[0].selected).toBe(true);
    });

    it('opens full screen on Space when the one selected block has it (RULES K3)', () => {
      const h = harness([ block('img', { text: false }) ]);

      h.blocks[0].onNavigationFullScreen.mockReturnValue(true);
      h.select('img');
      const event = key({ key: ' ' });

      expect(h.keys.dispatch(event)).toBe(true);
      expect(h.blocks[0].onNavigationFullScreen).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    });
  });

  describe('Enter on the first selected block (RULES K4-K8)', () => {
    it('puts the caret at the end of a text block', () => {
      const h = harness([ block('p1'), block('p2') ]);

      h.select('p1', 'p2');
      h.keys.dispatch(key({ key: 'Enter' }));

      expect(h.modules.Caret.setToInput).toHaveBeenCalledWith(h.blocks[0].holder.firstElementChild, 'end');
      expect(h.modules.BlockSelection.clearSelection).toHaveBeenCalled();
    });

    it('puts the caret at the start of a block that keeps its own line breaks (code, K4b)', () => {
      const h = harness([ block('code', { lineBreaks: true }) ]);

      h.select('code');
      h.keys.dispatch(key({ key: 'Enter' }));

      expect(h.modules.Caret.setToInput).toHaveBeenCalledWith(h.blocks[0].holder.firstElementChild, 'start');
    });

    it('adds a line after a block with no text, after its children, in its parent (K6)', () => {
      const parent = block('callout', { text: false });
      const child = block('line', { parentId: 'callout' });
      const after = block('after');
      const h = harness([ parent, child, after ]);

      h.select('callout', 'line');
      h.keys.dispatch(key({ key: 'Enter' }));

      expect(h.modules.BlockManager.insert).toHaveBeenCalledWith({ index: 2, needToFocus: true });
      expect(h.modules.Caret.setToBlock).toHaveBeenCalledWith(expect.objectContaining({ id: 'new-line' }), 'start');
    });

    it('lets the tool open its editor first (K7)', () => {
      const h = harness([ block('math', { text: false }) ]);

      h.blocks[0].onNavigationEnter.mockReturnValue(true);
      h.select('math');
      h.keys.dispatch(key({ key: 'Enter' }));

      expect(h.modules.BlockManager.insert).not.toHaveBeenCalled();
      expect(h.modules.Caret.setToInput).not.toHaveBeenCalled();
    });

    it('does nothing on Shift+Enter (K8)', () => {
      const h = harness([ block('p1') ]);

      h.select('p1');
      const event = key({ key: 'Enter', shiftKey: true });

      expect(h.keys.dispatch(event)).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      expect(h.modules.Caret.setToInput).not.toHaveBeenCalled();
      expect(h.blocks[0].selected).toBe(true);
    });

    it('does nothing where editing is off (L2)', () => {
      const h = harness([ block('p1') ], { readOnly: true });

      h.select('p1');
      expect(h.keys.dispatch(key({ key: 'Enter' }))).toBe(true);
      expect(h.modules.Caret.setToInput).not.toHaveBeenCalled();
      expect(h.blocks[0].selected).toBe(true);
    });
  });

  describe('Cmd+Enter (RULES K9)', () => {
    it('flips every selected to-do', async () => {
      const h = harness([ block('t1', { todo: true }), block('p'), block('t2', { todo: true }) ]);

      h.select('t1', 'p', 't2');
      h.keys.dispatch(key({ key: 'Enter', metaKey: true }));
      await Promise.resolve();
      await Promise.resolve();

      expect(h.modules.BlockManager.update).toHaveBeenCalledWith(h.blocks[0], { checked: true });
      expect(h.modules.BlockManager.update).toHaveBeenCalledWith(h.blocks[2], { checked: true });
    });

    it('asks the page for its selection once while it flips many to-dos', async () => {
      const todos = Array.from({ length: 20 }, (_, index) => block(`t${index}`, { todo: true }));
      const h = harness(todos);

      h.select(...todos.map(({ id }) => id));
      window.getSelection()?.removeAllRanges();
      const update = vi.mocked(h.modules.BlockManager.update);

      // Updating a block reads the page's selection, and each read lays the page out.
      update.mockImplementation((updated) => {
        pageSelection();

        return Promise.resolve(updated);
      });
      const read = vi.spyOn(window, 'getSelection');

      h.keys.dispatch(key({ key: 'Enter', metaKey: true }));
      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(todos.length));

      expect(read.mock.calls.length).toBeLessThanOrEqual(1);
    });

    it('opens a closed toggle and closes an open one', () => {
      const h = harness([ block('closed', { toggle: 'false' }), block('open', { toggle: 'true' }) ]);

      h.select('closed', 'open');
      h.keys.dispatch(key({ key: 'Enter', ctrlKey: true }));

      expect(h.blocks[0].call).toHaveBeenCalledWith('expand');
      expect(h.blocks[1].call).toHaveBeenCalledWith('collapse');
    });

    it('leaves the checkbox of a nested to-do alone when its parent is a paragraph', async () => {
      const parent = block('para', { todo: true });

      parent.name = 'paragraph';
      const h = harness([ parent ]);

      h.select('para');
      h.keys.dispatch(key({ key: 'Enter', metaKey: true }));
      await Promise.resolve();

      expect(h.modules.BlockManager.update).not.toHaveBeenCalled();
    });

    it('skips a list block whose holder never mounted', async () => {
      const holderless = block('gone', { todo: true });
      const todo = block('todo', { todo: true });

      Object.assign(holderless, { holder: undefined });
      const h = harness([ todo ]);

      h.blocks.unshift(holderless);
      h.select('gone', 'todo');
      expect(() => h.keys.dispatch(key({ key: 'Enter', metaKey: true }))).not.toThrow();
      await Promise.resolve();
      await Promise.resolve();

      expect(h.modules.BlockManager.update).toHaveBeenCalledTimes(1);
      expect(h.modules.BlockManager.update).toHaveBeenCalledWith(todo, { checked: true });
    });

    it('skips a to-do whose checkbox goes away while the flips await', async () => {
      const first = block('t1', { todo: true });
      const second = block('t2', { todo: true });
      const h = harness([ first, second ]);

      vi.mocked(h.modules.BlockManager.update).mockImplementation((target) => {
        second.holder.querySelector('input')?.remove();

        return Promise.resolve(target);
      });
      h.select('t1', 't2');
      h.keys.dispatch(key({ key: 'Enter', metaKey: true }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(h.modules.BlockManager.update).toHaveBeenCalledTimes(1);
      expect(h.modules.BlockManager.update).toHaveBeenCalledWith(first, { checked: true });
    });

    it('runs the tool\'s own action on any other block', () => {
      const h = harness([ block('page', { text: false }) ]);

      h.blocks[0].onNavigationActivate.mockReturnValue(true);
      h.select('page');
      h.keys.dispatch(key({ key: 'Enter', metaKey: true }));

      expect(h.blocks[0].onNavigationActivate).toHaveBeenCalledTimes(1);
      expect(h.blocks[0].onNavigationEnter).not.toHaveBeenCalled();
    });
  });

  describe('arrows (RULES K12-K16)', () => {
    it('steps from the moving end, not from the first selected block', () => {
      const h = harness([ block('p1'), block('p2'), block('p3'), block('p4') ], { movingEnd: 'p3' });

      h.select('p2', 'p3');
      h.keys.dispatch(key({ key: 'ArrowDown' }));

      expect(h.modules.BlockSelection.navigateTo).toHaveBeenCalledWith(h.blocks[3]);
    });

    it('selects the parent on ArrowLeft and the first child on ArrowRight', () => {
      const parent = block('quote');
      const child = block('child', { parentId: 'quote' });

      parent.contentIds = [ 'child' ];
      const h = harness([ parent, child ]);

      h.select('child');
      h.keys.dispatch(key({ key: 'ArrowLeft' }));
      expect(h.modules.BlockSelection.navigateTo).toHaveBeenLastCalledWith(parent);

      h.select('quote');
      h.keys.dispatch(key({ key: 'ArrowRight' }));
      expect(h.modules.BlockSelection.navigateTo).toHaveBeenLastCalledWith(child);
    });

    it('selects a column list as a first child on ArrowRight, as ArrowLeft selects it from a column (RULES C5)', () => {
      const quote = block('quote');
      const list = block('list', { text: false, parentId: 'quote' });
      const column = block('column', { text: false, parentId: 'list' });
      const inner = block('inner', { parentId: 'column' });

      list.name = 'column_list';
      column.name = 'column';
      list.tool.isLayout = true;
      column.tool.isLayout = true;
      quote.contentIds = [ 'list' ];
      list.contentIds = [ 'column' ];
      column.contentIds = [ 'inner' ];
      const h = harness([ quote, list, column, inner ]);

      // An arrow selected the list, so its keys are the selection's (not a caret stop).
      Object.assign(h.modules.BlockSelection, { navigationModeEnabled: true });
      h.select('quote');
      h.keys.dispatch(key({ key: 'ArrowRight' }));
      expect(h.modules.BlockSelection.navigateTo).toHaveBeenLastCalledWith(list);

      h.select('inner');
      h.keys.dispatch(key({ key: 'ArrowLeft' }));
      expect(h.modules.BlockSelection.navigateTo).toHaveBeenLastCalledWith(list);

      h.select('list');
      h.keys.dispatch(key({ key: 'ArrowRight' }));
      expect(h.modules.BlockSelection.navigateTo).toHaveBeenLastCalledWith(inner);
    });

    it('closes an open toggle on ArrowLeft and opens a closed one on ArrowRight', () => {
      const h = harness([ block('open', { toggle: 'true' }), block('closed', { toggle: 'false' }) ]);

      h.select('open');
      h.keys.dispatch(key({ key: 'ArrowLeft' }));
      h.select('closed');
      h.keys.dispatch(key({ key: 'ArrowRight' }));

      expect(h.blocks[0].call).toHaveBeenCalledWith('collapse');
      expect(h.blocks[1].call).toHaveBeenCalledWith('expand');
    });

    it('leaves the arrow to the caret path past a block with no text that a caret arrow selected', () => {
      const h = harness([ block('p1'), block('divider', { text: false }), block('p2') ]);

      h.select('divider');

      expect(h.keys.dispatch(key({ key: 'ArrowDown' }))).toBe(false);
      expect(h.modules.BlockSelection.navigateTo).not.toHaveBeenCalled();
    });

    it('steps on a read-only page, whose blocks have no inputs (L1)', () => {
      const h = harness([ block('p1', { text: false }), block('p2', { text: false }), block('p3', { text: false }) ], { readOnly: true });

      h.select('p2');

      expect(h.keys.dispatch(key({ key: 'ArrowDown' }))).toBe(true);
      expect(h.modules.BlockSelection.navigateTo).toHaveBeenCalledWith(h.blocks[2]);
    });

    it('steps from a block with no text when Escape or an arrow selected it (navigation mode)', () => {
      const h = harness([ block('p1'), block('divider', { text: false }), block('p2') ]);

      Object.assign(h.modules.BlockSelection, { navigationModeEnabled: true });
      h.select('divider');
      h.keys.dispatch(key({ key: 'ArrowDown' }));

      expect(h.modules.BlockSelection.navigateTo).toHaveBeenCalledWith(h.blocks[2]);
    });

    it('hands Shift+Up/Down to the caret path that grows the set', () => {
      const h = harness([ block('p1'), block('p2') ]);
      const event = key({ key: 'ArrowDown', shiftKey: true });

      h.select('p1');
      expect(h.keys.dispatch(event)).toBe(true);

      expect(extend).toHaveBeenCalledWith(event);
    });

    it('leaves Shift+Up/Down in a table cell to the table\'s own cell selection', () => {
      const h = harness([ block('cell-line') ]);
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell-blocks', '');
      h.modules.UI.nodes.wrapper.appendChild(cell);
      cell.appendChild(h.blocks[0].holder);
      h.select('cell-line');

      expect(h.keys.dispatch(key({ key: 'ArrowDown', shiftKey: true }))).toBe(false);
      expect(extend).not.toHaveBeenCalled();
    });

    it('jumps to the first and last top-level block on Cmd+Up/Down (K15)', () => {
      const h = harness([ block('p1'), block('c', { parentId: 'p1' }), block('p2') ]);

      h.select('c');
      h.keys.dispatch(key({ key: 'ArrowDown', metaKey: true }));
      expect(h.modules.BlockSelection.navigateTo).toHaveBeenLastCalledWith(h.blocks[2]);
      h.keys.dispatch(key({ key: 'ArrowUp', metaKey: true }));
      expect(h.modules.BlockSelection.navigateTo).toHaveBeenLastCalledWith(h.blocks[0]);
    });

    it('selects the pivot Escape left on the next arrow (E27, K11)', () => {
      const h = harness([ block('p1'), block('p2') ]);

      h.select('p2');
      h.keys.dispatch(key({ key: 'Escape' }));
      expect(h.blocks.every((b) => !b.selected)).toBe(true);

      expect(h.keys.dispatch(key({ key: 'ArrowUp' }))).toBe(true);
      expect(h.modules.BlockSelection.navigateTo).toHaveBeenLastCalledWith(h.blocks[1]);
    });

    it.each([
      { place: 'the block handle', attribute: 'data-blok-settings-toggler', keeps: false },
      { place: 'a control that is not a handle', attribute: 'data-blok-other', keeps: true },
    ])('Escape with focus on $place leaves it there: $keeps', ({ attribute, keeps }) => {
      const h = harness([ block('p1') ]);
      const control = document.createElement('span');

      control.setAttribute(attribute, '');
      control.tabIndex = -1;
      h.modules.UI.nodes.wrapper.appendChild(control);
      control.focus();
      h.select('p1');
      h.keys.dispatch(key({ key: 'Escape' }));

      expect(h.blocks[0].selected).toBe(false);
      expect(document.activeElement === control).toBe(keeps);
    });

    it('with the pivot gone, Up selects the last top-level block and Down the first (K13)', () => {
      const h = harness([ block('p1'), block('p2'), block('kid', { parentId: 'p2' }), block('p3') ]);

      h.select('p2');
      h.keys.dispatch(key({ key: 'Escape' }));
      h.blocks.splice(1, 2);

      expect(h.keys.dispatch(key({ key: 'ArrowUp' }))).toBe(true);
      expect(h.modules.BlockSelection.navigateTo).toHaveBeenLastCalledWith(h.blocks[1]);

      h.select('p3');
      h.keys.dispatch(key({ key: 'Escape' }));
      h.blocks.splice(1, 1);

      expect(h.keys.dispatch(key({ key: 'ArrowDown' }))).toBe(true);
      expect(h.modules.BlockSelection.navigateTo).toHaveBeenLastCalledWith(h.blocks[0]);
    });

    it('leaves the arrow to another editor on the page that has a selection', () => {
      const h = harness([ block('p1'), block('p2') ]);
      const other = document.createElement('div');

      other.setAttribute('data-blok-selected', 'true');
      document.body.appendChild(other);
      h.select('p2');
      h.keys.dispatch(key({ key: 'Escape' }));

      expect(h.keys.dispatch(key({ key: 'ArrowDown' }))).toBe(false);
      expect(h.modules.BlockSelection.navigateTo).not.toHaveBeenCalled();
      expect(h.blocks.every((b) => !b.selected)).toBe(true);
    });

    it('leaves an arrow alone when nothing is selected and no pivot is left', () => {
      const h = harness([ block('p1') ]);

      expect(h.keys.dispatch(key({ key: 'ArrowDown' }))).toBe(false);
    });
  });

  describe('turn into (RULES M14)', () => {
    it('turns the text roots and lets a selected column list ride along, as the menu does', async () => {
      const list = block('list', { text: false });

      list.name = 'column_list';
      list.tool.isLayout = true;
      const h = harness([ block('p'), list ]);
      const convert = vi.fn(() => Promise.resolve());

      Object.assign(h.modules, {
        Tools: {
          defaultTool: { name: 'paragraph' },
          blockTools: new Map([
            [ 'paragraph', { conversionConfig: { export: 'text', import: 'text' } } ],
            [ 'header', { conversionConfig: { export: 'text', import: 'text' } } ],
            [ 'column_list', { isLayout: true } ],
          ]),
        },
        YjsManager: { holdCapture: vi.fn(), releaseCapture: vi.fn() },
        API: { methods: { events: { emit: vi.fn() } } },
      });
      Object.assign(h.modules.BlockManager, { convert });
      Object.assign(h.modules.BlockSelection, { selectBlock: vi.fn() });

      h.select('p', 'list');
      h.keys.dispatch(key({ key: '¡', code: 'Digit1', metaKey: true, altKey: true }));

      await vi.waitFor(() => {
        expect(convert).toHaveBeenCalledTimes(1);
      });
      expect(convert).toHaveBeenCalledWith(h.blocks[0], 'header', expect.anything(), expect.anything());
    });
  });

  describe('Control on a Mac', () => {
    beforeEach(() => {
      usePlatform('mac');
    });

    it('Control+A does not select more; Command+A does', () => {
      const h = harness([ block('p1'), block('p2') ]);

      h.select('p1');

      expect(h.keys.dispatch(key({ key: 'a', code: 'KeyA', ctrlKey: true }))).toBe(false);
      expect(h.modules.BlockSelection.selectNextStage).not.toHaveBeenCalled();

      h.keys.dispatch(key({ key: 'a', code: 'KeyA', metaKey: true }));

      expect(h.modules.BlockSelection.selectNextStage).toHaveBeenCalledTimes(1);
    });

    // Left to the page, Enter would add a block.
    it('Control+Enter does nothing', () => {
      const h = harness([ block('open', { toggle: 'true' }) ]);

      h.select('open');
      const event = key({ key: 'Enter', ctrlKey: true });

      expect(h.keys.dispatch(event)).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      expect(h.blocks[0].call).not.toHaveBeenCalled();
    });

    it('Control+Tab stays with the browser', () => {
      const h = harness([ block('p1') ]);

      h.select('p1');

      expect(h.keys.dispatch(key({ key: 'Tab', ctrlKey: true }))).toBe(false);
    });

    it.each([
      [ 'B', { metaKey: true }, 1 ],
      [ 'B', { ctrlKey: true }, 0 ],
      [ 'M', { ctrlKey: true }, 1 ],
    ] as const)('%s with %o marks the selected text %i times', (letter, held, times) => {
      const h = harness([ block('p1') ]);
      const input = h.blocks[0].holder.querySelector('[contenteditable]');
      const markTool = (shortcut: string): unknown => ({ shortcut, toolClass: { markSpec: { tag: 'strong', aliasTags: [] } } });

      h.blocks[0].tool.inlineTools.set('bold', markTool('CMD+B'));
      // A tool of somebody else that names Control.
      h.blocks[0].tool.inlineTools.set('mine', markTool('CTRL+M'));
      // jsdom has no isContentEditable.
      Object.defineProperty(input, 'isContentEditable', { value: true });
      h.blocks[0].holder.setAttribute('data-blok-element', '');
      Object.assign(h.blocks[0], { inputs: [ input ] });
      h.select('p1');
      h.keys.dispatch(key({ key: letter.toLowerCase(), code: `Key${letter}`, ...held }));

      expect(h.blocks[0].holder.querySelectorAll('strong')).toHaveLength(times);
    });
  });

  describe('when the key is not the selection\'s', () => {
    it('stands down while a menu is open', () => {
      const h = harness([ block('p1') ]);

      vi.spyOn(PopoverRegistry.instance, 'hasOpenPopovers').mockReturnValue(true);
      h.select('p1');

      expect(h.keys.dispatch(key({ key: 'x' }))).toBe(false);
    });

    it('stands down during a drag, so Escape reaches it', () => {
      const h = harness([ block('p1') ], { dragging: true });

      h.select('p1');

      expect(h.keys.dispatch(key({ key: 'Escape' }))).toBe(false);
    });

    it('stands down for a key typed in a field', () => {
      const h = harness([ block('p1') ]);
      const field = document.createElement('input');

      document.body.appendChild(field);
      h.select('p1');
      const event = key({ key: 'x' });

      field.dispatchEvent(event);

      expect(h.keys.dispatch(event)).toBe(false);
    });

    it('lets a modifier key alone through', () => {
      const h = harness([ block('p1') ]);

      h.select('p1');

      expect(h.keys.dispatch(key({ key: 'Meta', metaKey: true }))).toBe(false);
    });
  });
});
