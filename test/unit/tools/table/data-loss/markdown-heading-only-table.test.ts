/**
 * A one-row table with its heading row on exports as a header-only GFM table.
 * Importing that text must give the same table back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

interface MarkdownApi {
  importMarkdown: (markdown: string) => Promise<unknown>;
  exportMarkdown: () => Promise<string>;
}

const headingOnlyTable = (cells: string[]): OutputBlockData[] => {
  const ids = cells.map((_, index) => `c${index}`);

  return [
    { id: 't', type: 'table', data: { withHeadings: true, content: [ids.map(id => ({ blocks: [id] }))] }, content: ids },
    ...cells.map((text, index) => ({ id: ids[index], type: 'paragraph', parent: 't', data: { text } })),
  ];
};

describe('markdown round trip of a heading-only table', () => {
  reflectContentEditable();
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    vi.restoreAllMocks();
  });

  it('keeps the heading row and does not add an empty header row', async () => {
    booted = await boot({ blocks: headingOnlyTable(['Name', 'Age']) }, { dataModel: 'hierarchical' });
    const api = booted.editor.blocks as unknown as MarkdownApi;
    const markdown = await api.exportMarkdown();

    await api.importMarkdown(markdown);
    await settle();

    expect(viewTable(await booted.editor.save())?.withHeadings).toBe(true);
    expect(await api.exportMarkdown()).toBe(markdown);
  });

  it('keeps a blank heading row as one heading row', async () => {
    booted = await boot({ blocks: headingOnlyTable(['', '']) }, { dataModel: 'hierarchical' });
    const api = booted.editor.blocks as unknown as MarkdownApi;
    const markdown = await api.exportMarkdown();

    await api.importMarkdown(markdown);
    await settle();

    const table = viewTable(await booted.editor.save());

    expect(table?.withHeadings).toBe(true);
    expect(table?.grid).toHaveLength(1);
    expect(await api.exportMarkdown()).toBe(markdown);
  });
});
