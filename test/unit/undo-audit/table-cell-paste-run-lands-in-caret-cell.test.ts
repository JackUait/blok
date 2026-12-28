import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { Page } from '../../../src/tools';
import { loadPasteEngine } from '../helpers/paste-engine';
import { ALL_TOOLS, bootExact, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * A run of blocks pasted at a caret in a cell that is not the table's first
 * lands in the caret's cell, after the caret paragraph. The table's
 * first cell must never take them.
 */

const T = (id: string, text: string): OutputBlockData => P(id, text, 'tbl');
const DOC: OutputBlockData[] = [
  P('before', 'before'),
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['c00'] }, { blocks: ['c01'] }], [{ blocks: ['c10'] }, { blocks: ['c11'] }]] },
    content: ['c00', 'c01', 'c10', 'c11'],
  },
  T('c00', 'T00'), T('c01', 'T01'), T('c10', 'T10'), T('c11', 'hello'),
  P('out', 'outside'),
];

const pasteAt = (b: Booted, id: string, offset: number, data: Record<string, string>): void => {
  const editable = holderOf(b.root, id).querySelector<HTMLElement>('[contenteditable="true"]');
  const text = editable?.firstChild;

  if (editable === null || editable === undefined || text === null || text === undefined) {
    throw new Error(`no text in ${id}`);
  }
  editable.focus();
  editable.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  editable.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  editable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  window.getSelection()?.collapse(text, offset);
  document.dispatchEvent(new Event('selectionchange'));
  editable.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
    clipboardData: { getData: (type: string): string => data[type] ?? '', types: Object.keys(data) },
  }));
};

const cells = async (b: Booted): Promise<string[][]> => {
  const saved = (await b.editor.save()).blocks;
  const table = saved.find(block => block.id === 'tbl');
  const content = (table?.data as { content: Array<Array<{ blocks: string[] }>> }).content;
  const textOf = (id: string): string => {
    const value: unknown = saved.find(block => block.id === id)?.data.text;

    return Array.isArray(value) ? value.map(run => (run as { text: string }).text).join('') : String(value);
  };

  return content.flat().map(cell => cell.blocks.map(textOf));
};

describe('blocks pasted at a caret in a later cell', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('a Blok copy of three paragraphs splits the caret paragraph and stays in its cell', async () => {
    booted = await bootExact(structuredClone(DOC));
    await loadPasteEngine();
    const blocks = ['First', 'Middle', 'Second'].map((text, i) => ({ id: `p${i}`, tool: 'paragraph', data: { text }, parentId: null, contentIds: [], tunes: {} }));

    pasteAt(booted, 'c11', 2, {
      'application/x-blok': JSON.stringify(blocks),
      'text/html': '<p>First</p><p>Middle</p><p>Second</p>',
      'text/plain': 'First\n\nMiddle\n\nSecond',
    });
    await settle();
    await settle();

    expect(await cells(booted)).toEqual([['T00'], ['T01'], ['T10'], ['heFirst', 'Middle', 'Secondllo']]);
  });

  it('html paragraphs split the caret paragraph and stay in its cell', async () => {
    booted = await bootExact(structuredClone(DOC));
    await loadPasteEngine();

    pasteAt(booted, 'c11', 2, { 'text/html': '<p>First</p><p>Middle</p><p>Second</p>', 'text/plain': 'First\n\nMiddle\n\nSecond' });
    await settle();
    await settle();

    expect(await cells(booted)).toEqual([['T00'], ['T01'], ['T10'], ['heFirst', 'Middle', 'Secondllo']]);
  });

  it('a Blok copy of three paragraphs pasted in a middle cell stays in that cell', async () => {
    booted = await bootExact(structuredClone(DOC));
    await loadPasteEngine();
    const blocks = ['First', 'Middle', 'Second'].map((text, i) => ({ id: `p${i}`, tool: 'paragraph', data: { text }, parentId: null, contentIds: [], tunes: {} }));

    pasteAt(booted, 'c01', 1, {
      'application/x-blok': JSON.stringify(blocks),
      'text/html': '<p>First</p><p>Middle</p><p>Second</p>',
      'text/plain': 'First\n\nMiddle\n\nSecond',
    });
    await settle();
    await settle();

    expect(await cells(booted)).toEqual([['T00'], ['TFirst', 'Middle', 'Second01'], ['T10'], ['hello']]);
  });

  describe('a copied cell with a page mention, while the host is slow to answer', () => {
    const CELL = {
      'text/html': `<table data-blok-table-cells='${JSON.stringify({
        rows: 1, cols: 1, cells: [[{ blocks: [{ tool: 'paragraph', data: { text: 'See <a data-blok-page-id="1">Plan</a>' } }] }]],
      }).replace(/'/g, '&#39;')}'><tr><td>See Plan</td></tr></table>`,
      'text/plain': 'See Plan',
    };
    const bootSlow = async (): Promise<{ b: Booted; give: () => Promise<void> }> => {
      const host: { give?: () => void } = {};
      const answer = new Promise<{ title: string }>((resolve) => {
        host.give = (): void => resolve({ title: 'Plan' });
      });
      const b = await bootExact(structuredClone(DOC), { tools: { ...ALL_TOOLS, page: { class: Page, config: { resolve: () => answer } } } });

      booted = b;
      await loadPasteEngine();

      return {
        b,
        give: async (): Promise<void> => {
          host.give?.();
          await settle();
          await settle();
        },
      };
    };

    it('lands where it was made when the caret has moved', async () => {
      const { b, give } = await bootSlow();

      pasteAt(b, 'c11', 2, CELL);
      await settle();
      expect((await cells(b))[3]).toEqual(['hello']);
      const other = holderOf(b.root, 'out').querySelector<HTMLElement>('[contenteditable="true"]');

      other?.focus();
      window.getSelection()?.collapse(other?.firstChild ?? null, 3);
      await give();
      expect(holderOf(b.root, 'c11').textContent).toMatch(/^heSee .*llo$/);
      expect(holderOf(b.root, 'out').textContent).toBe('outside');
    });

    it('is an undo step apart from the words typed meanwhile', async () => {
      const { b, give } = await bootSlow();

      pasteAt(b, 'c11', 2, CELL);
      await settle();
      const other = holderOf(b.root, 'out').querySelector<HTMLElement>('[contenteditable="true"]');

      if (other === null) {
        throw new Error('no text in out');
      }
      other.focus();
      other.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }));
      other.textContent = 'outxside';
      window.getSelection()?.collapse(other.firstChild, 4);
      other.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'x' }));
      await give();
      expect(holderOf(b.root, 'c11').textContent).toMatch(/^heSee .*llo$/);

      b.editor.history.undo();
      await settle();
      expect([holderOf(b.root, 'c11').textContent, holderOf(b.root, 'out').textContent]).toEqual(['hello', 'outxside']);
      b.editor.history.undo();
      await settle();
      expect(holderOf(b.root, 'out').textContent).toBe('outside');
    });

    it('is dropped when the editor is read-only by then', async () => {
      const { b, give } = await bootSlow();

      pasteAt(b, 'c11', 2, CELL);
      await (b.editor.module as unknown as { readOnly: { toggle: (state: boolean) => Promise<boolean> } }).readOnly.toggle(true);
      await give();
      expect(b.root.textContent).not.toContain('See');
    });
  });
});
