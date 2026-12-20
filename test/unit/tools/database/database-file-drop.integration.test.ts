import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { API } from '../../../../types';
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
    // Its file popover opens on the cell, listing the new file.
    await vi.waitFor(() => expect(document.querySelector('[data-blok-database-files-editor], [data-blok-database-files-list]')?.textContent).toContain('landscape.jpg'));
  });
});
