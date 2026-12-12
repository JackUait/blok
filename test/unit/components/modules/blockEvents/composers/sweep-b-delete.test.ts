import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseComment } from '../../../../../../src/tools';
import type { OutputBlockData } from '../../../../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, P, settle, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * Forward Delete at the end of a line, next to every kind of container.
 * The line below is the one the user sees; hidden content is never touched.
 */

if (typeof document.elementFromPoint !== 'function') {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
}

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const holder = root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);
  const editable = Array.from(holder?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

const deleteAtEnd = async (root: HTMLElement, id: string): Promise<void> => {
  const editable = ownEditable(root, id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
  await settle();
};

const caretHolder = (): HTMLElement | null => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest<HTMLElement>('[data-blok-id]') ?? null;
};

const caretBlock = (): string | null => caretHolder()?.getAttribute('data-blok-id') ?? null;

const isHidden = (holder: HTMLElement): boolean =>
  holder.classList.contains('hidden') || holder.closest('[hidden]') !== null;

/** `id:parent:text` per block in flat order; save() would drop empty lines. */
const tree = (b: Booted): string[] => b.editor.module.blockManager.blocks.map(block => {
  const content = block.holder.querySelector<HTMLElement>(':scope > [data-blok-element-content]');
  const editable = Array.from(content?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
    .find(element => element.closest('[data-blok-id]') === block.holder);

  return `${block.id}:${block.parentId ?? 'root'}:${(editable?.textContent ?? '').trim()}`;
});

const hiddenIds = (b: Booted): string[] => b.editor.module.blockManager.blocks
  .filter(block => isHidden(block.holder))
  .map(block => block.id);

const isOpen = (root: HTMLElement, id: string): string | null => {
  const holder = root.querySelector(`[data-blok-id="${id}"]`);
  const marker = Array.from(holder?.querySelectorAll('[data-blok-toggle-open]') ?? [])
    .find(element => element.closest('[data-blok-id]') === holder);

  return marker?.getAttribute('data-blok-toggle-open') ?? null;
};

const isSelected = (root: HTMLElement, id: string): boolean =>
  root.querySelector(`[data-blok-id="${id}"]`)?.getAttribute('data-blok-selected') === 'true';

/** A Delete that must change nothing: same blocks, nothing to undo. */
const expectUnchanged = async (b: Booted, id: string): Promise<void> => {
  const before = tree(b);

  await deleteAtEnd(b.root, id);

  expect(tree(b)).toEqual(before);
  expect(b.editor.history.canUndo()).toBe(false);
};

const toggle = (id: string, text: string, content: string[], open: boolean, parent?: string): OutputBlockData => ({
  id, type: 'toggle', data: { text, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});

const heading = (id: string, text: string, content: string[], open: boolean, parent?: string): OutputBlockData => ({
  id, type: 'header', data: { text, level: 2, isToggleable: true, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});

const callout = (id: string, content: string[], parent?: string): OutputBlockData => ({
  id, type: 'callout', data: { emoji: '' }, content, ...(parent === undefined ? {} : { parent }),
});

const withKids = (id: string, text: string, content: string[], parent?: string): OutputBlockData => ({
  ...P(id, text, parent), content,
});

const columns = (): OutputBlockData[] => [
  { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
  { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['a'] },
  P('a', 'left', 'c1'),
  { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['b'] },
  P('b', 'right', 'c2'),
];

const tabs = (): OutputBlockData[] => [
  { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['t1p'] },
  P('t1p', 'Alpha body', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['t2p'] },
  P('t2p', 'Beta body', 't2'),
];

const table = (): OutputBlockData[] => [
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }]] },
    content: ['x1', 'x2'],
  },
  P('x1', 'A', 'tbl'),
  P('x2', 'B', 'tbl'),
];

const database = (openPagesIn = 'side'): OutputBlockData => ({
  id: 'db',
  type: 'database',
  data: {
    title: 'Tasks',
    schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
    views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'], openPagesIn }],
    activeViewId: 'v',
  },
  content: ['r1'],
});

const listItem = (id: string, text: string, parent?: string, content?: string[]): OutputBlockData => ({
  id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }),
});

const showSecondTab = async (b: Booted): Promise<void> => {
  const pill = Array.from(b.root.querySelectorAll<HTMLElement>('[role="tab"]')).find(element => element.textContent?.includes('Beta'));

  pill?.click();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
};

describe('Delete at the end of a line (sweep B)', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('at the end of a collapsed title', () => {
    const cases: Array<[string, OutputBlockData[]]> = [
      ['a collapsed toggle', [toggle('t', 'Title', ['k'], false), P('k', 'kid', 't'), P('z', 'after')]],
      ['a collapsed toggleable heading', [heading('t', 'Head', ['k'], false), P('k', 'kid', 't'), P('z', 'after')]],
      ['a collapsed toggle with nothing after it', [toggle('t', 'Title', ['k'], false), P('k', 'kid', 't')]],
      ['a collapsed toggle with an empty title', [toggle('t', '', ['k'], false), P('k', 'kid', 't'), P('z', 'after')]],
    ];

    // What Delete does to the line below (merge, move, nothing) is not decided; only the hidden child is checked.
    it.each(cases)('of %s, the caret never lands in the hidden child', async (_name, blocks) => {
      booted = await bootExact(blocks);

      await deleteAtEnd(booted.root, 't');

      const holder = caretHolder();

      expect(holder === null ? false : isHidden(holder)).toBe(false);
      expect(caretBlock()).not.toBe('k');
      expect(tree(booted)).toContain('k:t:kid');
      expect(hiddenIds(booted)).toEqual(['k']);
      expect(isOpen(booted.root, 't')).toBe('false');
    });

    it('of a collapsed toggle with nothing after it, changes nothing', async () => {
      booted = await bootExact([toggle('t', 'Title', ['k'], false), P('k', 'kid', 't')]);

      await expectUnchanged(booted, 't');

      expect(isOpen(booted.root, 't')).toBe('false');
    });
  });

  describe('at the end of an open title', () => {
    it.each([
      ['an open toggle', toggle('t', 'Title', ['k'], true)],
      ['an open toggleable heading', heading('t', 'Head', ['k'], true)],
    ])('of %s, the first child joins the title (user decision)', async (_name, title) => {
      booted = await bootExact([title, P('k', 'kid', 't'), P('z', 'after')]);
      const { root } = booted;
      const text = String(title.data.text);

      await expectExactUndo(booted, () => deleteAtEnd(root, 't'));
      await deleteAtEnd(root, 't');

      expect(tree(booted)).toEqual([`t:root:${text}kid`, 'z:root:after']);
      expect(caretBlock()).toBe('t');
      expect(isOpen(booted.root, 't')).toBe('true');
    });
  });

  describe('a line before a collapsed toggle', () => {
    it('takes the title; the hidden child stays outside, visible, in the toggle\'s place', async () => {
      booted = await bootExact([P('cur', 'para'), toggle('t', 'Title', ['k'], false), P('k', 'kid', 't'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['cur:root:paraTitle', 'k:root:kid', 'z:root:after']);
      expect(hiddenIds(booted)).toEqual([]);
      expect(caretBlock()).toBe('cur');
    });

    it('before a collapsed toggleable heading behaves the same', async () => {
      booted = await bootExact([P('cur', 'para'), heading('t', 'Head', ['k'], false), P('k', 'kid', 't'), P('z', 'after')]);
      const { root } = booted;

      const { after } = await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));

      expect(after.saved.map(block => (block as { id: string }).id)).toEqual(['cur', 'k', 'z']);
      expect(after.saved.find(block => (block as { id: string }).id === 'k')).not.toHaveProperty('parent');
    });

    it('inside a callout behaves the same', async () => {
      booted = await bootExact([
        callout('co', ['cur', 't']), P('cur', 'para', 'co'), toggle('t', 'Title', ['k'], false, 'co'), P('k', 'kid', 't'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['co:root:', 'cur:co:paraTitle', 'k:co:kid']);
      expect(hiddenIds(booted)).toEqual([]);
    });

    it('as the last line of an open toggle behaves the same', async () => {
      booted = await bootExact([
        toggle('t', 'T', ['k', 't2'], true), P('k', 'kid', 't'), toggle('t2', 'Inner', ['d'], false, 't'), P('d', 'deep', 't2'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'k'));
      await deleteAtEnd(root, 'k');

      expect(tree(booted)).toEqual(['t:root:T', 'k:t:kidInner', 'd:t:deep']);
      expect(hiddenIds(booted)).toEqual([]);
    });

    it('keeps a nested collapsed toggle collapsed with its child hidden', async () => {
      booted = await bootExact([
        P('cur', 'para'), toggle('t', 'Title', ['t2'], false), toggle('t2', 'Inner', ['k'], false, 't'), P('k', 'deep', 't2'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['cur:root:paraTitle', 't2:root:Inner', 'k:t2:deep']);
      expect(hiddenIds(booted)).toEqual(['k']);
      expect(isOpen(root, 't2')).toBe('false');
    });
  });

  describe('a line before an open toggle', () => {
    it.each([
      ['toggle', toggle('t', 'Title', ['k'], true)],
      ['toggleable heading', heading('t', 'Title', ['k'], true)],
    ])('takes the %s title and its children become the line\'s children', async (_name, title) => {
      booted = await bootExact([P('cur', 'para'), title, P('k', 'kid', 't'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['cur:root:paraTitle', 'k:cur:kid', 'z:root:after']);
      expect(hiddenIds(booted)).toEqual([]);
      expect(caretBlock()).toBe('cur');
    });
  });

  describe('an empty line before a toggle', () => {
    it('at the top level goes away and the collapsed toggle stays, caret in its title', async () => {
      booted = await bootExact([P('cur', ''), toggle('t', 'Title', ['k'], false), P('k', 'kid', 't'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['t:root:Title', 'k:t:kid', 'z:root:after']);
      expect(hiddenIds(booted)).toEqual(['k']);
      expect(caretBlock()).toBe('t');
    });

    it('inside a callout goes away and the collapsed toggle stays', async () => {
      booted = await bootExact([
        callout('co', ['a0', 'cur', 't']), P('a0', 'first', 'co'), P('cur', '', 'co'), toggle('t', 'Title', ['k'], false, 'co'), P('k', 'kid', 't'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['co:root:', 'a0:co:first', 't:co:Title', 'k:t:kid']);
      expect(hiddenIds(booted)).toEqual(['k']);
      expect(caretBlock()).toBe('t');
    });

    it('as the first line of a callout goes away and the collapsed toggle stays', async () => {
      booted = await bootExact([
        callout('co', ['cur', 't']), P('cur', '', 'co'), toggle('t', 'Title', ['k'], false, 'co'), P('k', 'kid', 't'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['co:root:', 't:co:Title', 'k:t:kid']);
      expect(hiddenIds(booted)).toEqual(['k']);
      expect(caretBlock()).toBe('t');
    });
  });

  describe('a line before a container made of child blocks', () => {
    it('before tabs steps into the first tab', async () => {
      booted = await bootExact([P('cur', 'para'), ...tabs()]);

      await expectUnchanged(booted, 'cur');

      expect(caretBlock()).toBe('t1p');
    });

    it('before tabs showing the second tab steps into the shown tab, not the hidden one', async () => {
      booted = await bootExact([P('cur', 'para'), ...tabs()]);
      await showSecondTab(booted);

      await expectUnchanged(booted, 'cur');

      expect(caretBlock()).toBe('t2p');
    });

    it('before a table steps into its first cell and merges nothing', async () => {
      booted = await bootExact([P('cur', 'para'), ...table()]);

      await expectUnchanged(booted, 'cur');

      expect(caretBlock()).toBe('x1');
    });

    it('before a database merges nothing', async () => {
      booted = await bootExact([P('cur', 'para'), database(), { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Row' }, position: 'a0' } }]);

      await expectUnchanged(booted, 'cur');

      expect(caretBlock()).toBe('db');
    });

    it('before columns steps into the first column', async () => {
      booted = await bootExact([P('cur', 'para'), ...columns()]);

      await expectUnchanged(booted, 'cur');

      expect(caretBlock()).toBe('a');
    });

    it('before a callout steps into it', async () => {
      booted = await bootExact([P('cur', 'para'), callout('co', ['in']), P('in', 'inside', 'co')]);

      await expectUnchanged(booted, 'cur');

      expect(caretBlock()).toBe('in');
    });
  });

  describe('an empty line before a container made of child blocks', () => {
    const cases: Array<[string, OutputBlockData[], string]> = [
      ['tabs', tabs(), 't1p'],
      ['a table', table(), 'x1'],
      ['columns', columns(), 'a'],
      ['a callout', [callout('co', ['in']), P('in', 'inside', 'co')], 'in'],
    ];

    it.each(cases)('before %s goes away and the container stays', async (_name, blocks, first) => {
      booted = await bootExact([P('cur', ''), ...blocks]);
      const { root } = booted;
      const expected = tree(booted).slice(1);

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(expected);
      expect(caretBlock()).toBe(first);
    });

    it('before a database goes away and the database stays', async () => {
      booted = await bootExact([P('cur', ''), database(), { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Row' }, position: 'a0' } }]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted).map(entry => entry.split(':')[0])).toEqual(['db', 'r1']);
    });
  });

  describe('lines with children', () => {
    it('at the end of a line whose own child is below joins that child (user decision)', async () => {
      booted = await bootExact([withKids('cur', 'para', ['m']), P('m', 'milk', 'cur'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['cur:root:paramilk', 'z:root:after']);
      expect(caretBlock()).toBe('cur');
    });

    it('at the end of a nested line whose own child is below joins that child (user decision)', async () => {
      booted = await bootExact([withKids('top', 'top', ['m']), withKids('m', 'milk', ['d'], 'top'), P('d', 'deep', 'm'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'm'));
      await deleteAtEnd(root, 'm');

      expect(tree(booted)).toEqual(['top:root:top', 'm:top:milkdeep', 'z:root:after']);
    });

    it('at the end of a list item whose sub-item is below joins the sub-item (user decision)', async () => {
      booted = await bootExact([listItem('li', 'item', undefined, ['lk']), listItem('lk', 'sub', 'li'), listItem('l2', 'two')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'li'));
      await deleteAtEnd(root, 'li');

      expect(tree(booted)).toEqual(['li:root:itemsub', 'l2:root:two']);
    });

    it('at the end of the last sub-item before the next outer item joins that item (user decision)', async () => {
      booted = await bootExact([listItem('li', 'item', undefined, ['lk']), listItem('lk', 'sub', 'li'), listItem('l2', 'two')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'lk'));
      await deleteAtEnd(root, 'lk');

      expect(tree(booted)).toEqual(['li:root:item', 'lk:li:subtwo']);
    });

    it('a line before a line with children takes its text and its children', async () => {
      booted = await bootExact([P('cur', 'para'), withKids('x', 'xx', ['m']), P('m', 'milk', 'x'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['cur:root:paraxx', 'm:cur:milk', 'z:root:after']);
      expect(caretBlock()).toBe('cur');
    });

    it('an empty line before a line with children takes its text and its children', async () => {
      booted = await bootExact([P('cur', ''), withKids('x', 'xx', ['m']), P('m', 'milk', 'x'), P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['cur:root:xx', 'm:cur:milk', 'z:root:after']);
    });

    it('a line before a quote with children takes its text and its children', async () => {
      booted = await bootExact([P('cur', 'para'), { id: 'q', type: 'quote', data: { text: 'Quoted' }, content: ['qk'] }, P('qk', 'qkid', 'q')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['cur:root:paraQuoted', 'qk:cur:qkid']);
    });

    it('a line before a list item with a sub-item takes its text and its sub-item', async () => {
      booted = await bootExact([P('cur', 'para'), listItem('li', 'item', undefined, ['lk']), listItem('lk', 'sub', 'li')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted)).toEqual(['cur:root:paraitem', 'lk:cur:sub']);
    });
  });

  describe('the last line of a container, with a line outside below', () => {
    it('in a callout does not pull the outside line in', async () => {
      booted = await bootExact([callout('co', ['in']), P('in', 'inside', 'co'), P('z', 'after')]);

      await expectUnchanged(booted, 'in');

      expect(caretBlock()).toBe('in');
    });

    it('in a callout, when empty, stays and does not pull the outside line in', async () => {
      booted = await bootExact([callout('co', ['a0', 'in']), P('a0', 'first', 'co'), P('in', '', 'co'), P('z', 'after')]);

      await expectUnchanged(booted, 'in');
    });

    it('in an open toggle does not pull the outside line in', async () => {
      booted = await bootExact([toggle('t', 'T', ['k'], true), P('k', 'kid', 't'), P('z', 'after')]);

      await expectUnchanged(booted, 'k');
    });

    it('of the first column does not pull in the next column', async () => {
      booted = await bootExact(columns());

      await expectUnchanged(booted, 'a');
    });

    it('of the last column does not pull the outside line in', async () => {
      booted = await bootExact([...columns(), P('z', 'after')]);

      await expectUnchanged(booted, 'b');
    });

    it('of a tab does not pull in the hidden tab or the outside line', async () => {
      booted = await bootExact([...tabs(), P('z', 'after')]);

      await expectUnchanged(booted, 't1p');
    });

    it('of the shown second tab does not pull the outside line in', async () => {
      booted = await bootExact([...tabs(), P('z', 'after')]);
      await showSecondTab(booted);

      await expectUnchanged(booted, 't2p');
    });
  });

  describe('a line before a block with no text', () => {
    it('before a divider selects it and changes nothing', async () => {
      booted = await bootExact([P('cur', 'para'), { id: 'dv', type: 'divider', data: {} }, P('z', 'after')]);

      await expectUnchanged(booted, 'cur');

      expect(isSelected(booted.root, 'dv')).toBe(true);
    });

    it('an empty line before a divider goes and the divider is selected', async () => {
      booted = await bootExact([P('cur', ''), { id: 'dv', type: 'divider', data: {} }, P('z', 'after')]);
      const { root } = booted;

      await expectExactUndo(booted, () => deleteAtEnd(root, 'cur'));
      await deleteAtEnd(root, 'cur');

      expect(tree(booted).map(entry => entry.split(':')[0])).toEqual(['dv', 'z']);
      expect(isSelected(root, 'dv')).toBe(true);
    });

    it('an empty line before an image goes and the image is selected', async () => {
      booted = await bootExact([P('cur', ''), { id: 'im', type: 'image', data: { url: 'https://example.com/a.png' } }, P('z', 'after')]);
      const { root } = booted;

      await deleteAtEnd(root, 'cur');

      expect(tree(booted).map(entry => entry.split(':')[0])).toEqual(['im', 'z']);
      expect(isSelected(root, 'im')).toBe(true);
    });
  });

  describe('a line before a code block', () => {
    it('does nothing', async () => {
      booted = await bootExact([P('cur', 'para'), { id: 'cd', type: 'code', data: { code: 'let a', language: 'javascript' } }]);

      await expectUnchanged(booted, 'cur');

      expect(caretBlock()).toBe('cur');
    });
  });

  describe('a database row page', () => {
    it.each(['side', 'center', 'full'])('Delete at the end of the last body line keeps the row\'s comment thread (%s)', async (mode) => {
      booted = await bootExact([
        database(mode),
        { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Row' }, position: 'a0' }, content: ['b1', 'c1'] },
        P('b1', 'row body', 'r1'),
        { id: 'c1', type: 'database-comment', parent: 'r1', data: { text: 'a comment', createdAt: 1 } },
      ], { tools: { ...ALL_TOOLS, 'database-comment': DatabaseComment } });
      const { root, editor } = booted;

      root.querySelector<HTMLElement>('[data-row-id="r1"] [data-blok-database-table-open]')?.click();
      await settle();
      editor.module.yjsManager.stopCapturing();

      expect(editor.module.blockManager.getBlockById('c1')).toBeDefined();
      expect(isHidden(document.querySelector<HTMLElement>('[data-blok-id="b1"]') ?? root)).toBe(false);

      await deleteAtEnd(document.body, 'b1');

      expect((await editor.save()).blocks.map(block => block.id)).toEqual(['db', 'r1', 'b1', 'c1']);
      expect(editor.module.blockManager.getBlockById('c1')).toBeDefined();
    });
  });
});
