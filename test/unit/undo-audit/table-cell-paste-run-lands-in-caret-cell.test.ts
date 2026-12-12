import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { loadPasteEngine } from '../helpers/paste-engine';
import { bootExact, holderOf, P, settle, type Booted } from './helpers/exactness';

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
});
