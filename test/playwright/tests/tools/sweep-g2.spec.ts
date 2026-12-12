import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * Sweep G2 rows jsdom cannot show: where the caret goes after a slash-menu
 * divider inside a container, and where a + line shows next to a paragraph
 * with nested children.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

interface SavedBlock {
  id: string;
  type: string;
  parent: string | null;
  text: string;
}

const P = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const createBlok = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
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
};

const save = async (page: Page): Promise<SavedBlock[]> =>
  await page.evaluate(async () => ((await window.blokInstance?.save())?.blocks ?? []).map(block => {
    const raw = (block.data as { text?: unknown }).text;
    // Rich text saves as runs; a plain string is kept as is.
    const runs = Array.isArray(raw) ? raw as Array<{ text?: string }> : [{ text: typeof raw === 'string' ? raw : '' }];
    const text = runs.map(run => run.text ?? '').join('');

    return { id: block.id ?? '', type: block.type, parent: block.parent ?? null, text };
  }));

const lineOf = (page: Page, id: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

/** "/divider" picked by Enter or by a click on an empty line, then typing. */
const slashDividerThenType = async (page: Page, id: string, text: string, how: 'Enter' | 'click'): Promise<void> => {
  await lineOf(page, id).click();
  await page.keyboard.type('/divider');
  const item = page.locator('[data-blok-testid="toolbox-popover"] [data-blok-item-name="divider"]').first();

  await expect(item).toBeVisible();
  await (how === 'Enter' ? page.keyboard.press('Enter') : item.click());
  await expect.poll(async () => (await save(page)).some(block => block.type === 'divider')).toBe(true);
  await page.keyboard.type(text);
};

const rowPage = (body: OutputBlockData[]): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'], openPagesIn: 'side' }],
      activeViewId: 'v',
    },
    content: ['r1'],
  },
  {
    id: 'r1',
    type: 'database-row',
    parent: 'db',
    data: { properties: { t: 'Row' }, position: 'a0' },
    content: body.filter(block => block.parent === 'r1').map(block => String(block.id)),
  },
  ...body,
  P('out', 'outside'),
];

test.describe('sweep G2: insert entry points in a real browser', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('G2-pw-control: "/divider" on the last root line, then typing, writes a root line after the divider', async ({ page }) => {
    await createBlok(page, [P('a', 'above'), P('x', '')]);

    await slashDividerThenType(page, 'x', 'next', 'Enter');

    await expect.poll(async () => (await save(page)).map(block => `${block.type}:${block.text}^${block.parent ?? '-'}`))
      .toEqual(['paragraph:above^-', 'divider:^-', 'paragraph:next^-']);
  });

  test('G2-pw-slash-undo: "/divider" then Enter undoes in one step and redoes the divider', async ({ page }) => {
    await createBlok(page, [P('a', 'above'), P('x', ''), P('z', 'below')]);
    await lineOf(page, 'x').click();
    await page.keyboard.type('/divider');
    await expect(page.locator('[data-blok-testid="toolbox-popover"] [data-blok-item-name="divider"]').first()).toBeVisible();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await save(page)).map(block => block.type)).toEqual(['paragraph', 'divider', 'paragraph']);

    await page.evaluate(() => window.blokInstance?.history.undo());
    const undone = await page.evaluate(() => Array.from(document.querySelectorAll('[data-blok-id]')).map(holder => {
      const own = Array.from(holder.querySelectorAll('[contenteditable="true"]')).find(element => element.closest('[data-blok-id]') === holder);

      return `${holder.getAttribute('data-blok-id') ?? ''}:${own?.textContent ?? ''}`;
    }));

    expect(undone[0]).toBe('a:above');
    expect(undone.at(-1)).toBe('z:below');
    expect(undone).toHaveLength(3);

    await page.evaluate(() => window.blokInstance?.history.redo());
    await expect.poll(async () => (await save(page)).map(block => block.type)).toEqual(['paragraph', 'divider', 'paragraph']);
  });

  for (const how of ['Enter', 'click'] as const) {
    test(`G2-pw-divider-last-in-callout (${how}): "/divider" on the callout's last line at the end of the document, then typing, writes a new callout line`, async ({ page }) => {
      await createBlok(page, [
        { id: 'co', type: 'callout', data: {}, content: ['co1', 'x'] },
        P('co1', 'one', 'co'),
        P('x', '', 'co'),
      ]);

      await slashDividerThenType(page, 'x', 'next', how);

      await expect.poll(async () => (await save(page)).map(block => `${block.type}:${block.text}^${block.parent ?? '-'}`))
        .toEqual(['callout:^-', 'paragraph:one^co', 'divider:^co', 'paragraph:next^co']);
    });
  }

  for (const how of ['Enter', 'click'] as const) {
    test(`G2-pw-divider-row-page (${how}): "/divider" on the last body line before a comment, then typing, never writes into the comment`, async ({ page }) => {
      await createBlok(page, rowPage([
        P('b1', 'first', 'r1'),
        P('b2', '', 'r1'),
        { id: 'c1', type: 'database-comment', parent: 'r1', data: { text: 'a comment', createdAt: 1 } },
      ]));
      await page.locator('[data-row-id="r1"] [data-blok-database-table-open]').first().dispatchEvent('click');
      await expect(lineOf(page, 'b2')).toBeVisible();
      await expect(page.locator('[data-blok-id="c1"]')).toBeHidden();

      await slashDividerThenType(page, 'b2', 'next', how);

      await expect.poll(async () => (await save(page)).find(block => block.id === 'c1')?.text, 'the typing went into the hidden comment')
        .toBe('a comment');
      expect((await save(page)).find(block => block.text === 'next' && block.type === 'paragraph')?.parent).toBe('r1');
    });
  }

  test('G2-pw-plus-below-paragraph-with-children: the + line shows where it saves', async ({ page }) => {
    await createBlok(page, [
      { id: 'x', type: 'paragraph', data: { text: 'parent' }, content: ['m'] },
      P('m', 'milk', 'x'),
      P('z', 'after'),
    ]);

    await lineOf(page, 'x').hover();
    await page.getByTestId('plus-button').first().click();
    await page.locator('[data-blok-testid="toolbox-popover"] [data-blok-item-name="header-2"]').first().click();
    await page.keyboard.type('next');
    await expect.poll(async () => (await save(page)).length).toBe(4);

    const shown = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('[data-blok-id]'))
      .filter(holder => holder.getBoundingClientRect().height > 0)
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .map(holder => holder.getAttribute('data-blok-id') ?? ''));
    const saved = (await save(page)).map(block => block.id);

    expect(saved).toHaveLength(4);
    expect(shown, 'the screen order matches the saved order').toEqual(saved);
  });

  const treeOf = async (page: Page): Promise<string> => await page.evaluate(async () => JSON.stringify(((await window.blokInstance?.save())?.blocks ?? [])
    .map(block => [block.id, block.type, block.parent ?? null, (block as { content?: string[] }).content ?? null])));

  const nestedCallout: Record<string, OutputBlockData[]> = {
    'open toggle': [
      { id: 'tg', type: 'toggle', data: { text: 'T' }, content: ['co', 'k'] },
      { id: 'co', type: 'callout', data: {}, parent: 'tg', content: ['co1'] },
      P('co1', 'inside', 'co'),
      P('k', 'kid', 'tg'),
      P('z', 'z'),
    ],
    'open toggle in a column': [
      { id: 'cl', type: 'column_list', data: {}, content: ['cl1', 'cl2'] },
      { id: 'cl1', type: 'column', data: {}, parent: 'cl', content: ['tg'] },
      { id: 'cl2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
      { id: 'tg', type: 'toggle', data: { text: 'T' }, parent: 'cl1', content: ['co'] },
      { id: 'co', type: 'callout', data: {}, parent: 'tg', content: ['co1'] },
      P('co1', 'inside', 'co'),
      P('r', 'right', 'cl2'),
      P('z', 'z'),
    ],
  };

  for (const [where, blocks] of Object.entries(nestedCallout)) {
    test(`G2-pw-plus-below-callout-in-${where.replace(/ /g, '-')}: + then a pick lands in the toggle and undoes in one step`, async ({ page }) => {
      await createBlok(page, blocks);
      await expect(lineOf(page, 'co1')).toBeHidden();
      await page.locator('[data-blok-id="tg"]').getByRole('button').first().click();
      await expect(lineOf(page, 'co1')).toBeVisible();
      const before = await treeOf(page);

      await page.locator('[data-blok-id="co"]').first().hover({ position: { x: 30, y: 5 } });
      await page.getByTestId('plus-button').first().click();
      await page.locator('[data-blok-testid="toolbox-popover"] [data-blok-item-name="header-2"]').first().click();
      const added = await page.evaluate(() => document.querySelector('[data-blok-component="header"]')?.getAttribute('data-blok-id') ?? '');

      await expect.poll(async () => await treeOf(page)).toContain(`["${added}","header","tg",null]`);
      const after = await treeOf(page);

      await page.keyboard.press('ControlOrMeta+z');
      await expect.poll(async () => await treeOf(page)).toBe(before);
      await expect(page.locator('[data-blok-component="header"]')).toHaveCount(0);

      await page.keyboard.press('ControlOrMeta+Shift+z');
      await expect.poll(async () => await treeOf(page)).toBe(after);
    });
  }
});
