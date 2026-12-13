import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { blocksAsHtml } from '../helpers/saved-as-html';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { dragBetweenCharacters, pointAtCharacter } from '../helpers/text-drag';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * Card 15: a mouse drag that starts in a line inside a container and ends
 * outside it, or in another container, stays a TEXT selection of exactly what
 * was dragged. Hidden content (inactive tabs, collapsed children, a row's
 * page) is never deleted by a key press over such a range.
 * Lab 2, cards 10-12: a callout whose only line the delete takes goes too.
 * Across two columns or out of the tabs the ends do not join: just the
 * selected text goes, a column left with nothing goes, and a tab stays.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

type Block = OutputBlockData;

const HOLDER_ID = 'blok';

const createBlok = async (page: Page, blocks: Block[]): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    container.style.cssText = 'max-width:900px;margin:40px auto 0';
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks });
  await openFixtureToggles(page, { blocks });
};

/** `id:type:text:parent` per saved block; tabs read their title. */
const saved = async (page: Page): Promise<string[]> =>
  blocksAsHtml(await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []))
    .map(block => {
      const text: unknown = block.data.text ?? block.data.title;

      return `${String(block.id)}:${block.type}:${typeof text === 'string' ? text : ''}:${block.parent ?? 'root'}`;
    });

/** The same entry without its parent, for content that may move but must stay. */
const withoutParent = (entry: string): string => entry.split(':').slice(0, 3).join(':');

const entryOf = (entries: string[], id: string): string | undefined => entries.find(entry => entry.startsWith(`${id}:`));

/**
 * The selected slice of each VISIBLE editing host. A collapsed toggle's lines
 * sit in the DOM between its title and the next line, so a native range over
 * them holds their text too; whether a key takes it is checked on save.
 */
const visibleSelectedTexts = (page: Page): Promise<string[]> => page.evaluate(() => {
  const selection = document.getSelection();

  if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) {
    return [];
  }
  const range = selection.getRangeAt(0);

  return Array.from(document.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .filter(host => host.checkVisibility() && range.intersectsNode(host))
    .map(host => {
      const sub = document.createRange();

      sub.selectNodeContents(host);
      if (range.compareBoundaryPoints(Range.START_TO_START, sub) > 0) {
        sub.setStart(range.startContainer, range.startOffset);
      }
      if (range.compareBoundaryPoints(Range.END_TO_END, sub) < 0) {
        sub.setEnd(range.endContainer, range.endOffset);
      }

      return sub.toString();
    })
    .filter(text => text.length > 0);
});

const editable = (page: Page, id: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

const selectedBlocks = (page: Page): ReturnType<Page['locator']> => page.locator('[data-blok-selected="true"]');

const p = (id: string, text: string, parent?: string, content?: string[]): Block => ({
  id, type: 'paragraph', data: { text },
  ...(parent === undefined ? {} : { parent }),
  ...(content === undefined ? {} : { content }),
});

const toggle = (id: string, text: string, content: string[], open: boolean, parent?: string): Block => ({
  id, type: 'toggle', data: { text, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});

const toggleHeading = (id: string, text: string, content: string[], open: boolean, parent?: string): Block => ({
  id, type: 'header', data: { text, level: 2, isToggleable: true, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});

const callout = (id: string, content: string[], parent?: string): Block => ({
  id, type: 'callout', data: {}, content, ...(parent === undefined ? {} : { parent }),
});

/** A row of two columns: `l1`,`l2` in the left one, `r1` in the right one. */
const columns = (parent?: string): Block[] => [
  { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'], ...(parent === undefined ? {} : { parent }) },
  { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['l1', 'l2'] },
  p('l1', 'left', 'c1'),
  p('l2', 'lower', 'c1'),
  { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
  p('r1', 'right', 'c2'),
];

const tabs = (): Block[] => [
  { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['t1p', 't1q'] },
  p('t1p', 'one', 't1'),
  p('t1q', 'two', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['t2p'] },
  p('t2p', 'secret', 't2'),
];

const table = (): Block[] => [
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }], [{ blocks: ['x3'] }, { blocks: ['x4'] }]] },
    content: ['x1', 'x2', 'x3', 'x4'],
  },
  p('x1', 'cellA', 'tbl'),
  p('x2', 'cellB', 'tbl'),
  p('x3', 'cellC', 'tbl'),
  p('x4', 'cellD', 'tbl'),
];

const list = (id: string, text: string, parent?: string, content?: string[]): Block => ({
  id, type: 'list', data: { text, style: 'unordered' },
  ...(parent === undefined ? {} : { parent }),
  ...(content === undefined ? {} : { content }),
});

/**
 * What the keys must do over the range.
 * - `join`: decided (card 15). Backspace leaves `id` holding `text`; a typed Q
 *   goes at `at`. `gone` blocks leave; `kept` blocks stay with their text;
 *   `placed` entries must be saved exactly, parent included.
 * - `split` (cards 11, 12): the ends do not join. Backspace leaves each `after`
 *   id holding its text; a typed Q goes into `at` at that offset. `parents`
 *   are `id:parent` pairs that must hold after either key.
 * - `keepHidden`: not decided; only checks no hidden or outside content goes.
 */
type Outcome =
  | { kind: 'join'; id: string; text: string; at: number; gone: string[]; kept: string[]; placed?: string[] }
  | { kind: 'split'; after: Record<string, string>; at: [string, number]; gone: string[]; kept: string[]; parents?: string[] }
  | { kind: 'keepHidden'; kept: string[] };

interface Case {
  name: string;
  blocks: Block[];
  from: [string, number];
  to: [string, number];
  /** Per-host slices the drag must select, or null to check only that it starts in `from`. */
  texts: string[] | null;
  outcome: Outcome;
}

const CASES: Case[] = [
  // Toggle, open
  {
    name: 'open toggle line -> line below (down)',
    blocks: [toggle('t', 'Title', ['k', 'k2'], true), p('k', 'kid', 't'), p('k2', 'kid2', 't'), p('z', 'zed')],
    from: ['k2', 1], to: ['z', 1], texts: ['id2', 'z'],
    outcome: { kind: 'join', id: 'k2', text: 'ked', at: 1, gone: ['z'], kept: ['t', 'k'] },
  },
  {
    name: 'line below -> open toggle line (up)',
    blocks: [toggle('t', 'Title', ['k', 'k2'], true), p('k', 'kid', 't'), p('k2', 'kid2', 't'), p('z', 'zed')],
    from: ['z', 1], to: ['k2', 1], texts: ['id2', 'z'],
    outcome: { kind: 'join', id: 'k2', text: 'ked', at: 1, gone: ['z'], kept: ['t', 'k'] },
  },
  {
    name: 'open toggle line -> line above (up)',
    blocks: [p('a', 'alpha'), toggle('t', 'Title', ['k', 'k2'], true), p('k', 'kid', 't'), p('k2', 'kid2', 't')],
    from: ['k', 1], to: ['a', 2], texts: ['pha', 'Title', 'k'],
    outcome: { kind: 'join', id: 'a', text: 'alid', at: 2, gone: ['k'], kept: ['k2'] },
  },
  {
    name: 'line above -> open toggle line (down)',
    blocks: [p('a', 'alpha'), toggle('t', 'Title', ['k', 'k2'], true), p('k', 'kid', 't'), p('k2', 'kid2', 't')],
    from: ['a', 2], to: ['k', 1], texts: ['pha', 'Title', 'k'],
    outcome: { kind: 'join', id: 'a', text: 'alid', at: 2, gone: ['k'], kept: ['k2'] },
  },
  // Toggle, collapsed: the drag starts in its title
  {
    name: 'collapsed toggle title -> line below (down)',
    blocks: [toggle('t', 'Title', ['k'], false), p('k', 'kid', 't'), p('z', 'zed')],
    from: ['t', 2], to: ['z', 1], texts: ['tle', 'z'],
    outcome: { kind: 'join', id: 't', text: 'Tied', at: 2, gone: ['z'], kept: ['k'] },
  },
  {
    name: 'line below -> collapsed toggle title (up)',
    blocks: [toggle('t', 'Title', ['k'], false), p('k', 'kid', 't'), p('z', 'zed')],
    from: ['z', 1], to: ['t', 2], texts: ['tle', 'z'],
    outcome: { kind: 'join', id: 't', text: 'Tied', at: 2, gone: ['z'], kept: ['k'] },
  },
  {
    // Same as the keyboard range (sweep-e E-ts-into-collapsed-toggle): the hidden line goes under the joined line, shown.
    name: 'collapsed toggle title -> line above (up); the hidden line stays, under the joined line',
    blocks: [p('a', 'alpha'), toggle('t', 'Title', ['k'], false), p('k', 'kid', 't')],
    from: ['t', 2], to: ['a', 2], texts: ['pha', 'Ti'],
    outcome: { kind: 'join', id: 'a', text: 'altle', at: 2, gone: [], kept: ['k'], placed: ['k:paragraph:kid:a'] },
  },
  // Toggleable heading
  {
    name: 'open toggle heading line -> line below (down)',
    blocks: [toggleHeading('h', 'Head', ['k', 'k2'], true), p('k', 'kid', 'h'), p('k2', 'kid2', 'h'), p('z', 'zed')],
    from: ['k2', 1], to: ['z', 1], texts: ['id2', 'z'],
    outcome: { kind: 'join', id: 'k2', text: 'ked', at: 1, gone: ['z'], kept: ['h', 'k'] },
  },
  {
    name: 'line below -> open toggle heading line (up)',
    blocks: [toggleHeading('h', 'Head', ['k', 'k2'], true), p('k', 'kid', 'h'), p('k2', 'kid2', 'h'), p('z', 'zed')],
    from: ['z', 1], to: ['k2', 1], texts: ['id2', 'z'],
    outcome: { kind: 'join', id: 'k2', text: 'ked', at: 1, gone: ['z'], kept: ['h', 'k'] },
  },
  {
    name: 'collapsed toggle heading title -> line below (down)',
    blocks: [toggleHeading('h', 'Head', ['k'], false), p('k', 'kid', 'h'), p('z', 'zed')],
    from: ['h', 2], to: ['z', 1], texts: ['ad', 'z'],
    outcome: { kind: 'join', id: 'h', text: 'Heed', at: 2, gone: ['z'], kept: ['k'] },
  },
  {
    name: 'line below -> collapsed toggle heading title (up)',
    blocks: [toggleHeading('h', 'Head', ['k'], false), p('k', 'kid', 'h'), p('z', 'zed')],
    from: ['z', 1], to: ['h', 2], texts: ['ad', 'z'],
    outcome: { kind: 'join', id: 'h', text: 'Heed', at: 2, gone: ['z'], kept: ['k'] },
  },
  // Callout
  {
    name: 'callout line -> line below (down)',
    blocks: [callout('co', ['c1p', 'c2p']), p('c1p', 'one', 'co'), p('c2p', 'two', 'co'), p('z', 'zed')],
    from: ['c2p', 1], to: ['z', 1], texts: ['wo', 'z'],
    outcome: { kind: 'join', id: 'c2p', text: 'ted', at: 1, gone: ['z'], kept: ['co', 'c1p'] },
  },
  {
    name: 'line below -> callout line (up)',
    blocks: [callout('co', ['c1p', 'c2p']), p('c1p', 'one', 'co'), p('c2p', 'two', 'co'), p('z', 'zed')],
    from: ['z', 1], to: ['c2p', 1], texts: ['wo', 'z'],
    outcome: { kind: 'join', id: 'c2p', text: 'ted', at: 1, gone: ['z'], kept: ['co', 'c1p'] },
  },
  {
    name: 'callout line -> line above (up)',
    blocks: [p('a', 'alpha'), callout('co', ['c1p', 'c2p']), p('c1p', 'one', 'co'), p('c2p', 'two', 'co')],
    from: ['c1p', 1], to: ['a', 2], texts: ['pha', 'o'],
    outcome: { kind: 'join', id: 'a', text: 'alne', at: 2, gone: ['c1p'], kept: ['c2p'] },
  },
  {
    name: 'line above -> the only line of a callout (lab card 10): the callout goes',
    blocks: [p('a', 'alpha'), callout('co', ['c1p']), p('c1p', 'one', 'co'), p('z', 'zed')],
    from: ['a', 2], to: ['c1p', 1], texts: ['pha', 'o'],
    outcome: { kind: 'join', id: 'a', text: 'alne', at: 2, gone: ['co', 'c1p'], kept: ['z'] },
  },
  // Column
  {
    name: 'column line -> line below the row (down)',
    blocks: [...columns(), p('z', 'zed')],
    from: ['l2', 1], to: ['z', 1], texts: ['ower', 'right', 'z'],
    outcome: { kind: 'join', id: 'l2', text: 'led', at: 1, gone: ['z', 'r1'], kept: ['l1'] },
  },
  {
    name: 'line below the row -> column line (up)',
    blocks: [...columns(), p('z', 'zed')],
    from: ['z', 1], to: ['l2', 1], texts: ['ower', 'right', 'z'],
    outcome: { kind: 'join', id: 'l2', text: 'led', at: 1, gone: ['z', 'r1'], kept: ['l1'] },
  },
  {
    name: 'column line -> line above (up)',
    blocks: [p('a', 'alpha'), ...columns()],
    from: ['l1', 2], to: ['a', 2], texts: ['pha', 'le'],
    outcome: { kind: 'join', id: 'a', text: 'alft', at: 2, gone: ['l1'], kept: ['l2', 'r1'] },
  },
  {
    name: 'line above -> column line (down)',
    blocks: [p('a', 'alpha'), ...columns()],
    from: ['a', 2], to: ['l1', 2], texts: ['pha', 'le'],
    outcome: { kind: 'join', id: 'a', text: 'alft', at: 2, gone: ['l1'], kept: ['l2', 'r1'] },
  },
  {
    name: 'column 1 line -> column 2 line (lab card 11)',
    blocks: [...columns(), p('z', 'zed')],
    from: ['l1', 2], to: ['r1', 2], texts: ['ft', 'lower', 'ri'],
    outcome: { kind: 'split', after: { l1: 'le', r1: 'ght' }, at: ['l1', 2], gone: ['l2'], kept: ['cl', 'c1', 'c2', 'z'] },
  },
  {
    name: 'column 2 line -> column 1 line (lab card 11)',
    blocks: [...columns(), p('z', 'zed')],
    from: ['r1', 2], to: ['l1', 2], texts: ['ft', 'lower', 'ri'],
    outcome: { kind: 'split', after: { l1: 'le', r1: 'ght' }, at: ['l1', 2], gone: ['l2'], kept: ['cl', 'c1', 'c2', 'z'] },
  },
  {
    // The row left with one column unwraps, as for any emptied column.
    name: 'column 1 start -> column 2 line (lab card 11): the emptied left column goes',
    blocks: [...columns(), p('z', 'zed')],
    from: ['l1', 0], to: ['r1', 2], texts: ['left', 'lower', 'ri'],
    outcome: { kind: 'split', after: { r1: 'ght' }, at: ['r1', 0], gone: ['l1', 'l2', 'c1'], kept: ['z'], parents: ['r1:root'] },
  },
  {
    name: 'column 1 line -> column 2 end (lab card 11): the emptied right column goes',
    blocks: [...columns(), p('z', 'zed')],
    from: ['l1', 2], to: ['r1', 5], texts: ['ft', 'lower', 'right'],
    outcome: { kind: 'split', after: { l1: 'le' }, at: ['l1', 2], gone: ['l2', 'r1', 'c2'], kept: ['z'], parents: ['l1:root'] },
  },
  {
    name: 'column line inside an open toggle -> line below the toggle (down)',
    blocks: [toggle('t', 'Title', ['cl'], true), ...columns('t'), p('z', 'zed')],
    from: ['l2', 1], to: ['z', 1], texts: ['ower', 'right', 'z'],
    outcome: { kind: 'join', id: 'l2', text: 'led', at: 1, gone: ['z', 'r1'], kept: ['t', 'l1'] },
  },
  {
    name: 'line below the toggle -> column line inside it (up)',
    blocks: [toggle('t', 'Title', ['cl'], true), ...columns('t'), p('z', 'zed')],
    from: ['z', 1], to: ['l2', 1], texts: ['ower', 'right', 'z'],
    outcome: { kind: 'join', id: 'l2', text: 'led', at: 1, gone: ['z', 'r1'], kept: ['t', 'l1'] },
  },
  // Tabs
  {
    name: 'active tab line -> line below the tabs (lab card 12)',
    blocks: [...tabs(), p('z', 'zed')],
    from: ['t1q', 1], to: ['z', 1], texts: ['wo', 'z'],
    outcome: { kind: 'split', after: { t1q: 't', z: 'ed' }, at: ['t1q', 1], gone: [], kept: ['tb', 't1', 't1p', 't2', 't2p'] },
  },
  {
    name: 'line below the tabs -> active tab line (lab card 12)',
    blocks: [...tabs(), p('z', 'zed')],
    from: ['z', 1], to: ['t1q', 1], texts: ['wo', 'z'],
    outcome: { kind: 'split', after: { t1q: 't', z: 'ed' }, at: ['t1q', 1], gone: [], kept: ['tb', 't1', 't1p', 't2', 't2p'] },
  },
  {
    name: 'active tab line -> line above the tabs (lab card 12): the hidden tab stays',
    blocks: [p('a', 'alpha'), ...tabs()],
    from: ['t1p', 1], to: ['a', 2], texts: null,
    outcome: { kind: 'split', after: { a: 'al', t1p: 'ne' }, at: ['a', 2], gone: [], kept: ['tb', 't1', 't1q', 't2', 't2p'] },
  },
  {
    name: 'line above the tabs -> active tab line (lab card 12): the hidden tab stays',
    blocks: [p('a', 'alpha'), ...tabs()],
    from: ['a', 2], to: ['t1p', 1], texts: null,
    outcome: { kind: 'split', after: { a: 'al', t1p: 'ne' }, at: ['a', 2], gone: [], kept: ['tb', 't1', 't1q', 't2', 't2p'] },
  },
  {
    name: 'active tab line -> a callout line below the tabs (lab card 12): the hidden tab stays',
    blocks: [...tabs(), callout('co', ['c1p']), p('c1p', 'inside', 'co')],
    from: ['t1q', 1], to: ['c1p', 2], texts: ['wo', 'in'],
    outcome: { kind: 'split', after: { t1q: 't', c1p: 'side' }, at: ['t1q', 1], gone: [], kept: ['tb', 't1', 't1p', 't2', 't2p', 'co'] },
  },
  // Table (lab 3, card 3): only the selected text goes, the table and its other cells stay
  {
    name: 'line above a table -> a cell (lab 3 card 3)',
    blocks: [p('a', 'alpha'), ...table()],
    from: ['a', 2], to: ['x1', 2], texts: ['pha', 'ce'],
    outcome: { kind: 'split', after: { a: 'al', x1: 'llA' }, at: ['a', 2], gone: [], kept: ['tbl', 'x2', 'x3', 'x4'] },
  },
  {
    name: 'table cell -> line below the table (lab 3 card 3)',
    blocks: [...table(), p('z', 'zed')],
    from: ['x3', 2], to: ['z', 1], texts: null,
    outcome: { kind: 'split', after: { x3: 'ce', z: 'ed' }, at: ['x3', 2], gone: [], kept: ['tbl', 'x1', 'x2', 'x4'] },
  },
  {
    name: 'table cell -> line above the table (lab 3 card 3)',
    blocks: [p('a', 'alpha'), ...table()],
    from: ['x2', 2], to: ['a', 2], texts: null,
    outcome: { kind: 'split', after: { a: 'al', x2: 'llB' }, at: ['a', 2], gone: [], kept: ['tbl', 'x1', 'x3', 'x4'] },
  },
  // Quote and list with nested children
  {
    name: 'quote child line -> line below (down)',
    blocks: [{ id: 'q', type: 'quote', data: { text: 'said', size: 'default' }, content: ['n', 'm'] }, p('n', 'nest', 'q'), p('m', 'more', 'q'), p('z', 'zed')],
    from: ['m', 1], to: ['z', 1], texts: ['ore', 'z'],
    outcome: { kind: 'join', id: 'm', text: 'med', at: 1, gone: ['z'], kept: ['q', 'n'] },
  },
  {
    name: 'line below -> quote child line (up)',
    blocks: [{ id: 'q', type: 'quote', data: { text: 'said', size: 'default' }, content: ['n', 'm'] }, p('n', 'nest', 'q'), p('m', 'more', 'q'), p('z', 'zed')],
    from: ['z', 1], to: ['m', 1], texts: ['ore', 'z'],
    outcome: { kind: 'join', id: 'm', text: 'med', at: 1, gone: ['z'], kept: ['q', 'n'] },
  },
  {
    name: 'nested list item -> line below (down)',
    blocks: [list('li', 'item', undefined, ['sub', 'sub2']), list('sub', 'sub', 'li'), list('sub2', 'subtwo', 'li'), p('z', 'zed')],
    from: ['sub2', 1], to: ['z', 1], texts: ['ubtwo', 'z'],
    outcome: { kind: 'join', id: 'sub2', text: 'sed', at: 1, gone: ['z'], kept: ['li', 'sub'] },
  },
  {
    name: 'line below -> nested list item (up)',
    blocks: [list('li', 'item', undefined, ['sub', 'sub2']), list('sub', 'sub', 'li'), list('sub2', 'subtwo', 'li'), p('z', 'zed')],
    from: ['z', 1], to: ['sub2', 1], texts: ['ubtwo', 'z'],
    outcome: { kind: 'join', id: 'sub2', text: 'sed', at: 1, gone: ['z'], kept: ['li', 'sub'] },
  },
  // Three deep: callout in a toggle in a column
  {
    name: 'callout line in a toggle in a column -> line below the row (down)',
    blocks: [
      { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
      { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['t'] },
      toggle('t', 'Title', ['co'], true, 'c1'),
      callout('co', ['d1', 'd2'], 't'),
      p('d1', 'deep', 'co'),
      p('d2', 'deeper', 'co'),
      { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
      p('r1', 'right', 'c2'),
      p('z', 'zed'),
    ],
    from: ['d2', 1], to: ['z', 1], texts: ['eeper', 'right', 'z'],
    outcome: { kind: 'join', id: 'd2', text: 'ded', at: 1, gone: ['z', 'r1'], kept: ['t', 'co', 'd1'] },
  },
  {
    name: 'line below the row -> callout line in a toggle in a column (up)',
    blocks: [
      { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
      { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['t'] },
      toggle('t', 'Title', ['co'], true, 'c1'),
      callout('co', ['d1', 'd2'], 't'),
      p('d1', 'deep', 'co'),
      p('d2', 'deeper', 'co'),
      { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
      p('r1', 'right', 'c2'),
      p('z', 'zed'),
    ],
    from: ['z', 1], to: ['d2', 1], texts: ['eeper', 'right', 'z'],
    outcome: { kind: 'join', id: 'd2', text: 'ded', at: 1, gone: ['z', 'r1'], kept: ['t', 'co', 'd1'] },
  },
];

type JoinOutcome = Extract<Outcome, { kind: 'join' }>;

const JOIN_CASES = CASES.flatMap(item => item.outcome.kind === 'join' && item.texts !== null
  ? [{ ...item, texts: item.texts, outcome: item.outcome }]
  : []);
const SPLIT_CASES = CASES.flatMap(item => item.outcome.kind === 'split' ? [{ ...item, outcome: item.outcome }] : []);
const KEEP_CASES = CASES.flatMap(item => item.outcome.kind === 'keepHidden' ? [{ ...item, outcome: item.outcome }] : []);

const dragCase = async (page: Page, item: Case): Promise<void> => {
  await dragBetweenCharacters(
    page,
    { editable: editable(page, item.from[0]), offset: item.from[1] },
    { editable: editable(page, item.to[0]), offset: item.to[1] }
  );
};

/** No block is selected and the range holds exactly these per-line slices. */
const expectExactTextSelection = async (page: Page, texts: string[]): Promise<void> => {
  await expect(selectedBlocks(page)).toHaveCount(0);
  expect(await visibleSelectedTexts(page)).toEqual(texts);
};

/** No block is selected and some visible text is. */
const expectSomeTextSelection = async (page: Page): Promise<void> => {
  await expect(selectedBlocks(page)).toHaveCount(0);
  expect(await visibleSelectedTexts(page)).not.toEqual([]);
};

const expectKept = (after: string[], before: string[], ids: string[]): void => {
  expect(ids.map(id => withoutParent(entryOf(after, id) ?? 'missing')))
    .toEqual(ids.map(id => withoutParent(entryOf(before, id) ?? 'fixture')));
};

const textOfBlock = async (page: Page, id: string): Promise<string | undefined> => entryOf(await saved(page), id)?.split(':')[2];

/** Call after the joined text landed: the `gone` blocks left, the `kept` ones stayed. */
const expectRestOfJoin = async (page: Page, before: string[], outcome: JoinOutcome): Promise<void> => {
  const after = await saved(page);

  expect(outcome.gone.filter(id => entryOf(after, id) !== undefined)).toEqual([]);
  expectKept(after, before, outcome.kept);
  expect((outcome.placed ?? []).filter(entry => !after.includes(entry))).toEqual([]);
};

test.describe('a mouse drag out of a container stays a text selection (card 15)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  for (const item of JOIN_CASES) {
    test(`${item.name}: Backspace joins the ends`, async ({ page }) => {
      await createBlok(page, item.blocks);
      const before = await saved(page);

      await dragCase(page, item);
      await expectExactTextSelection(page, item.texts);

      await page.keyboard.press('Backspace');
      await expect.poll(() => textOfBlock(page, item.outcome.id)).toBe(item.outcome.text);
      await expectRestOfJoin(page, before, item.outcome);
    });

    test(`${item.name}: a typed letter replaces just the range`, async ({ page }) => {
      await createBlok(page, item.blocks);
      const before = await saved(page);
      const { text, at } = item.outcome;

      await dragCase(page, item);
      await expectExactTextSelection(page, item.texts);

      await page.keyboard.type('Q');
      await expect.poll(() => textOfBlock(page, item.outcome.id)).toBe(`${text.slice(0, at)}Q${text.slice(at)}`);
      await expectRestOfJoin(page, before, item.outcome);
    });
  }

  for (const item of SPLIT_CASES) {
    const { after, at, gone, kept, parents } = item.outcome;
    const expectRest = async (page: Page, before: string[]): Promise<void> => {
      const now = await saved(page);

      expect(gone.filter(id => entryOf(now, id) !== undefined)).toEqual([]);
      expectKept(now, before, kept);
      expect((parents ?? []).filter(pair => !now.some(entry => `${entry.split(':')[0]}:${entry.split(':').at(-1) ?? ''}` === pair))).toEqual([]);
    };

    test(`${item.name}: Backspace deletes just the selected text, no join`, async ({ page }) => {
      await createBlok(page, item.blocks);
      const before = await saved(page);

      await dragCase(page, item);
      await (item.texts === null ? expectSomeTextSelection(page) : expectExactTextSelection(page, item.texts));

      await page.keyboard.press('Backspace');
      await expect.poll(async () => Promise.all(Object.keys(after).map(id => textOfBlock(page, id)))).toEqual(Object.values(after));
      await expectRest(page, before);
    });

    test(`${item.name}: a typed letter goes where the selection began`, async ({ page }) => {
      await createBlok(page, item.blocks);
      const before = await saved(page);
      const typed = { ...after, [at[0]]: `${after[at[0]].slice(0, at[1])}Q${after[at[0]].slice(at[1])}` };

      await dragCase(page, item);
      await (item.texts === null ? expectSomeTextSelection(page) : expectExactTextSelection(page, item.texts));

      await page.keyboard.type('Q');
      await expect.poll(async () => Promise.all(Object.keys(typed).map(id => textOfBlock(page, id)))).toEqual(Object.values(typed));
      await expectRest(page, before);
    });
  }

  test('column 1 start -> column 2 end (lab card 11): both columns emptied, the row goes and an empty line takes its place', async ({ page }) => {
    await createBlok(page, [...columns(), p('z', 'zed')]);
    const withoutId = async (): Promise<string[]> => (await saved(page)).map(entry => entry.split(':').slice(1).join(':'));

    await dragCase(page, { name: '', blocks: [], from: ['l1', 0], to: ['r1', 5], texts: null, outcome: { kind: 'keepHidden', kept: [] } });
    await expectExactTextSelection(page, ['left', 'lower', 'right']);

    await page.keyboard.press('Backspace');
    await expect(page.locator('[data-blok-id="cl"]')).toHaveCount(0);
    await expect(page.locator('[data-blok-testid="blok"] [contenteditable="true"]')).toHaveCount(2);

    await page.keyboard.type('Q');
    await expect.poll(withoutId).toEqual(['paragraph:Q:root', 'paragraph:zed:root']);
  });

  test('cut from a collapsed toggle title to the line below, then paste (lab card 13, kept as is)', async ({ page }) => {
    await createBlok(page, [toggle('t', 'Title', ['k'], false), p('k', 'kid', 't'), p('z', 'zed'), p('e', '')]);

    await dragCase(page, { name: '', blocks: [], from: ['t', 2], to: ['z', 1], texts: null, outcome: { kind: 'keepHidden', kept: [] } });
    await expectExactTextSelection(page, ['tle', 'z']);

    await page.evaluate(() => {
      window.addEventListener('cut', (event) => {
        const data = event.clipboardData;

        document.body.dataset.cutHtml = data?.getData('text/html') ?? '';
        document.body.dataset.cutPlain = data?.getData('text/plain') ?? '';
        document.body.dataset.cutBlok = data?.getData('application/x-blok') ?? '';
      }, { once: true });
    });
    await page.keyboard.press('ControlOrMeta+x');
    await expect.poll(() => saved(page)).toEqual(['t:toggle:Tied:root', 'k:paragraph:kid:t', 'e:paragraph::root']);

    await editable(page, 'e').click();
    await page.evaluate(() => {
      const transfer = new DataTransfer();

      transfer.setData('text/html', document.body.dataset.cutHtml ?? '');
      transfer.setData('text/plain', document.body.dataset.cutPlain ?? '');
      transfer.setData('application/x-blok', document.body.dataset.cutBlok ?? '');
      (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }));
    });
    // The paste brings back the toggle with its line, under new ids.
    await expect.poll(async () => (await saved(page)).map(entry => entry.split(':').slice(1, 3).join(':')))
      .toEqual(['toggle:Tied', 'paragraph:kid', 'toggle:tle', 'paragraph:kid', 'paragraph:z']);
    const after = await saved(page);

    expect(after[3].split(':')[3]).toBe(after[2].split(':')[0]);
  });

  for (const item of KEEP_CASES) {
    for (const [label, press] of [['Backspace', 'Backspace'], ['a typed letter', 'Q']] as const) {
      test(`${item.name}: ${label} keeps it`, async ({ page }) => {
        await createBlok(page, item.blocks);
        const before = await saved(page);

        await dragCase(page, item);
        await expectSomeTextSelection(page);

        await page.keyboard.press(press);
        await expect.poll(async () => (await saved(page)).length).toBeGreaterThan(0);
        expectKept(await saved(page), before, item.outcome.kept);
      });
    }
  }
});

const SCHEMA = [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }];

const databaseBlocks = (mode: 'side' | 'center' | 'full'): Block[] => [
  p('p-before', 'Before'),
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: SCHEMA,
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], openPagesIn: mode }],
      activeViewId: 'v1',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'p-title': 'Alpha' } }, content: ['b1', 'b2'] },
  p('b1', 'body one', 'r1'),
  p('b2', 'body two', 'r1'),
  { id: 'r2', type: 'database-row', parent: 'db-1', data: { position: 'a1', properties: { 'p-title': 'Bravo' } } },
  p('p-after', 'After'),
];

test.describe('a mouse drag out of a database row page body', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  for (const mode of ['side', 'center', 'full'] as const) {
    for (const direction of ['down', 'up'] as const) {
      test(`${mode} peek: body line -> outside the peek (${direction}); no block selection, nothing outside the body goes`, async ({ page }) => {
        await createBlok(page, databaseBlocks(mode));
        const row = page.locator('[data-blok-database-table-row][data-row-id="r1"]');

        await row.hover();
        await row.locator('[data-blok-database-table-open]').click();
        await expect(page.locator('[data-blok-database-drawer]')).toHaveAttribute('data-peek-mode', mode);
        await expect(editable(page, 'b1')).toBeVisible();
        // The side peek slides in; points read mid-slide land outside it.
        await expect.poll(async () => {
          const box = await page.locator('[data-blok-database-drawer]').boundingBox();

          return box === null ? Infinity : Math.round(box.x + box.width);
        }).toBeLessThanOrEqual(1400);
        const before = await saved(page);

        const start = await pointAtCharacter(editable(page, direction === 'down' ? 'b2' : 'b1'), 2);
        const drawer = await page.locator('[data-blok-database-drawer]').boundingBox();

        if (drawer === null) {
          throw new Error('no peek box');
        }
        // A point beside the peek, or above or below it when it fills the width.
        const outsideX = drawer.x > 60 ? drawer.x - 30 : start.x;
        const outsideY = direction === 'down' ? Math.min(drawer.y + drawer.height + 20, 890) : Math.max(drawer.y - 20, 5);
        const end = drawer.x > 60 ? { x: outsideX, y: direction === 'down' ? 880 : 10 } : { x: outsideX, y: outsideY };

        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x + 12, start.y, { steps: 2 });
        await page.mouse.move(end.x, end.y, { steps: 12 });
        await page.mouse.up();

        await expect(selectedBlocks(page)).toHaveCount(0);

        await page.keyboard.press('Backspace');
        await page.keyboard.type('Q');

        await expect.poll(async () => (await saved(page)).length).toBeGreaterThan(0);
        expectKept(await saved(page), before, ['p-before', 'db-1', 'r1', 'r2', 'p-after']);
      });
    }
  }
});

/** Inside the editor's left edge, outside every block's content, where a press starts a rubber band. */
const RUBBER_BAND_X = 10;

const selectedIds = (page: Page): Promise<string[]> =>
  selectedBlocks(page).evaluateAll(holders => holders.map(holder => holder.getAttribute('data-blok-id') ?? ''));

const middleOf = async (page: Page, id: string): Promise<{ x: number; y: number }> => {
  const box = await page.locator(`[data-blok-id="${id}"]`).first().boundingBox();

  if (box === null) {
    throw new Error(`no box for ${id}`);
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const boardBlocks = (): Block[] => [
  {
    id: 'db-b',
    type: 'database',
    data: {
      schema: [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        {
          id: 'p-stage', name: 'Stage', type: 'select', position: 'a1',
          config: { options: [
            { id: 'o-idea', label: 'Idea', color: 'yellow', position: 'a0' },
            { id: 'o-build', label: 'Build', color: 'blue', position: 'a1' },
          ] },
        },
      ],
      views: [{ id: 'vb', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: [], groupBy: 'p-stage' }],
      activeViewId: 'vb',
    },
    content: ['rb1', 'rb2'],
  },
  { id: 'rb1', type: 'database-row', parent: 'db-b', data: { position: 'a0', properties: { 'p-title': 'Charlie', 'p-stage': 'o-idea' } } },
  { id: 'rb2', type: 'database-row', parent: 'db-b', data: { position: 'a1', properties: { 'p-title': 'Bravo', 'p-stage': 'o-build' } } },
  p('z', 'zed'),
];

test.describe('drags the card 15 change must leave as they were', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('root line -> root line over a divider: a block selection of all three', async ({ page }) => {
    await createBlok(page, [p('a', 'alpha'), { id: 'dv', type: 'divider', data: {} }, p('z', 'zed')]);

    await dragBetweenCharacters(page, { editable: editable(page, 'a'), offset: 2 }, { editable: editable(page, 'z'), offset: 1 });

    await expect.poll(() => selectedIds(page)).toEqual(['a', 'dv', 'z']);
  });

  test('root line -> root line: a text selection, no block selection', async ({ page }) => {
    await createBlok(page, [p('a', 'alpha'), p('b', 'bravo'), p('z', 'zed')]);

    await dragBetweenCharacters(page, { editable: editable(page, 'a'), offset: 2 }, { editable: editable(page, 'z'), offset: 1 });

    await expect(selectedBlocks(page)).toHaveCount(0);
    await expectExactTextSelection(page, ['pha', 'bravo', 'z']);
  });

  test('line above a collapsed toggle -> line below it: Backspace takes the toggle with its hidden line', async ({ page }) => {
    await createBlok(page, [p('a', 'alpha'), toggle('t', 'Title', ['k'], false), p('k', 'kid', 't'), p('z', 'zed')]);

    await dragBetweenCharacters(page, { editable: editable(page, 'a'), offset: 2 }, { editable: editable(page, 'z'), offset: 1 });
    await expect(selectedBlocks(page)).toHaveCount(0);

    await page.keyboard.press('Backspace');
    await expect.poll(() => saved(page)).toEqual(['a:paragraph:aled:root']);
  });

  test('a rubber band from the page margin selects the rows it spans', async ({ page }) => {
    await createBlok(page, [p('a', 'alpha'), callout('c', ['c1']), p('c1', 'inside', 'c'), p('z', 'zed')]);
    const from = await middleOf(page, 'a');
    const to = await middleOf(page, 'z');
    const holder = await page.getByTestId(HOLDER_ID).boundingBox();

    if (holder === null) {
      throw new Error('no holder box');
    }

    await page.mouse.move(holder.x + RUBBER_BAND_X, from.y);
    await page.mouse.down();
    await page.mouse.move(holder.x + RUBBER_BAND_X, to.y, { steps: 10 });
    await expect(page.locator('[data-blok-id="z"]')).toHaveAttribute('data-blok-selected', 'true');
    await page.mouse.up();

    await expect.poll(() => selectedIds(page)).toEqual(['a', 'c', 'z']);
  });

  test('Shift+click from a root line to a root line past a row of columns selects blocks, not text', async ({ page }) => {
    await createBlok(page, [p('a', 'alpha'), ...columns(), p('z', 'zed')]);
    await editable(page, 'a').click();

    const target = await pointAtCharacter(editable(page, 'z'), 1);

    await page.keyboard.down('Shift');
    await page.mouse.click(target.x, target.y);
    await page.keyboard.up('Shift');

    await expect.poll(() => selectedIds(page)).toEqual(['a', 'l1', 'l2', 'r1', 'z']);
    expect(await page.evaluate(() => window.getSelection()?.isCollapsed ?? true)).toBe(true);
  });

  test('cell -> cell of one table: the table selects cells, no block or text selection', async ({ page }) => {
    await createBlok(page, table());

    await dragBetweenCharacters(page, { editable: editable(page, 'x1'), offset: 2 }, { editable: editable(page, 'x4'), offset: 2 });

    await expect(page.locator('[data-blok-table-cell-selected]')).toHaveCount(4);
    await expect(selectedBlocks(page)).toHaveCount(0);
  });

  test('a board card dragged to the next column moves the card, no block or text selection', async ({ page }) => {
    await createBlok(page, boardBlocks());
    await editable(page, 'z').click();
    const card = page.locator('[data-blok-database-card][data-row-id="rb1"]');
    const other = page.locator('[data-blok-database-card][data-row-id="rb2"]');
    const from = await card.boundingBox();
    const to = await other.boundingBox();

    if (from === null || to === null) {
      throw new Error('no card box');
    }

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height + 20, { steps: 12 });
    await expect(page.locator('[data-blok-database-ghost]')).toBeVisible();
    expect(await page.evaluate(() => window.getSelection()?.isCollapsed ?? true)).toBe(true);
    await page.mouse.up();

    await expect(selectedBlocks(page)).toHaveCount(0);
    await expect.poll(async () => page.evaluate(async () => {
      const rows = (await window.blokInstance?.save())?.blocks ?? [];
      const row = rows.find(block => block.id === 'rb1');

      return (row?.data as { properties?: Record<string, unknown> } | undefined)?.properties?.['p-stage'];
    })).toBe('o-build');
  });

  test('line above a table -> a cell, cut (lab 3 card 3): the copy holds the selected text, only that text goes', async ({ page }) => {
    await createBlok(page, [p('a', 'alpha'), ...table()]);
    const before = await saved(page);

    await dragBetweenCharacters(page, { editable: editable(page, 'a'), offset: 2 }, { editable: editable(page, 'x1'), offset: 2 });
    await expectExactTextSelection(page, ['pha', 'ce']);

    await page.evaluate(() => {
      window.addEventListener('cut', (event) => {
        document.body.dataset.cutPlain = event.clipboardData?.getData('text/plain') ?? '';
      }, { once: true });
    });
    await page.keyboard.press('ControlOrMeta+x');
    await expect.poll(async () => Promise.all(['a', 'x1'].map(id => textOfBlock(page, id)))).toEqual(['al', 'llA']);
    expectKept(await saved(page), before, ['tbl', 'x2', 'x3', 'x4']);
    expect(await page.evaluate(() => document.body.dataset.cutPlain ?? '')).toMatch(/pha[\s\S]*ce/);
  });

  test('line above a table -> the second row, cut (lab 3 card 3): the copy holds only what goes, not the cells between', async ({ page }) => {
    await createBlok(page, [p('a', 'alpha'), ...table()]);
    const before = await saved(page);

    await dragBetweenCharacters(page, { editable: editable(page, 'a'), offset: 2 }, { editable: editable(page, 'x4'), offset: 2 });
    await page.evaluate(() => {
      window.addEventListener('cut', (event) => {
        document.body.dataset.cutPlain = event.clipboardData?.getData('text/plain') ?? '';
      }, { once: true });
    });
    await page.keyboard.press('ControlOrMeta+x');
    await expect.poll(async () => Promise.all(['a', 'x4'].map(id => textOfBlock(page, id)))).toEqual(['al', 'llD']);
    expectKept(await saved(page), before, ['tbl', 'x1', 'x2', 'x3']);
    const plain = await page.evaluate(() => document.body.dataset.cutPlain ?? '');

    expect(plain).not.toMatch(/cellA|cellB|cellC/);
    expect(plain).toMatch(/pha[\s\S]*ce/);
  });

  const twoLineCell = (): Block[] => [
    {
      id: 'tbl',
      type: 'table',
      data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1', 'x1b'] }, { blocks: ['x2'] }]] },
      content: ['x1', 'x1b', 'x2'],
    },
    p('x1', 'cellA', 'tbl'),
    p('x1b', 'lower', 'tbl'),
    p('x2', 'cellB', 'tbl'),
  ];

  /** Each cell's line ids, as the table saves them. */
  const cellLines = (page: Page): Promise<string[][][]> => page.evaluate(async () => {
    const table = ((await window.blokInstance?.save())?.blocks ?? []).find(block => block.id === 'tbl');
    const rows = (table?.data as { content?: Array<Array<{ blocks?: string[] }>> } | undefined)?.content ?? [];

    return rows.map(row => row.map(cell => cell.blocks ?? []));
  });

  test('line above a table -> the second line of a two-line cell (lab 3 card 3): the covered first line goes, the other cell stays', async ({ page }) => {
    await createBlok(page, [p('a', 'alpha'), ...twoLineCell()]);
    const before = await saved(page);

    await dragBetweenCharacters(page, { editable: editable(page, 'a'), offset: 2 }, { editable: editable(page, 'x1b'), offset: 2 });
    await page.keyboard.press('Backspace');

    await expect.poll(async () => Promise.all(['a', 'x1b'].map(id => textOfBlock(page, id)))).toEqual(['al', 'wer']);
    const after = await saved(page);

    expect(entryOf(after, 'x1')).toBeUndefined();
    expectKept(after, before, ['tbl', 'x2']);
    await expect.poll(() => cellLines(page)).toEqual([[['x1b'], ['x2']]]);

    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => cellLines(page)).toEqual([[['x1', 'x1b'], ['x2']]]);
    expect(await saved(page)).toEqual(before);
  });

  test('first line of a two-line cell -> the line below (lab 3 card 3): the covered second line goes, the other cell stays', async ({ page }) => {
    await createBlok(page, [...twoLineCell(), p('z', 'zed')]);
    const before = await saved(page);

    await dragBetweenCharacters(page, { editable: editable(page, 'x1'), offset: 2 }, { editable: editable(page, 'z'), offset: 1 });
    await page.keyboard.press('Backspace');

    await expect.poll(async () => Promise.all(['x1', 'z'].map(id => textOfBlock(page, id)))).toEqual(['ce', 'ed']);
    const after = await saved(page);

    expect(entryOf(after, 'x1b')).toBeUndefined();
    expectKept(after, before, ['tbl', 'x2']);
    await expect.poll(() => cellLines(page)).toEqual([[['x1'], ['x2']]]);

    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => cellLines(page)).toEqual([[['x1', 'x1b'], ['x2']]]);
    expect(await saved(page)).toEqual(before);
  });
});
