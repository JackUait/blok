import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import type { Block } from '../../../../src/components/block';
import type { BlockSelection } from '../../../../src/components/modules/blockSelection';
import type { Paste } from '../../../../src/components/modules/paste';
import { Header } from '../../../../src/tools/header';
import { Paragraph } from '../../../../src/tools/paragraph';
import { DatabaseTool } from '../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import { Table } from '../../../../src/tools/table';
import { ToggleItem } from '../../../../src/tools/toggle';
import type { API, BlocksCutPastedPayload, OutputBlockData, OutputData } from '../../../../types';

/**
 * Linked views, relations, links to a heading, comments and forms name a block
 * by id. A block that is cut and pasted is moved, so they must still find it.
 */

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  on: (name: 'blocks:cutPasted', listener: (payload: BlocksCutPastedPayload) => void) => void;
  caret: API['caret'];
  blocks: API['blocks'];
  module: {
    blockManager: { blocks: Block[]; deleteSelectedBlocksAndInsertReplacement: () => Block | undefined; insert: (options: { id: string; tool: string; data: { text: string }; index: number }) => Block };
    blockSelection: BlockSelection;
    paste: Paste;
    yjsManager: { undo: () => void; redo: () => void; canUndo: () => boolean; beginGesture: (kind: 'discrete') => void };
  };
}

const quiet = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) {
    await new Promise(resolve => {
      setTimeout(() => requestAnimationFrame(() => resolve(undefined)), 0);
    });
  }
};

const VIEW = { type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] };

const doc = (): OutputBlockData[] => [
  { id: 'before', type: 'paragraph', data: { text: 'Before' } },
  {
    id: 'db',
    type: 'database',
    data: { schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }], views: [{ ...VIEW, id: 'v1', name: 'One', rowOrder: { r1: 'a0', r2: 'a1' } }, { ...VIEW, id: 'v2', name: 'Two', position: 'a1' }], activeViewId: 'v2' },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One' }, position: 'a0' }, content: ['inrow'] },
  { id: 'inrow', type: 'paragraph', parent: 'r1', data: { text: 'In the row' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two' }, position: 'a1' } },
  { id: 'head', type: 'header', data: { text: 'Plan', level: 2 } },
  { id: 'fold', type: 'toggle', data: { text: 'More' }, content: ['infold'] },
  { id: 'infold', type: 'paragraph', parent: 'fold', data: { text: 'Inside' } },
  { id: 'grid', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['cell'] }]] }, content: ['cell'] },
  { id: 'cell', type: 'paragraph', parent: 'grid', data: { text: 'Cell' } },
];
const here = (): OutputBlockData[] => [{ id: 'before', type: 'paragraph', data: { text: 'Here' } }];
const moved = ['db', 'r1', 'inrow', 'r2', 'head', 'fold', 'infold', 'grid', 'cell'];

const open: { editor: TestEditor; holder: HTMLElement }[] = [];

const make = async (blocks: OutputBlockData[] = doc()): Promise<TestEditor> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const editor = new Blok({
    holder,
    dataModel: 'hierarchical',
    tools: { paragraph: Paragraph, header: Header, toggle: ToggleItem, database: DatabaseTool, 'database-row': DatabaseRowTool, table: Table },
    data: { blocks },
  } as never) as unknown as TestEditor;

  open.push({ editor, holder });
  await editor.isReady;
  await quiet();

  return editor;
};

const take = async ({ module }: TestEditor, ids: string[], cut: boolean): Promise<Map<string, string>> => {
  const written = new Map<string, string>();

  module.blockManager.blocks.filter((block) => ids.includes(block.id)).forEach((block) => module.blockSelection.selectBlock(block));
  await module.blockSelection.copySelectedBlocks({
    preventDefault: () => undefined,
    clipboardData: { setData: (type: string, value: string): void => void written.set(type, value) },
  } as unknown as ClipboardEvent, { cut });
  if (cut) {
    module.yjsManager.beginGesture('discrete');
    module.blockManager.deleteSelectedBlocksAndInsertReplacement();
  }
  module.blockSelection.clearSelection();
  await quiet();

  return written;
};

const all = ['db', 'head', 'fold', 'grid'];

const paste = async (editor: TestEditor, written: Map<string, string>): Promise<void> => {
  editor.module.yjsManager.beginGesture('discrete');
  editor.caret.setToBlock('before', 'end');
  await editor.module.paste.processDataTransfer({
    getData: (type: string) => written.get(type) ?? '',
    types: [...written.keys()],
    files: [] as unknown as FileList,
  } as unknown as DataTransfer);
  await quiet();
};

const saved = async (editor: TestEditor): Promise<OutputBlockData[]> => (await editor.save()).blocks;
const idsOf = (blocks: OutputBlockData[]): (string | undefined)[] => blocks.map((block) => block.id);
const databases = (blocks: OutputBlockData[]): OutputBlockData[] => blocks.filter((block) => block.type === 'database');
const viewsOf = (block: OutputBlockData | undefined): string[] => (block?.data as { views: { id: string }[] }).views.map((view) => view.id);

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  open.splice(0).forEach(({ editor, holder }) => {
    editor.destroy();
    holder.remove();
  });
});

describe('ids of blocks that are cut and pasted', () => {
  it('a paste after a cut keeps every id, those of views too', async () => {
    const editor = await make();
    const was = await saved(editor);

    await paste(editor, await take(editor, all, true));

    const now = await saved(editor);

    expect([...idsOf(now)].sort()).toEqual(['before', ...moved].sort());
    expect(databases(now)[0]?.data).toEqual(databases(was)[0]?.data);
  });

  it('a paste into another editor gets new ids, and undo of the cut brings the old ones back', async () => {
    const editor = await make();
    const was = await saved(editor);
    const written = await take(editor, all, true);
    const other = await make(here());

    await paste(other, written);
    expect(databases(await saved(other))).toHaveLength(1);
    expect(viewsOf(databases(await saved(other))[0])).not.toEqual(expect.arrayContaining(['v1']));

    editor.module.yjsManager.undo();
    await quiet();
    expect(await saved(editor)).toEqual(was);

    const both = [...idsOf(await saved(editor)), ...idsOf(await saved(other))].filter((id) => id !== 'before');

    expect(new Set(both).size).toBe(both.length);
  });

  it('a paste into another document of the same editor gets new ids', async () => {
    const editor = await make();
    const written = await take(editor, all, true);

    await editor.blocks.render({ blocks: here() });
    await quiet();
    await paste(editor, written);

    const now = await saved(editor);

    expect(databases(now)).toHaveLength(1);
    expect(idsOf(now).filter((id) => moved.includes(id ?? ''))).toEqual([]);
  });

  it('a second paste gets new ids', async () => {
    const editor = await make();
    const written = await take(editor, all, true);

    await paste(editor, written);
    await paste(editor, written);

    const now = await saved(editor);
    const copy = databases(now).find((block) => block.id !== 'db');

    expect(new Set(idsOf(now)).size).toBe(1 + 2 * moved.length);
    expect(databases(now)).toHaveLength(2);
    expect(viewsOf(copy)).not.toEqual(expect.arrayContaining(['v1']));
  });

  it('a paste after a copy gets new ids', async () => {
    const editor = await make();
    const written = await take(editor, all, false);

    editor.module.yjsManager.beginGesture('discrete');
    editor.module.blockManager.blocks.filter((block) => all.includes(block.id)).forEach((block) => editor.module.blockSelection.selectBlock(block));
    editor.module.blockManager.deleteSelectedBlocksAndInsertReplacement();
    await quiet();
    await paste(editor, written);

    const now = await saved(editor);

    expect(databases(now)).toHaveLength(1);
    expect(idsOf(now).filter((id) => moved.includes(id ?? ''))).toEqual([]);
  });

  it('a paste after undo of the cut gets new ids', async () => {
    const editor = await make();
    const written = await take(editor, all, true);

    editor.module.yjsManager.undo();
    await quiet();
    expect(idsOf(await saved(editor))).toEqual(expect.arrayContaining(moved));

    await paste(editor, written);
    const now = await saved(editor);

    expect(new Set(idsOf(now)).size).toBe(1 + 2 * moved.length);
    expect(databases(now)).toHaveLength(2);
  });

  it('one id in use gives the whole paste new ones', async () => {
    const editor = await make();
    const written = await take(editor, all, true);

    editor.module.blockManager.insert({ id: 'r2', tool: 'paragraph', data: { text: 'Taken' }, index: 1 });
    await quiet();
    await paste(editor, written);

    const now = await saved(editor);

    expect(JSON.stringify(now.find((block) => block.id === 'r2')?.data)).toContain('Taken');
    expect(idsOf(now).filter((id) => moved.includes(id ?? ''))).toEqual(['r2']);
    expect(new Set(idsOf(now)).size).toBe(now.length);
  });

  it('undo and redo of the paste and of the cut never show an id twice', async () => {
    const editor = await make();
    const was = await saved(editor);

    await paste(editor, await take(editor, all, true));
    const pasted = await saved(editor);
    const step = async (act: 'undo' | 'redo'): Promise<OutputBlockData[]> => {
      editor.module.yjsManager[act]();
      await quiet();
      const now = await saved(editor);

      expect(new Set(idsOf(now)).size).toBe(now.length);
      expect(editor.module.blockManager.blocks.map((block) => block.id).sort()).toEqual([...idsOf(now)].sort());

      return now;
    };

    expect(idsOf(await step('undo'))).toEqual(['before']);
    expect(await step('undo')).toEqual(was);
    expect(idsOf(await step('redo'))).toEqual(['before']);
    expect(await step('redo')).toEqual(pasted);
    expect(idsOf(await step('undo'))).toEqual(['before']);
    expect(await step('undo')).toEqual(was);
  });

  it('a paste after undo of the first paste gets new ids, so undo of the cut meets none of them', async () => {
    const editor = await make();
    const written = await take(editor, all, true);

    await paste(editor, written);
    editor.module.yjsManager.undo();
    await quiet();
    await paste(editor, written);

    const now = await saved(editor);

    expect(databases(now)).toHaveLength(1);
    expect(idsOf(now).filter((id) => moved.includes(id ?? ''))).toEqual([]);

    editor.module.yjsManager.undo();
    await quiet();
    expect(editor.module.yjsManager.canUndo()).toBe(true);
    editor.module.yjsManager.undo();
    await quiet();

    const back = await saved(editor);

    expect([...idsOf(back)].sort()).toEqual(['before', ...moved].sort());
  });
});

describe('what the host hears of a cut that is pasted under new ids', () => {
  const listen = (editor: TestEditor): BlocksCutPastedPayload[] => {
    const heard: BlocksCutPastedPayload[] = [];

    editor.on('blocks:cutPasted', (payload) => heard.push(payload));

    return heard;
  };

  it('names every block and every view, old to new', async () => {
    const editor = await make();
    const written = await take(editor, all, true);
    const other = await make(here());
    const heard = listen(other);

    await paste(other, written);

    const now = await saved(other);
    const [database] = databases(now);

    expect(heard).toHaveLength(1);
    expect(heard[0].cut).toBe((JSON.parse(written.get('application/x-blok') ?? '[]') as { cut: string }[])[0].cut);
    expect(Object.keys(heard[0].blocks).sort()).toEqual([...moved].sort());
    expect(Object.values(heard[0].blocks).sort()).toEqual(idsOf(now).filter((id) => id !== 'before').sort());
    expect(heard[0].blocks.db).toBe(database.id);
    expect(now.find((block) => block.id === heard[0].blocks.inrow)?.parent).toBe(heard[0].blocks.r1);
    expect(heard[0].views).toEqual({ db: { v1: viewsOf(database)[0], v2: viewsOf(database)[1] } });
  });

  it('names the same cut again for a second paste', async () => {
    const editor = await make();
    const written = await take(editor, all, true);
    const other = await make(here());
    const heard = listen(other);

    await paste(other, written);
    await paste(other, written);

    expect(heard).toHaveLength(2);
    expect(heard[1].cut).toBe(heard[0].cut);
    expect(heard[1].blocks.db).not.toBe(heard[0].blocks.db);
  });

  it('says nothing for a copy, or for a cut that keeps its ids', async () => {
    const editor = await make();
    const heard = listen(editor);
    const written = await take(editor, all, false);
    const other = await make(here());
    const heardThere = listen(other);

    await paste(other, written);
    await paste(editor, await take(editor, all, true));

    expect(heardThere).toEqual([]);
    expect(heard).toEqual([]);
  });

  it('a listener that throws does not stop the paste', async () => {
    const editor = await make();
    const written = await take(editor, all, true);
    const other = await make(here());

    other.on('blocks:cutPasted', () => {
      throw new Error('host');
    });
    await paste(other, written);

    expect(databases(await saved(other))).toHaveLength(1);
  });
});
