import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockSelectionKeys } from '../../../../../../src/components/modules/blockEvents/composers/blockSelectionKeys';
import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';

vi.mock('../../../../../../src/components/utils/announcer', () => ({ announce: vi.fn() }));

type Step = 'enter-first' | 'enter-last' | 'next' | 'previous' | 'holds' | 'leave';

interface FakeBlock {
  id: string;
  name: string;
  parentId: string | null;
  contentIds: string[];
  focusable: boolean;
  holder: HTMLElement;
  selected: boolean;
  tool: { isLineBreaksEnabled: boolean; isLayout: boolean; inlineTools: Map<string, unknown> };
  call: ReturnType<typeof vi.fn>;
  onNavigationEnter: ReturnType<typeof vi.fn>;
  onNavigationActivate: ReturnType<typeof vi.fn>;
  onNavigationFullScreen: ReturnType<typeof vi.fn>;
  onNavigationStep: ReturnType<typeof vi.fn<(move: Step) => boolean>>;
}

const chosen = new Set<string>();

const block = (id: string, text = true): FakeBlock => {
  const holder = document.createElement('div');

  holder.setAttribute('data-blok-id', id);
  if (text) {
    const input = document.createElement('div');

    input.setAttribute('contenteditable', 'true');
    holder.appendChild(input);
  }

  return {
    id,
    name: text ? 'paragraph' : 'database',
    parentId: null,
    contentIds: [],
    focusable: text,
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
    tool: { isLineBreaksEnabled: false, isLayout: false, inlineTools: new Map() },
    call: vi.fn(),
    onNavigationEnter: vi.fn(() => false),
    onNavigationActivate: vi.fn(() => false),
    onNavigationFullScreen: vi.fn(() => false),
    onNavigationStep: vi.fn<(move: Step) => boolean>(() => false),
  };
};

const key = (init: KeyboardEventInit): KeyboardEvent => new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });

const harness = (blocks: FakeBlock[]): { keys: BlockSelectionKeys; modules: BlokModules } => {
  const wrapper = document.createElement('div');

  blocks.forEach((b) => wrapper.appendChild(b.holder));
  document.body.appendChild(wrapper);
  const selected = (): FakeBlock[] => blocks.filter((b) => b.selected);
  const pick = (target: FakeBlock): void => {
    chosen.clear();
    chosen.add(target.id);
  };
  const modules = {
    BlockSelection: {
      get anyBlockSelected() {
        return selected().length > 0;
      },
      get selectedBlocks() {
        return selected();
      },
      navigationFocusedBlock: undefined,
      navigationModeEnabled: true,
      clearSelection: vi.fn(() => chosen.clear()),
      selectInNavigationMode: vi.fn(pick),
      navigateTo: vi.fn(pick),
      selectNextStage: vi.fn(),
      clearCache: vi.fn(),
    },
    BlockManager: {
      blocks,
      getBlockById: vi.fn((id: string) => blocks.find((b) => b.id === id)),
    },
    CrossBlockSelection: { textSelection: null, movingEnd: null },
    ReadOnly: { isEnabled: false },
    DragManager: { isDragging: false },
    BlockSettings: { opened: false },
    InlineToolbar: { opened: false },
    Toolbar: { toolbox: { opened: false } },
    UI: { nodes: { wrapper } },
  } as unknown as BlokModules;

  return { keys: new BlockSelectionKeys(modules, vi.fn()), modules };
};

/**
 * A database whose view holds three rows; `at` is the picked row, -1 for none.
 * @param db - the database fake
 */
const rowsOf = (db: FakeBlock): { at: number } => {
  const state = { at: -1 };
  const count = 3;

  db.onNavigationStep.mockImplementation((move) => {
    switch (move) {
      case 'enter-first': state.at = 0; return true;
      case 'enter-last': state.at = count - 1; return true;
      case 'holds': return state.at !== -1;
      case 'next': if (state.at === -1 || state.at === count - 1) return false; state.at += 1; return true;
      case 'previous': if (state.at <= 0) return false; state.at -= 1; return true;
      case 'leave': state.at = -1; return true;
    }

    return false;
  });

  return state;
};

describe('Arrows walk into the rows a block draws itself (RULES C8, Q9)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chosen.clear();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('Up from the block below picks the last row and leaves no block selected', () => {
    const db = block('db', false);
    const rows = rowsOf(db);
    const h = harness([ block('above'), db, block('below') ]);

    chosen.add('below');
    expect(h.keys.dispatch(key({ key: 'ArrowUp' }))).toBe(true);

    expect(rows.at).toBe(2);
    expect([ ...chosen ]).toEqual([]);
    expect(h.modules.BlockSelection.navigateTo).not.toHaveBeenCalled();
  });

  it('Up selects the block itself when it has no rows to pick', () => {
    const db = block('db', false);
    const h = harness([ block('above'), db, block('below') ]);

    chosen.add('below');
    h.keys.dispatch(key({ key: 'ArrowUp' }));

    expect(db.onNavigationStep).toHaveBeenCalledWith('enter-last');
    expect([ ...chosen ]).toEqual([ 'db' ]);
  });

  it('Down from the selected block picks its first row', () => {
    const db = block('db', false);
    const rows = rowsOf(db);
    const h = harness([ block('above'), db, block('below') ]);

    chosen.add('db');
    expect(h.keys.dispatch(key({ key: 'ArrowDown' }))).toBe(true);

    expect(rows.at).toBe(0);
    expect([ ...chosen ]).toEqual([]);
  });

  it('Down from the block above selects the block, not a row', () => {
    const db = block('db', false);
    const rows = rowsOf(db);
    const h = harness([ block('above'), db, block('below') ]);

    chosen.add('above');
    h.keys.dispatch(key({ key: 'ArrowDown' }));

    expect([ ...chosen ]).toEqual([ 'db' ]);
    expect(rows.at).toBe(-1);
  });

  it('Up and Down then step through the rows, one at a time', () => {
    const db = block('db', false);
    const rows = rowsOf(db);
    const h = harness([ block('above'), db, block('below') ]);

    chosen.add('below');
    h.keys.dispatch(key({ key: 'ArrowUp' }));
    const up = key({ key: 'ArrowUp' });

    expect(h.keys.dispatch(up)).toBe(true);
    expect(up.defaultPrevented).toBe(true);
    expect(rows.at).toBe(1);
    h.keys.dispatch(key({ key: 'ArrowDown' }));
    expect(rows.at).toBe(2);
    expect([ ...chosen ]).toEqual([]);
  });

  it('Up from the first row drops the pick and selects the block', () => {
    const db = block('db', false);
    const rows = rowsOf(db);
    const h = harness([ block('above'), db, block('below') ]);

    chosen.add('db');
    h.keys.dispatch(key({ key: 'ArrowDown' }));
    h.keys.dispatch(key({ key: 'ArrowUp' }));

    expect(rows.at).toBe(-1);
    expect([ ...chosen ]).toEqual([ 'db' ]);
  });

  it('Down from the last row drops the pick and selects the block after', () => {
    const db = block('db', false);
    const rows = rowsOf(db);
    const h = harness([ block('above'), db, block('below') ]);

    chosen.add('below');
    h.keys.dispatch(key({ key: 'ArrowUp' }));
    h.keys.dispatch(key({ key: 'ArrowDown' }));

    expect(rows.at).toBe(-1);
    expect([ ...chosen ]).toEqual([ 'below' ]);
  });

  it('Down from the last row keeps the pick when nothing follows the block', () => {
    const db = block('db', false);
    const rows = rowsOf(db);
    const h = harness([ block('above'), db ]);

    chosen.add('db');
    h.keys.dispatch(key({ key: 'ArrowDown' }));
    h.keys.dispatch(key({ key: 'ArrowDown' }));
    h.keys.dispatch(key({ key: 'ArrowDown' }));

    expect(h.keys.dispatch(key({ key: 'ArrowDown' }))).toBe(true);
    expect(rows.at).toBe(2);
    expect([ ...chosen ]).toEqual([]);
  });

  it('leaves the key alone once the block dropped the pick itself (Escape, a click in a cell)', () => {
    const db = block('db', false);
    const rows = rowsOf(db);
    const h = harness([ block('above'), db, block('below') ]);

    chosen.add('below');
    h.keys.dispatch(key({ key: 'ArrowUp' }));
    rows.at = -1;
    db.onNavigationStep.mockClear();

    expect(h.keys.dispatch(key({ key: 'ArrowUp' }))).toBe(false);
    expect(db.onNavigationStep).not.toHaveBeenCalledWith('previous');
    expect([ ...chosen ]).toEqual([]);
    expect(h.keys.dispatch(key({ key: 'ArrowUp' }))).toBe(false);
  });

  it('drops the pick when a caret took over', () => {
    const above = block('above');
    const db = block('db', false);
    const rows = rowsOf(db);
    const h = harness([ above, db, block('below') ]);

    chosen.add('below');
    h.keys.dispatch(key({ key: 'ArrowUp' }));
    const input = above.holder.querySelector<HTMLElement>('[contenteditable]');

    input?.focus();

    expect(h.keys.dispatch(key({ key: 'ArrowDown' }))).toBe(false);
    expect(rows.at).toBe(-1);
  });

  it('leaves other keys to the block while it holds the pick', () => {
    const db = block('db', false);
    const rows = rowsOf(db);
    const h = harness([ block('above'), db, block('below') ]);

    chosen.add('below');
    h.keys.dispatch(key({ key: 'ArrowUp' }));

    expect(h.keys.dispatch(key({ key: 'Escape' }))).toBe(false);
    expect(h.keys.dispatch(key({ key: 'Backspace' }))).toBe(false);
    expect(rows.at).toBe(2);
  });
});
