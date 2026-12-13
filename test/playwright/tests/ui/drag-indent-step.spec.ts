import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/** The target "ch" is a paragraph nested in a list item. */
const PARAGRAPH_CHILD: OutputData['blocks'] = [
  { id: 'la', type: 'list', data: { text: 'List head', style: 'unordered' }, content: ['ch'] },
  { id: 'ch', type: 'paragraph', data: { text: 'Child paragraph' }, parent: 'la' },
  { id: 'mv', type: 'paragraph', data: { text: 'Mover paragraph' } },
];

/** The target "la" is a root list item. */
const LIST_HEAD: OutputData['blocks'] = [
  { id: 'la', type: 'list', data: { text: 'List head', style: 'unordered' } },
  { id: 'sp', type: 'paragraph', data: { text: 'Spacer paragraph' } },
  { id: 'mv', type: 'paragraph', data: { text: 'Mover paragraph' } },
];

/** The target "ch" is a nested list item, its marker one 32px list step in. */
const LIST_CHILD: OutputData['blocks'] = [
  { id: 'la', type: 'list', data: { text: 'List head', style: 'unordered' }, content: ['ch'] },
  { id: 'ch', type: 'list', data: { text: 'Child item', style: 'unordered', depth: 1 }, parent: 'la' },
  { id: 'mv', type: 'paragraph', data: { text: 'Mover paragraph' } },
];

type Result = {
  /** Where the blue line starts, in page px. */
  lineStart: number;
  /** Where the dropped paragraph's content starts after the drop. */
  landedStart: number;
  /** Depth of the dropped paragraph after the drop. */
  depth: string;
};

/**
 * Drags "Mover paragraph" onto the bottom edge of block `target`, `offset` px
 * in from the editor's content edge, and drops it there.
 */
const dropAt = async (
  page: Page,
  blocks: OutputData['blocks'],
  target: string,
  offset: number,
  step?: string
): Promise<Result> => {
  await page.evaluate(async ({ holder, blocks, indentStep }) => {
    await window.blokInstance?.destroy?.();
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.style.width = '900px';

    if (indentStep !== undefined) {
      container.style.setProperty('--blok-block-indent-step', indentStep);
    }
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks, indentStep: step });

  await page.mouse.move(0, 0);
  await page.locator('[data-blok-id="mv"]').hover();

  const handle = page.getByTestId('settings-toggler');

  await expect(handle).toBeVisible();

  const handleBox = await handle.boundingBox();
  const geometry = await page.evaluate((id) => {
    const child = document.querySelector(`[data-blok-id="${id}"]`);
    const head = document.querySelector('[data-blok-id="la"] [data-blok-element-content]');

    if (!child || !head) {
      throw new Error('no blocks');
    }

    return { bottom: child.getBoundingClientRect().bottom, left: head.getBoundingClientRect().left };
  }, target);

  if (!handleBox) {
    throw new Error('no handle box');
  }

  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(geometry.left + offset, geometry.bottom - 3, { steps: 15 });
  await page.waitForFunction(id => document.querySelector(`[data-blok-id="${id}"][data-drop-indicator="bottom"]`) !== null, target);

  const lineStart = await page.evaluate((id) => {
    const el = document.querySelector(`[data-blok-id="${id}"]`);

    if (!el) {
      throw new Error('no indicator');
    }

    const overhang = parseFloat(getComputedStyle(el).getPropertyValue('--blok-dnd-drop-indicator-overhang'));


    return el.getBoundingClientRect().left + parseFloat(getComputedStyle(el, '::before').left) + overhang;
  }, target);

  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true');

  const landed = await page.evaluate(() => {
    const holder = document.querySelector('[data-blok-id="mv"]');
    const content = holder?.querySelector('[data-blok-element-content]');

    if (!holder || !content) {
      throw new Error('no moved block');
    }


    return { landedStart: content.getBoundingClientRect().left, depth: holder.getAttribute('data-blok-depth') ?? '0' };
  });

  return { lineStart, ...landed };
};

test.describe('dragging sideways steps by the indent the block lands at', () => {
  test.beforeAll(ensureBlokBundleBuilt);

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('a paragraph nests under a list item from half a 30px step', async ({ page }) => {
    test.slow();

    // 15.5px rounds to one 30px step but to zero 32px steps.
    const root = await dropAt(page, LIST_HEAD, 'la', 14);
    const nested = await dropAt(page, LIST_HEAD, 'la', 15.5);

    expect(root.depth).toBe('0');
    expect(nested.depth).toBe('1');
    expect(Math.abs(root.lineStart - root.landedStart)).toBeLessThanOrEqual(1);
    expect(Math.abs(nested.lineStart - nested.landedStart)).toBeLessThanOrEqual(1);
  });

  test('a paragraph lands where the drop line shows, under a nested list item', async ({ page }) => {
    const result = await dropAt(page, LIST_CHILD, 'ch', 30);

    expect(result.depth).toBe('1');
    expect(Math.abs(result.lineStart - result.landedStart)).toBeLessThanOrEqual(1);
  });

  test('a paragraph lands where the drop line shows, under a nested paragraph', async ({ page }) => {
    const result = await dropAt(page, PARAGRAPH_CHILD, 'ch', 30);

    expect(result.depth).toBe('1');
    expect(Math.abs(result.lineStart - result.landedStart)).toBeLessThanOrEqual(1);
  });

  test('a host indent step moves the line with it', async ({ page }) => {
    const result = await dropAt(page, PARAGRAPH_CHILD, 'ch', 40, '40px');

    expect(result.depth).toBe('1');
    expect(Math.abs(result.lineStart - result.landedStart)).toBeLessThanOrEqual(1);
  });
});
