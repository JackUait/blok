/** What stays visible during a block drag, and what a press starts, as measured in Notion (r6, r14). */

import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

interface GestureWindow {
  otherPage: { blocks: OutputBlockData[] };
}

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

interface Box { x: number; y: number; width: number; height: number }

const SAMPLE_IMAGE_URL = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';
const CLEAR = 'rgba(0, 0, 0, 0)';

const text = (id: string, value: string, parent?: string): OutputBlockData => ({
  id, type: 'paragraph', data: { text: value }, ...(parent === undefined ? {} : { parent }),
});

const mount = async (page: Page, blocks: OutputBlockData[], title = false): Promise<void> => {
  await page.evaluate(async ({ data, withTitle }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'width:900px;margin:40px auto 0';
    document.body.appendChild(holder);
    const pageClass = (window as unknown as { defaultBlockTools: Record<string, { class: unknown }> }).defaultBlockTools.page.class;
    const state = window as unknown as GestureWindow;

    state.otherPage = { blocks: [{ id: 'old', type: 'paragraph', data: { text: 'Already there' } }] };
    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: data },
      ...(withTitle ? { pageTitle: true } : {}),
      tools: { page: { class: pageClass, config: {
        resolve: () => ({ title: 'Sub page' }),
        loadDocument: () => Promise.resolve(structuredClone(state.otherPage)),
        saveDocument: (_id: string, saved: GestureWindow['otherPage']) => {
          state.otherPage = structuredClone(saved);

          return Promise.resolve();
        },
      } } },
    });
    await window.blokInstance.isReady;
  }, { data: blocks, withTitle: title });
};

const box = async (page: Page, id: string): Promise<Box> => {
  const found = await page.locator(`[data-blok-id="${id}"]`).boundingBox();

  if (found === null) throw new Error(`no block ${id}`);

  return found;
};

const pressGrip = async (page: Page, id: string): Promise<void> => {
  const block = await box(page, id);

  await page.mouse.move(block.x + 60, block.y + block.height / 2, { steps: 2 });
  await expect.poll(() => page.evaluate(() => document
    .querySelector('[data-blok-testid="toolbar"][data-blok-opened]')?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null)).toBe(id);
  const grip = await page.getByTestId('settings-toggler').boundingBox();

  if (grip === null) throw new Error('no grip');
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
};

const styleOf = (page: Page, selector: string, name: string): Promise<string> => page.evaluate(([target, property]) => {
  const element = document.querySelector(target);

  if (element === null) throw new Error(`nothing matches ${target}`);

  return getComputedStyle(element).getPropertyValue(property);
}, [selector, name]);

const selectedIds = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]'), (element) => element.getAttribute('data-blok-id') ?? ''));

const otherTexts = (page: Page): Promise<unknown[]> => page.evaluate(() =>
  (window as unknown as GestureWindow).otherPage.blocks.map((block) => (block.data as { text?: unknown }).text));

const savedIds = (page: Page): Promise<string[]> => page.evaluate(async () =>
  (await window.blokInstance?.save())?.blocks.map((block) => block.id ?? '') ?? []);

const PAGES: OutputBlockData[] = [
  text('p1', 'First'),
  { id: 'pg', type: 'page', data: { pageId: 'other' } },
  text('p2', 'Second'),
];

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await gotoTestPage(page);
});

test('Alt over a page shows the plate, copies the block in, and undo and redo reach both documents', async ({ page }) => {
  await mount(page, PAGES);
  const target = await box(page, 'pg');

  await pressGrip(page, 'p2');
  await page.keyboard.down('Alt');
  await page.mouse.move(target.x + 200, target.y + target.height / 2, { steps: 12 });
  await expect(page.locator('[data-blok-id="pg"]')).toHaveAttribute('data-drop-indicator', 'into');
  await page.mouse.up();
  await page.keyboard.up('Alt');

  await expect.poll(async () => JSON.stringify(await otherTexts(page))).toContain('Second');
  expect(await savedIds(page)).toEqual(['p1', 'pg', 'p2']);
  expect(await selectedIds(page)).toEqual([]);
  const copyId = await page.evaluate(() => (window as unknown as GestureWindow).otherPage.blocks[1].id);

  expect(copyId).not.toBe('p2');

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await otherTexts(page)).length).toBe(1);
  await expect.poll(() => selectedIds(page)).toEqual(['p2']);
  expect(await savedIds(page)).toEqual(['p1', 'pg', 'p2']);

  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => (await otherTexts(page)).length).toBe(2);
  expect(await savedIds(page)).toEqual(['p1', 'pg', 'p2']);
});

test('Alt copies a toggle from an old nested document into a page with new ids inside it', async ({ page }) => {
  await mount(page, [
    { id: 'pg', type: 'page', data: { pageId: 'other' } },
    { id: 'tg', type: 'toggleList', data: { title: 'Tog', body: { blocks: [{ id: 'k1', type: 'paragraph', data: { text: 'Inside' } }] } } },
    text('z', 'Last'),
  ]);
  const target = await box(page, 'pg');

  await pressGrip(page, 'tg');
  await page.keyboard.down('Alt');
  await page.mouse.move(target.x + 200, target.y + target.height / 2, { steps: 12 });
  await expect(page.locator('[data-blok-id="pg"]')).toHaveAttribute('data-drop-indicator', 'into');
  await page.mouse.up();
  await page.keyboard.up('Alt');

  await expect.poll(async () => JSON.stringify(await otherTexts(page))).toContain('Inside');
  const [toggle, kid, ...rest] = await page.evaluate(() => (window as unknown as GestureWindow).otherPage.blocks.slice(1));

  expect(rest).toEqual([]);
  expect([toggle.id, kid.id].some((id) => id === 'tg' || id === 'k1')).toBe(false);
  expect(kid.parent).toBe(toggle.id);
  expect(await savedIds(page)).toEqual(['pg', 'tg', 'z']);
});

test('a page row keeps its hover fill under a drag, and one dragged by its handle has no pressed fill', async ({ page }) => {
  await mount(page, PAGES);
  const row = '[data-blok-id="pg"] a[data-blok-page-state]';
  const target = await box(page, 'pg');

  await page.mouse.move(target.x + 40, target.y + target.height / 2);
  await expect.poll(() => styleOf(page, row, 'background-color')).not.toBe(CLEAR);
  const hovered = await styleOf(page, row, 'background-color');

  await pressGrip(page, 'p2');
  await page.mouse.move(target.x + 40, target.y + target.height / 2, { steps: 12 });
  await expect(page.locator('[data-blok-id="pg"]')).toHaveAttribute('data-drop-indicator', 'into');
  await expect.poll(() => styleOf(page, row, 'background-color')).toBe(hovered);
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await pressGrip(page, 'pg');
  await page.mouse.move(target.x + 40, target.y + 160, { steps: 12 });
  await expect.poll(() => styleOf(page, row, 'background-color')).toBe(CLEAR);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test('a page row dragged by itself stays pressed', async ({ page }) => {
  await mount(page, PAGES);
  const target = await box(page, 'pg');

  await page.mouse.move(target.x + 40, target.y + target.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + 40, target.y + 160, { steps: 12 });
  await expect(page.locator('[data-blok-dragging="true"]')).toHaveCount(1);
  await expect.poll(() => styleOf(page, '[data-blok-id="pg"] a[data-blok-page-state]', 'background-color')).not.toBe(CLEAR);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test('Add icon stays hidden while a block is dragged over the title', async ({ page }) => {
  await mount(page, [text('p1', 'First'), text('p2', 'Second')], true);
  const header = await page.getByTestId('page-header').boundingBox();

  if (header === null) throw new Error('no title');
  await pressGrip(page, 'p2');
  await page.mouse.move(header.x + 200, header.y + header.height - 20, { steps: 12 });
  // eslint-disable-next-line playwright/no-wait-for-timeout -- longer than the button's 160ms fade
  await page.waitForTimeout(250);
  await expect(page.getByTestId('page-header-add-icon')).toBeHidden();
  await page.mouse.up();
});

test('a picture dragged by itself keeps its toolbar and side grips; dragged by the handle it does not', async ({ page }) => {
  await mount(page, [{ id: 'im', type: 'image', data: { url: SAMPLE_IMAGE_URL, alt: 'pic' } }, text('p1', 'First'), text('p2', 'Second')]);
  const picture = page.locator('[data-blok-id="im"]').getByAltText('pic');

  await expect(picture).toBeVisible();
  const shown = (root: string): Promise<string[]> => page.evaluate((selector) => ['image-overlay', 'resize-handle'].map((role) => {
    const part = document.querySelector(`${selector} [data-role="${role}"]:not([data-edge="bottom"])`);

    if (part === null) throw new Error(`no ${role}`);
    const style = getComputedStyle(part);

    return `${style.visibility} ${style.opacity}`;
  }), root);
  const from = await picture.boundingBox();

  if (from === null) throw new Error('no picture');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height + 60, { steps: 12 });
  await expect.poll(() => shown('[data-blok-id="im"]')).toEqual(['visible 1', 'visible 1']);
  await expect.poll(() => shown('[data-blok-testid="drag-preview"]')).toEqual(['visible 1', 'visible 1']);
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await pressGrip(page, 'im');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height + 60, { steps: 12 });
  await expect.poll(async () => (await shown('[data-blok-id="im"]')).map((part) => part.split(' ')[0])).toEqual(['hidden', 'hidden']);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test('a table\'s row and column grips do not show while a block is dragged', async ({ page }) => {
  await mount(page, [
    { id: 'tb', type: 'table', data: { withHeadings: false, content: [['A', 'B'], ['C', 'D']] } },
    text('p1', 'First'),
  ]);
  await page.locator('[data-blok-id="tb"]').getByText('A', { exact: true }).hover();
  const grips = page.locator('[data-blok-id="tb"] [data-blok-table-grip-visible]');

  await expect(grips.first()).toBeVisible();
  const table = await box(page, 'tb');

  await pressGrip(page, 'tb');
  await page.mouse.move(table.x + 60, table.y + 20, { steps: 12 });
  await expect(page.locator('[data-blok-dragging="true"]')).toHaveCount(1);
  expect(await page.locator('[data-blok-table-grip-visible]').evaluateAll((all) =>
    all.filter((grip) => getComputedStyle(grip).visibility !== 'hidden').length)).toBe(0);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test('a column list dragged by its padding draws no selection box', async ({ page }) => {
  await mount(page, [
    text('top', 'Top'),
    { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
    { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['a1'] },
    { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['b1'] },
    text('a1', 'Left', 'c1'),
    text('b1', 'Right', 'c2'),
    text('last', 'Last'),
  ]);
  const list = await box(page, 'cl');

  await page.mouse.move(list.x + 200, list.y + 3, { steps: 3 });
  await expect.poll(() => page.evaluate(() => document
    .querySelector('[data-blok-testid="toolbar"][data-blok-opened]')?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null)).toBe('cl');
  const grip = await page.getByTestId('settings-toggler').boundingBox();

  if (grip === null) throw new Error('no grip');
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + 60, grip.y + 90, { steps: 12 });
  await expect(page.locator('[data-blok-dragging="true"]')).toHaveCount(1);
  await expect(page.getByTestId('overlay-rectangle')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test('a press in the block menu\'s search field keeps the block selected', async ({ page }) => {
  await mount(page, [text('p1', 'First'), text('p2', 'Second')]);
  await pressGrip(page, 'p2');
  await page.mouse.up();
  const field = page.getByTestId('popover-search-input');

  await expect(field).toBeVisible();
  expect(await selectedIds(page)).toEqual(['p2']);
  await field.pressSequentially('Dup');
  await field.click();

  await expect(field).toBeFocused();
  expect(await selectedIds(page)).toEqual(['p2']);
});

test('a right press on a word opens the text card', async ({ page }) => {
  await mount(page, [text('p1', 'Paragraph')]);
  const block = await box(page, 'p1');

  await page.mouse.click(block.x + 130, block.y + block.height / 2);
  const word = await page.evaluate(() => {
    const input = document.querySelector('[data-blok-id="p1"] [contenteditable]');
    const range = document.createRange();

    if (input === null) throw new Error('no text');
    range.selectNodeContents(input);
    const rect = range.getBoundingClientRect();

    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });

  await page.mouse.click(word.x, word.y, { button: 'right' });
  // Chromium on Linux selects no word on a right press; macOS does.
  await page.evaluate(() => {
    const input = document.querySelector('[data-blok-id="p1"] [contenteditable]');
    const selection = window.getSelection();

    if (input !== null && selection?.isCollapsed !== false) selection?.selectAllChildren(input);
  });
  await expect(page.getByTestId('inline-toolbar').getByTestId('popover-container')).toBeVisible();
});
