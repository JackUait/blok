import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { blocksAsHtml } from '../helpers/saved-as-html';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * Arrow keys next to hidden content, in a real browser with real line
 * geometry. The caret goes to the line the user sees, never into a block
 * hidden by a collapsed toggle or the database's hidden layout pool.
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
  where: 'start' | 'end';
  key: string;
  /** Block that holds the typed `x` afterwards, and its text without the x. */
  caret: [string, string];
}

/** The line above or below is a whole database: only the hidden pool is wrong. */
interface AvoidRow extends Omit<Row, 'caret'> {
  /** Hidden block the caret must not enter, and its text, which must not change. */
  avoid: [string, string];
}

/** Ids get a per-row prefix: toggle open state outlives a test on the shared page. */
const prefixed = (prefix: string, blocks: Block[]): Block[] => {
  const p = (id: string): string => `${prefix}${id}`;

  return blocks.map((block) => ({
    ...block,
    id: p(String(block.id)),
    ...(block.parent === undefined ? {} : { parent: p(block.parent) }),
    ...(block.content === undefined ? {} : { content: block.content.map(p) }),
  }));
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

const savedTexts = async (page: Page, prefix: string): Promise<string[]> =>
  blocksAsHtml(await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []))
    .map(block => {
      const text: unknown = block.data.text ?? block.data.title;

      return `${(block.id ?? '').replace(prefix, '')}:${typeof text === 'string' ? text : ''}`;
    });

/** Id of the block holding the caret. */
const caretBlock = (page: Page): Promise<string | null> => page.evaluate(() => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
});

const placeCaret = async (page: Page, id: string, where: 'start' | 'end'): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first().click();
  await page.keyboard.press(where === 'start' ? 'Home' : 'End');
  await expect.poll(() => caretBlock(page)).toBe(id);
};


const p = (id: string, text: string, parent?: string): Block => ({
  id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }),
});

const toggle = (id: string, text: string, content: string[], open = false): Block => ({
  id, type: 'toggle', data: { text, ...(open ? { isOpen: true } : {}) }, content,
});

const COLLAPSED = [toggle('t', 'Title', ['k']), p('k', 'kid', 't')];

const columns = (): Block[] => [
  { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
  { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['l1'] },
  p('l1', 'left', 'c1'),
  { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
  p('r1', 'right', 'c2'),
];

const databaseWithLayoutTabs = (): Block[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      schema: [{ id: 'nm', name: 'Name', type: 'title', position: 'a0', pageLayoutStructure: 'tabbed', pageLayoutTabsId: 'lt' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v',
    },
    content: ['r1', 'lt'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { nm: 'One' }, position: 'a0' } },
  { id: 'lt', type: 'tabs', parent: 'db', data: {}, content: ['tc', 'tv'] },
  { id: 'tc', type: 'tab', parent: 'lt', data: { title: '' }, content: ['lp'] },
  p('lp', 'pooled', 'tc'),
  { id: 'tv', type: 'tab', parent: 'lt', data: { title: 'Roadmap' }, content: ['lq'] },
  p('lq', 'pooled two', 'tv'),
];

const ROWS: Row[] = [
  {
    name: 'C-pw-control-up-between-paragraphs: ArrowUp moves to the paragraph above',
    blocks: [p('t', 'Title'), p('x', 'next')],
    at: 'x',
    where: 'start',
    key: 'ArrowUp',
    caret: ['t', 'Title'],
  },
  {
    name: 'C-pw-down-from-collapsed-toggle: ArrowDown from a collapsed toggle title skips its hidden child',
    blocks: [...COLLAPSED, p('x', 'next')],
    at: 't',
    where: 'end',
    key: 'ArrowDown',
    caret: ['x', 'next'],
  },
  {
    name: 'C-pw-right-from-collapsed-toggle: ArrowRight at the end of a collapsed toggle title skips its hidden child',
    blocks: [...COLLAPSED, p('x', 'next')],
    at: 't',
    where: 'end',
    key: 'ArrowRight',
    caret: ['x', 'next'],
  },
  {
    name: 'C-pw-up-after-collapsed-toggle: ArrowUp from the line after a collapsed toggle lands in its title',
    blocks: [...COLLAPSED, p('x', 'next')],
    at: 'x',
    where: 'start',
    key: 'ArrowUp',
    caret: ['t', 'Title'],
  },
  {
    name: 'C-pw-up-from-column-after-collapsed-toggle: ArrowUp from a column lands in the toggle title above',
    blocks: [...COLLAPSED, ...columns()],
    at: 'l1',
    where: 'start',
    key: 'ArrowUp',
    caret: ['t', 'Title'],
  },
  {
    name: 'C-pw-left-from-column-after-collapsed-toggle: ArrowLeft from a column lands in the toggle title above',
    blocks: [...COLLAPSED, ...columns()],
    at: 'l1',
    where: 'start',
    key: 'ArrowLeft',
    caret: ['t', 'Title'],
  },
  {
    name: 'C-pw-up-from-callout-after-collapsed-toggle: ArrowUp from a callout lands in the toggle title above',
    blocks: [...COLLAPSED, { id: 'co', type: 'callout', data: { emoji: '' }, content: ['a'] }, p('a', 'inside', 'co')],
    at: 'a',
    where: 'start',
    key: 'ArrowUp',
    caret: ['t', 'Title'],
  },
  {
    name: 'C-pw-up-from-open-toggle-first-child: ArrowUp from the first child of an open toggle lands in its title',
    blocks: [p('z', 'before'), toggle('o', 'Outer', ['a'], true), p('a', 'inside', 'o')],
    at: 'a',
    where: 'start',
    key: 'ArrowUp',
    caret: ['o', 'Outer'],
  },
  {
    name: 'C-pw-left-from-open-toggle-first-child: ArrowLeft from the first child of an open toggle lands in its title',
    blocks: [p('z', 'before'), toggle('o', 'Outer', ['a'], true), p('a', 'inside', 'o')],
    at: 'a',
    where: 'start',
    key: 'ArrowLeft',
    caret: ['o', 'Outer'],
  },
];

const AVOID_ROWS: AvoidRow[] = [
  {
    name: 'C-pw-up-after-database-with-layout-tabs: ArrowUp after a database never types into its hidden layout pool',
    blocks: [...databaseWithLayoutTabs(), p('x', 'after')],
    at: 'x',
    where: 'start',
    key: 'ArrowUp',
    avoid: ['lp', 'pooled'],
  },
  {
    name: 'C-pw-left-after-database-with-layout-tabs: ArrowLeft after a database never types into its hidden layout pool',
    blocks: [...databaseWithLayoutTabs(), p('x', 'after')],
    at: 'x',
    where: 'start',
    key: 'ArrowLeft',
    avoid: ['lp', 'pooled'],
  },
  {
    name: 'C-pw-down-before-database-with-layout-tabs: ArrowDown into a database never types into its hidden layout pool',
    blocks: [p('x', 'before'), ...databaseWithLayoutTabs(), p('z', 'after')],
    at: 'x',
    where: 'end',
    key: 'ArrowDown',
    avoid: ['lp', 'pooled'],
  },
  {
    name: 'C-pw-right-before-database-with-layout-tabs: ArrowRight into a database never types into its hidden layout pool',
    blocks: [p('x', 'before'), ...databaseWithLayoutTabs(), p('z', 'after')],
    at: 'x',
    where: 'end',
    key: 'ArrowRight',
    avoid: ['lp', 'pooled'],
  },
];

test.describe('Sweep C: arrows next to hidden content', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  ROWS.forEach((row, index) => {
    const prefix = `c${index}-`;

    test(row.name, async ({ page }) => {
      const [id, text] = row.caret;

      await createBlok(page, prefixed(prefix, row.blocks));
      await placeCaret(page, `${prefix}${row.at}`, row.where);
      await page.keyboard.press(row.key);
      await expect.poll(() => caretBlock(page)).toBe(`${prefix}${id}`);
      // A mark no fixture text holds, so stripping it cannot eat a letter of the text.
      await page.keyboard.type('§');

      // Hidden blocks must stay untouched: the mark lands only where the user can see it.
      await expect.poll(async () => (await savedTexts(page, prefix))
        .filter(entry => !entry.startsWith(`${id}:`) && entry.includes('§'))).toEqual([]);
      await expect.poll(async () => {
        const entry = (await savedTexts(page, prefix)).find(saved => saved.startsWith(`${id}:`)) ?? '';

        return entry.slice(id.length + 1).replace('§', '');
      }).toBe(text);
    });
  });

  AVOID_ROWS.forEach((row, index) => {
    const prefix = `d${index}-`;

    test(row.name, async ({ page }) => {
      const [id, text] = row.avoid;

      await createBlok(page, prefixed(prefix, row.blocks));
      await placeCaret(page, `${prefix}${row.at}`, row.where);
      await page.keyboard.press(row.key);
      await expect.poll(() => caretBlock(page)).not.toBe(`${prefix}${id}`);
      await page.keyboard.type('x');
      await expect.poll(async () => (await savedTexts(page, prefix)).find(saved => saved.startsWith(`${id}:`)))
        .toBe(`${id}:${text}`);
    });
  });
});

test.describe('Sweep C: Tab and Enter next to nested lines, with real keys', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  interface Saved { id: string; type: string; parent: string | null; content: string[] }

  const savedTree = async (page: Page, prefix: string): Promise<Saved[]> => await page.evaluate(async (pre) =>
    ((await window.blokInstance?.save())?.blocks ?? []).map(block => ({
      id: (block.id ?? '').replace(pre, ''),
      type: block.type,
      parent: block.parent === undefined ? null : block.parent.replace(pre, ''),
      content: ((block as { content?: string[] }).content ?? []).map(id => id.replace(pre, '')),
    })), prefix);

  test('C-pw-tab-after-collapsed-toggle-undo-leaves-open: undo of Tab takes the line out and the toggle stays open (card 1)', async ({ page }) => {
    const prefix = 'u1-';

    await createBlok(page, prefixed(prefix, [...COLLAPSED, p('x', 'x')]));
    await placeCaret(page, `${prefix}x`, 'end');
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await savedTree(page, prefix)).find(block => block.id === 'x')?.parent).toBe('t');

    await page.keyboard.press('ControlOrMeta+z');

    await expect.poll(async () => (await savedTree(page, prefix)).find(block => block.id === 'x')?.parent).toBeNull();
    await expect(page.locator(`[data-blok-id="${prefix}t"] [data-blok-toggle-open]`).first()).toHaveAttribute('data-blok-toggle-open', 'true');
    await expect(page.locator(`[data-blok-id="${prefix}k"]`)).toBeVisible();
    await expect(page.locator(`[data-blok-id="${prefix}x"]`)).toBeVisible();
  });

  test('C-pw-enter-middle-collapsed-toggle: the first half keeps the hidden lines, the second half is a new empty toggle (card 12)', async ({ page }) => {
    const prefix = 'u2-';

    await createBlok(page, prefixed(prefix, [...COLLAPSED, p('x', 'x')]));
    await placeCaret(page, `${prefix}t`, 'start');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await savedTree(page, prefix)).length).toBe(4);

    const tree = await savedTree(page, prefix);
    const made = tree.find(block => !['t', 'k', 'x'].includes(block.id));

    expect(tree.map(block => block.id)).toEqual(['t', 'k', made?.id, 'x']);
    expect(tree.find(block => block.id === 'k')?.parent).toBe('t');
    expect(made).toMatchObject({ type: 'toggle', parent: null, content: [] });
    expect(await savedTexts(page, prefix)).toEqual(['t:Ti', 'k:kid', `${made?.id ?? ''}:tle`, 'x:x']);
    await expect(page.locator(`[data-blok-id="${prefix}k"]`)).toBeHidden();
    // A new block's id carries no fixture prefix.
    await expect.poll(() => caretBlock(page)).toBe(made?.id ?? '');
  });

  test('C-pw-enter-end-paragraph-with-children: the new line is the first nested line and takes the typing (card 16)', async ({ page }) => {
    const prefix = 'u3-';

    await createBlok(page, prefixed(prefix, [
      { id: 'p', type: 'paragraph', data: { text: 'parent' }, content: ['m'] },
      p('m', 'milk', 'p'),
      p('z', 'after'),
    ]));
    await placeCaret(page, `${prefix}p`, 'end');
    await page.keyboard.press('Enter');
    await page.keyboard.type('new');
    await expect.poll(async () => (await savedTree(page, prefix)).length).toBe(4);

    const tree = await savedTree(page, prefix);
    const made = tree.find(block => !['p', 'm', 'z'].includes(block.id))?.id ?? '';

    expect(tree.map(block => block.id)).toEqual(['p', made, 'm', 'z']);
    expect(tree.find(block => block.id === 'p')?.content).toEqual([made, 'm']);
    expect(await savedTexts(page, prefix)).toEqual(['p:parent', `${made}:new`, 'm:milk', 'z:after']);
  });
});
