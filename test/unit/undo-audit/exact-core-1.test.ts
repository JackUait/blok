import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, P, settle, type Booted } from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/** A host block tune that stores data, so tune changes can be undone. */
class MarkTune {
  public static isTune = true;
  private data: { on: boolean };

  constructor({ data }: { data?: { on: boolean } }) {
    this.data = data ?? { on: false };
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): { on: boolean } {
    return this.data;
  }
}

const TUNE_CONFIG = { tools: { ...ALL_TOOLS, mark: MarkTune }, tunes: ['mark'] };

const OUT = P('out', 'outside');
const kids = (parent?: string): OutputBlockData[] => [P('c1', 'first', parent), P('c2', 'second', parent)];

const DB_DATA = {
  title: 'Tasks',
  schema: [{ id: 'prop-title', name: 'Title', type: 'title', position: 'a0' }],
  views: [{ id: 'view-1', name: 'List', type: 'list', position: 'a0', sorts: [], filters: [], visibleProperties: ['prop-title'] }],
  activeViewId: 'view-1',
};

/** Every context holds children c1, c2 under `box` (the root for 'top') and a root block `out`. */
const CTX: Record<string, () => OutputBlockData[]> = {
  top: () => [...kids(), OUT],
  toggle: () => [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2'] }, ...kids('box'), OUT],
  callout: () => [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', 'c2'] },
    ...kids('box'),
    OUT,
  ],
  column: () => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1', 'c2'] },
    ...kids('box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    OUT,
  ],
  tab: () => [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
    { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['c1', 'c2'] },
    ...kids('box'),
    { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
    P('y', 'beta body', 'tab2'),
    OUT,
  ],
  'header-toggle': () => [
    { id: 'box', type: 'header', data: { text: 'Head', level: 2, isToggleable: true, isOpen: true }, content: ['c1', 'c2'] },
    ...kids('box'),
    OUT,
  ],
  'list-nested': () => [
    { id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: ['c1', 'c2'] },
    { id: 'c1', type: 'list', data: { text: 'first', style: 'unordered', depth: 1 }, parent: 'box' },
    { id: 'c2', type: 'list', data: { text: 'second', style: 'unordered', depth: 1 }, parent: 'box' },
    OUT,
  ],
  'table-cell': () => [
    {
      id: 'box',
      type: 'table',
      data: { withHeadings: false, content: [[{ blocks: ['c1'] }, { blocks: ['c2'] }]] },
      content: ['c1', 'c2'],
    },
    ...kids('box'),
    OUT,
  ],
  'database-row-page': () => [
    { id: 'db', type: 'database', data: DB_DATA, content: ['box', 'row2'] },
    { id: 'box', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { 'prop-title': 'Card one' } }, content: ['c1', 'c2'] },
    ...kids('box'),
    { id: 'row2', type: 'database-row', parent: 'db', data: { position: 'a1', properties: { 'prop-title': 'Card two' } } },
    OUT,
  ],
};

type Fn = (...a: unknown[]) => unknown;

describe('CORE part 1: insert, update and delete undo exactly', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  const boot = async (blocks: OutputBlockData[], config = TUNE_CONFIG): Promise<Booted> => {
    booted = await bootExact(blocks, config);

    return booted;
  };
  const api = (b: Booted): Record<string, Fn> => b.editor.blocks as unknown as Record<string, Fn>;
  const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> => await api(b)[method](...args);
  const indexOf = (b: Booted, id: string): number => api(b).getBlockIndex(id) as number;
  const savedIds = async (b: Booted): Promise<string[]> => (await b.editor.save()).blocks.map(block => block.id ?? '');

  exactIt('CORE-1 blocks.insert at a root index', async () => {
    const b = await boot([P('a', 'one'), P('b', 'two')]);

    const { after } = await expectExactUndo(b, () => {
      api(b).insert('paragraph', { text: 'new' }, {}, 1, false, false, 'n1');
    });

    expect(after.saved).toHaveLength(3);
  });

  exactIt('CORE-1 blocks.insert at a root index with focus', async () => {
    const b = await boot([P('a', 'one'), P('b', 'two')]);

    const { after } = await expectExactUndo(b, () => {
      api(b).insert('paragraph', { text: 'new' }, {}, 1, true, false, 'n1');
    });

    expect(after.saved).toHaveLength(3);
  });

  for (const ctx of ['toggle', 'callout', 'column', 'list-nested']) {
    exactIt(`CORE-2 blocks.insert at an index between two children (${ctx})`, async () => {
      const b = await boot(CTX[ctx]());

      const { after } = await expectExactUndo(b, () => {
        api(b).insert(ctx === 'list-nested' ? 'list' : 'paragraph', ctx === 'list-nested' ? { text: 'n', style: 'unordered' } : { text: 'n' }, {}, indexOf(b, 'c1') + 1, false, false, 'n1');
      });

      expect(JSON.stringify(after.saved)).toContain('"n1"');
    });
  }

  for (const ctx of ['toggle', 'callout', 'column', 'tab']) {
    exactIt(`CORE-3 blocks.insert with a named parent (${ctx})`, async () => {
      const b = await boot(CTX[ctx]());

      await expectExactUndo(b, () => {
        api(b).insert('paragraph', { text: 'n' }, {}, undefined, false, false, 'n1', undefined, 'api', 'box');
      });

      expect(b.editor.module.blockManager.getBlockById('n1')).toBeUndefined();
    });
  }

  exactIt('CORE-4 non-replace insert after a column child inherits the column', async () => {
    const b = await boot(CTX.column());

    const { after } = await expectExactUndo(b, () => {
      api(b).insert('paragraph', { text: 'n' }, {}, indexOf(b, 'c2') + 1, false, false, 'n1');
    });

    expect(after.saved).toContainEqual(expect.objectContaining({ id: 'n1', parent: 'box' }));
  });

  exactIt('CORE-6 insertInsideParent under a toggle heading', async () => {
    const b = await boot(CTX['header-toggle']());

    const { after } = await expectExactUndo(b, () => {
      api(b).insertInsideParent('box', indexOf(b, 'c2') + 1, { text: 'np' }, undefined, { id: 'n1' });
    });

    expect(after.saved).toContainEqual(expect.objectContaining({ id: 'n1', parent: 'box' }));
  });

  for (const ctx of ['table-cell', 'database-row-page']) {
    exactIt(`CORE-7 insertInsideParent into a self-placing parent (${ctx})`, async () => {
      const b = await boot(CTX[ctx]());

      // Redo opens the row page; Notion keeps row pages out of undo (notion-run case 9).
      const { after } = await expectExactUndo(b, () => {
        api(b).insertInsideParent('box', indexOf(b, 'c1') + 1, { text: 'x' }, undefined, { id: 'n1' });
      }, { dataOnly: ctx === 'database-row-page' });

      expect(after.saved).toContainEqual(expect.objectContaining({ id: 'n1', parent: 'box' }));
    });
  }

  exactIt('CORE-7 insertInsideParent into an open database row page (database-row-page, open)', async () => {
    const b = await boot(CTX['database-row-page']());

    (api(b).getById('db') as { call: Fn }).call('openRow', { rowId: 'box' });
    const { after } = await expectExactUndo(b, () => {
      api(b).insertInsideParent('box', indexOf(b, 'c1') + 1, { text: 'x' }, undefined, { id: 'n1' });
    });

    expect(after.saved).toContainEqual(expect.objectContaining({ id: 'n1', parent: 'box' }));
  });

  for (const tool of ['callout', 'column_list', 'tabs']) {
    exactIt(`CORE-8 insert a container that seeds children: ${tool} (top)`, async () => {
      const b = await boot(CTX.top());

      const { after } = await expectExactUndo(b, () => {
        api(b).insert(tool, {}, {}, 1, false, false, 'co1');
      });

      expect(after.saved.length).toBeGreaterThan(4);
    });

    exactIt(`CORE-8 insert a container that seeds children: ${tool} (toggle)`, async () => {
      const b = await boot(CTX.toggle());

      const { after } = await expectExactUndo(b, () => {
        api(b).insert(tool, {}, {}, undefined, false, false, 'co1', undefined, 'api', 'box');
      });

      expect(after.saved).toContainEqual(expect.objectContaining({ id: 'co1', parent: 'box' }));
    });
  }

  exactIt('CORE-9 insertAt with tunes (top)', async () => {
    const b = await boot(CTX.top());

    const { after } = await expectExactUndo(b, () => {
      api(b).insertAt('paragraph', { text: 't' }, { parentId: null, position: 'end', id: 'n1', tunes: { mark: { on: true } } });
    });

    expect(after.saved).toContainEqual(expect.objectContaining({ id: 'n1', tunes: { mark: { on: true } } }));
  });

  exactIt('CORE-9 insertInsideParent with tunes (toggle)', async () => {
    const b = await boot(CTX.toggle());

    const { after } = await expectExactUndo(b, () => {
      api(b).insertInsideParent('box', indexOf(b, 'c2') + 1, { text: 't' }, undefined, { id: 'n1', tunes: { mark: { on: true } } });
    });

    expect(after.saved).toContainEqual(expect.objectContaining({ id: 'n1', tunes: { mark: { on: true } } }));
  });

  exactIt('CORE-9 blocks.insert with tunes (top)', async () => {
    const b = await boot(CTX.top());

    const { after } = await expectExactUndo(b, () => {
      api(b).insert('paragraph', { text: 't' }, {}, 1, false, false, 'n1', { mark: { on: true } });
    });

    expect(after.saved).toContainEqual(expect.objectContaining({ id: 'n1', tunes: { mark: { on: true } } }));
  });

  for (const ctx of ['top', 'toggle', 'callout']) {
    exactIt(`CORE-11 insertMany of a toggle with its own child (${ctx})`, async () => {
      const b = await boot(CTX[ctx]());
      const parent = ctx === 'top' ? {} : { parent: 'box' };

      const { after } = await expectExactUndo(b, () => {
        api(b).insertMany([
          { id: 't', type: 'toggle', data: { text: 'T', isOpen: true }, content: ['k'], ...parent },
          { id: 'k', type: 'paragraph', data: { text: 'kid' }, parent: 't' },
        ], indexOf(b, 'c1') + 1);
      });

      expect(after.saved).toContainEqual(expect.objectContaining({ id: 'k', parent: 't' }));
    });
  }

  exactIt('CORE-11 insertMany of a callout that seeds a child (top)', async () => {
    const b = await boot(CTX.top());

    const { after } = await expectExactUndo(b, () => {
      api(b).insertMany([{ id: 'co', type: 'callout', data: {} }], 1);
    });

    expect(after.saved).toContainEqual(expect.objectContaining({ id: 'co' }));
  });

  for (const ctx of ['toggle', 'callout', 'column', 'table-cell']) {
    exactIt(`CORE-12 insertMany into an existing parent (${ctx})`, async () => {
      const b = await boot(CTX[ctx]());

      const { after } = await expectExactUndo(b, () => {
        api(b).insertMany([{ id: 'm1', type: 'paragraph', data: { text: 'm1' }, parent: 'box' }], indexOf(b, 'c1') + 1);
      });

      expect(after.saved).toContainEqual(expect.objectContaining({ id: 'm1', parent: 'box' }));
    });
  }

  exactIt('CORE-15 blocks.insert with replace swaps one root block', async () => {
    const b = await boot(CTX.top());

    const { after } = await expectExactUndo(b, () => {
      api(b).insert('header', { text: 'H', level: 2 }, {}, 0, false, true, 'h1');
    });

    expect(after.saved.map(x => (x as { id: string }).id)).toEqual(['h1', 'c2', 'out']);
  });

  for (const ctx of ['toggle', 'callout', 'header-toggle']) {
    exactIt(`CORE-17 replace-insert a container that has children (${ctx})`, async () => {
      const b = await boot(CTX[ctx]());

      const { after } = await expectExactUndo(b, () => {
        api(b).insert('callout', {}, {}, indexOf(b, 'box'), false, true, 'nb');
      });

      expect(after.saved).toContainEqual(expect.objectContaining({ id: 'nb' }));
    });
  }

  /**
   * Undo picks the rows it brings back (database-undo-selection.integration.test.ts),
   * so the row starts picked, as on screen before a delete.
   */
  const pickListRow = async (b: Booted, rowId: string): Promise<void> => {
    (api(b).getById('db') as { call: Fn }).call('selectRows', [rowId]);
    await settle();
    b.editor.module.yjsManager.stopCapturing();
  };

  exactIt('CORE-18 replace-insert a database takes its rows (top)', async () => {
    const b = await boot(CTX['database-row-page']());

    const { after } = await expectExactUndo(b, () => {
      api(b).insert('paragraph', { text: 'x' }, {}, indexOf(b, 'db'), false, true, 'nx');
    });

    expect(after.saved.map(x => (x as { id: string }).id)).toEqual(['nx', 'out']);
  });

  exactIt('CORE-18 replace-insert a database row with a page body (database-row-page)', async () => {
    const b = await boot(CTX['database-row-page']());

    await pickListRow(b, 'box');
    const { after } = await expectExactUndo(b, () => {
      api(b).insert('paragraph', { text: 'x' }, {}, indexOf(b, 'box'), false, true, 'nx');
    });

    expect(after.saved).not.toContainEqual(expect.objectContaining({ id: 'c1' }));
  });

  exactIt('CORE-18 replace-insert a database row (database-row-page)', async () => {
    const b = await boot(CTX['database-row-page']());

    await pickListRow(b, 'row2');
    const { after } = await expectExactUndo(b, () => {
      api(b).insert('paragraph', { text: 'x' }, {}, indexOf(b, 'row2'), false, true, 'nx');
    });

    expect(after.saved).not.toContainEqual(expect.objectContaining({ id: 'row2' }));
  });

  for (const ctx of ['toggle', 'callout', 'column', 'tab', 'table-cell']) {
    exactIt(`CORE-19 replace-insert a nested child (${ctx})`, async () => {
      const b = await boot(CTX[ctx]());

      const { after } = await expectExactUndo(b, () => {
        api(b).insert('header', { text: 'H', level: 3 }, {}, indexOf(b, 'c1'), false, true, 'h1');
      });

      expect(after.saved).toContainEqual(expect.objectContaining({ id: 'h1', parent: 'box' }));
    });
  }

  for (const ctx of ['toggle', 'callout', 'column']) {
    exactIt(`CORE-20 BlockAPI.insertChild with replace (${ctx})`, async () => {
      const b = await boot(CTX[ctx]());

      const { after } = await expectExactUndo(b, () => {
        const box = api(b).getById('box') as { insertChild: Fn };

        box.insertChild({ text: 'r' }, { before: 'c1' }, 'paragraph', { replace: true, id: 'r1' });
      });

      expect(after.saved).toContainEqual(expect.objectContaining({ id: 'r1', parent: 'box' }));
    });
  }

  exactIt('CORE-21 blocks.update text of a cell paragraph (table-cell)', async () => {
    const b = await boot(CTX['table-cell']());

    const { after } = await expectExactUndo(b, () => call(b, 'update', 'c1', { text: 'changed' }).then(() => undefined));

    expect(JSON.stringify(after.saved)).toContain('changed');
  });

  const SET_DATA_CASES: Array<{ name: string; block: OutputBlockData; patch: Record<string, unknown> }> = [
    { name: 'header level', block: { id: 'z', type: 'header', data: { text: 'H', level: 2 } }, patch: { level: 3 } },
    { name: 'checklist checked', block: { id: 'z', type: 'list', data: { text: 'L', style: 'checklist', checked: false } }, patch: { checked: true } },
    { name: 'ordered list start', block: { id: 'z', type: 'list', data: { text: 'L', style: 'ordered' } }, patch: { start: 4 } },
    { name: 'code language', block: { id: 'z', type: 'code', data: { code: 'x = 1', language: 'plain text' } }, patch: { language: 'javascript' } },
  ];

  for (const ctx of ['top', 'toggle', 'callout', 'list-nested']) {
    // A list nested under a list item is a list item too.
    for (const c of SET_DATA_CASES.filter(item => ctx !== 'list-nested' || item.block.type === 'list')) {
      exactIt(`CORE-22 blocks.update ${c.name} (${ctx})`, async () => {
        const base = CTX[ctx]();
        const placed: OutputBlockData = ctx === 'top'
          ? c.block
          : { ...c.block, parent: 'box', data: { ...c.block.data, ...(ctx === 'list-nested' ? { depth: 1 } : {}) } };
        const blocks = ctx === 'top'
          ? [placed, ...base]
          : base.map(x => (x.id === 'box' ? { ...x, content: [...(x.content ?? []), 'z'] } : x)).concat(placed);
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, () => call(b, 'update', 'z', c.patch).then(() => undefined));

        expect(after.saved).toContainEqual(expect.objectContaining({ id: 'z', data: expect.objectContaining(c.patch) }));
      });
    }
  }

  exactIt('CORE-23 blocks.update clears a key (top)', async () => {
    const b = await boot([{ id: 'a', type: 'paragraph', data: { text: 'one', textColor: 'red' } }, OUT]);

    const { after } = await expectExactUndo(b, () => call(b, 'update', 'a', { textColor: undefined }).then(() => undefined));

    expect(JSON.stringify(after.saved[0])).not.toContain('textColor');
  });

  exactIt('CORE-23 blocks.update clears a key (callout)', async () => {
    const b = await boot([
      { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: 'blue' }, content: ['a'] },
      { id: 'a', type: 'paragraph', parent: 'box', data: { text: 'one', textColor: 'red' } },
      OUT,
    ]);

    const { after } = await expectExactUndo(b, () => call(b, 'update', 'a', { textColor: undefined }).then(() => undefined));

    expect(JSON.stringify(after.saved)).not.toContain('"red"');
  });

  for (const ctx of ['top', 'toggle']) {
    exactIt(`CORE-24 blocks.update with data and tunes together (${ctx})`, async () => {
      const b = await boot(CTX[ctx]());

      const { after } = await expectExactUndo(b, () => call(b, 'update', 'c1', { text: 'both' }, { mark: { on: true } }).then(() => undefined));

      expect(after.saved).toContainEqual(expect.objectContaining({ id: 'c1', data: { text: [{ text: 'both' }] }, tunes: { mark: { on: true } } }));
    });
  }

  exactIt('CORE-24 blocks.update of a tune that already has data (top)', async () => {
    const b = await boot([{ id: 'c1', type: 'paragraph', data: { text: 'first' }, tunes: { mark: { on: false } } }, OUT]);

    const { after } = await expectExactUndo(b, () => call(b, 'update', 'c1', undefined, { mark: { on: true } }).then(() => undefined));

    expect(after.saved[0]).toEqual(expect.objectContaining({ tunes: { mark: { on: true } } }));
  });

  for (const ctx of ['callout', 'toggle']) {
    exactIt(`CORE-25 blocks.update of a container with children (${ctx})`, async () => {
      const b = await boot(CTX[ctx]());
      const patch = ctx === 'callout' ? { backgroundColor: 'blue' } : { text: 'Renamed' };

      const { after } = await expectExactUndo(b, () => call(b, 'update', 'box', patch).then(() => undefined));

      expect(JSON.stringify(after.saved)).toContain(ctx === 'callout' ? '"blue"' : 'Renamed');
    });
  }

  exactIt('CORE-26 a derived update joins the step that wrote its source', async () => {
    const b = await boot([P('a', 'one'), OUT]);

    const { after } = await expectExactUndo(b, async () => {
      await call(b, 'update', 'a', { text: 'x' });
      // Close the step, so only derivedFrom can join the derived write to it.
      b.editor.module.yjsManager.stopCapturing();
      api(b).transactWithoutCapture(() => {
        void call(b, 'update', 'a', { textColor: 'red' });
      }, { derivedFrom: 'a', from: ['text'] });
    });

    expect(after.saved[0]).toEqual(expect.objectContaining({ data: { text: [{ text: 'x' }], textColor: 'red' } }));
  });

  exactIt('CORE-26 a derived update joins the step that wrote a plain source key', async () => {
    const b = await boot([P('a', 'one'), OUT]);

    const { after } = await expectExactUndo(b, async () => {
      await call(b, 'update', 'a', { backgroundColor: 'blue' });
      b.editor.module.yjsManager.stopCapturing();
      api(b).transactWithoutCapture(() => {
        void call(b, 'update', 'a', { textColor: 'red' });
      }, { derivedFrom: 'a', from: ['backgroundColor'] });
    });

    expect(after.saved[0]).toEqual(expect.objectContaining({ data: { text: [{ text: 'one' }], textColor: 'red', backgroundColor: 'blue' } }));
  });

  exactIt('CORE-28 deleting the only block leaves one default block, undone in one step', async () => {
    const b = await boot([P('a', 'only')]);

    const { after } = await expectExactUndo(b, () => call(b, 'delete', 0).then(() => undefined));

    // save() skips an empty paragraph; the model and the DOM hold the default block.
    expect(after.model.blocks).toHaveLength(1);
    expect(after.dom).toHaveLength(1);
    expect(await savedIds(b)).toEqual(['a']);
  });
});
