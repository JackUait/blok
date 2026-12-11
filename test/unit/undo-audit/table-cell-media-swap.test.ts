import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { File as FileTool } from '../../../src/tools';
import type { BlokConfig, OutputBlockData } from '../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, type Booted, type Snapshot } from './helpers/exactness';

/**
 * A file block in a table cell swaps itself for an image or video block once
 * its upload lands. The swap joins the pick's undo step, so the table's cell
 * reference to the new block must join that step too.
 */

const tableWith = (child: OutputBlockData): OutputBlockData[] => [
  P('before', 'before'),
  {
    id: 'tbl',
    type: 'table',
    data: {
      withHeadings: false,
      withHeadingColumn: false,
      content: [
        [{ blocks: [child.id as string], id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
        [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
      ],
    },
    content: [child.id as string, 'c01', 'c10', 'c11'],
  },
  { ...child, parent: 'tbl' },
  P('c01', 'B1', 'tbl'),
  P('c10', 'A2', 'tbl'),
  P('c11', 'B2', 'tbl'),
  P('out', 'outside'),
];

const ownControl = <T extends HTMLElement>(b: Booted, id: string, selector: string): T => {
  const holder = holderOf(b.root, id);
  const el = Array.from(holder.querySelectorAll<T>(selector)).find(c => c.closest('[data-blok-id]') === holder);

  if (el === undefined) {
    throw new Error(`no ${selector} in ${id}`);
  }

  return el;
};

const pickFile = (b: Booted, id: string, file: File): void => {
  const input = ownControl<HTMLInputElement>(b, id, 'input[type="file"][data-blok-testid="file-input"]');

  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

const submitLink = (b: Booted, id: string, url: string): void => {
  const input = ownControl<HTMLInputElement>(b, id, 'input[type="url"]');

  input.value = url;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  ownControl(b, id, '[data-action="submit-url"]').click();
};

const fileUploads: Partial<BlokConfig> = {
  tools: {
    ...ALL_TOOLS,
    file: {
      class: FileTool,
      config: {
        uploader: {
          uploadByFile: (f: File) => Promise.resolve({ url: `https://cdn.example.com/${f.name}`, fileName: f.name, size: 1234, mimeType: f.type }),
          uploadByUrl: (url: string) => Promise.resolve({ url, size: 99 }),
        },
      },
    },
  },
};

const types = (s: Snapshot): string[] => (s.saved as Array<{ type: string }>).map(bl => bl.type);

describe('undo of a file block that becomes media in a table cell', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    vi.restoreAllMocks();
  });

  for (const kind of [
    { name: 'image', file: new File(['png'], 'a.png', { type: 'image/png' }) },
    { name: 'video', file: new File(['mp4'], 'a.mp4', { type: 'video/mp4' }) },
  ]) {
    it(`a picked ${kind.name} file: undo brings the file block back into its cell`, async () => {
      booted = await bootExact(tableWith({ id: 'm', type: 'file', data: { url: '' } }), fileUploads);
      const b = booted;

      const { after } = await expectExactUndo(b, async () => {
        pickFile(b, 'm', kind.file);
        await settle();
      });

      expect(types(after)).toContain(kind.name);
      expect(types(after)).not.toContain('file');
    });
  }

  it('a link ending in .png: undo brings the file block back into its cell', async () => {
    booted = await bootExact(tableWith({ id: 'm', type: 'file', data: { url: '' } }), fileUploads);
    const b = booted;

    const { after } = await expectExactUndo(b, async () => {
      submitLink(b, 'm', 'https://cdn.example.com/a.png');
      await settle();
    });

    expect(types(after)).toContain('image');
  });
});
