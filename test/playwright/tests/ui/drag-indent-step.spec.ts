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

/**
 * The target "la" is a root list item. A list row follows it, so its child line
 * and root line stack and x picks between them (Notion).
 */
const LIST_HEAD: OutputData['blocks'] = [
  { id: 'la', type: 'list', data: { text: 'List head', style: 'unordered' } },
  { id: 'lb', type: 'list', data: { text: 'List tail', style: 'unordered' } },
  { id: 'sp', type: 'paragraph', data: { text: 'Spacer paragraph' } },
  { id: 'mv', type: 'paragraph', data: { text: 'Mover paragraph' } },
];

/**
 * The target "ch" is a nested list item, its marker one 32px list step in. A
 * list row follows it, so x picks the depth (Notion).
 */
const LIST_CHILD: OutputData['blocks'] = [
  { id: 'la', type: 'list', data: { text: 'List head', style: 'unordered' }, content: ['ch'] },
  { id: 'ch', type: 'list', data: { text: 'Child item', style: 'unordered', depth: 1 }, parent: 'la' },
  { id: 'lt', type: 'list', data: { text: 'List tail', style: 'unordered' } },
  { id: 'mv', type: 'paragraph', data: { text: 'Mover paragraph' } },
];

/** The target "ch" is a nested list item with a paragraph below it. */
const LIST_CHILD_LAST: OutputData['blocks'] = [
  { id: 'la', type: 'list', data: { text: 'List head', style: 'unordered' }, content: ['ch'] },
  { id: 'ch', type: 'list', data: { text: 'Child item', style: 'unordered', depth: 1 }, parent: 'la' },
  { id: 'sp', type: 'paragraph', data: { text: 'Spacer paragraph' } },
  { id: 'mv', type: 'paragraph', data: { text: 'Mover paragraph' } },
];

type Result = {
  /** Where the blue line starts, in px from the page's inline-start side. */
  lineStart: number;
  /** Where the dropped block starts after the drop, same axis. */
  landedStart: number;
  /** Structural depth of the dropped block after the drop. */
  depth: string;
};

type Options = {
  /** A host value for `--blok-block-indent-step`. */
  step?: string;
  dir?: 'ltr' | 'rtl';
};

/**
 * A block takes its direction from its own text, so RTL needs RTL text. An RLM
 * makes the text RTL without changing its width.
 */
const RTL_MARK = '\u200F';

/**
 * Drags block "mv" onto the bottom edge of block `target`, `offset` px in from
 * the editor's content edge on the inline-start side, and drops it there.
 */
const dropAt = async (
  page: Page,
  blocks: OutputData['blocks'],
  target: string,
  offset: number,
  { step, dir = 'ltr' }: Options = {}
): Promise<Result> => {
  const data = dir === 'ltr'
    ? blocks
    : blocks.map(block => ({ ...block, data: { ...block.data, text: `${RTL_MARK}${String(block.data.text)}` } }));

  await page.evaluate(async ({ holder, data: input, indentStep, direction }) => {
    await window.blokInstance?.destroy?.();
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.style.width = '900px';

    if (indentStep !== undefined) {
      container.style.setProperty('--blok-block-indent-step', indentStep);
    }
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, i18n: { direction }, data: { blocks: input } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data, indentStep: step, direction: dir });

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

    const rect = head.getBoundingClientRect();

    return { bottom: child.getBoundingClientRect().bottom, left: rect.left, right: rect.right };
  }, target);

  if (!handleBox) {
    throw new Error('no handle box');
  }

  const x = dir === 'ltr' ? geometry.left + offset : geometry.right - offset;

  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, geometry.bottom - 3, { steps: 15 });
  // The gap under `target` may be shown on the next block's top edge instead.
  await page.waitForFunction(() => document.querySelector('[data-drop-indicator="top"], [data-drop-indicator="bottom"]') !== null);

  // In RTL every x is measured leftward from the page's right edge.
  const lineStart = await page.evaluate((direction) => {
    const el = document.querySelector('[data-drop-indicator="top"], [data-drop-indicator="bottom"]');

    if (!el) {
      throw new Error('no indicator');
    }

    const overhang = parseFloat(getComputedStyle(el).getPropertyValue('--blok-dnd-drop-indicator-overhang'));
    const line = getComputedStyle(el, '::before');
    const rect = el.getBoundingClientRect();

    return direction === 'ltr'
      ? rect.left + parseFloat(line.left) + overhang
      : document.documentElement.clientWidth - (rect.right - parseFloat(line.right) - overhang);
  }, dir);

  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true');

  const landed = await page.evaluate((direction) => {
    const holder = document.querySelector('[data-blok-id="mv"]');
    // A list item starts at its marker; any other block at its content box.
    const start = holder?.querySelector('[role="listitem"]') ?? holder?.querySelector('[data-blok-element-content]');

    if (!holder || !start) {
      throw new Error('no moved block');
    }

    const rect = start.getBoundingClientRect();

    return {
      landedStart: direction === 'ltr' ? rect.left : document.documentElement.clientWidth - rect.right,
      depth: holder.getAttribute('data-blok-depth') ?? '0',
    };
  }, dir);

  return { lineStart, ...landed };
};

test.describe('dragging sideways steps by the indent the block lands at', () => {
  test.beforeAll(ensureBlokBundleBuilt);

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('a paragraph nests under a list item once the pointer reaches its 30px line', async ({ page }) => {
    test.slow();

    // Depth 1's line starts one step in from the block box, which is 6px out
    // of the content: 24.5px reaches a 30px step but not a 32px one.
    const root = await dropAt(page, LIST_HEAD, 'la', 23);
    const nested = await dropAt(page, LIST_HEAD, 'la', 24.5);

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

  test('a paragraph lands as a nested list item\'s child where the drop line shows its child slot', async ({ page }) => {
    // Two 30px steps in: the child slot of the depth-1 item.
    const result = await dropAt(page, LIST_CHILD, 'ch', 64);

    expect(result.depth).toBe('2');
    expect(Math.abs(result.lineStart - result.landedStart)).toBeLessThanOrEqual(1);
  });

  test('a paragraph lands as the child of a nested list item with a paragraph below it', async ({ page }) => {
    const result = await dropAt(page, LIST_CHILD_LAST, 'ch', 64);

    expect(result.depth).toBe('2');
    expect(Math.abs(result.lineStart - result.landedStart)).toBeLessThanOrEqual(1);
  });

  test('a paragraph lands where the drop line shows, under a nested paragraph', async ({ page }) => {
    const result = await dropAt(page, PARAGRAPH_CHILD, 'ch', 30);

    expect(result.depth).toBe('1');
    expect(Math.abs(result.lineStart - result.landedStart)).toBeLessThanOrEqual(1);
  });

  test('a host indent step moves the line with it', async ({ page }) => {
    const result = await dropAt(page, PARAGRAPH_CHILD, 'ch', 40, { step: '40px' });

    expect(result.depth).toBe('1');
    expect(Math.abs(result.lineStart - result.landedStart)).toBeLessThanOrEqual(1);
  });

  test('a list item still lands where the drop line shows, on 32px steps', async ({ page }) => {
    const blocks: OutputData['blocks'] = [
      ...PARAGRAPH_CHILD.slice(0, 2),
      { id: 'sp', type: 'paragraph', data: { text: 'Spacer paragraph' } },
      { id: 'mv', type: 'list', data: { text: 'Mover item', style: 'unordered' } },
    ];
    const result = await dropAt(page, blocks, 'ch', 32);

    expect(result.depth).toBe('1');
    expect(Math.abs(result.lineStart - result.landedStart)).toBeLessThanOrEqual(1);
  });

  test('a paragraph lands where the drop line shows in a right-to-left editor', async ({ page }) => {
    const blocks: OutputData['blocks'] = [
      ...PARAGRAPH_CHILD.slice(0, 2),
      { id: 'sp', type: 'paragraph', data: { text: 'Spacer paragraph' } },
      PARAGRAPH_CHILD[2],
    ];
    const result = await dropAt(page, blocks, 'ch', 30, { dir: 'rtl' });

    expect(result.depth).toBe('1');
    expect(Math.abs(result.lineStart - result.landedStart)).toBeLessThanOrEqual(1);
  });
});
