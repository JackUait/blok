import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import type { API, BlockAPI } from '../../../../types';
import type { DatabaseData } from '../../../../src/tools/database/types';
import { buildDatabase, destroyBuiltDatabases, makeDoc, rowSeed } from './structure-harness';

vi.mock('../../../../src/blok', () => ({
  Blok: class MockBlok {
    readonly isReady = Promise.resolve();

    save(): Promise<{ blocks: never[] }> {
      return Promise.resolve({ blocks: [] });
    }

    destroy(): void {}
  },
}));

const data = (): DatabaseData => ({
  schema: [
    { id: 'title', name: 'Name', type: 'title', position: 'a0' },
    { id: 'files', name: 'Files', type: 'files', position: 'a1' },
  ],
  views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['title', 'files'] }],
  activeViewId: 'v',
});

const seed = (): ReturnType<typeof makeDoc> => {
  const doc = makeDoc([
    { id: 'db', name: 'database', parentId: null, data: {} },
    rowSeed('r1', 'db', { properties: { title: 'Alpha' }, position: 'a0' }),
    rowSeed('r2', 'db', { properties: { title: 'Beta' }, position: 'a1' }),
  ]);

  (doc.api.tools.getBlockTools as ReturnType<typeof vi.fn>).mockReturnValue([{ name: 'image' }]);

  return doc;
};

const drop = (target: Element, clientY: number, file: File): DragEvent => {
  const event = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;

  Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files: [file] } });
  Object.defineProperty(event, 'clientY', { value: clientY });
  target.dispatchEvent(event);

  return event;
};

const photo = (): File => new File(['x'], 'landscape.jpg', { type: 'image/jpeg' });

// r6-notion-b items 20 and 21.
describe('a file dropped on a database view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    destroyBuiltDatabases();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('between rows: a new row named after the file, there, with the image as its first page block', () => {
    const doc = seed();
    const inStep = { now: false, imageInStep: false, pasteInStep: false };

    doc.transact.mockImplementation((fn: () => void) => {
      inStep.now = true;
      fn();
      inStep.now = false;
    });
    const insertAt = doc.api.blocks.insertAt as unknown as Mock<(name: string, ...rest: unknown[]) => BlockAPI | undefined>;
    const insert = insertAt.getMockImplementation();

    insertAt.mockImplementation((name: string, ...rest: unknown[]): BlockAPI | undefined => {
      if (name === 'image') inStep.imageInStep = inStep.now;
      const made = insert?.(name, ...rest);

      if (name === 'image' && made !== undefined) {
        vi.mocked(made.call).mockImplementation(() => {
          inStep.pasteInStep = inStep.now;
        });
      }

      return made;
    });
    const { el } = buildDatabase(doc, 'db', data());
    const row = el.querySelector('[data-blok-database-table-row][data-row-id="r2"]');
    const cell = row?.querySelector('[role="gridcell"][data-property-id="title"]');

    if (row === null || row === undefined || cell === null || cell === undefined) throw new Error('no row');
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: 100, width: 600, height: 40 }));
    const event = drop(cell, 110, photo());

    expect(event.defaultPrevented).toBe(true);
    const rows = doc.childrenOf('db');
    const added = rows.find((id) => id !== 'r1' && id !== 'r2') ?? '';

    expect(doc.row(added).properties.title).toBe('landscape');
    expect(doc.row(added).position > 'a0' && doc.row(added).position < 'a1').toBe(true);
    expect(doc.transact).toHaveBeenCalled();
    const [image] = doc.childrenOf(added);

    expect(doc.blocks.get(image)?.name).toBe('image');
    expect(doc.blocks.get(image)?.block.call).toHaveBeenCalledWith('onPaste', expect.objectContaining({ type: 'file', detail: { file: expect.any(File) } }));
    // The row, its image block and the image's file pick are one undo step.
    expect(inStep.imageInStep).toBe(true);
    expect(inStep.pasteInStep).toBe(true);
  });

  it('in a view with its own row order, the new row lands on the line in that order', () => {
    const doc = seed();
    const own = data();

    own.views[0] = { ...own.views[0], rowOrder: { r2: 'a0', r1: 'a1' } };
    const { el } = buildDatabase(doc, 'db', own);
    const shown = (): string[] => [...el.querySelectorAll('[data-blok-database-table-row]')].map((row) => row.getAttribute('data-row-id') ?? '');

    expect(shown()).toEqual(['r2', 'r1']);
    const row = el.querySelector('[data-blok-database-table-row][data-row-id="r1"]');
    const cell = row?.querySelector('[role="gridcell"][data-property-id="title"]');

    if (row === null || row === undefined || cell === null || cell === undefined) throw new Error('no row');
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: 100, width: 600, height: 40 }));
    drop(cell, 110, photo());
    const added = doc.childrenOf('db').find((id) => id !== 'r1' && id !== 'r2') ?? '';

    expect(shown()).toEqual(['r2', added, 'r1']);
  });

  it('on a Files cell: the file joins that cell, no row is made', async () => {
    const doc = seed();
    const uploadByFile = vi.fn(() => Promise.resolve({ url: 'https://cdn.test/landscape.jpg', fileName: 'landscape.jpg' }));

    (doc.api as unknown as { uploader: Partial<API['uploader']> }).uploader = { uploadByFile, isConfigured: () => true };
    const { el } = buildDatabase(doc, 'db', data());
    const cell = el.querySelector('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="files"]');

    if (cell === null) throw new Error('no cell');
    drop(cell, 110, photo());
    await vi.waitFor(() => expect(doc.row('r1').properties.files).toEqual([{ id: expect.any(String), name: 'landscape.jpg', url: 'https://cdn.test/landscape.jpg' }]));

    expect(doc.childrenOf('db')).toEqual(['r1', 'r2']);
    // Its file popover opens on the cell, listing the new file: a picture shows as its thumbnail, as Notion's.
    await vi.waitFor(() => expect(document.querySelector('[data-blok-database-files-editor] img[data-blok-database-file-thumb]')?.getAttribute('alt')).toBe('landscape.jpg'));
  });

  // file-drop-on-database: Notion leaves the new card selected.
  it('on a board: the new card lands in that group, selected', () => {
    const doc = makeDoc([
      { id: 'db', name: 'database', parentId: null, data: {} },
      rowSeed('r1', 'db', { properties: { title: 'Alpha', s: 'o1' }, position: 'a0' }),
    ]);

    (doc.api.tools.getBlockTools as ReturnType<typeof vi.fn>).mockReturnValue([{ name: 'image' }]);
    const { el } = buildDatabase(doc, 'db', {
      schema: [
        { id: 'title', name: 'Name', type: 'title', position: 'a0' },
        { id: 's', name: 'Stage', type: 'select', position: 'a1', config: { options: [{ id: 'o1', label: 'Build', position: 'a0' }] } },
      ],
      views: [{ id: 'v', name: 'Board', type: 'board', groupBy: 's', position: 'a0', sorts: [], filters: [], visibleProperties: ['s'] }],
      activeViewId: 'v',
    });
    const card = el.querySelector('[data-blok-database-card][data-row-id="r1"]');

    if (card === null) throw new Error('no card');
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: 100, width: 260, height: 40 }));
    drop(card, 135, photo());
    const added = doc.childrenOf('db').find((id) => id !== 'r1') ?? '';

    expect(doc.row(added).properties.s).toBe('o1');
    expect([...el.querySelectorAll('[data-blok-database-card][data-blok-database-row-selected]')].map((item) => item.getAttribute('data-row-id'))).toEqual([added]);
  });
});
