import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import type { Block } from '../../../../src/components/block';
import type { BlockEvents } from '../../../../src/components/modules/blockEvents';
import type { BlockSelection } from '../../../../src/components/modules/blockSelection';
import type { CrossBlockSelection } from '../../../../src/components/modules/crossBlockSelection';
import { ClearFormatInlineTool } from '../../../../src/components/inline-tools/inline-tool-clear-format';
import { CodeInlineTool } from '../../../../src/components/inline-tools/inline-tool-code';
import { BoldInlineTool } from '../../../../src/components/inline-tools/inline-tool-bold';
import { applyMark } from '../../../../src/components/marks/mark-engine';
import { applyDirectedSpanningSelection, splitRangeByEditingHost } from '../../../../src/components/selection/cross-block-range';
import { CalloutTool } from '../../../../src/tools/callout';
import { DividerTool } from '../../../../src/tools/divider';
import { Paragraph } from '../../../../src/tools/paragraph';
import { Table } from '../../../../src/tools/table';
import { ToggleItem } from '../../../../src/tools/toggle';
import type { OutputBlockData, OutputData } from '../../../../types';
import { usePlatform } from '../../helpers/platform';

interface TestEditor {
  isReady: Promise<unknown>;
  destroy: () => void;
  save: () => Promise<OutputData>;
  module: {
    yjsManager: { toJSON: () => OutputBlockData[] };
    blockManager: { blocks: Block[] };
    blockEvents: BlockEvents;
    blockSelection: BlockSelection;
    crossBlockSelection: CrossBlockSelection;
  };
}

const active: { editor?: TestEditor; holder?: HTMLDivElement } = {};

const createEditor = async (blocks: OutputBlockData[], readOnly = false): Promise<TestEditor> => {
  const editor = new Blok({
    holder: active.holder,
    readOnly,
    tools: { paragraph: Paragraph, toggle: ToggleItem, callout: CalloutTool, table: Table, divider: DividerTool, bold: BoldInlineTool },
    data: { blocks },
  }) as unknown as TestEditor;

  active.editor = editor;
  await editor.isReady;
  // Until the frame after a load ends, a table keeps the blocks of its cells when it goes.
  await new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });

  return editor;
};

const blockOf = (editor: TestEditor, id: string): Block => {
  const block = editor.module.blockManager.blocks.find((candidate) => candidate.id === id);

  if (block === undefined) {
    throw new Error(`No block ${id}`);
  }

  return block;
};

/** The place `offset` characters into the text node of block `id` that reads `text`. */
const pointIn = (editor: TestEditor, id: string, text: string, offset: number): { node: Text; offset: number } => {
  const walker = document.createTreeWalker(blockOf(editor, id).holder, NodeFilter.SHOW_TEXT);

  while (walker.nextNode() !== null) {
    if (walker.currentNode instanceof Text && walker.currentNode.data === text) {
      return { node: walker.currentNode, offset };
    }
  }
  throw new Error(`No "${text}" in ${id}`);
};

const clipboard = (type: 'copy' | 'cut'): { event: ClipboardEvent; written: Map<string, string> } => {
  const written = new Map<string, string>();
  const event = new Event(type, { cancelable: true });

  Object.defineProperty(event, 'clipboardData', { value: { setData: (key: string, value: string) => written.set(key, value) } });

  return { event: event as ClipboardEvent, written };
};

const copied = (written: Map<string, string>): Array<{ id: string; data: Record<string, unknown> }> =>
  JSON.parse(written.get('application/x-blok') ?? '[]') as Array<{ id: string; data: Record<string, unknown> }>;

/** The text of every block, read from its tool as a save does. */
const textsOf = async (editor: TestEditor): Promise<unknown[]> =>
  Promise.all(editor.module.blockManager.blocks.map(async (block) => (await block.data).text));

const idsOf = (editor: TestEditor): string[] => editor.module.blockManager.blocks.map((block) => block.id);

const paragraph = (id: string, text: string, extra: Partial<OutputBlockData> = {}): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...extra });

const FOUR = [paragraph('a', 'Alpha'), paragraph('b', 'Beta'), paragraph('c', 'Gamma'), paragraph('d', 'Delta')];

/** Selects from "Al|pha" to "De|lta" and takes the middle blocks off the page. */
const selectFour = (editor: TestEditor, offPage: string[], backward = false): void => {
  const ends = [pointIn(editor, 'a', 'Alpha', 2), pointIn(editor, 'd', 'Delta', 2)];
  const [anchor, focus] = backward ? ends.reverse() : ends;

  applyDirectedSpanningSelection(anchor, focus);
  offPage.forEach((id) => blockOf(editor, id).holder.remove());
};

describe('a text selection over a block that is not on the page', () => {
  const editable = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'contentEditable');

  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom keeps the property and the attribute apart; a browser does not.
    Object.defineProperty(HTMLElement.prototype, 'contentEditable', {
      configurable: true,
      get(this: HTMLElement) {
        return this.getAttribute('contenteditable') ?? 'inherit';
      },
      set(this: HTMLElement, value: string) {
        this.setAttribute('contenteditable', value);
      },
    });
    active.holder = document.createElement('div');
    document.body.appendChild(active.holder);
  });

  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    active.editor?.destroy();
    active.holder?.remove();
    if (editable === undefined) {
      Reflect.deleteProperty(HTMLElement.prototype, 'contentEditable');
    } else {
      Object.defineProperty(HTMLElement.prototype, 'contentEditable', editable);
    }
    vi.restoreAllMocks();
  });

  it.each([false, true])('copies it whole (backward: %s)', async (backward) => {
    const editor = await createEditor(FOUR);
    const { event, written } = clipboard('copy');

    selectFour(editor, ['b'], backward);
    editor.module.blockEvents.handleCommandC(event);

    expect(copied(written).map(({ id, data }) => [id, data.text])).toEqual([['a', 'pha'], ['b', 'Beta'], ['c', 'Gamma'], ['d', 'De']]);
    expect(written.get('text/plain')).toBe('pha\n\nBeta\n\nGamma\n\nDe');
    expect(written.get('text/html')).toBe('<p>pha</p><p>Beta</p><p>Gamma</p><p>De</p>');
  });

  it('writes the same clipboard as with every block on the page', async () => {
    const editor = await createEditor(FOUR);
    const before = clipboard('copy');
    const after = clipboard('copy');

    selectFour(editor, []);
    editor.module.blockEvents.handleCommandC(before.event);
    ['b', 'c'].forEach((id) => blockOf(editor, id).holder.remove());
    editor.module.blockEvents.handleCommandC(after.event);

    expect([...after.written]).toEqual([...before.written]);
  });

  it('cuts exactly what it copies', async () => {
    const editor = await createEditor(FOUR);
    const { event, written } = clipboard('cut');

    selectFour(editor, ['b', 'c']);
    editor.module.blockEvents.handleCommandX(event);

    expect(copied(written).map(({ data }) => data.text)).toEqual(['pha', 'Beta', 'Gamma', 'De']);
    await vi.waitFor(() => expect(idsOf(editor)).toEqual(['a']));
    expect(await textsOf(editor)).toEqual(['Allta']);
  });

  it.each(['Backspace', 'x'])('goes with the key %s', async (key) => {
    const editor = await createEditor(FOUR);

    selectFour(editor, ['b', 'c']);
    const field = blockOf(editor, 'a').holder.querySelector('[contenteditable="true"]');

    field?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(idsOf(editor)).toEqual(['a']));
    await vi.waitFor(async () => expect(await textsOf(editor)).toEqual([key === 'x' ? 'Alxlta' : 'Allta']));
  });

  it('counts when the selection ends at the very start of the next block', async () => {
    const editor = await createEditor([paragraph('a', 'Alpha'), paragraph('b', 'Beta'), paragraph('c', 'Gamma')]);
    const { event, written } = clipboard('cut');
    const end = pointIn(editor, 'c', 'Gamma', 0);

    applyDirectedSpanningSelection(pointIn(editor, 'a', 'Alpha', 2), end);
    blockOf(editor, 'b').holder.remove();
    editor.module.blockEvents.handleCommandX(event);

    expect(copied(written).map(({ data }) => data.text)).toEqual(['pha', 'Beta']);
    await vi.waitFor(() => expect(idsOf(editor)).toEqual(['a']));
    expect(await textsOf(editor)).toEqual(['AlGamma']);
  });

  it('is formatted with the rest, and the change is saved', async () => {
    const editor = await createEditor(FOUR);

    selectFour(editor, ['b']);
    const range = window.getSelection()?.getRangeAt(0);

    if (range === undefined) {
      throw new Error('No range');
    }
    applyMark({ tag: 'strong' }, undefined, range);

    expect(await textsOf(editor)).toEqual([
      'Al<strong>pha</strong>', '<strong>Beta</strong>', '<strong>Gamma</strong>', '<strong>De</strong>lta',
    ]);
  });

  it('reports a formatted block that is off the page, which no DOM observer sees', async () => {
    const editor = await createEditor(FOUR);

    selectFour(editor, ['b', 'c']);
    const reports = ['a', 'b', 'c'].map((id) => vi.spyOn(blockOf(editor, id), 'dispatchChange'));
    const range = window.getSelection()?.getRangeAt(0);

    if (range === undefined) {
      throw new Error('No range');
    }
    applyMark({ tag: 'strong' }, undefined, range);

    expect(reports.map((report) => report.mock.calls.length)).toEqual([0, 1, 1]);
  });

  it('does not report a block off the page that may not carry the mark', async () => {
    const editor = await createEditor(FOUR);

    selectFour(editor, ['b', 'c']);
    const [skipped, reports] = [blockOf(editor, 'b'), ['b', 'c'].map((id) => vi.spyOn(blockOf(editor, id), 'dispatchChange'))];
    const range = window.getSelection()?.getRangeAt(0);

    if (range === undefined) {
      throw new Error('No range');
    }
    applyMark({ tag: 'strong' }, undefined, range, { takes: (host) => !skipped.holder.contains(host) });

    expect(reports.map((report) => report.mock.calls.length)).toEqual([0, 1]);
    expect(await textsOf(editor)).toEqual(['Al<strong>pha</strong>', 'Beta', '<strong>Gamma</strong>', '<strong>De</strong>lta']);
  });

  it('takes inline code, and gives it up again', async () => {
    const editor = await createEditor(FOUR);
    const tool = new CodeInlineTool();

    selectFour(editor, ['b']);
    tool['toggleCode']();
    expect(await textsOf(editor)).toEqual(['Al<code>pha</code>', '<code>Beta</code>', '<code>Gamma</code>', '<code>De</code>lta']);

    tool['toggleCode']();
    expect(await textsOf(editor)).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
  });

  it('loses its marks with the rest', async () => {
    const editor = await createEditor([paragraph('a', '<b>Alpha</b>'), paragraph('b', 'Be<i>ta</i>'), paragraph('c', '<b>Gamma</b>'), paragraph('d', 'Delta')]);

    selectFour(editor, ['b']);
    new ClearFormatInlineTool()['clearFormatting']();

    expect(await textsOf(editor)).toEqual(['<strong>Al</strong>pha', 'Beta', 'Gamma', 'Delta']);
  });

  it('keeps every block when a mark starts at the very end of the first one', async () => {
    const editor = await createEditor(FOUR);

    applyDirectedSpanningSelection(pointIn(editor, 'a', 'Alpha', 5), pointIn(editor, 'b', 'Beta', 2));
    const range = window.getSelection()?.getRangeAt(0);

    if (range === undefined) {
      throw new Error('No range');
    }
    applyMark({ tag: 'strong' }, undefined, range);

    expect(await textsOf(editor)).toEqual(['Alpha', '<strong>Be</strong>ta', 'Gamma', 'Delta']);
  });

  it('carries a closed toggle with its children', async () => {
    const editor = await createEditor([
      paragraph('a', 'Alpha'),
      { id: 't', type: 'toggle', data: { text: 'Title' }, content: ['t1'] },
      paragraph('t1', 'Child', { parent: 't' }),
      paragraph('d', 'Delta'),
    ]);
    const { event, written } = clipboard('cut');

    selectFour(editor, ['t']);
    editor.module.blockEvents.handleCommandX(event);

    expect(copied(written).map(({ id }) => id)).toEqual(['a', 't', 't1', 'd']);
    await vi.waitFor(() => expect(idsOf(editor)).toEqual(['a']));
  });

  it('counts as a line of the toggle the selection stays in', async () => {
    const editor = await createEditor([
      { id: 't', type: 'toggle', data: { text: 'Title' }, content: ['a', 'b', 'd', 'z'] },
      paragraph('a', 'Alpha', { parent: 't' }),
      paragraph('b', 'Beta', { parent: 't' }),
      paragraph('d', 'Delta', { parent: 't' }),
      paragraph('z', 'Omega', { parent: 't' }),
    ]);
    const { event, written } = clipboard('cut');

    // A toggle opens closed, and a cut keeps what a closed toggle hides.
    blockOf(editor, 't').call('expand');
    selectFour(editor, ['b']);
    editor.module.blockEvents.handleCommandX(event);

    expect(copied(written).map(({ id }) => id)).toEqual(['a', 'b', 'd']);
    await vi.waitFor(() => expect(idsOf(editor)).toEqual(['t', 'a', 'z']));
  });

  it('carries a table with its cells', async () => {
    const editor = await createEditor([
      paragraph('a', 'Alpha'),
      { id: 'tbl', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }]] }, content: ['x1', 'x2'] },
      paragraph('x1', 'One', { parent: 'tbl' }),
      paragraph('x2', 'Two', { parent: 'tbl' }),
      paragraph('d', 'Delta'),
    ]);
    const before = clipboard('copy');
    const { event, written } = clipboard('cut');

    selectFour(editor, []);
    editor.module.blockEvents.handleCommandC(before.event);
    blockOf(editor, 'tbl').holder.remove();
    editor.module.blockEvents.handleCommandX(event);

    expect(copied(written).map(({ id }) => id)).toEqual(['a', 'tbl', 'x1', 'x2', 'd']);
    expect(written.get('text/html')).toBe(before.written.get('text/html'));
    await vi.waitFor(() => expect(idsOf(editor)).toEqual(['a']));
  });

  it('stays a line of its table cell: a cut takes it, the other cell stays', async () => {
    const editor = await createEditor([
      { id: 'tbl', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a', 'b', 'd'] }, { blocks: ['x2'] }]] }, content: ['a', 'b', 'd', 'x2'] },
      paragraph('a', 'Alpha', { parent: 'tbl' }),
      paragraph('b', 'Beta', { parent: 'tbl' }),
      paragraph('d', 'Delta', { parent: 'tbl' }),
      paragraph('x2', 'Two', { parent: 'tbl' }),
    ]);
    const { event, written } = clipboard('cut');

    selectFour(editor, ['b']);
    editor.module.blockEvents.handleCommandX(event);

    expect(copied(written).map(({ id }) => id)).toEqual(['a', 'b', 'd']);
    await vi.waitFor(() => expect(idsOf(editor)).toEqual(['tbl', 'a', 'x2']));
  });

  it('is copied whole from a read-only page', async () => {
    const editor = await createEditor(FOUR, true);
    const { event, written } = clipboard('copy');

    selectFour(editor, ['b', 'c']);
    editor.module.blockEvents.handleCommandC(event);

    expect(copied(written).map(({ data }) => data.text)).toEqual(['pha', 'Beta', 'Gamma', 'De']);
  });

  it('decides alike whether a drag across it selects text', async () => {
    const editor = await createEditor([
      paragraph('a', 'Alpha'),
      { id: 'box', type: 'callout', data: {}, content: ['b'] },
      paragraph('b', 'Beta', { parent: 'box' }),
      paragraph('c', 'Gamma'),
      { id: 'line', type: 'divider', data: {} },
      paragraph('d', 'Delta'),
    ]);
    const { crossBlockSelection } = editor.module;
    const decide = (from: string, to: string): boolean => crossBlockSelection.canSelectTextAcross(blockOf(editor, from), blockOf(editor, to));
    const before = [decide('a', 'c'), decide('c', 'd')];

    ['b', 'line'].forEach((id) => blockOf(editor, id).holder.remove());

    expect(before).toEqual([true, false]);
    expect([decide('a', 'c'), decide('c', 'd')]).toEqual(before);
  });

  it('copies a selected table once when a cell line is off the page', async () => {
    const editor = await createEditor([
      { id: 'tbl', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }]] }, content: ['x1', 'x2'] },
      paragraph('x1', 'One', { parent: 'tbl' }),
      paragraph('x2', 'Two', { parent: 'tbl' }),
    ]);
    const before = clipboard('copy');
    const after = clipboard('copy');

    editor.module.blockSelection.allBlocksSelected = true;
    await editor.module.blockSelection.copySelectedBlocks(before.event);
    blockOf(editor, 'x1').holder.remove();
    await editor.module.blockSelection.copySelectedBlocks(after.event);

    expect([...after.written]).toEqual([...before.written]);
  });

  /** Cuts from `from` to `to`, and gives the clipboard, the saved page and the shared document after it. */
  const cutFrom = async (blocks: OutputBlockData[], from: [string, string, number], to: [string, string, number], offPage: string[]): Promise<unknown[]> => {
    const editor = await createEditor(blocks);
    const { event, written } = clipboard('cut');
    const place = ([id, text, offset]: [string, string, number]): { node: Node; offset: number } => {
      const line = blockOf(editor, id).firstInput;

      if (line === undefined) {
        throw new Error(`No line in ${id}`);
      }

      return text === '' ? { node: line, offset: 0 } : pointIn(editor, id, text, offset);
    };

    applyDirectedSpanningSelection(place(from), place(to));
    offPage.forEach((id) => blockOf(editor, id).holder.remove());
    editor.module.blockEvents.handleCommandX(event);
    await new Promise((resolve) => {
      setTimeout(resolve, 400);
    });
    const plain = (saved: OutputBlockData[]): unknown[] => saved.map(({ id, type, data }) => [id, type, type === 'table' ? 'table' : (data as { text?: unknown }).text]);
    const result = [copied(written).map(({ id, data }) => [id, data.text]), plain((await editor.save()).blocks), plain(editor.module.yjsManager.toJSON())];

    window.getSelection()?.removeAllRanges();
    editor.destroy();
    active.editor = undefined;

    return result;
  };

  const inCell = (...lines: OutputBlockData[]): OutputBlockData[] => [
    { id: 'tbl', type: 'table', data: { withHeadings: false, content: [[{ blocks: lines.map(({ id }) => id) }, { blocks: ['x2'] }]] }, content: [...lines.map(({ id }) => id ?? ''), 'x2'] },
    ...lines.map((line) => ({ ...line, parent: 'tbl' })),
    paragraph('x2', 'Two', { parent: 'tbl' }),
  ];

  it.each<[string, OutputBlockData[], [string, string, number], [string, string, number]]>([
    ['ends in an empty line after it', [paragraph('a', 'Alpha'), paragraph('b', 'Beta'), paragraph('c', '')], ['a', 'Alpha', 2], ['c', '', 0]],
    ['starts in an empty line before it', [paragraph('a', ''), paragraph('b', 'Beta'), paragraph('c', 'Gamma')], ['a', '', 0], ['c', 'Gamma', 3]],
    ['ends in an empty line of a table cell', [paragraph('a', 'Alpha'), ...inCell(paragraph('b', 'Beta'), paragraph('c', ''))], ['a', 'Alpha', 2], ['c', '', 0]],
  ])('is cut and saved the same when the selection %s', async (_, blocks, from, to) => {
    const onPage = await cutFrom(blocks, from, to, []);

    active.holder?.replaceChildren();

    expect(await cutFrom(blocks, from, to, ['b'])).toEqual(onPage);
  });

  it('takes a mark from the key when it is a selected block', async () => {
    usePlatform('mac');
    Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
      configurable: true,
      get(this: HTMLElement) {
        return this.isConnected && this.closest('[contenteditable="true"]') !== null;
      },
    });

    try {
      const editor = await createEditor(FOUR);

      ['a', 'b'].forEach((id) => editor.module.blockSelection.selectBlock(blockOf(editor, id)));
      blockOf(editor, 'b').holder.remove();
      const report = vi.spyOn(blockOf(editor, 'b'), 'dispatchChange');

      editor.module.blockEvents.handleSelectionKey(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', metaKey: true }));

      expect(await textsOf(editor)).toEqual(['<strong>Alpha</strong>', '<strong>Beta</strong>', 'Gamma', 'Delta']);
      expect(report).toHaveBeenCalledTimes(1);
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'isContentEditable');
    }
  });

  it('reads only the blocks between the ends, not the document', async () => {
    const many = Array.from({ length: 60 }, (_, index) => paragraph(`p${index}`, `Text ${index}`));
    const editor = await createEditor([...many.slice(0, 30), ...FOUR, ...many.slice(30)]);

    selectFour(editor, []);
    const range = window.getSelection()?.getRangeAt(0);

    if (range === undefined) {
      throw new Error('No range');
    }
    const query = vi.spyOn(Element.prototype, 'querySelectorAll');
    const hosts = splitRangeByEditingHost(range, active.holder);
    const roots = query.mock.instances as unknown as Element[];
    const far = many.map(({ id }) => blockOf(editor, id ?? '').holder);

    expect(hosts).toHaveLength(4);
    expect(roots.filter((root) => far.some((holder) => root.contains(holder)))).toEqual([]);

    const clone = vi.spyOn(Range.prototype, 'cloneContents');
    const { event } = clipboard('copy');

    editor.module.blockEvents.handleCommandC(event);
    const measured = (clone.mock.instances as unknown as Range[]).filter((used) => blockOf(editor, 'b').holder.contains(used.startContainer));

    expect(measured).toEqual([]);
  });
});
