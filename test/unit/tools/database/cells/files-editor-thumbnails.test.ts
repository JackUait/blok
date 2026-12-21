import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { openCellEditor } from '../../../../../src/tools/database/cells';
import type { CellEditorContext } from '../../../../../src/tools/database/cells/types';
import { PopoverRegistry } from '../../../../../src/components/utils/popover/popover-registry';
import type { PropertyValue } from '../../../../../src/tools/database/types';
import { downloadImage } from '../../../../../src/tools/image/download';
import { makeAnchor, makeEditorContext, makeProperty, press } from './helpers';

vi.mock('../../../../../src/tools/image/download', () => ({ downloadImage: vi.fn(() => Promise.resolve()) }));

const PICTURE = { id: 'p1', name: 'landscape.jpg', url: 'https://cdn.example.com/landscape.jpg' };
const REPORT = { id: 'r1', name: 'report.pdf', url: 'https://cdn.example.com/report.pdf' };

const box = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-database-files-editor]');
const row = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-blok-database-file-row="${id}"]`);
const must = <T extends Element>(el: T | null, what: string): T => {
  if (el === null) throw new Error(`missing ${what}`);

  return el;
};

const open = (value: PropertyValue, anchor = makeAnchor()): CellEditorContext => {
  const ctx = makeEditorContext({ coverCell: true });

  openCellEditor(makeProperty('files'), value, anchor, ctx);

  return ctx;
};

// Notion's files box (r6-notion-b item 21): an image shows as its thumbnail, then "Download all" and the add row.
describe('files editor in a table cell, as Notion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    PopoverRegistry.resetForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('shows an image file as its thumbnail, between the grip and the "⋯"', () => {
    open([PICTURE]);

    const picture = must(row('p1'), 'image row');
    const thumb = must(picture.querySelector<HTMLImageElement>('img[data-blok-database-file-thumb]'), 'thumbnail');

    expect(thumb.getAttribute('src')).toBe(PICTURE.url);
    expect(thumb.alt).toBe(PICTURE.name);
    expect(picture.hasAttribute('data-thumb')).toBe(true);
    expect([...picture.children].map((child) => child.tagName)).toEqual(['BUTTON', 'IMG', 'BUTTON']);
  });

  it('keeps a file that is not an image as a named row', () => {
    open([REPORT]);

    expect(row('r1')?.querySelector('img')).toBeNull();
    expect(row('r1')?.textContent).toContain(REPORT.name);
  });

  it('falls back to the named row when the thumbnail does not load', () => {
    open([PICTURE]);

    must(row('p1')?.querySelector('img') ?? null, 'thumbnail').dispatchEvent(new Event('error'));

    expect(row('p1')?.querySelector('img')).toBeNull();
    expect(row('p1')?.hasAttribute('data-thumb')).toBe(false);
    expect(row('p1')?.textContent).toContain(PICTURE.name);
  });

  it('never loads a thumbnail from an unsafe url', () => {
    open([{ id: 'x1', name: 'x.png', url: 'javascript:alert(1)//x.png' }]);

    expect(row('x1')?.querySelector('img')).toBeNull();
  });

  it('puts a "Download all" row before the add row, which downloads every file', () => {
    open([PICTURE, REPORT]);

    const rows = [...must(box(), 'box').querySelectorAll('[data-blok-database-files-download], [data-blok-database-files-add]')];

    expect(rows.map((el) => el.hasAttribute('data-blok-database-files-download'))).toEqual([true, false]);
    expect(rows[0].textContent?.trim()).toBe('tools.database.filesDownloadAll');

    (rows[0] as HTMLElement).click();

    expect(vi.mocked(downloadImage).mock.calls).toEqual([
      [PICTURE.url, PICTURE.name, { fallback: 'new-tab' }],
      [REPORT.url, REPORT.name, { fallback: 'new-tab' }],
    ]);
  });

  it('has no "Download all" row on an empty cell', () => {
    open([]);

    expect(box()?.querySelector('[data-blok-database-files-download]')).toBeNull();
  });

  it('marks the covered cell while the box is open, so its ring stays under the box', () => {
    const anchor = makeAnchor();

    open([PICTURE], anchor);

    expect(anchor.hasAttribute('data-blok-database-cell-covered')).toBe(true);

    press(must(box(), 'box'), 'Escape');

    expect(anchor.hasAttribute('data-blok-database-cell-covered')).toBe(false);
  });
});
