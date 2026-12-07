import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boot, reflectContentEditable, settle, allTexts, type Booted } from './roundtrip-harness';

describe('renderFromHTML with paragraphs in a table cell', () => {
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

  it('keeps two paragraphs in one cell as two lines', async () => {
    booted = await boot({ blocks: [] }, { dataModel: 'hierarchical' });

    await booted.editor.blocks.renderFromHTML('<table><tr><td><p>one</p><p>two</p></td><td>b</td></tr></table>');
    await settle();

    const texts = allTexts(await booted.editor.save());

    expect(texts).not.toContain('paragraph:onetwo');
    expect(texts).toEqual(expect.arrayContaining(['paragraph:one', 'paragraph:two', 'paragraph:b']));
  });
});
