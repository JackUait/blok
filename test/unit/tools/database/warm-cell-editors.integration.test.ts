/** An editable database downloads the editors of its columns ahead of the first click. A reader never does. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { DatabaseTool } from '../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import { Paragraph } from '../../../../src/tools/paragraph';

const { warm } = vi.hoisted(() => ({ warm: vi.fn() }));

vi.mock('../../../../src/tools/database/cells/lazy-editors', async (original) => ({ ...await original<Record<string, unknown>>(), warmCellEditors: warm }));

interface TestEditor {
  isReady: Promise<unknown>;
  readOnly: { set: (state: boolean) => Promise<boolean> };
  destroy: () => void;
}

const state: { editor?: TestEditor; holder?: HTMLElement } = {};

const make = async (readOnly: boolean): Promise<TestEditor> => {
  const editor = new Blok({
    holder: state.holder,
    readOnly,
    dataModel: 'hierarchical',
    tools: { paragraph: Paragraph, database: DatabaseTool, 'database-row': DatabaseRowTool },
    data: {
      blocks: [{
        id: 'db',
        type: 'database',
        data: {
          schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }, { id: 'd', name: 'Due', type: 'date', position: 'a1' }],
          views: [{ id: 'v', name: 'View', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['d'] }],
          activeViewId: 'v',
        },
      }],
    },
  } as never) as unknown as TestEditor;

  state.editor = editor;
  await editor.isReady;

  return editor;
};

beforeEach(() => {
  vi.clearAllMocks();
  state.holder = document.createElement('div');
  document.body.appendChild(state.holder);
});

afterEach(() => {
  state.editor?.destroy();
  state.holder?.remove();
  vi.restoreAllMocks();
});

describe('the cell editors of a database', () => {
  it('are asked for by the columns of an editable database', async () => {
    await make(false);

    expect(warm).toHaveBeenCalledWith(['title', 'date']);
  });

  it('are not asked for while the page is read, but are when it turns editable', async () => {
    const editor = await make(true);

    expect(warm).not.toHaveBeenCalled();
    await editor.readOnly.set(false);
    expect(warm).toHaveBeenCalledWith(['title', 'date']);
  });
});
