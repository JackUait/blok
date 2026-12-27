/**
 * Many blocks moved into a page at once must do what moving them one by one
 * does: the same tree, page, events and undo steps. And it must cost one
 * write, not one per block.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { BlockChanged } from '../../../../../src/components/events';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { destroy as destroyTooltip } from '../../../../../src/components/utils/tooltip';
import { Column } from '../../../../../src/tools/column';
import { ColumnList } from '../../../../../src/tools/column-list';
import { DatabaseTool } from '../../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../../src/tools/database-row';
import { ListItem } from '../../../../../src/tools/list';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Table } from '../../../../../src/tools/table';
import { ToggleItem } from '../../../../../src/tools/toggle';
import type { OutputBlockData } from '../../../../../types';

const cores: Core[] = [];

const quiet = async (): Promise<void> => {
  await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  for (const _ of [0, 1, 2]) {
    await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
  }
};

const hasMarkDestroyed = (value: unknown): value is { markDestroyed(): void } =>
  typeof value === 'object' && value !== null && 'markDestroyed' in value && typeof value.markDestroyed === 'function';
const hasDestroy = (value: unknown): value is { destroy(): void | Promise<void> } =>
  typeof value === 'object' && value !== null && 'destroy' in value && typeof value.destroy === 'function';

const boot = async (blocks: OutputBlockData[]): Promise<Core> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const core = new Core({
    holder, tabSync: false, dataModel: 'hierarchical', i18n: { locale: 'en' },
    tools: {
      paragraph: Paragraph, list: ListItem, toggle: ToggleItem, table: Table,
      column_list: ColumnList, column: Column, database: DatabaseTool, 'database-row': DatabaseRowTool,
    },
    data: { blocks: structuredClone(blocks) },
  });

  cores.push(core);
  await core.isReady;
  await quiet();
  core.moduleInstances.YjsManager.stopCapturing();

  return core;
};

const P = (id: string, parent?: string): OutputBlockData => ({
  id, type: 'paragraph', data: { text: id }, ...(parent !== undefined && { parent }),
});
const item = (id: string, parent?: string): OutputBlockData => ({
  id, type: 'list', data: { text: id, style: 'ordered' }, ...(parent !== undefined && { parent }),
});

const database = (body: string[] = []): OutputBlockData[] => [
  {
    id: 'db', type: 'database', content: ['row', 'row2'],
    data: {
      title: 'Tasks', schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }], activeViewId: 'v',
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }],
    },
  },
  { id: 'row', type: 'database-row', parent: 'db', ...(body.length > 0 && { content: body }), data: { title: 'Page', properties: { t: 'Page' }, position: 'a0' } },
  ...body.map((id) => P(id, 'row')),
  { id: 'row2', type: 'database-row', parent: 'db', data: { title: 'Other', properties: { t: 'Other' }, position: 'a1' } },
];

const toggle = (id: string, content: OutputBlockData[], parent?: string): OutputBlockData[] => [
  { id, type: 'toggle', content: content.filter((child) => child.parent === id).map((child) => child.id ?? ''), data: { text: id, isOpen: true }, ...(parent !== undefined && { parent }) },
  ...content,
];

const CASES: Array<{ name: string; blocks: OutputBlockData[]; roots: string[]; page?: string }> = [
  { name: 'every block above an empty page', blocks: [P('a'), P('b'), P('c'), ...database()], roots: ['a', 'b', 'c'] },
  { name: 'blocks on both sides of a page with a body', blocks: [P('a'), P('b'), ...database(['x', 'y']), P('c'), P('d'), P('e')], roots: ['a', 'b', 'c', 'e'] },
  { name: 'every other block', blocks: [P('a'), P('b'), P('c'), P('d'), P('e'), ...database(['x'])], roots: ['a', 'c', 'e'] },
  {
    name: 'toggles with children, and a child without its toggle',
    blocks: [
      ...toggle('t1', [P('t1a', 't1'), ...toggle('t2', [P('t2a', 't2'), P('t2b', 't2')], 't1')]),
      P('m'),
      ...toggle('t3', [P('t3a', 't3'), P('t3b', 't3'), P('t3c', 't3')]),
      ...database(),
    ],
    roots: ['t1', 'm', 't3b', 't3c'],
  },
  {
    name: 'nested list items',
    blocks: [
      P('z'), { ...item('l1'), content: ['l2', 'l4'] }, { ...item('l2', 'l1'), content: ['l3'] }, item('l3', 'l2'), item('l4', 'l1'), item('l5'), item('l6'),
      ...database(['x']), { ...item('l7'), content: ['l8'] }, item('l8', 'l7'), item('l9'), P('q'), item('l10'),
    ],
    roots: ['l1', 'l5', 'l6', 'l7', 'l9', 'l10'],
  },
  {
    name: 'columns and a table',
    blocks: [
      P('a'),
      { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
      { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['c1a'] }, P('c1a', 'c1'),
      { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['c2a'] }, P('c2a', 'c2'),
      { id: 'tb', type: 'table', content: ['k1', 'k2'], data: { withHeadings: false, content: [[{ blocks: ['k1'] }, { blocks: ['k2'] }]] } }, P('k1', 'tb'), P('k2', 'tb'),
      P('b'),
      ...database(),
    ],
    roots: ['a', 'cl', 'tb', 'b'],
  },
  { name: 'a page body into another page', blocks: database(['x', 'y', 'w']), roots: ['x', 'y'], page: 'row2' },
];

const FULL_TIME = /"(lastEditedAt|time)":\d+/g;

const shape = async (core: Core): Promise<{ saved: string; order: string[]; page: string[]; document: unknown }> => {
  const { BlockManager, YjsManager } = core.moduleInstances;
  const saved = await core.moduleInstances.API.methods.saver.save();

  return {
    saved: JSON.stringify(saved?.blocks).replace(FULL_TIME, ''),
    order: BlockManager.blocks.map((block) => `${block.id}<${block.parentId}[${block.contentIds.join()}]`),
    // The holders as drawn: where each sits, its indent and whether it shows.
    page: [...document.body.lastElementChild?.querySelectorAll<HTMLElement>('[data-blok-id]') ?? []].map((holder) => [
      holder.getAttribute('data-blok-id'),
      holder.parentElement?.closest('[data-blok-id]')?.getAttribute('data-blok-id'),
      holder.classList.contains('hidden'),
      holder.getAttribute('data-blok-depth'),
      holder.getAttribute('style'),
      holder.querySelector('[data-list-marker]')?.textContent,
    ].join('|')),
    document: YjsManager.toJSON().map(({ lastEditedAt: _edited, ...block }) => block),
  };
};

/** What the host hears, without the block objects. */
const listen = (core: Core): string[] => {
  const heard: string[] = [];

  core.moduleInstances.BlockManager['eventsDispatcher'].on(BlockChanged, ({ event }) => {
    const { target, ...detail } = event.detail as unknown as { target: { id: string } } & Record<string, unknown>;

    heard.push(`${event.type} ${target.id} ${JSON.stringify(detail)}`);
  });

  return heard;
};

const run = async (
  { blocks, roots, page = 'row' }: typeof CASES[number],
  move: (core: Core, ids: string[], page: string) => void
): Promise<unknown[]> => {
  document.body.innerHTML = '';
  const core = await boot(blocks);
  const heard = listen(core);
  const states: unknown[] = [await shape(core)];

  move(core, roots, page);
  states.push([...heard].filter((line) => line.startsWith('block-moved')));
  await quiet();
  states.push(await shape(core));

  for (const step of ['undo', 'redo', 'undo'] as const) {
    core.moduleInstances.YjsManager[step]();
    await quiet();
    states.push(step, await shape(core));
  }

  return states;
};

const oneByOne = (core: Core, ids: string[], page: string): void => {
  const { API, YjsManager } = core.moduleInstances;

  YjsManager.transactMoves(() => ids.forEach((id) => API.methods.blocks.moveTo(id, { parentId: page, position: 'end' })));
};

const together = (core: Core, ids: string[], page: string): void => {
  const { BlockManager } = core.moduleInstances;
  const roots = ids.flatMap((id) => BlockManager.getBlockById(id) ?? []);

  BlockManager.moveAllTo(roots, { parentId: page, afterId: BlockManager.getBlockById(page)?.contentIds.at(-1) ?? null });
};

describe('moving many blocks into a page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  });

  afterEach(async () => {
    for (const core of cores.splice(0)) {
      const modules: unknown[] = Object.values(core.moduleInstances);

      modules.filter(hasMarkDestroyed).forEach((module) => module.markDestroyed());
      await Promise.all(modules.filter(hasDestroy).map((module) => module.destroy()));
    }
    destroyTooltip();
    document.body.innerHTML = '';
    Reflect.deleteProperty(document, 'elementFromPoint');
    vi.restoreAllMocks();
  });

  it.each(CASES)('does what one move after another does: $name', async (example) => {
    const expected = await run(example, oneByOne);
    const actual = await run(example, together);

    expect(actual).toEqual(expected);
    expect(actual.at(-1)).toEqual(actual[0]);
  });

  it.each([['one by one', oneByOne], ['together', together]])('gives a flat list item no indent of its own behind a nested one, moved %s', async (_name, move) => {
    const core = await boot([
      P('z'), { ...item('l1'), content: ['l2'] }, item('l2', 'l1'), item('l3'), ...database(),
    ]);
    const { YjsManager } = core.moduleInstances;
    const before = await shape(core);

    move(core, ['l1', 'l3'], 'row');
    await quiet();
    const saved = await core.moduleInstances.API.methods.saver.save();

    expect(saved?.blocks.find(({ id }) => id === 'l3')?.data).not.toHaveProperty('depth', 1);
    YjsManager.undo();
    await quiet();
    expect(await shape(core)).toEqual(before);
  });

  it('writes the document and drops the caret a fixed number of times for a move, its undo and its redo', async () => {
    const writes = async (size: number): Promise<number[]> => {
      const ids = Array.from({ length: size }, (_, at) => `p${at}`);
      const core = await boot([...ids.map((id) => P(id)), ...database()]);
      const { BlockManager, BlockSelection, BlockSettings, YjsManager } = core.moduleInstances;
      const count = { value: 0 };
      const drops = vi.spyOn(Selection.prototype, 'removeAllRanges');

      YjsManager.onDocUpdate(() => {
        count.value++;
      });
      ids.flatMap((id) => BlockManager.getBlockById(id) ?? []).forEach((block) => BlockSelection.selectBlock(block));
      expect(BlockSettings.openMoveTo()).toBe(true);
      const option = await vi.waitFor(() => {
        const found = document.querySelector<HTMLElement>('[data-blok-testid="page-picker-option"]');

        if (found === null) throw new Error('picker not filled');

        return found;
      });

      option.click();
      const counts = [count.value];

      await quiet();
      expect(BlockManager.getBlockById('p0')?.parentId).toMatch(/^row/);

      count.value = 0;
      drops.mockClear();
      YjsManager.undo();
      counts.push(count.value, drops.mock.calls.length);
      await quiet();
      expect(BlockManager.getBlockById('p0')?.parentId).toBeNull();

      count.value = 0;
      drops.mockClear();
      YjsManager.redo();
      counts.push(count.value, drops.mock.calls.length);
      drops.mockRestore();

      return counts;
    };

    const few = await writes(5);

    expect(await writes(40)).toEqual(few);
  });

  it('searches the order of the blocks no more often for many blocks than for a few', async () => {
    const searches = async (size: number): Promise<number[]> => {
      const ids = Array.from({ length: size }, (_, at) => `p${at}`);
      const core = await boot([...ids.map((id) => P(id)), ...database()]);
      const { YjsManager } = core.moduleInstances;
      const search = vi.spyOn(DocumentStore.prototype, 'getPlacement');

      together(core, ids, 'row');
      await quiet();
      const counts = (['undo', 'redo'] as const).map((step) => {
        search.mockClear();
        YjsManager[step]();

        return search.mock.calls.length;
      });

      search.mockRestore();

      return counts;
    };

    // Both past the few that a replay checks one by one.
    expect(await searches(150)).toEqual(await searches(100));
  });

  it('saves no block that only moved, and still adds a key the document lost', async () => {
    const ids = ['p0', 'p1', 'p2'];
    const core = await boot([...ids.map((id) => P(id)), ...database()]);
    const { YjsManager } = core.moduleInstances;
    const save = vi.spyOn(Paragraph.prototype, 'save');
    const textOf = (id: string): unknown => (YjsManager.getBlockById(id)?.get('data') as Map<string, unknown> | undefined)?.has('text');

    together(core, ids, 'row');
    expect(save).not.toHaveBeenCalled();
    await quiet();

    YjsManager.undo();
    await quiet();
    // Not as a peer: the page would still be taking the change in during the move.
    YjsManager.transactWithoutCapture(() => {
      (YjsManager.getBlockById('p1')?.get('data') as Map<string, unknown> | undefined)?.delete('text');
    });
    expect(textOf('p1')).toBe(false);
    save.mockClear();
    together(core, ids, 'row');
    expect(save).toHaveBeenCalledTimes(1);
    await quiet();
    expect(textOf('p1')).toBe(true);
  });

  it('drops the browser selection and reads the scroll place before the first block moves back', async () => {
    const ids = ['p0', 'p1', 'p2'];
    const core = await boot([...ids.map((id) => P(id)), ...database()]);
    const { BlockManager, BlockSelection, YjsManager } = core.moduleInstances;

    BlockSelection.selectBlocks(ids.flatMap((id) => BlockManager.getBlockById(id) ?? []));
    // As a key press or a drag does: the undo selects these again.
    YjsManager.markBlocksBefore(ids);
    together(core, ids, 'row');
    BlockSelection.clearSelection();
    await quiet();
    window.getSelection()?.collapse(document.body, 0);

    const steps: string[] = [];
    const note = (step: string) => (): void => {
      steps.push(step);
    };
    const { removeAllRanges } = Selection.prototype;

    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => {
      steps.push('scroll');

      return 0;
    });
    vi.spyOn(Selection.prototype, 'removeAllRanges').mockImplementation(function (this: Selection) {
      steps.push('drop');
      removeAllRanges.call(this);
    });
    YjsManager.onDocUpdate(note('change'));
    YjsManager.undo(true);

    expect(BlockSelection.selectedBlocks.map(({ id }) => id)).toEqual(ids);
    expect(window.getSelection()?.rangeCount).toBe(0);
    expect(steps.lastIndexOf('drop')).toBeLessThan(steps.indexOf('change'));
    expect(steps.lastIndexOf('scroll')).toBeLessThan(steps.indexOf('change'));
    expect(steps).toContain('drop');
  });
});
