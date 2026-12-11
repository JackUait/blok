import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { historyKeys } from '../helpers/history-keys';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { blocksAsHtml } from '../helpers/saved-as-html';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * Backspace and Delete next to a sibling that has children of its own
 * (columns, a callout, a toggle, tabs, a table), at the root and inside every
 * container. The line visually above is the last VISIBLE block of that
 * sibling, never a block hidden in a collapsed toggle or an inactive tab.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

type Block = OutputBlockData;

interface Row {
  name: string;
  blocks: Block[];
  /** Block the caret starts in. */
  at: string;
  /** Caret at the start (Backspace) or end (Delete) of that block. */
  key: 'Backspace' | 'Delete';
  presses?: number;
  /** `id:type:text:parent` after the keys; `?` as id matches a new block. */
  after: string[];
  /** Block that holds the typed `x` afterwards (`?` for a new block), and its text. */
  caret?: [string, string];
  /** Block that ends up selected instead of holding a caret. */
  selected?: string;
}

/** Ids get a per-row prefix: toggle open state outlives a test on the shared page. */
const prefixed = (prefix: string, blocks: Block[]): Block[] => {
  const p = (id: string): string => `${prefix}${id}`;

  return blocks.map((block) => {
    const data = block.type === 'table' && Array.isArray(block.data.content)
      ? {
        ...block.data,
        content: (block.data.content as Array<Array<{ blocks: string[] }>>)
          .map(row => row.map(cell => ({ blocks: cell.blocks.map(p) }))),
      }
      : block.data;

    return {
      ...block,
      id: p(String(block.id)),
      data,
      ...(block.parent === undefined ? {} : { parent: p(block.parent) }),
      ...(block.content === undefined ? {} : { content: block.content.map(p) }),
    };
  });
};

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
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks });
  await openFixtureToggles(page, { blocks });
};

const savedBlocks = async (page: Page, prefix: string): Promise<string[]> => {
  const strip = (id: string | undefined): string => (id ?? 'root').replace(prefix, '');

  return blocksAsHtml(await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []))
    .map(block => {
      const text: unknown = block.data.text ?? block.data.title;

      return `${strip(block.id)}:${block.type}:${typeof text === 'string' ? text : ''}:${strip(block.parent)}`;
    });
};

const matches = (actual: string[], expected: string[]): boolean =>
  actual.length === expected.length && expected.every((entry, index) => {
    const want = entry.split(':');
    const got = actual[index].split(':');

    return want.every((part, i) => part === '?' || part === got[i]);
  });

const placeCaret = async (page: Page, id: string, where: 'start' | 'end'): Promise<void> => {
  const input = page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

  await input.click();
  await input.evaluate((element, atEnd) => {
    const range = document.createRange();

    range.selectNodeContents(element);
    range.collapse(!atEnd);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, where === 'end');
};

const columns = (parent: string | undefined, prefix = ''): Block[] => [
  { id: `${prefix}cl`, type: 'column_list', data: {}, ...(parent === undefined ? {} : { parent }), content: [`${prefix}c1`, `${prefix}c2`] },
  { id: `${prefix}c1`, type: 'column', data: {}, parent: `${prefix}cl`, content: [`${prefix}a`] },
  { id: `${prefix}a`, type: 'paragraph', data: { text: 'asdasd' }, parent: `${prefix}c1` },
  { id: `${prefix}c2`, type: 'column', data: {}, parent: `${prefix}cl`, content: [`${prefix}b`] },
  { id: `${prefix}b`, type: 'paragraph', data: { text: 'text' }, parent: `${prefix}c2` },
];

const COLUMNS_SAVED = (parent: string): string[] => [
  `cl:column_list::${parent}`, 'c1:column::cl', 'a:paragraph:asdasd:c1', 'c2:column::cl',
];

const p = (id: string, text: string, parent?: string, content?: string[]): Block => ({
  id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }),
});

const callout = (id: string, content: string[], parent?: string): Block => ({
  id, type: 'callout', data: { emoji: '' }, content, ...(parent === undefined ? {} : { parent }),
});

const toggle = (id: string, text: string, content: string[], open: boolean, parent?: string): Block => ({
  id, type: 'toggle', data: { text, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});

const table = (id: string, parent?: string): Block[] => [
  {
    id,
    type: 'table',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }]] },
    content: ['x1', 'x2'],
    ...(parent === undefined ? {} : { parent }),
  },
  p('x1', 'A', id),
  p('x2', 'B', id),
];

const tabs = (parent?: string): Block[] => [
  { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'], ...(parent === undefined ? {} : { parent }) },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['t1p'] },
  p('t1p', 'Alpha body', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['t2p'] },
  p('t2p', 'Beta body', 't2'),
];

const ROWS: Row[] = [
  {
    name: 'callout: empty line after columns is removed, caret at the end of the last column',
    blocks: [callout('co', ['cl', 'cur']), ...columns('co'), p('cur', '', 'co')],
    at: 'cur',
    key: 'Backspace',
    after: ['co:callout::root', ...COLUMNS_SAVED('co'), 'b:paragraph:text:c2'],
    caret: ['b', 'textx'],
  },
  {
    name: 'callout: empty middle line after columns goes back, not forward',
    blocks: [callout('co', ['cl', 'cur', 'nx']), ...columns('co'), p('cur', '', 'co'), p('nx', 'next', 'co')],
    at: 'cur',
    key: 'Backspace',
    after: ['co:callout::root', ...COLUMNS_SAVED('co'), 'b:paragraph:text:c2', 'nx:paragraph:next:co'],
    caret: ['b', 'textx'],
  },
  {
    name: 'callout: a line with text after columns joins the last column line',
    blocks: [callout('co', ['cl', 'cur']), ...columns('co'), p('cur', 'tail', 'co')],
    at: 'cur',
    key: 'Backspace',
    after: ['co:callout::root', ...COLUMNS_SAVED('co'), 'b:paragraph:texttail:c2'],
    caret: ['b', 'textxtail'],
  },
  {
    name: 'callout: a joined line takes its own children along',
    blocks: [callout('co', ['cl', 'cur']), ...columns('co'), p('cur', 'tail', 'co', ['kid']), p('kid', 'child', 'cur')],
    at: 'cur',
    key: 'Backspace',
    after: ['co:callout::root', ...COLUMNS_SAVED('co'), 'b:paragraph:texttail:c2', 'kid:paragraph:child:b'],
    caret: ['b', 'textxtail'],
  },
  {
    name: 'callout: a heading after columns turns into text first',
    blocks: [callout('co', ['cl', 'cur']), ...columns('co'), { id: 'cur', type: 'header', data: { text: 'Head', level: 2 }, parent: 'co' }],
    at: 'cur',
    key: 'Backspace',
    after: ['co:callout::root', ...COLUMNS_SAVED('co'), 'b:paragraph:text:c2', '?:paragraph:Head:co'],
    caret: ['?', 'xHead'],
  },
  {
    name: 'callout: an empty list item after columns becomes text, then goes',
    blocks: [callout('co', ['cl', 'cur']), ...columns('co'), { id: 'cur', type: 'list', data: { text: '', style: 'unordered' }, parent: 'co' }],
    at: 'cur',
    key: 'Backspace',
    presses: 2,
    after: ['co:callout::root', ...COLUMNS_SAVED('co'), 'b:paragraph:text:c2'],
    caret: ['b', 'textx'],
  },
  {
    name: 'toggle: empty line after an open toggle lands in its last line',
    blocks: [toggle('to', 'Outer', ['in', 'cur'], true), toggle('in', 'Inner', ['k'], true, 'to'), p('k', 'deep', 'in'), p('cur', '', 'to')],
    at: 'cur',
    key: 'Backspace',
    after: ['to:toggle:Outer:root', 'in:toggle:Inner:to', 'k:paragraph:deep:in'],
    caret: ['k', 'deepx'],
  },
  {
    name: 'toggle: a line with text after an open toggle joins its last line and stays inside',
    blocks: [toggle('to', 'Outer', ['in', 'cur', 'q'], true), toggle('in', 'Inner', ['k'], true, 'to'), p('k', 'deep', 'in'), p('cur', 'tail', 'to'), p('q', 'after', 'to')],
    at: 'cur',
    key: 'Backspace',
    after: ['to:toggle:Outer:root', 'in:toggle:Inner:to', 'k:paragraph:deeptail:in', 'q:paragraph:after:to'],
    caret: ['k', 'deepxtail'],
  },
  {
    name: 'toggle: a line with text after columns stays inside the toggle',
    blocks: [toggle('to', 'Outer', ['cl', 'cur'], true), ...columns('to'), p('cur', 'tail', 'to')],
    at: 'cur',
    key: 'Backspace',
    after: ['to:toggle:Outer:root', ...COLUMNS_SAVED('to'), 'b:paragraph:texttail:c2'],
    caret: ['b', 'textxtail'],
  },
  {
    name: 'toggle: an empty heading after an open toggle turns to text, then goes',
    blocks: [toggle('to', 'Outer', ['in', 'cur'], true), toggle('in', 'Inner', ['k'], true, 'to'), p('k', 'deep', 'in'), { id: 'cur', type: 'header', data: { text: '', level: 2 }, parent: 'to' }],
    at: 'cur',
    key: 'Backspace',
    presses: 2,
    after: ['to:toggle:Outer:root', 'in:toggle:Inner:to', 'k:paragraph:deep:in'],
    caret: ['k', 'deepx'],
  },
  {
    name: 'callout: empty line after a collapsed toggle lands on the toggle title',
    blocks: [callout('co', ['tg', 'cur']), toggle('tg', 'Inner', ['hid'], false, 'co'), p('hid', 'hidden', 'tg'), p('cur', '', 'co')],
    at: 'cur',
    key: 'Backspace',
    after: ['co:callout::root', 'tg:toggle:Inner:co', 'hid:paragraph:hidden:tg'],
    caret: ['tg', 'Innerx'],
  },
  {
    name: 'callout: empty line after a collapsed toggle heading lands on the heading',
    blocks: [callout('co', ['hd', 'cur']), { id: 'hd', type: 'header', data: { text: 'Head', level: 2, isToggleable: true }, parent: 'co', content: ['hid'] }, p('hid', 'hidden', 'hd'), p('cur', '', 'co')],
    at: 'cur',
    key: 'Backspace',
    after: ['co:callout::root', 'hd:header:Head:co', 'hid:paragraph:hidden:hd'],
    caret: ['hd', 'Headx'],
  },
  {
    name: 'root: empty line after a collapsed toggle lands on the toggle title, not the hidden child',
    blocks: [toggle('tg', 'Inner', ['hid'], false), p('hid', 'hidden', 'tg'), p('cur', '')],
    at: 'cur',
    key: 'Backspace',
    after: ['tg:toggle:Inner:root', 'hid:paragraph:hidden:tg'],
    caret: ['tg', 'Innerx'],
  },
  {
    name: 'root: a line with text after a collapsed toggle leaves its empty hidden child alone',
    blocks: [toggle('tg', 'Inner', ['hid'], false), p('hid', '', 'tg'), p('cur', 'tail')],
    at: 'cur',
    key: 'Backspace',
    after: ['tg:toggle:Innertail:root', 'hid:paragraph::tg'],
    caret: ['tg', 'Innerxtail'],
  },
  {
    name: 'root: a line joined into a collapsed toggle leaves its children outside, in its place',
    blocks: [toggle('tg', 'Inner', ['hid'], false), p('hid', 'hidden', 'tg'), p('cur', 'tail', undefined, ['kid']), p('kid', 'child', 'cur'), p('z', 'after')],
    at: 'cur',
    key: 'Backspace',
    after: ['tg:toggle:Innertail:root', 'hid:paragraph:hidden:tg', 'kid:paragraph:child:root', 'z:paragraph:after:root'],
    caret: ['tg', 'Innerxtail'],
  },
  {
    name: 'root: a line with text after columns joins the last column line',
    blocks: [...columns(undefined), p('cur', 'tail')],
    at: 'cur',
    key: 'Backspace',
    after: [...COLUMNS_SAVED('root'), 'b:paragraph:texttail:c2'],
    caret: ['b', 'textxtail'],
  },
  {
    name: 'root: a line with text after an open toggle joins its last line',
    blocks: [toggle('tg', 'T', ['k'], true), p('k', 'deep', 'tg'), p('cur', 'tail')],
    at: 'cur',
    key: 'Backspace',
    after: ['tg:toggle:T:root', 'k:paragraph:deeptail:tg'],
    caret: ['k', 'deepxtail'],
  },
  {
    name: 'root: empty line after tabs lands in the open tab, not the hidden one',
    blocks: [...tabs(), p('cur', '')],
    at: 'cur',
    key: 'Backspace',
    after: ['tb:tabs::root', 't1:tab:Alpha:tb', 't1p:paragraph:Alpha body:t1', 't2:tab:Beta:tb', 't2p:paragraph:Beta body:t2'],
    caret: ['t1p', 'Alpha bodyx'],
  },
  {
    name: 'root: a line with text after a table selects the table',
    blocks: [...table('tbl'), p('cur', 'tail')],
    at: 'cur',
    key: 'Backspace',
    after: ['tbl:table::root', 'x1:paragraph:A:tbl', 'x2:paragraph:B:tbl', 'cur:paragraph:tail:root'],
    selected: 'tbl',
  },
  {
    name: 'callout: empty line after a table lands in its last cell',
    blocks: [callout('co', ['tbl', 'cur']), ...table('tbl', 'co'), p('cur', '', 'co')],
    at: 'cur',
    key: 'Backspace',
    after: ['co:callout::root', 'tbl:table::co', 'x1:paragraph:A:tbl', 'x2:paragraph:B:tbl'],
    caret: ['x2', 'Bx'],
  },
  {
    name: 'column: empty last line after a callout lands in the callout',
    blocks: [{ id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] }, { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['co', 'cur'] }, callout('co', ['in'], 'c1'), p('in', 'inside', 'co'), p('cur', '', 'c1'), { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['z'] }, p('z', 'right', 'c2')],
    at: 'cur',
    key: 'Backspace',
    after: ['cl:column_list::root', 'c1:column::cl', 'co:callout::c1', 'in:paragraph:inside:co', 'c2:column::cl', 'z:paragraph:right:c2'],
    caret: ['in', 'insidex'],
  },
  {
    name: 'tab: a line with text after an open toggle joins its last line',
    blocks: [{ id: 'tb', type: 'tabs', data: {}, content: ['t1'] }, { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['tg', 'cur'] }, toggle('tg', 'T', ['k'], true, 't1'), p('k', 'deep', 'tg'), p('cur', 'tail', 't1')],
    at: 'cur',
    key: 'Backspace',
    after: ['tb:tabs::root', 't1:tab:Alpha:tb', 'tg:toggle:T:t1', 'k:paragraph:deeptail:tg'],
    caret: ['k', 'deepxtail'],
  },
  {
    name: 'indented: a line after a sibling with its own child joins that child instead of outdenting',
    blocks: [p('al', 'Alpha', undefined, ['one', 'cur']), p('one', 'one', 'al', ['deep']), p('deep', 'deep', 'one'), p('cur', 'tail', 'al')],
    at: 'cur',
    key: 'Backspace',
    after: ['al:paragraph:Alpha:root', 'one:paragraph:one:al', 'deep:paragraph:deeptail:one'],
    caret: ['deep', 'deepxtail'],
  },
  {
    name: 'two deep: a line after columns in a toggle in a callout stays in the toggle',
    blocks: [callout('co', ['to']), toggle('to', 'T', ['cl', 'cur'], true, 'co'), ...columns('to'), p('cur', 'tail', 'to')],
    at: 'cur',
    key: 'Backspace',
    after: ['co:callout::root', 'to:toggle:T:co', ...COLUMNS_SAVED('to'), 'b:paragraph:texttail:c2'],
    caret: ['b', 'textxtail'],
  },
  {
    name: 'toggle: a line with text after a toggle ending in a divider selects the divider',
    blocks: [toggle('to', 'Outer', ['in', 'cur'], true), toggle('in', 'Inner', ['k', 'dv'], true, 'to'), p('k', 'deep', 'in'), { id: 'dv', type: 'divider', data: {}, parent: 'in' }, p('cur', 'tail', 'to')],
    at: 'cur',
    key: 'Backspace',
    after: ['to:toggle:Outer:root', 'in:toggle:Inner:to', 'k:paragraph:deep:in', 'dv:divider::in', 'cur:paragraph:tail:to'],
    selected: 'dv',
  },
  {
    name: 'Delete: callout, empty middle line after columns is removed',
    blocks: [callout('co', ['cl', 'mid', 'nx']), ...columns('co'), p('mid', '', 'co'), p('nx', 'next', 'co')],
    at: 'mid',
    key: 'Delete',
    after: ['co:callout::root', ...COLUMNS_SAVED('co'), 'b:paragraph:text:c2', 'nx:paragraph:next:co'],
    caret: ['nx', 'xnext'],
  },
  {
    name: 'Delete: toggle, empty middle line after an open toggle is removed',
    blocks: [toggle('to', 'Outer', ['in', 'mid', 'nx'], true), toggle('in', 'Inner', ['k'], true, 'to'), p('k', 'deep', 'in'), p('mid', '', 'to'), p('nx', 'next', 'to')],
    at: 'mid',
    key: 'Delete',
    after: ['to:toggle:Outer:root', 'in:toggle:Inner:to', 'k:paragraph:deep:in', 'nx:paragraph:next:to'],
    caret: ['nx', 'xnext'],
  },
  {
    name: 'Delete: callout, empty middle line after a collapsed toggle never lands in the hidden child',
    blocks: [callout('co', ['tg', 'mid', 'nx']), toggle('tg', 'Inner', ['hid'], false, 'co'), p('hid', 'hidden', 'tg'), p('mid', '', 'co'), p('nx', 'next', 'co')],
    at: 'mid',
    key: 'Delete',
    after: ['co:callout::root', 'tg:toggle:Inner:co', 'hid:paragraph:hidden:tg', 'nx:paragraph:next:co'],
    caret: ['nx', 'xnext'],
  },
  {
    name: 'Delete: a line before a callout keeps the callout and steps into it',
    blocks: [p('cur', 'para'), callout('co', ['in']), p('in', 'inside', 'co')],
    at: 'cur',
    key: 'Delete',
    after: ['cur:paragraph:para:root', 'co:callout::root', 'in:paragraph:inside:co'],
    caret: ['in', 'xinside'],
  },
  {
    name: 'Delete: an empty line before a callout goes and the callout stays',
    blocks: [p('cur', ''), callout('co', ['in']), p('in', 'inside', 'co')],
    at: 'cur',
    key: 'Delete',
    after: ['co:callout::root', 'in:paragraph:inside:co'],
    caret: ['in', 'xinside'],
  },
  {
    name: 'Delete: a line before columns keeps the columns and steps into them',
    blocks: [p('cur', 'para'), ...columns(undefined)],
    at: 'cur',
    key: 'Delete',
    after: ['cur:paragraph:para:root', ...COLUMNS_SAVED('root'), 'b:paragraph:text:c2'],
    caret: ['a', 'xasdasd'],
  },
];

test.describe('Backspace and Delete next to a sibling with children', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  const pressKeys = async (page: Page, row: Row, prefix: string): Promise<void> => {
    await placeCaret(page, `${prefix}${row.at}`, row.key === 'Backspace' ? 'start' : 'end');
    for (let i = 0; i < (row.presses ?? 1); i++) {
      await page.keyboard.press(row.key);
    }
  };

  /** Presses the keys, checks the tree, then checks undo restores what was loaded. */
  const runRow = async (page: Page, row: Row, prefix: string, checkFocus: () => Promise<void>): Promise<void> => {
    const blocks = prefixed(prefix, row.blocks);

    await createBlok(page, blocks);
    const before = await savedBlocks(page, prefix);

    await pressKeys(page, row, prefix);
    await expect.poll(async () => {
      const saved = await savedBlocks(page, prefix);

      return matches(saved, row.after) ? 'ok' : saved.join(' | ');
    }).toBe('ok');

    await checkFocus();

    await createBlok(page, blocks);
    await pressKeys(page, row, prefix);
    await expect.poll(async () => matches(await savedBlocks(page, prefix), row.after)).toBe(true);

    const { undo } = await historyKeys(page);

    for (let i = 0; i < (row.presses ?? 1); i++) {
      await page.keyboard.press(undo);
    }

    await expect.poll(() => savedBlocks(page, prefix)).toEqual(before);
  };

  // The index keeps each row's ids apart: toggle open state persists in localStorage.
  ROWS.forEach((row, index) => {
    const prefix = `r${index}-`;
    const { caret, selected } = row;

    if (caret !== undefined) {
      test(row.name, async ({ page }) => {
        await runRow(page, row, prefix, async () => {
          const [id, text] = caret;

          await page.keyboard.type('x');
          const typed = new RegExp(`^${id === '?' ? '[^:]+' : id}:[^:]*:${text}:`);

          await expect.poll(async () => (await savedBlocks(page, prefix)).filter(entry => typed.test(entry))).toHaveLength(1);
        });
      });
    }

    if (selected !== undefined) {
      test(row.name, async ({ page }) => {
        await runRow(page, row, prefix, async () => {
          await expect(page.locator(`[data-blok-id="${prefix}${selected}"]`)).toHaveAttribute('data-blok-selected', 'true');
        });
      });
    }
  });
});
