import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, P, snapshot, type Booted } from './helpers/exactness';

/**
 * A tool restricted in table cells (a heading, a table, columns, tabs) is
 * refused for a block inside a cell. Converting to one must change nothing:
 * not the document, not the editor, and no undo step.
 */

const TABLE: OutputBlockData[] = [
  P('before', 'before'),
  {
    id: 'tbl',
    type: 'table',
    data: {
      withHeadings: false,
      withHeadingColumn: false,
      content: [
        [{ blocks: ['c1'], id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
        [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
      ],
    },
    content: ['c1', 'c01', 'c10', 'c11'],
  },
  P('c1', 'first', 'tbl'),
  P('c01', 'B1', 'tbl'),
  P('c10', 'A2', 'tbl'),
  P('c11', 'B2', 'tbl'),
  P('out', 'outside'),
];

interface Converter {
  convert: (id: string, type: string) => Promise<unknown>;
}

describe('convert a table-cell block to a tool restricted in cells', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it.each(['header', 'table'])('to %s changes nothing and adds no undo step', async (tool) => {
    booted = await bootExact(structuredClone(TABLE));
    const before = await snapshot(booted.editor, booted.root);

    await (booted.editor.blocks as unknown as Converter).convert('c1', tool).catch(() => undefined);
    booted.editor.module.yjsManager.stopCapturing();

    expect(await snapshot(booted.editor, booted.root)).toEqual(before);
    expect(booted.editor.history.canUndo()).toBe(false);
  });
});
