import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { CONTAINER_FIXTURES, LEAF_FIXTURES } from '../../fixtures/selection-paint-fixtures';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * A callout's first row is the callout's own line, whatever block draws it.
 * Hovering anything on that row shows the callout's toolbar, outside the card,
 * never a toolbar of its own over the emoji. Blocks on later rows keep theirs.
 * The cases come from the selection-paint fixtures, so a new tool is covered
 * once it is added there.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const CALLOUT_ID = 'C';
const AFTER_ID = 'C-after';

type Box = { x: number; y: number; width: number; height: number };

const callout = (content: string[]): OutputBlockData => ({
  id: CALLOUT_ID,
  type: 'callout',
  data: { emoji: '💡', textColor: null, backgroundColor: null },
  content,
});

const afterLine: OutputBlockData = { id: AFTER_ID, type: 'paragraph', data: { text: 'A later line' }, parent: CALLOUT_ID };

const mount = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async ({ holder, data }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '760px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);

    const blok = new window.Blok({ holder, data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks });
  await openFixtureToggles(page, { blocks });
};

const boxOf = async (page: Page, selector: string): Promise<Box> => {
  const box = await page.locator(selector).first().boundingBox();

  if (box === null) {
    throw new Error(`${selector} is not drawn`);
  }

  return box;
};

/**
 * Moves the pointer onto the first row of a block, inside it. Points over an
 * iframe are skipped: the page gets no pointer events there. A block that is
 * all frame (an embed) is reached from the card's padding on the same row.
 */
const hoverFirstRow = async (page: Page, id: string): Promise<void> => {
  const point = await page.evaluate((blockId) => {
    const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
    const rect = holder?.getBoundingClientRect();

    if (holder === null || rect === undefined) {
      return null;
    }

    const y = rect.top + Math.min(10, rect.height / 2);

    for (let x = rect.left + 24; x < rect.right; x += 8) {
      const hit = document.elementFromPoint(x, y);

      if (hit !== null && holder.contains(hit) && hit.tagName !== 'IFRAME') {
        return { x, y };
      }
    }

    const card = holder.closest('[data-blok-tool="callout"]')?.getBoundingClientRect();

    return card === undefined ? null : { x: card.left + 3, y };
  }, id);

  if (point === null) {
    throw new Error(`no point on the first row of ${id} reaches the page`);
  }

  await page.mouse.move(0, 0);
  await page.mouse.move(point.x, point.y);
};

const toolbarHost = (page: Page) => page.getByTestId('toolbar').locator('xpath=..');

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The open toolbar sits outside the callout card and clear of the emoji. */
const expectToolbarOutsideCard = async (page: Page): Promise<void> => {
  await expect(page.getByTestId('settings-toggler')).toBeVisible();

  const card = await boxOf(page, `[data-blok-id="${CALLOUT_ID}"] [data-blok-tool="callout"]`);
  const emoji = await boxOf(page, `[data-blok-id="${CALLOUT_ID}"] [data-blok-testid="callout-emoji-btn"]`);

  for (const control of [ 'plus-button', 'settings-toggler' ]) {
    const box = await boxOf(page, `[data-blok-testid="${control}"]`);

    expect(overlaps(box, emoji), `${control} covers the emoji`).toBe(false);
    expect(box.x + box.width, `${control} sits inside the card`).toBeLessThanOrEqual(card.x + 0.5);
  }
};

/** The callout's first child block, as `id:tool`. */
const firstChildOf = (page: Page): Promise<string> => page.evaluate((calloutId) => {
  const slot = document.querySelector(`[data-blok-id="${calloutId}"] [data-blok-child-toolbar]`);
  const first = Array.from(slot?.children ?? []).find((el) => el.getAttribute('data-blok-testid') === 'block-wrapper');

  return `${first?.getAttribute('data-blok-id') ?? ''}:${first?.getAttribute('data-blok-component') ?? ''}`;
}, CALLOUT_ID);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test.describe('any block as the first line', () => {
  for (const leaf of LEAF_FIXTURES) {
    test(`${leaf.tool}: hovering it shows the callout's toolbar`, async ({ page }) => {
      const id = `first-${leaf.tool}`;
      const leafBlocks = leaf.blocks(CALLOUT_ID, id);

      await mount(page, [ callout([ id, AFTER_ID ]), ...leafBlocks, afterLine ]);
      expect(await firstChildOf(page)).toBe(`${id}:${leaf.tool}`);

      await hoverFirstRow(page, id);

      await expect(toolbarHost(page)).toHaveAttribute('data-blok-id', CALLOUT_ID);
      await expectToolbarOutsideCard(page);
    });
  }
});

test.describe('any container as the first line', () => {
  for (const container of CONTAINER_FIXTURES) {
    test(`${container.tool}: hovering its first row shows the callout's toolbar`, async ({ page }) => {
      const prefix = 'first';
      const inner: OutputBlockData = { id: 'inner', type: 'paragraph', data: { text: 'Inside' }, parent: container.childParentId(prefix) };
      const containerBlocks = container.blocks(prefix, [ 'inner' ]).map((block) =>
        block.parent === undefined ? { ...block, parent: CALLOUT_ID } : block);
      const firstTool = containerBlocks[0].type;

      await mount(page, [ callout([ prefix, AFTER_ID ]), ...containerBlocks, inner, afterLine ]);
      expect(await firstChildOf(page)).toBe(`${prefix}:${firstTool}`);

      await hoverFirstRow(page, prefix);

      await expect(toolbarHost(page)).toHaveAttribute('data-blok-id', CALLOUT_ID);
      await expectToolbarOutsideCard(page);
    });
  }

  test('columns: every column\'s first block belongs to the callout line', async ({ page }) => {
    await mount(page, [
      callout([ 'cl', AFTER_ID ]),
      { id: 'cl', type: 'column_list', data: {}, parent: CALLOUT_ID, content: [ 'k1', 'k2' ] },
      { id: 'k1', type: 'column', data: {}, parent: 'cl', content: [ 'left' ] },
      { id: 'left', type: 'paragraph', data: { text: 'Left' }, parent: 'k1' },
      { id: 'k2', type: 'column', data: {}, parent: 'cl', content: [ 'right', 'right-2' ] },
      { id: 'right', type: 'paragraph', data: { text: 'Right' }, parent: 'k2' },
      { id: 'right-2', type: 'paragraph', data: { text: 'Right, second line' }, parent: 'k2' },
      afterLine,
    ]);

    await hoverFirstRow(page, 'left');
    await expect(toolbarHost(page)).toHaveAttribute('data-blok-id', CALLOUT_ID);
    await expectToolbarOutsideCard(page);

    await hoverFirstRow(page, 'right');
    await expect(toolbarHost(page)).toHaveAttribute('data-blok-id', CALLOUT_ID);
    await expectToolbarOutsideCard(page);
  });
});

test.describe('later rows keep their own toolbar', () => {
  test('the callout\'s second child', async ({ page }) => {
    await mount(page, [
      callout([ 'one', AFTER_ID ]),
      { id: 'one', type: 'paragraph', data: { text: 'First' }, parent: CALLOUT_ID },
      afterLine,
    ]);

    await hoverFirstRow(page, AFTER_ID);

    await expect(toolbarHost(page)).toHaveAttribute('data-blok-id', AFTER_ID);
  });

  test('a second line inside a column', async ({ page }) => {
    await mount(page, [
      callout([ 'cl' ]),
      { id: 'cl', type: 'column_list', data: {}, parent: CALLOUT_ID, content: [ 'k1', 'k2' ] },
      { id: 'k1', type: 'column', data: {}, parent: 'cl', content: [ 'left' ] },
      { id: 'left', type: 'paragraph', data: { text: 'Left' }, parent: 'k1' },
      { id: 'k2', type: 'column', data: {}, parent: 'cl', content: [ 'right', 'right-2' ] },
      { id: 'right', type: 'paragraph', data: { text: 'Right' }, parent: 'k2' },
      { id: 'right-2', type: 'paragraph', data: { text: 'Right, second line' }, parent: 'k2' },
    ]);

    await hoverFirstRow(page, 'right-2');

    await expect(toolbarHost(page)).toHaveAttribute('data-blok-id', 'right-2');
  });

  test('a child of an open toggle on the first line', async ({ page }) => {
    await mount(page, [
      callout([ 't' ]),
      { id: 't', type: 'toggle', data: { text: 'Toggle', isOpen: true }, parent: CALLOUT_ID, content: [ 'tc' ] },
      { id: 'tc', type: 'paragraph', data: { text: 'Inside the toggle' }, parent: 't' },
    ]);
    await expect(page.locator('[data-blok-id="tc"]')).toBeVisible();

    await hoverFirstRow(page, 'tc');

    await expect(toolbarHost(page)).toHaveAttribute('data-blok-id', 'tc');
  });
});

test('a first child that draws nothing passes the line to the next one', async ({ page }) => {
  await mount(page, [
    callout([ 'cl', 'line' ]),
    { id: 'cl', type: 'column_list', data: {}, parent: CALLOUT_ID, content: [ 'col' ] },
    { id: 'col', type: 'column', data: {}, parent: 'cl', content: [] },
    { id: 'line', type: 'paragraph', data: { text: '' }, parent: CALLOUT_ID },
  ]);
  expect((await boxOf(page, '[data-blok-id="cl"]')).height).toBe(0);

  await page.locator('[data-blok-id="line"] [contenteditable="true"]').click();
  await hoverFirstRow(page, 'line');

  await expect(toolbarHost(page)).toHaveAttribute('data-blok-id', CALLOUT_ID);
  await expectToolbarOutsideCard(page);
});
