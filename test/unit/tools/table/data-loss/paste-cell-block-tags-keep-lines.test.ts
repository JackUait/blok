import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, saveOrThrow, type Booted } from './roundtrip-harness';
import { loadPasteEngine } from '../../../helpers/paste-engine';
import { Image } from '../../../../../src/tools';

interface CaretEditor {
  caret: { setToBlock: (id: string, position: string) => boolean };
}

const TOOLS = { image: Image };

/** Paste like a user: click (caret) at the end of the block, then Cmd+V. */
const pasteInto = async (booted: Booted, id: string, payload: { plain: string; html: string }): Promise<void> => {
  await loadPasteEngine();
  const editable = booted.holder.querySelector(`[data-blok-id="${id}"] [contenteditable="true"]`);

  if (!(editable instanceof HTMLElement)) {
    throw new Error(`no editable in ${id}`);
  }
  (booted.editor as unknown as CaretEditor).caret.setToBlock(id, 'end');
  editable.focus();
  const range = document.createRange();

  range.selectNodeContents(editable);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);

  const event = new Event('paste', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', {
    value: {
      types: ['text/html', 'text/plain'],
      files: [],
      items: [],
      getData: (type: string): string => {
        if (type === 'text/plain') {
          return payload.plain;
        }

        return type === 'text/html' ? payload.html : '';
      },
    },
  });
  editable.dispatchEvent(event);
  await settle();
  await new Promise(resolve => setTimeout(resolve, 60));
  await settle();
};

/** save -> read-only on/off -> save -> render(saved) -> save -> fresh boot (attached, detached) -> save. */
const roundTripSaves = async (booted: Booted): Promise<OutputData[]> => {
  const saves: OutputData[] = [];
  const push = (saved: OutputData | undefined): OutputData => {
    if (saved === undefined) {
      throw new Error('save returned nothing');
    }
    saves.push(saved);

    return saved;
  };

  push(await booted.editor.save());
  await booted.editor.readOnly.toggle(true);
  await settle();
  await booted.editor.readOnly.toggle(false);
  await settle();
  const afterReadOnly = push(await booted.editor.save());

  await booted.editor.blocks.render(afterReadOnly);
  await settle();
  const afterRender = push(await booted.editor.save());

  for (const detached of [false, true]) {
    const fresh = await boot(afterRender, { dataModel: 'hierarchical', detached, tools: TOOLS });

    push(await fresh.editor.save());
    expect(fresh.onError).not.toHaveBeenCalled();
    fresh.editor.destroy();
    fresh.holder.remove();
  }

  return saves;
};

const p = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

/** An empty paragraph to paste into, and a block after it. */
const emptyDoc = (): OutputData => ({ blocks: [p('p', ''), p('after', 'After')] });

/** A 2x2 table; the caret goes in cell (0,0), block `a`. */
const tableDoc = (): OutputData => ({
  blocks: [
    {
      id: 't',
      type: 'table',
      data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c'] }, { blocks: ['d'] }]] },
      content: ['a', 'b', 'c', 'd'],
    },
    p('a', 'A', 't'),
    p('b', 'B', 't'),
    p('c', 'C', 't'),
    p('d', 'D', 't'),
    p('after', 'After'),
  ],
});

const TARGETS = [
  { target: 'new table', doc: emptyDoc, id: 'p' },
  { target: 'into a cell', doc: tableDoc, id: 'a' },
] as const;

/** Paste a 2x2 table whose first cell is `cell`, and return that cell's block texts. */
const pasteFirstCell = async (target: (typeof TARGETS)[number], cell: string): Promise<string[]> => {
  const booted = await boot(target.doc(), { dataModel: 'hierarchical', tools: TOOLS });

  try {
    await pasteInto(booted, target.id, {
      plain: 'one two\tx',
      html: `<table><tr><td>${cell}</td><td>x</td></tr><tr><td>y</td><td>z</td></tr></table>`,
    });

    expect(booted.onError).not.toHaveBeenCalled();

    return viewTable(await booted.editor.save())?.grid[0][0].texts ?? [];
  } finally {
    booted.editor.destroy();
    booted.holder.remove();
  }
};

describe('pasted table cells keep lines split by block tags', { timeout: 120_000 }, () => {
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

  // One line per <div>: the shape preprocessDivLines documents for Notion, Word, Gmail, Slack.
  const DIV_TABLE = '<table><tr><td><div>l1</div><div>l2</div></td><td>t<div>u</div></td></tr>'
    + '<tr><td>c</td><td>d</td></tr></table>';

  const expectLinesApart = (saved: OutputData): void => {
    const view = viewTable(saved);

    expect(view?.grid[0][0].texts).toEqual(['paragraph:l1', 'paragraph:l2']);
    expect(view?.grid[0][1].texts).toEqual(['paragraph:t', 'paragraph:u']);
  };

  it.each(TARGETS)('a table pasted ($target) keeps <div> lines apart, across the round trip', async (target) => {
    booted = await boot(target.doc(), { dataModel: 'hierarchical', tools: TOOLS });
    await pasteInto(booted, target.id, { plain: 'l1\nl2\tt\nu\nc\td', html: DIV_TABLE });

    const saves = await roundTripSaves(booted);

    saves.forEach(expectLinesApart);
    expect(booted.onError).not.toHaveBeenCalled();
  });

  it.each([
    { tag: 'hr', cell: 'one<hr>two' },
    { tag: 'section', cell: '<section>one</section><section>two</section>' },
    { tag: 'address', cell: 'one<address>two</address>' },
    { tag: 'dl', cell: '<dl><dt>one</dt><dd>two</dd></dl>' },
  ])('<$tag> in a pasted cell keeps its two texts as two blocks', async ({ cell }) => {
    for (const target of TARGETS) {
      const texts = await pasteFirstCell(target, cell);

      expect({ target: target.target, texts }).toEqual({ target: target.target, texts: ['paragraph:one', 'paragraph:two'] });
    }
  });

  it('<details> in a pasted cell becomes a toggle over its body line', async () => {
    for (const target of TARGETS) {
      const booted = await boot(target.doc(), { dataModel: 'hierarchical', tools: TOOLS });

      try {
        await pasteInto(booted, target.id, {
          plain: 'one two\tx',
          html: '<table><tr><td><details><summary>one</summary>two</details></td><td>x</td></tr><tr><td>y</td><td>z</td></tr></table>',
        });

        const saved = await saveOrThrow(booted.editor);
        const toggle = saved.blocks.find(block => block.type === 'toggle');
        const body = saved.blocks.filter(block => block.parent === toggle?.id).map(block => block.data.text);

        expect({ target: target.target, cell: viewTable(saved)?.grid[0][0].texts, body })
          .toEqual({ target: target.target, cell: ['toggle:one'], body: [[{ text: 'two' }]] });
      } finally {
        booted.editor.destroy();
        booted.holder.remove();
      }
    }
  });

  it('text before a <p> in a pasted cell stays its own block', async () => {
    for (const target of TARGETS) {
      const texts = await pasteFirstCell(target, 'one<p>two</p>');

      expect({ target: target.target, texts }).toEqual({ target: target.target, texts: ['paragraph:one', 'paragraph:two'] });
    }
  });

  it('a block tag inside a list item adds no line break to the item text', async () => {
    for (const target of TARGETS) {
      const texts = await pasteFirstCell(target, '<ul><li><dd>one</dd></li><li>two</li></ul>');

      expect({ target: target.target, texts }).toEqual({ target: target.target, texts: ['list:one', 'list:two'] });
    }
  });

  it('a list wrapped in a <div> pastes as list items with no extra empty line', async () => {
    for (const target of TARGETS) {
      const texts = await pasteFirstCell(target, '<div><ul><li>one</li><li>two</li></ul></div>');

      expect({ target: target.target, texts }).toEqual({ target: target.target, texts: ['list:one', 'list:two'] });
    }
  });
});
