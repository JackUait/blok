import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { Paragraph } from '../../../../src/tools/paragraph';
import { DatabaseTool } from '../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import { PopoverRegistry } from '../../../../src/components/utils/popover/popover-registry';
import type { API, OutputBlockData, OutputData } from '../../../../types';
import type { DatabaseData, DatabaseViewConfig } from '../../../../src/tools/database/types';

/**
 * notion-motion.md Round 92 §1 #4: View settings › Group lists each group with a drag handle, and the groups reorder
 * there. The move writes what a board column drag writes, as one undo step.
 */
interface TestEditor {
  isReady: Promise<unknown>;
  save(): Promise<OutputData>;
  destroy(): void;
  history: API['history'];
}

let editor: Blok | undefined;
let holder: HTMLDivElement | undefined;

const NO_VALUE = '__blok-no-value-group__';

const quiet = async (): Promise<void> => {
  await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  for (let frame = 0; frame < 3; frame++) {
    await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
  }
  await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
};

// The select tests keep a row with no stage, so the board draws its "No Stage" column.
const doc = (view: Partial<DatabaseViewConfig> = {}): OutputBlockData[] => [
  {
    id: 'db', type: 'database', content: ['r1', 'r2'],
    data: {
      schema: [
        { id: 't', name: 'Name', type: 'title', position: 'a0' },
        { id: 'st', name: 'Stage', type: 'select', position: 'a1', config: { options: [
          { id: 'a', label: 'Alpha', color: 'blue', position: 'a0' },
          { id: 'b', label: 'Beta', color: 'green', position: 'a1' },
          { id: 'c', label: 'Gamma', color: 'red', position: 'a2' },
        ] } },
      ],
      views: [{
        id: 'v', name: 'Board', type: 'board', position: 'a0', filters: [], sorts: [], visibleProperties: [],
        groupBy: 'st', groupSettings: { sort: 'manual' }, ...view,
      }],
      activeViewId: 'v',
    },
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One', st: 'b' }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two' }, position: 'a1' } },
];

const make = async (blocks: OutputBlockData[]): Promise<TestEditor> => {
  let ready: TestEditor | undefined;

  editor = new Blok({
    holder, dataModel: 'hierarchical',
    tools: { paragraph: Paragraph, database: DatabaseTool, 'database-row': DatabaseRowTool },
    data: { blocks },
    onReady: (api) => { ready = api; },
  });
  await editor.isReady;
  await quiet();
  if (ready === undefined) throw new Error('editor did not expose its ready API');

  return ready;
};

const byTestId = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-blok-testid="${id}"]`);

const stopCapturing = (): void => {
  (editor as unknown as { module: { yjsManager: { stopCapturing: () => void } } }).module.yjsManager.stopCapturing();
};

const columns = (): string[] => [...(holder?.querySelectorAll('[data-blok-database-column][data-option-id]') ?? [])]
  .map((column) => column.getAttribute('data-option-id') ?? '');

const panelGroups = (): string[] => [...document.querySelectorAll('[data-blok-database-group-visibility-row]')]
  .map((row) => row.closest('[data-item-id]')?.getAttribute('data-item-id') ?? '');

const openGroupPage = async (): Promise<void> => {
  holder?.querySelector<HTMLElement>('[data-blok-testid="database-toolbar-settings"]')?.click();
  await quiet();
  byTestId('database-settings-group')?.click();
  await quiet();
};

const altArrow = (key: string, arrow: 'ArrowUp' | 'ArrowDown'): void => {
  byTestId(`database-group-list-handle-${key}`)?.dispatchEvent(new KeyboardEvent('keydown', { key: arrow, altKey: true, bubbles: true, cancelable: true }));
};

const viewOf = async (api: TestEditor): Promise<DatabaseViewConfig | undefined> =>
  ((await api.save()).blocks.find((b) => b.id === 'db')?.data as DatabaseData | undefined)?.views[0];

describe('View settings › Group: reorder groups by their handle (notion-motion.md Round 92 §1 #4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    holder?.remove();
    holder = undefined;
    PopoverRegistry.resetForTests();
    vi.restoreAllMocks();
  });

  // shots/notion db-group-reorder-in-menu.f1: a group with no value is its name in plain text; the options are pills.
  it('names the group with no value in plain text', async () => {
    await make(doc());
    await openGroupPage();
    const pill = (key: string): Element | null | undefined =>
      document.querySelector(`[data-item-id="${key}"] [data-blok-database-group-visibility-row]`)?.querySelector('[data-blok-database-option-pill]');

    expect(pill('a')).not.toBeNull();
    expect(pill('a')).toBeDefined();
    expect(pill(NO_VALUE)).toBeNull();
  });

  it('moves a group down on the board and in the list, and one undo puts it back', async () => {
    const api = await make(doc());

    expect(columns()).toEqual(['a', 'b', 'c', NO_VALUE]);
    await openGroupPage();
    stopCapturing();

    altArrow('a', 'ArrowDown');
    await quiet();

    expect(columns()).toEqual(['b', 'a', 'c', NO_VALUE]);
    expect(panelGroups()).toEqual(['b', 'a', 'c', NO_VALUE]);

    stopCapturing();
    api.history.undo();
    await quiet();

    expect(columns()).toEqual(['a', 'b', 'c', NO_VALUE]);
  });

  it('moves a group in the view\'s own order when it has one, and one undo puts it back', async () => {
    const api = await make(doc({ groupOrder: { c: 'a0V' } }));

    expect(columns()).toEqual(['a', 'c', 'b', NO_VALUE]);
    await openGroupPage();
    stopCapturing();

    altArrow('b', 'ArrowUp');
    await quiet();

    expect(columns()).toEqual(['a', 'b', 'c', NO_VALUE]);
    expect(Object.keys((await viewOf(api))?.groupOrder ?? {}).sort()).toEqual(['b', 'c']);

    stopCapturing();
    api.history.undo();
    await quiet();

    expect(columns()).toEqual(['a', 'c', 'b', NO_VALUE]);
  });

  it('moves a group past the no-value group', async () => {
    await make(doc());
    await openGroupPage();

    altArrow('c', 'ArrowDown');
    await quiet();

    expect(columns()).toEqual(['a', 'b', NO_VALUE, 'c']);
  });

  // dnd lab db-group-reorder-in-menu (USER 2026-12-27): Notion lists "No Stage" with a handle and lets it move.
  it('gives the no-value group a handle, moves it up on the board and in the list, and one undo puts it back', async () => {
    const api = await make(doc());

    await openGroupPage();
    const handle = byTestId(`database-group-list-handle-${NO_VALUE}`);

    expect(handle?.hasAttribute('data-fixed')).toBe(false);
    expect(handle?.getAttribute('aria-label')).not.toBeNull();
    stopCapturing();

    altArrow(NO_VALUE, 'ArrowUp');
    await quiet();

    expect(columns()).toEqual(['a', 'b', NO_VALUE, 'c']);
    expect(panelGroups()).toEqual(['a', 'b', NO_VALUE, 'c']);
    const position = (await viewOf(api))?.noValueGroupPosition;

    expect(position !== undefined && position > 'a1' && position < 'a2').toBe(true);

    stopCapturing();
    api.history.undo();
    await quiet();

    expect(columns()).toEqual(['a', 'b', 'c', NO_VALUE]);
    expect((await viewOf(api))?.noValueGroupPosition).toBeUndefined();
  });

  it('moves the no-value group to the top, before every option', async () => {
    const api = await make(doc());

    await openGroupPage();
    for (let step = 0; step < 3; step++) {
      altArrow(NO_VALUE, 'ArrowUp');
      await quiet();
    }

    expect(columns()).toEqual([NO_VALUE, 'a', 'b', 'c']);
    expect(panelGroups()).toEqual([NO_VALUE, 'a', 'b', 'c']);
    expect(((await viewOf(api))?.noValueGroupPosition ?? '') < 'a0').toBe(true);
  });

  it('places the no-value group among the view\'s own order keys', async () => {
    const api = await make(doc({ groupOrder: { c: 'a0V' } }));

    expect(columns()).toEqual(['a', 'c', 'b', NO_VALUE]);
    await openGroupPage();
    altArrow(NO_VALUE, 'ArrowUp');
    await quiet();

    expect(columns()).toEqual(['a', 'c', NO_VALUE, 'b']);
    const position = (await viewOf(api))?.noValueGroupPosition ?? '';

    expect(position > 'a0V' && position < 'a1').toBe(true);
  });

  it('loads a saved no-value place where it was left, and an old view without one keeps it last', async () => {
    await make(doc({ noValueGroupPosition: 'a0V' }));

    expect(columns()).toEqual(['a', NO_VALUE, 'b', 'c']);
    editor?.destroy();
    await make(doc());

    expect(columns()).toEqual(['a', 'b', 'c', NO_VALUE]);
  });

  it('moves the no-value group of a Status board and turns the sort to Manual', async () => {
    const status = doc({ groupSettings: { sort: 'descending' } });
    const db = status[0].data as DatabaseData;

    db.schema[1] = { id: 'st', name: 'Status', type: 'status', position: 'a1', config: { options: [
      { id: 'ns', label: 'Not started', position: 'a0', groupId: 'todo' },
      { id: 'ip', label: 'In progress', color: 'blue', position: 'a0', groupId: 'inProgress' },
      { id: 'dn', label: 'Done', color: 'green', position: 'a0', groupId: 'complete' },
    ] } };
    status[1].data = { properties: { t: 'One', st: 'ip' }, position: 'a0' };
    const api = await make(status);

    expect(columns()).toEqual(['dn', 'ip', 'ns', NO_VALUE]);
    await openGroupPage();
    altArrow(NO_VALUE, 'ArrowUp');
    await quiet();

    expect(columns()).toEqual(['dn', 'ip', NO_VALUE, 'ns']);
    expect(panelGroups()).toEqual(['dn', 'ip', NO_VALUE, 'ns']);
    expect((await viewOf(api))?.groupSettings?.sort).toBe('manual');
  });

  it('has no handles while the groups are sorted', async () => {
    await make(doc({ groupSettings: { sort: 'ascending' } }));
    await openGroupPage();

    expect(panelGroups().length).toBe(4);
    expect(byTestId('database-group-list-handle-a')).toBeNull();
  });

  it('a Descending Status board lists its groups with handles, and a move there turns the sort to Manual', async () => {
    const status = doc({ groupSettings: { sort: 'descending' } });
    const db = status[0].data as DatabaseData;

    db.schema[1] = { id: 'st', name: 'Status', type: 'status', position: 'a1', config: { options: [
      { id: 'ns', label: 'Not started', position: 'a0', groupId: 'todo' },
      { id: 'ip', label: 'In progress', color: 'blue', position: 'a0', groupId: 'inProgress' },
      { id: 'dn', label: 'Done', color: 'green', position: 'a0', groupId: 'complete' },
    ] } };
    status[1].data = { properties: { t: 'One', st: 'ip' }, position: 'a0' };
    status.splice(2, 1);
    (status[0].content as string[]).splice(1, 1);
    const api = await make(status);

    expect(columns()).toEqual(['dn', 'ip', 'ns']);
    await openGroupPage();
    altArrow('ns', 'ArrowUp');
    await quiet();

    expect(columns()).toEqual(['dn', 'ns', 'ip']);
    expect(byTestId('database-group-sort')?.textContent).toContain('Manual');
    expect((await viewOf(api))?.groupSettings?.sort).toBe('manual');
  });

  it('a Status group moved into another status group reorders this view only, in the list too, and one undo puts it back', async () => {
    const status = doc();
    const db = status[0].data as DatabaseData;

    db.schema[1] = { id: 'st', name: 'Status', type: 'status', position: 'a1', config: { options: [
      { id: 'ns', label: 'Not started', position: 'a0', groupId: 'todo' },
      { id: 'ip', label: 'In progress', color: 'blue', position: 'a0', groupId: 'inProgress' },
      { id: 'dn', label: 'Done', color: 'green', position: 'a0', groupId: 'complete' },
    ] } };
    db.views[0].groupSettings = undefined;
    status[1].data = { properties: { t: 'One', st: 'ip' }, position: 'a0' };
    status.splice(2, 1);
    (status[0].content as string[]).splice(1, 1);
    const api = await make(status);
    const schema = JSON.stringify(((await api.save()).blocks.find((b) => b.id === 'db')?.data as DatabaseData).schema);

    await openGroupPage();
    stopCapturing();

    altArrow('ns', 'ArrowDown');
    await quiet();

    expect(columns()).toEqual(['ip', 'ns', 'dn']);
    expect(panelGroups().filter((key) => key !== NO_VALUE)).toEqual(['ip', 'ns', 'dn']);
    // notion-motion.md Round 95 §1 #1: a Status drop turns the group sort to Manual.
    expect(byTestId('database-group-sort')?.textContent).toContain('Manual');
    expect((await viewOf(api))?.groupSettings?.sort).toBe('manual');
    expect(JSON.stringify(((await api.save()).blocks.find((b) => b.id === 'db')?.data as DatabaseData).schema)).toBe(schema);

    stopCapturing();
    api.history.undo();
    await quiet();

    expect(columns()).toEqual(['ns', 'ip', 'dn']);
    expect((await viewOf(api))?.groupSettings?.sort ?? 'ascending').toBe('ascending');
  });
});
