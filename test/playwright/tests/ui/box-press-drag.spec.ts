// spec: a press on a block's box off its text selects it; moved past 6px it drags the block, never on a read-only page
import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

const BLOCKS: OutputData['blocks'] = [
  { id: 'h1', type: 'header', data: { text: 'A heading', level: 1 } },
  { id: 'p1', type: 'paragraph', data: { text: 'First line' } },
  { id: 'p2', type: 'paragraph', data: { text: 'Second line' } },
];

const mount = async (page: Page, readOnly: boolean): Promise<void> => {
  await page.evaluate(async ({ holder, blocks, ro }) => {
    document.getElementById(holder)?.remove();
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '650px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);
    const blok = new window.Blok({ holder, data: { blocks }, readOnly: ro });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks: BLOCKS, ro: readOnly });
};

/** A point in the heading's space above its text: its box, off the text line (RULES E2). */
const headingTopSpace = (page: Page): Promise<{ x: number; y: number }> => page.locator('[data-blok-id="h1"]').evaluate((el) => {
  const rect = el.getBoundingClientRect();

  return { x: rect.left + 60, y: rect.top + 8 };
});

/** The blocks in page order. Read from the page: a read-only editor refuses save(). */
const order = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-id]')).map((el) => el.getAttribute('data-blok-id') ?? ''));

const selectedIds = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => el.getAttribute('data-blok-id') ?? ''));

/** Two frames: an editable page has moved the block by then. */
const nextFrames = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
}));

/** Presses the heading's top space and drags it below p2. */
const dragHeadingDown = async (page: Page): Promise<void> => {
  const from = await headingTopSpace(page);
  const below = await page.locator('[data-blok-id="p2"]').boundingBox();

  if (below === null) {
    throw new Error('no p2 box');
  }
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 10, { steps: 4 });
  await page.mouse.move(from.x, below.y + below.height * 0.8, { steps: 12 });
  await page.mouse.up();
};

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoTestPage(page);
});

test('a click on a heading\'s space above its text selects it, with no caret', async ({ page }) => {
  await mount(page, false);
  const point = await headingTopSpace(page);

  await page.mouse.click(point.x, point.y);

  await expect.poll(() => selectedIds(page)).toEqual([ 'h1' ]);
  expect(await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable)).toBe(false);
});

test('a press on the heading\'s space that moves drags the heading (RULES Q3)', async ({ page }) => {
  await mount(page, false);
  await dragHeadingDown(page);

  await expect.poll(() => order(page)).toEqual([ 'p1', 'p2', 'h1' ]);
  expect(await selectedIds(page)).toEqual([ 'h1' ]);
});

test('on a read-only page the same press-drag moves nothing', async ({ page }) => {
  await mount(page, true);
  await dragHeadingDown(page);
  await nextFrames(page);

  expect(await order(page)).toEqual([ 'h1', 'p1', 'p2' ]);
});

test('on a read-only page a click on the heading\'s space still selects it', async ({ page }) => {
  await mount(page, true);
  const point = await headingTopSpace(page);

  await page.mouse.click(point.x, point.y);

  await expect.poll(() => selectedIds(page)).toEqual([ 'h1' ]);
});

/** Drags from 5px into an element's text 145px along its line; returns the text it selected. */
const dragAcrossText = async (page: Page, selector: string): Promise<string> => {
  const box = await page.locator(selector).evaluate((el) => {
    const range = document.createRange();

    range.selectNodeContents(el);
    const rect = range.getBoundingClientRect();

    return { x: rect.left + 5, y: rect.top + rect.height / 2 };
  });

  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  await page.mouse.move(box.x + 145, box.y, { steps: 10 });
  await page.mouse.up();

  return page.evaluate(() => window.getSelection()?.toString() ?? '');
};

test('on a read-only page a drag across a line\'s text selects the text, not the block (RULES L1)', async ({ page }) => {
  await mount(page, true);

  const text = await dragAcrossText(page, '[data-blok-id="p1"] [contenteditable]');

  expect(text.length).toBeGreaterThan(0);
  expect(await selectedIds(page)).toEqual([]);
});

test('on a read-only page a click on a line\'s text selects nothing', async ({ page }) => {
  await mount(page, true);
  const point = await page.locator('[data-blok-id="p1"] [contenteditable]').evaluate((el) => {
    const range = document.createRange();

    range.selectNodeContents(el);
    const rect = range.getBoundingClientRect();

    return { x: rect.left + 5, y: rect.top + rect.height / 2 };
  });

  await page.mouse.click(point.x, point.y);
  await nextFrames(page);

  expect(await selectedIds(page)).toEqual([]);
});

test('a third-party tool\'s focusable control takes focus and its plain text stays selectable', async ({ page }) => {
  await page.evaluate(async ({ holder }) => {
    document.getElementById(holder)?.remove();
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '650px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);

    class WidgetTool {
      public render(): HTMLElement {
        const root = document.createElement('div');

        root.innerHTML = '<p data-blok-testid="widget-text">A plain sentence a reader may copy</p><div tabindex="0" data-blok-testid="widget-control" style="height:24px">Pick</div>';

        return root;
      }

      public save(): Record<string, never> {
        return {};
      }
    }

    const blok = new window.Blok({
      holder,
      tools: { widget: { class: WidgetTool } },
      data: { blocks: [ { id: 'w1', type: 'widget', data: {} } ] },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID });

  const control = page.getByTestId('widget-control');
  const box = await control.boundingBox();

  if (box === null) {
    throw new Error('no control box');
  }
  await page.mouse.click(box.x + box.width - 10, box.y + box.height / 2);

  await expect(control).toBeFocused();
  expect(await selectedIds(page)).toEqual([]);

  const text = await dragAcrossText(page, '[data-blok-testid="widget-text"]');

  expect(text.length).toBeGreaterThan(0);
  expect(await selectedIds(page)).toEqual([]);
});
