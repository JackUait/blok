import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

/*
 * The drop line copies Notion's:
 * - a 4px square-ended rule, rgba(35, 131, 226, 0.43) (Notion's code and live computed style);
 * - exactly as wide as Notion's block box: the 704px text column plus 8px on
 *   each side, which is the content box plus 6px (the text sits 2px inside it);
 * - just outside the block's top or bottom edge (Notion's `top: -4px` /
 *   `bottom: -4px`, height 4), not in the middle of the gap;
 * - a 2px notch in the page colour at the line's inline start;
 * - a side (column) bar 4px wide, its outer edge 8px out of the block box
 *   (Notion's `inset-inline-end: -8px; width: 4px`, centre 12px out of the
 *   content box), as tall as the block's holder: Notion's `top: 0; bottom: 0`;
 * - a drop inside a container gives it a halo 2px inside its box,
 *   rgba(35, 131, 226, 0.07), side drops included. Root drops tint nothing.
 * - inside a container, a side bar keeps clear of the container's border and
 *   of its icon.
 * - a side drop (new column) needs a block that already has content.
 * - a drop into a block (an empty tab) fills the block box,
 *   rgba(35, 131, 226, 0.14), square, instead of drawing a line.
 */

const SETTINGS_BUTTON = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const LINE_BG = 'rgba(35, 131, 226, 0.43)';
// --blok-blue-fill-hover-overlay: Notion's #0079e413.
const TINT_BG = 'rgba(0, 121, 228, 0.075)';
const INTO_BG = 'rgba(35, 131, 226, 0.14)';
const PAGE_BG = 'rgb(255, 255, 255)';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

const FIXTURE: OutputData = {
  blocks: [
    { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
    { id: 'p2', type: 'paragraph', data: { text: 'Second' } },
    { id: 'p3', type: 'paragraph', data: { text: 'Third' } },
    { id: 'c', type: 'callout', data: { emoji: '🚧' }, content: ['inner'] },
    { id: 'inner', type: 'paragraph', data: { text: 'Inside the callout' }, parent: 'c' },
    { id: 'tail', type: 'paragraph', data: { text: 'Tail' } },
    { id: 'empty', type: 'paragraph', data: { text: '' } },
    { id: 'ec', type: 'callout', data: { emoji: '💡' }, content: ['ecInner'] },
    { id: 'ecInner', type: 'paragraph', data: { text: '' }, parent: 'ec' },
    { id: 'end', type: 'paragraph', data: { text: 'End' } },
  ],
};

/** A list row with a nested row, then a root row: Notion's list on the lab's core page. */
const NESTED_LIST: OutputData = {
  blocks: [
    { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
    { id: 'p2', type: 'paragraph', data: { text: 'Second' } },
    { id: 'b1', type: 'list', data: { text: 'Bullet one', style: 'unordered' }, content: ['bc'] },
    { id: 'bc', type: 'list', data: { text: 'Bullet child', style: 'unordered', depth: 1 }, parent: 'b1' },
    { id: 'b2', type: 'list', data: { text: 'Bullet two', style: 'unordered' } },
    { id: 'n1', type: 'list', data: { text: 'Number one', style: 'ordered' } },
    { id: 'end', type: 'paragraph', data: { text: 'End' } },
  ],
};

const createBlok = async (page: Page, data: OutputData = FIXTURE): Promise<void> => {
  await page.evaluate(async (initialData) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById('blok')?.remove();

    const container = document.createElement('div');

    container.id = 'blok';
    document.body.appendChild(container);

    const blok = new window.Blok({ holder: 'blok', data: initialData });

    window.blokInstance = blok;
    await blok.isReady;
  }, data);
};

/**
 * Pads the editor down so `y` (a box middle) lands `fraction` past a whole
 * pixel, as in the lab's pages. Returns the new `y`.
 */
const shiftToFraction = async (page: Page, y: number, fraction: number): Promise<number> => {
  const shift = (((fraction - (y - Math.floor(y))) % 1) + 1) % 1;

  await page.evaluate((px) => {
    const holder = document.getElementById('blok');

    if (holder) {
      holder.style.paddingTop = `${px}px`;
    }
  }, shift);

  return y + shift;
};

const startDrag = async (page: Page): Promise<void> => {
  const source = page.locator('[data-blok-id="src"]');
  const box = await source.boundingBox();

  if (!box) {
    throw new Error('missing source box');
  }

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  const handle = page.locator(SETTINGS_BUTTON);

  await expect(handle).toBeVisible();

  const handleBox = await handle.boundingBox();

  if (!handleBox) {
    throw new Error('missing handle box');
  }

  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
};

const contentBox = async (page: Page, id: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await page.locator(`[data-blok-id="${id}"]`).locator('[data-blok-element-content]').first().boundingBox();

  if (!box) {
    throw new Error(`missing content box for ${id}`);
  }

  return box;
};

interface PaintedBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  background: string;
  radius: string;
}

/** The painted box of a holder's pseudo element, in viewport coordinates. */
const pseudoBox = async (page: Page, selector: string, pseudo: '::before' | '::after'): Promise<PaintedBox> => {
  return page.evaluate(({ sel, which }) => {
    const el = document.querySelector(sel);

    if (!(el instanceof HTMLElement)) {
      throw new Error(`no element for ${sel}`);
    }

    // Read the box from a probe that copies the pseudo's geometry, so transforms apply.
    const style = getComputedStyle(el, which);
    const probe = document.createElement('div');

    probe.style.position = 'absolute';
    probe.style.left = style.left;
    probe.style.right = style.right;
    probe.style.top = style.top;
    probe.style.bottom = style.bottom;
    probe.style.width = style.width;
    probe.style.height = style.height;
    probe.style.transform = style.transform;
    probe.style.pointerEvents = 'none';
    el.appendChild(probe);

    const rect = probe.getBoundingClientRect();

    probe.remove();

    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      background: style.backgroundColor,
      radius: style.borderTopLeftRadius,
    };
  }, { sel: selector, which: pseudo });
};

/** The hint lines' box (the lead's ::after) top, and each line's y in it and height. */
const hintLines = async (page: Page): Promise<{ top: number; ys: number[]; heights: number[] } | null> => {
  return page.evaluate(() => {
    const lead = document.querySelector('[data-drop-indicator-lead]');

    if (!(lead instanceof HTMLElement)) {
      return null;
    }
    const style = getComputedStyle(lead, '::after');
    const probe = document.createElement('div');

    probe.style.position = 'absolute';
    probe.style.left = style.left;
    probe.style.right = style.right;
    probe.style.top = style.top;
    probe.style.bottom = style.bottom;
    probe.style.height = style.height;
    probe.style.transform = style.transform;
    lead.appendChild(probe);
    const box = probe.getBoundingClientRect();

    probe.remove();

    return {
      top: box.top,
      ys: style.backgroundPositionY.split(',').map((y) => parseFloat(y)),
      heights: style.backgroundSize.split(',').map((size) => parseFloat(size.trim().split(' ')[1])),
    };
  });
};

test.describe('drop line look', () => {
  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await gotoTestPage(page);
    await createBlok(page);
  });

  test('a file dragged over a block draws the same block-box line, at Notion\'s split', async ({ page }) => {
    const target = await contentBox(page, 'p3');
    const dragOver = async (clientY: number): Promise<void> => {
      await page.locator('[data-blok-id="p3"] [data-blok-element-content]').evaluate((element, y) => {
        const dataTransfer = new DataTransfer();

        dataTransfer.items.add(new File(['x'], 'note.txt', { type: 'text/plain' }));

        const event = new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: element.getBoundingClientRect().left + 40, clientY: y });

        Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
        element.dispatchEvent(event);
      }, clientY);
    };

    await dragOver(target.y + target.height - 3);
    await expect(page.locator('[data-blok-id="p3"]')).toHaveAttribute('data-drop-indicator', 'bottom');

    // Read the line from its computed left and width, against the holder.
    const line = await page.locator('[data-blok-id="p3"]').evaluate((el) => {
      const before = getComputedStyle(el, '::before');
      const left = el.getBoundingClientRect().left + parseFloat(before.left);

      return { left, right: left + parseFloat(before.width) };
    });

    expect(line.left).toBeCloseTo(target.x - 6, 1);
    expect(line.right).toBeCloseTo(target.x + target.width + 6, 1);

    await dragOver(target.y + target.height * 0.5);
    await expect(page.locator('[data-blok-id="p3"]')).toHaveAttribute('data-drop-indicator', 'top');
  });

  test('a file over the upper part of a block draws the line under the block above, on the seam, as Notion\'s', async ({ page }) => {
    const dragOver = async (id: string, fraction: number): Promise<void> => {
      await page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`).first().evaluate((element, f) => {
        const dataTransfer = new DataTransfer();
        const holder = element.closest('[data-blok-element]');
        const box = (holder ?? element).getBoundingClientRect();

        dataTransfer.items.add(new File(['x'], 'note.txt', { type: 'text/plain' }));

        const event = new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: element.getBoundingClientRect().left + 40, clientY: box.top + box.height * f });

        Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
        element.dispatchEvent(event);
      }, fraction);
    };
    const holderTop = async (id: string): Promise<number> => (await page.locator(`[data-blok-id="${id}"]`).boundingBox())?.y ?? Number.NaN;

    // p3 follows p2: Notion's line is p2's bottom line, from p3's top down 4px.
    await dragOver('p3', 0.3);
    await expect(page.locator('[data-blok-id="p3"]')).toHaveAttribute('data-drop-indicator', 'top');
    const seam = await pseudoBox(page, '[data-blok-id="p3"]', '::before');

    expect(seam.top).toBeCloseTo(await holderTop('p3'), 1);
    expect(seam.bottom).toBeCloseTo(await holderTop('p3') + 4, 1);

    // The first block on the page keeps its line just above it.
    await dragOver('src', 0.3);
    await expect(page.locator('[data-blok-id="src"]')).toHaveAttribute('data-drop-indicator', 'top');
    const first = await pseudoBox(page, '[data-blok-id="src"]', '::before');

    expect(first.bottom).toBeCloseTo(await holderTop('src'), 1);
  });

  test('a file dropped where the line shows above a block lands there, as Notion', async ({ page }) => {
    const drop = async (id: string, fraction: number): Promise<void> => {
      await page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`).first().evaluate(async (element, f) => {
        const blob = await (await fetch('/test/playwright/fixtures/image/photo.jpg')).blob();
        const dataTransfer = new DataTransfer();
        const holder = element.closest('[data-blok-element]') ?? element;
        const box = holder.getBoundingClientRect();
        const at = { bubbles: true, cancelable: true, clientX: element.getBoundingClientRect().left + 40, clientY: box.top + box.height * f };

        dataTransfer.items.add(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
        for (const type of ['dragenter', 'dragover', 'drop']) {
          const event = new DragEvent(type, at);

          Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
          element.dispatchEvent(event);
        }
      }, fraction);
    };
    const order = async (): Promise<string[]> => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.filter(block => block.parent === undefined || block.parent === null).map(block => block.type === 'image' ? 'IMG' : block.id ?? '') ?? []);

    // p3's upper part: the line is p2's bottom line, so the picture lands between p2 and p3.
    await drop('p3', 0.3);
    await expect.poll(order).toEqual(['src', 'p2', 'IMG', 'p3', 'c', 'tail', 'empty', 'ec', 'end']);
  });

  // file-drop-inside-containers, measured in Notion: a file takes the slots of a block drag over a list.
  test('a file over a nested list row shows its child slot, and lands there, left in the column, as Notion', async ({ page }) => {
    await createBlok(page, NESTED_LIST);
    const row = page.locator('[data-blok-id="bc"]');
    const text = await page.locator('[data-blok-id="bc"] [contenteditable="true"]').boundingBox();
    const holder = await row.boundingBox();

    if (!holder || !text) {
      throw new Error('missing box');
    }
    const fire = async (x: number, types: string[]): Promise<void> => {
      await page.locator('[data-blok-id="bc"] [data-blok-element-content]').first().evaluate(async (element, at) => {
        const blob = await (await fetch('/test/playwright/fixtures/image/photo.jpg')).blob();
        const dataTransfer = new DataTransfer();

        dataTransfer.items.add(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
        for (const type of at.types) {
          const event = new DragEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y });

          Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
          element.dispatchEvent(event);
        }
      }, { x, y: holder.y + holder.height - 9, types });
    };

    // Left of the row's text: the slot beside it, in its parent.
    await fire(text.x - 20, ['dragenter', 'dragover']);
    await expect(page.locator('[data-blok-id="b1"]')).toHaveAttribute('data-blok-drop-parent', '');

    await fire(text.x + 40, ['dragover']);
    await expect(row).toHaveAttribute('data-blok-drop-parent', '');
    await expect(page.locator('[data-blok-id="b1"]')).not.toHaveAttribute('data-blok-drop-parent', '');
    const line = await pseudoBox(page, '[data-drop-indicator]', '::before');

    // Two levels in, by Blok's 30px step: where the picture will stand, less the line's 6px.
    expect(line.left).toBeCloseTo((await contentBox(page, 'bc')).x + 60 - 6, 0);

    await fire(text.x + 40, ['drop']);
    const saved = async (): Promise<unknown> => page.evaluate(async () => {
      const image = (await window.blokInstance?.save())?.blocks.find(block => block.type === 'image');

      return image === undefined ? null : { parent: image.parent, alignment: (image.data as { alignment?: string }).alignment };
    });

    await expect.poll(saved).toEqual({ parent: 'bc' });
    await expect(page.locator('[data-drop-indicator], [data-blok-drop-parent], [data-drop-indicator-lead]')).toHaveCount(0);
  });

  test('a root drop line is a 4px square rule as wide as the block box, 6px past the content box', async ({ page }) => {
    const target = await contentBox(page, 'p3');

    await startDrag(page);
    await page.mouse.move(target.x + 40, target.y + target.height - 3, { steps: 15 });
    await expect(page.locator('[data-blok-id="p3"]')).toHaveAttribute('data-drop-indicator', 'bottom');

    const line = await pseudoBox(page, '[data-blok-id="p3"]', '::before');

    expect(line.bottom - line.top).toBeCloseTo(4, 1);
    expect(line.left).toBeCloseTo(target.x - 6, 1);
    expect(line.right).toBeCloseTo(target.x + target.width + 6, 1);
    expect(line.background).toBe(LINE_BG);
    expect(line.radius).toBe('0px');

    await expect(page.locator('[data-blok-drop-parent]')).toHaveCount(0);

    await page.mouse.up();
  });

  test('a drop line has a 2px notch in the page colour at its inline start', async ({ page }) => {
    const target = await contentBox(page, 'p3');

    await startDrag(page);
    await page.mouse.move(target.x + 40, target.y + target.height - 3, { steps: 15 });
    await expect(page.locator('[data-blok-id="p3"]')).toHaveAttribute('data-drop-indicator', 'bottom');

    const shadow = await page.evaluate(() => {
      const el = document.querySelector('[data-blok-id="p3"]');

      return el === null ? '' : getComputedStyle(el, '::before').boxShadow;
    });

    expect(shadow).toBe(`${PAGE_BG} -2px 0px 0px 0px`);

    await page.mouse.up();
  });

  test('in RTL the notch sits at the right end of the line', async ({ page }) => {
    await page.evaluate(async () => {
      await window.blokInstance?.i18n.update({ direction: 'rtl' });
    });

    const target = await contentBox(page, 'p3');

    await startDrag(page);
    await page.mouse.move(target.x + target.width - 40, target.y + target.height - 3, { steps: 15 });
    await expect(page.locator('[data-blok-id="p3"]')).toHaveAttribute('data-drop-indicator', 'bottom');

    const shadow = await page.evaluate(() => {
      const el = document.querySelector('[data-blok-id="p3"]');

      return el === null ? '' : getComputedStyle(el, '::before').boxShadow;
    });

    expect(shadow).toBe(`${PAGE_BG} 2px 0px 0px 0px`);

    await page.mouse.up();
  });

  test('a root drop line sits just below the block\'s bottom edge', async ({ page }) => {
    const target = await contentBox(page, 'p3');
    const above = await page.locator('[data-blok-id="p3"]').boundingBox();
    const below = await page.locator('[data-blok-id="c"]').boundingBox();

    if (!above || !below) {
      throw new Error('missing holder boxes');
    }

    await startDrag(page);
    await page.mouse.move(target.x + 40, target.y + target.height - 3, { steps: 15 });
    await expect(page.locator('[data-blok-id="p3"]')).toHaveAttribute('data-drop-indicator', 'bottom');

    const line = await pseudoBox(page, '[data-blok-id="p3"]', '::before');

    expect(line.top).toBeCloseTo(above.y + above.height, 1);
    expect(line.bottom).toBeCloseTo(above.y + above.height + 4, 1);

    await page.mouse.up();
  });

  test('a nested line under a top-level list row sits 1px over the seam, under its halo of the row box 2px in, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'p2', type: 'paragraph', data: { text: 'Second' } },
        { id: 'one', type: 'list', data: { text: 'Todo one', style: 'checklist', checked: false } },
        { id: 'two', type: 'list', data: { text: 'Todo two', style: 'checklist', checked: false } },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const row = await contentBox(page, 'one');
    const next = await page.locator('[data-blok-id="two"]').boundingBox();
    // The next row's box starts 5px into its holder: list rows overlap by 10.
    const pull = await page.locator('[data-blok-id="two"]').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--_blok-plate-pull-top')));
    const own = await page.locator('[data-blok-id="one"]').boundingBox();
    const ownPull = await page.locator('[data-blok-id="one"]').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--_blok-plate-pull-top')));

    if (!next || !own) {
      throw new Error('missing holder box');
    }

    await startDrag(page);
    // Right of the text start: the drop nests under the to-do, which shows its halo.
    await page.mouse.move(row.x + 80, row.y + row.height - 8, { steps: 15 });
    await expect(page.locator('[data-blok-id="one"]')).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(page.locator('[data-blok-id="one"]')).toHaveAttribute('data-blok-drop-parent', '');

    const line = await pseudoBox(page, '[data-blok-id="one"]', '::before');
    const halo = await pseudoBox(page, '[data-blok-id="one"]', '::after');

    // Notion's child line sits 1px over its root line, which is on the seam (718.2 and 719.2).
    expect(line.top).toBeCloseTo(next.y + pull - 1, 1);
    // Notion's halo is the row's box 2px in, 1px above the child line (717.2).
    expect(halo.top).toBeCloseTo(own.y + ownPull + 2, 1);
    expect(line.top - halo.bottom).toBeCloseTo(1, 1);

    await page.mouse.up();
  });

  test('the slot after a nested list row sits on the seam from the row below too, as Notion\'s line under the row above', async ({ page }) => {
    await createBlok(page, NESTED_LIST);
    const pullTop = await page.locator('[data-blok-id="b2"]').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--_blok-plate-pull-top')));
    const row = await page.locator('[data-blok-id="b2"]').boundingBox();
    const content = await contentBox(page, 'b2');

    if (!row) {
      throw new Error('missing holder box');
    }

    await startDrag(page);
    await page.mouse.move(content.x + 10, row.y + pullTop + 4, { steps: 15 });
    await expect(page.locator('[data-blok-id="b2"]')).toHaveAttribute('data-drop-indicator', 'top');

    const line = await pseudoBox(page, '[data-blok-id="b2"]', '::before');

    expect(line.top).toBeCloseTo(row.y + pullTop, 1);

    await page.mouse.up();
  });

  test('a nested list row\'s halo is its row box 2px in, as Notion\'s 26px halo', async ({ page }) => {
    await createBlok(page, NESTED_LIST);
    const row = page.locator('[data-blok-id="bc"]');
    const pullTop = await row.evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--_blok-plate-pull-top')));
    const holder = await row.boundingBox();
    const text = await page.locator('[data-blok-id="bc"] [contenteditable="true"]').boundingBox();

    if (!holder || !text) {
      throw new Error('missing box');
    }

    await startDrag(page);
    // Right of the nested row's text start: the drop nests under it.
    await page.mouse.move(text.x + 40, holder.y + holder.height - 9, { steps: 15 });
    await expect(row).toHaveAttribute('data-blok-drop-parent', '');

    const halo = await pseudoBox(page, '[data-blok-id="bc"]', '::after');
    // Blok draws the slot after Bullet child as the line on Bullet two's top.
    const line = await pseudoBox(page, '[data-drop-indicator]', '::before');
    const seam = await page.locator('[data-blok-id="b2"]').evaluate((el) => el.getBoundingClientRect().top + parseFloat(getComputedStyle(el).getPropertyValue('--_blok-plate-pull-top')));

    // Bullet child ends Bullet one: its nested line sits 1px over the seam, as Notion's 598.2 over 599.2.
    expect(line.top).toBeCloseTo(seam - 1, 1);
    // Its row box ends 1px over the seam too, so the 26px halo keeps Notion's 2px gap (596.2 to 598.2).
    expect(line.top - halo.bottom).toBeCloseTo(2, 1);
    expect(halo.top).toBeCloseTo(holder.y + pullTop + 1, 1);
    expect(halo.bottom - halo.top).toBeCloseTo(26, 1);

    await page.mouse.up();
  });

  test('a nested row\'s halo over its own nested rows ends 2px above the line at the end of a top-level block, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'p2', type: 'paragraph', data: { text: 'Second' } },
        { id: 'b1', type: 'list', data: { text: 'Bullet one', style: 'unordered' }, content: ['bc'] },
        { id: 'bc', type: 'list', data: { text: 'Bullet child', style: 'unordered', depth: 1 }, parent: 'b1', content: ['bg'] },
        { id: 'bg', type: 'list', data: { text: 'Bullet grandchild', style: 'unordered', depth: 2 }, parent: 'bc' },
        { id: 'b2', type: 'list', data: { text: 'Bullet two', style: 'unordered' } },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const grandchild = await page.locator('[data-blok-id="bg"]').boundingBox();
    const text = await page.locator('[data-blok-id="bg"] [contenteditable="true"]').boundingBox();

    if (!grandchild || !text) {
      throw new Error('missing box');
    }

    await startDrag(page);
    // Under the grandchild, at its own depth: the drop lands in Bullet child's subtree (Notion's holder left + 5).
    await page.mouse.move(text.x - 25, grandchild.y + grandchild.height - 9, { steps: 15 });
    await expect(page.locator('[data-blok-id="bc"]')).toHaveAttribute('data-blok-drop-parent', '');

    const halo = await pseudoBox(page, '[data-blok-id="bc"]', '::after');
    const line = await pseudoBox(page, '[data-drop-indicator]', '::before');

    // Notion: Bullet child's halo ends 596.2, the line starts 598.2.
    expect(line.top - halo.bottom).toBeCloseTo(2, 1);

    await page.mouse.up();
  });

  test('a list row\'s halo over its nested rows is their box 2px in, ending 1px above the line, as Notion\'s', async ({ page }) => {
    await createBlok(page, NESTED_LIST);
    const pullTop = await page.locator('[data-blok-id="b1"]').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--_blok-plate-pull-top')));
    const parent = await page.locator('[data-blok-id="b1"]').boundingBox();
    const child = await page.locator('[data-blok-id="bc"]').boundingBox();
    const text = await page.locator('[data-blok-id="bc"] [contenteditable="true"]').boundingBox();

    if (!parent || !child || !text) {
      throw new Error('missing box');
    }

    await startDrag(page);
    // Under the nested row, at its own depth: the drop lands in Bullet one's subtree.
    await page.mouse.move(text.x - 25, child.y + child.height - 9, { steps: 15 });
    await expect(page.locator('[data-blok-id="b1"]')).toHaveAttribute('data-blok-drop-parent', '');

    const halo = await pseudoBox(page, '[data-blok-id="b1"]', '::after');
    const line = await pseudoBox(page, '[data-drop-indicator]', '::before');

    expect(halo.top).toBeCloseTo(parent.y + pullTop + 2, 1);
    // The child line sits 1px over the root line at the end of a top-level block, as Notion's.
    expect(line.top - halo.bottom).toBeCloseTo(1, 1);

    // The root hint line stays on the seam with Bullet two.
    const lines = await hintLines(page);
    const seam = await page.locator('[data-blok-id="b2"]').evaluate((el) => el.getBoundingClientRect().top + parseFloat(getComputedStyle(el).getPropertyValue('--_blok-plate-pull-top')));

    expect(lines?.ys).toHaveLength(1);
    expect((lines?.top ?? 0) + (lines?.ys[0] ?? 0)).toBeCloseTo(seam, 1);

    await page.mouse.up();
  });

  test('at the end of a top-level block the nested lines sit 1px over the root line, which stays on the seam, as Notion\'s', async ({ page }) => {
    await createBlok(page, NESTED_LIST);
    const next = await page.locator('[data-blok-id="n1"]').boundingBox();
    const pull = await page.locator('[data-blok-id="n1"]').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--_blok-plate-pull-top')));
    const row = await page.locator('[data-blok-id="b2"]').boundingBox();
    const text = await page.locator('[data-blok-id="b2"] [contenteditable="true"]').boundingBox();

    if (!next || !row || !text) {
      throw new Error('missing box');
    }
    const seam = next.y + pull;

    await startDrag(page);
    // Right of the text start: the drop nests under Bullet two, with the root line as a hint.
    await page.mouse.move(text.x + 10, row.y + row.height - 9, { steps: 15 });
    await expect(page.locator('[data-blok-id="b2"]')).toHaveAttribute('data-blok-drop-parent', '');

    const line = await pseudoBox(page, '[data-blok-id="b2"]', '::before');
    // Notion: child line 628.2, root line 629.2 on Number one's top.
    const lines = await hintLines(page);

    expect(line.top).toBeCloseTo(seam - 1, 1);
    expect(lines).not.toBeNull();
    // One hint: the root line, 1px under the child line, on the seam.
    expect(lines?.ys).toHaveLength(1);
    expect((lines?.top ?? 0) + (lines?.ys[0] ?? 0)).toBeCloseTo(seam, 1);
    expect(lines?.heights[0]).toBeCloseTo(4, 1);

    await page.mouse.up();
  });

  test('a line stacked on hint lines has no notch, so no gap shows in them, as Notion\'s', async ({ page }) => {
    await createBlok(page, NESTED_LIST);
    const row = await page.locator('[data-blok-id="b2"]').boundingBox();
    const text = await page.locator('[data-blok-id="b2"] [contenteditable="true"]').boundingBox();

    if (!row || !text) {
      throw new Error('missing box');
    }

    await startDrag(page);
    await page.mouse.move(text.x + 10, row.y + row.height - 9, { steps: 15 });
    await expect(page.locator('[data-blok-id="b2"]')).toHaveAttribute('data-blok-drop-parent', '');
    expect(await hintLines(page)).not.toBeNull();

    const shadow = await page.locator('[data-blok-id="b2"]').evaluate((el) => getComputedStyle(el, '::before').boxShadow);

    expect(shadow).toBe('none');

    // Back on a lone root line, the notch returns.
    const p2 = await contentBox(page, 'p2');

    await page.mouse.move(p2.x + 40, p2.y + p2.height - 3, { steps: 10 });
    await expect(page.locator('[data-blok-id="p2"]')).toHaveAttribute('data-drop-indicator', 'bottom');
    expect(await page.locator('[data-blok-id="p2"]').evaluate((el) => getComputedStyle(el, '::before').boxShadow)).toBe(`${PAGE_BG} -2px 0px 0px 0px`);

    await page.mouse.up();
  });

  test('past a nested line\'s end the drop takes the shallower line, as Notion\'s x band', async ({ page }) => {
    await createBlok(page, NESTED_LIST);
    const child = await page.locator('[data-blok-id="bc"]').boundingBox();
    const content = await contentBox(page, 'bc');

    if (!child) {
      throw new Error('missing box');
    }

    await startDrag(page);
    // The nested line ends on its row's box, 6px past the content; the root line 6px further out.
    await page.mouse.move(content.x + content.width + 3, child.y + child.height - 9, { steps: 15 });
    await expect(page.locator('[data-blok-id="b1"]')).toHaveAttribute('data-blok-drop-parent', '');

    await page.mouse.move(content.x + content.width + 9, child.y + child.height - 9, { steps: 4 });
    await expect(page.locator('[data-blok-drop-parent]')).toHaveCount(0);
    await expect(page.locator('[data-drop-indicator]')).toHaveCount(1);

    await page.mouse.up();
  });

  test('on a list row\'s middle the line above wins, unless the pointer is in the child line\'s band, as Notion\'s', async ({ page }) => {
    await createBlok(page, NESTED_LIST);
    const holder = page.locator('[data-blok-id="b2"]');
    const boxMiddle = (): Promise<number> => holder.evaluate((el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();

      return (rect.top + parseFloat(style.getPropertyValue('--_blok-plate-pull-top')) + rect.bottom - parseFloat(style.getPropertyValue('--_blok-plate-pull-bottom'))) / 2;
    });
    const middle = await shiftToFraction(page, await boxMiddle(), 0.2);
    const content = await contentBox(page, 'b2');

    expect(middle - Math.floor(middle)).toBeCloseTo(0.2, 2);

    await startDrag(page);
    // A mouse event's y is a whole pixel: the pointer sits 0.2px above the middle.
    // Notion's child line starts 30px in from the block box; its band 30px left of that.
    await page.mouse.move(content.x - 15, Math.floor(middle), { steps: 15 });
    await expect(holder).toHaveAttribute('data-drop-indicator', 'top');

    await page.mouse.move(content.x + 10, Math.floor(middle), { steps: 6 });
    await expect(holder).toHaveAttribute('data-drop-indicator', 'bottom');

    await page.mouse.up();
  });

  test('over a callout\'s top under a childless quote the root line shows, then the callout nests from its title\'s middle, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'q', type: 'quote', data: { text: 'Quote line here', size: 'default' } },
        { id: 'c', type: 'callout', data: { emoji: '' }, content: ['inner'] },
        { id: 'inner', type: 'paragraph', data: { text: 'Callout row' }, parent: 'c' },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const quote = page.locator('[data-blok-id="q"]');
    const callout = await page.locator('[data-blok-id="c"]').boundingBox();
    const text = await page.locator('[data-blok-id="inner"] [contenteditable="true"]').boundingBox();
    const quoteContent = await contentBox(page, 'q');

    if (!callout || !text) {
      throw new Error('missing box');
    }
    const x = text.x + 10;

    await startDrag(page);
    // Notion: the root line between quote and callout from the callout's top to 10.6px under its title's text top.
    // Coming down from the quote's into-quote line, as a pointer walking down does.
    await page.mouse.move(x, callout.y - 6, { steps: 8 });
    for (const y of [callout.y + 1, text.y + 8]) {
      await page.mouse.move(x, y, { steps: 2 });
      await expect(quote).toHaveAttribute('data-drop-indicator', 'bottom');
      await expect(quote).not.toHaveAttribute('data-blok-drop-parent', /.*/);

      const line = await pseudoBox(page, '[data-blok-id="q"]', '::before');

      expect(line.left).toBeCloseTo(quoteContent.x - 6, 1);
      expect(line.top).toBeCloseTo(callout.y, 1);
    }

    // Past the title's middle the drop nests into the callout.
    await page.mouse.move(x, text.y + 13, { steps: 4 });
    await expect(page.locator('[data-blok-id="inner"]')).toHaveAttribute('data-drop-indicator', 'bottom');

    // Dropped at the callout's top, the block lands at the root between quote and callout.
    await page.mouse.move(x, callout.y + 1, { steps: 4 });
    await expect(quote).toHaveAttribute('data-drop-indicator', 'bottom');
    await page.mouse.up();

    const saved = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map(block => [block.id, block.parent ?? null]));

    expect(saved?.slice(0, 3)).toEqual([['q', null], ['src', null], ['c', null]]);
  });

  test('a callout\'s last 10.2px drop after it, as Notion\'s 2px walk (root line at 71.8 of 82)', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'c', type: 'callout', data: { emoji: '' }, content: ['inner'] },
        { id: 'inner', type: 'paragraph', data: { text: 'Callout row' }, parent: 'c' },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const callout = page.locator('[data-blok-id="c"]');
    const box = await callout.boundingBox();
    const text = await page.locator('[data-blok-id="inner"] [contenteditable="true"]').boundingBox();

    if (!box || !text) {
      throw new Error('missing box');
    }
    const x = text.x + 10;
    const bottom = box.y + box.height;

    await startDrag(page);
    await page.mouse.move(x, bottom - 12.2, { steps: 8 });
    await expect(page.locator('[data-blok-id="inner"]')).toHaveAttribute('data-drop-indicator', 'bottom');

    await page.mouse.move(x, bottom - 10.2, { steps: 2 });
    await expect(callout).toHaveAttribute('data-drop-indicator', 'bottom');

    await page.mouse.up();
  });

  test('on a childless quote\'s middle the into-quote line shows only in its band, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'p2', type: 'paragraph', data: { text: 'Second' } },
        { id: 'q', type: 'quote', data: { text: 'Quote line here', size: 'default' } },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const quote = page.locator('[data-blok-id="q"]');
    const firstBox = await quote.boundingBox();

    if (!firstBox) {
      throw new Error('missing box');
    }

    const middle = Math.floor(await shiftToFraction(page, firstBox.y + firstBox.height / 2, 0.2));
    const slot = await quote.locator('[data-blok-nested-blocks]').first().boundingBox();

    if (!slot) {
      throw new Error('missing box');
    }

    await startDrag(page);
    // The into-quote line starts 6px out of the children slot; its band reaches 30px left of that.
    await page.mouse.move(slot.x - 6 - 40, middle, { steps: 15 });
    await expect(page.locator('[data-blok-id="p2"]')).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(quote).not.toHaveAttribute('data-drop-indicator', /.*/);

    await page.mouse.move(slot.x - 6 - 20, middle, { steps: 6 });
    await expect(quote).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(quote).toHaveAttribute('data-blok-drop-parent', '');

    // Past the line's end (the slot's end, one nested step in from the block box): the line above again.
    await page.mouse.move(slot.x + slot.width + 3, middle, { steps: 6 });
    await expect(page.locator('[data-blok-id="p2"]')).toHaveAttribute('data-drop-indicator', 'bottom');

    await page.mouse.up();
  });

  test('under a list row followed by a paragraph, the child slot line sits 6px above the root line, with no hint, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'sp', type: 'paragraph', data: { text: 'Spacer paragraph' } },
        { id: 'la', type: 'list', data: { text: 'Bullet alpha', style: 'unordered' } },
        { id: 'lb', type: 'paragraph', data: { text: 'Paragraph beta' } },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const holder = await page.locator('[data-blok-id="la"]').boundingBox();

    if (!holder) {
      throw new Error('missing holder box');
    }

    const content = await contentBox(page, 'la');

    await startDrag(page);
    // Right of the text, 60px in from the block box's end: the drop nests under the bullet.
    await page.mouse.move(content.x + content.width - 54, holder.y + holder.height * 0.85, { steps: 15 });
    await expect(page.locator('[data-blok-id="la"]')).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(page.locator('[data-blok-id="la"]')).toHaveAttribute('data-blok-drop-parent', '');

    const line = await pseudoBox(page, '[data-blok-id="la"]', '::before');
    const halo = await pseudoBox(page, '[data-blok-id="la"]', '::after');

    // Notion: child line at 414, root line at 420, 6px apart, so it stacks no hint line.
    expect(line.top).toBeCloseTo(holder.y + holder.height - 6, 1);
    await expect(page.locator('[data-drop-indicator-lead]')).toHaveCount(0);
    // Notion's halo is the holder 2px in: the child line sits in its last 4px.
    expect(halo.top).toBeCloseTo(holder.y + 2, 1);
    expect(halo.bottom).toBeCloseTo(line.bottom, 1);

    // Left of the child line's band the drop is a root one, on the holder's bottom.
    await page.mouse.move(content.x - 10, holder.y + holder.height * 0.85, { steps: 10 });
    await expect(page.locator('[data-blok-id="la"]')).not.toHaveAttribute('data-blok-drop-parent', '');

    const root = await pseudoBox(page, '[data-blok-id="la"]', '::before');

    expect(root.top).toBeCloseTo(holder.y + holder.height, 1);

    await page.mouse.up();
  });

  test('under the last list row on the page the child slot is raised too, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'sp', type: 'paragraph', data: { text: 'Spacer paragraph' } },
        { id: 'ln', type: 'list', data: { text: 'Bullet N', style: 'unordered' } },
      ],
    });
    const row = page.locator('[data-blok-id="ln"]');
    const holder = await row.boundingBox();
    const content = await contentBox(page, 'ln');

    if (!holder) {
      throw new Error('missing holder box');
    }

    await startDrag(page);
    await page.mouse.move(content.x + 40, holder.y + holder.height - 6, { steps: 15 });
    await expect(row).toHaveAttribute('data-blok-drop-parent', '');

    const line = await pseudoBox(page, '[data-blok-id="ln"]', '::before');

    expect(line.top).toBeCloseTo(holder.y + holder.height - 6, 1);
    await expect(page.locator('[data-drop-indicator-lead]')).toHaveCount(0);

    // The child line ends on the content's edge (its box ends 6px in): its band ends there too.
    await page.mouse.move(content.x + content.width - 2, holder.y + holder.height - 6, { steps: 4 });
    await expect(row).toHaveAttribute('data-blok-drop-parent', '');
    await page.mouse.move(content.x + content.width + 2, holder.y + holder.height - 6, { steps: 2 });
    await expect(row).not.toHaveAttribute('data-blok-drop-parent', '');

    // Nearer the root line: the root line, even well inside the child band.
    await page.mouse.move(content.x + 40, holder.y + holder.height - 1, { steps: 4 });
    await expect(row).not.toHaveAttribute('data-blok-drop-parent', '');

    const root = await pseudoBox(page, '[data-blok-id="ln"]', '::before');

    expect(root.top).toBeCloseTo(holder.y + holder.height, 1);

    await page.mouse.up();
  });

  test('a raised child slot takes the pointer from 18px under the row\'s top to 3px above its bottom, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'sp', type: 'paragraph', data: { text: 'Spacer paragraph' } },
        { id: 'la', type: 'list', data: { text: 'Bullet alpha', style: 'unordered' } },
        { id: 'lb', type: 'paragraph', data: { text: 'Paragraph beta' } },
      ],
    });
    const row = page.locator('[data-blok-id="la"]');
    const first = await row.boundingBox();

    if (!first) {
      throw new Error('missing holder box');
    }

    // Notion's holder tops sit 0.2px past a whole pixel; a mouse event's y is a whole pixel.
    const top = await shiftToFraction(page, first.y, 0.2);
    const bottom = top + first.height;
    const content = await contentBox(page, 'la');
    const x = content.x + 40;

    await startDrag(page);
    // Notion (text top = holder top + 6): the line above to +11, the child slot from +12 to +31, the root line from +32.
    await page.mouse.move(x, Math.floor(top) + 17, { steps: 15 });
    await expect(row).not.toHaveAttribute('data-blok-drop-parent', '');
    await page.mouse.move(x, Math.floor(top) + 18, { steps: 2 });
    await expect(row).toHaveAttribute('data-blok-drop-parent', '');
    await page.mouse.move(x, Math.floor(bottom) - 3, { steps: 2 });
    await expect(row).toHaveAttribute('data-blok-drop-parent', '');
    await page.mouse.move(x, Math.floor(bottom) - 2, { steps: 2 });
    await expect(row).not.toHaveAttribute('data-blok-drop-parent', '');
    await expect(row).toHaveAttribute('data-drop-indicator', 'bottom');

    await page.mouse.up();
  });

  test('under a list row followed by a paragraph, the nearer line decides first, then its x band, as Notion', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'sp', type: 'paragraph', data: { text: 'Spacer paragraph' } },
        { id: 'la', type: 'list', data: { text: 'Bullet alpha', style: 'unordered' } },
        { id: 'lb', type: 'paragraph', data: { text: 'Paragraph beta' } },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const holder = await page.locator('[data-blok-id="la"]').boundingBox();
    const content = await contentBox(page, 'la');

    if (!holder) {
      throw new Error('missing holder box');
    }

    const row = page.locator('[data-blok-id="la"]');
    const childLineY = holder.y + holder.height - 6;

    await startDrag(page);
    // On the child line, short of where it starts: Notion's band reaches 30px left of a line.
    await page.mouse.move(content.x + 2, childLineY, { steps: 15 });
    await expect(row).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(row).toHaveAttribute('data-blok-drop-parent', '');

    // Past the band: the root line.
    await page.mouse.move(content.x - 10, childLineY, { steps: 4 });
    await expect(row).not.toHaveAttribute('data-blok-drop-parent', '');

    // Right of the child line's end: the root line.
    await page.mouse.move(content.x + content.width + 3, childLineY, { steps: 10 });
    await expect(row).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(row).not.toHaveAttribute('data-blok-drop-parent', '');

    // Nearer the root line than the child line: the root line, wherever the pointer is.
    await page.mouse.move(content.x + 200, holder.y + holder.height - 1, { steps: 10 });
    await expect(row).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(row).not.toHaveAttribute('data-blok-drop-parent', '');

    // On the top of the paragraph below, too, and the drop lands where the line shows.
    await page.mouse.move(content.x + 200, holder.y + holder.height + 8, { steps: 10 });
    await expect(row).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(row).not.toHaveAttribute('data-blok-drop-parent', '');

    const line = await pseudoBox(page, '[data-blok-id="la"]', '::before');

    expect(line.top).toBeCloseTo(holder.y + holder.height, 1);

    await page.mouse.up();

    const saved = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []);
    const ids = saved.map(block => block.id);

    expect(saved.find(block => block.id === 'src')?.parent ?? null).toBeNull();
    expect(ids.indexOf('src')).toBe(ids.indexOf('la') + 1);
  });

  test('a toggle nested in a toggle shows its halo from 4px under its holder top, as Notion\'s 30px title row', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'out', type: 'toggle', data: { text: 'Outer toggle', isOpen: true }, content: ['in'] },
        { id: 'in', type: 'toggle', data: { text: 'Inner toggle', isOpen: true }, content: ['d1', 'd2'], parent: 'out' },
        { id: 'd1', type: 'paragraph', data: { text: 'Deep one' }, parent: 'in' },
        { id: 'd2', type: 'paragraph', data: { text: 'Deep two' }, parent: 'in' },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    // A loaded toggle starts closed (its open state is per browser).
    await page.evaluate(() => {
      window.blokInstance?.blocks.getById('out')?.call('expand');
      window.blokInstance?.blocks.getById('in')?.call('expand');
    });
    const deep = await contentBox(page, 'd1');
    const inner = await page.locator('[data-blok-id="in"]').boundingBox();
    const last = await page.locator('[data-blok-id="d2"]').boundingBox();

    if (!inner || !last) {
      throw new Error('missing holder box');
    }

    await startDrag(page);
    await page.mouse.move(deep.x + 300, deep.y + deep.height * 0.25, { steps: 15 });
    await expect(page.locator('[data-blok-id="d1"]')).toHaveAttribute('data-drop-indicator', 'top');
    await expect(page.locator('[data-blok-id="in"]')).toHaveAttribute('data-blok-drop-parent', '');

    const halo = await pseudoBox(page, '[data-blok-id="in"]', '::after');

    expect(halo.top).toBeCloseTo(inner.y + 6, 1);
    expect(halo.bottom).toBeCloseTo(last.y + last.height - 2, 1);

    await page.mouse.up();
  });

  test('a side bar is 4px wide, 12px out from the content edge and as tall as the holder', async ({ page }) => {
    const target = await contentBox(page, 'p3');
    const holder = await page.locator('[data-blok-id="p3"]').boundingBox();

    if (!holder) {
      throw new Error('missing holder box');
    }

    await startDrag(page);
    // Notion's side zone lies outside the block: more than 30px left of it.
    await page.mouse.move(target.x - 40, target.y + target.height / 2, { steps: 15 });
    await expect(page.locator('[data-blok-id="p3"]')).toHaveAttribute('data-drop-indicator', 'left');

    const bar = await pseudoBox(page, '[data-blok-id="p3"]', '::before');

    expect(bar.right - bar.left).toBeCloseTo(4, 1);
    expect((bar.left + bar.right) / 2).toBeCloseTo(target.x - 12, 1);
    expect(bar.top).toBeCloseTo(holder.y, 1);
    expect(bar.bottom).toBeCloseTo(holder.y + holder.height, 1);
    expect(bar.background).toBe(LINE_BG);
    expect(bar.radius).toBe('0px');

    await page.mouse.up();
  });

  test('a side bar beside a list row is as tall as the row box, 30px, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'p2', type: 'paragraph', data: { text: 'Second' } },
        { id: 'l1', type: 'list', data: { text: 'One', style: 'unordered' } },
        { id: 'l2', type: 'list', data: { text: 'Two', style: 'unordered' } },
        { id: 'l3', type: 'list', data: { text: 'Three', style: 'unordered' } },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const row = await contentBox(page, 'l2');

    await startDrag(page);
    await page.mouse.move(row.x + row.width + 20, row.y + row.height / 2, { steps: 15 });
    await expect(page.locator('[data-blok-id="l2"]')).toHaveAttribute('data-drop-indicator', 'right');

    const bar = await pseudoBox(page, '[data-blok-id="l2"]', '::before');

    expect(Math.abs(bar.bottom - bar.top - 30)).toBeLessThanOrEqual(1);
    expect(Math.abs((bar.top + bar.bottom) / 2 - (row.y + row.height / 2))).toBeLessThanOrEqual(1);

    await page.mouse.up();
  });

  test('a drop inside a callout gives it a halo 2px inside its block box', async ({ page }) => {
    const inner = await contentBox(page, 'inner');
    const callout = await contentBox(page, 'c');

    await startDrag(page);
    await page.mouse.move(inner.x + 40, inner.y + inner.height - 3, { steps: 15 });
    await expect(page.locator('[data-blok-id="inner"]')).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(page.locator('[data-blok-id="c"]')).toHaveAttribute('data-blok-drop-parent', '');

    const tint = await pseudoBox(page, '[data-blok-id="c"]', '::after');

    // 2px inside the block box, which is 6px out of the content box. Top and
    // bottom are the selection plate's: the holder 2px in (Notion's 158px halo).
    const holder = await page.locator('[data-blok-id="c"]').boundingBox();

    if (!holder) {
      throw new Error('missing callout holder');
    }

    expect(tint.left).toBeCloseTo(callout.x - 4, 1);
    expect(tint.right).toBeCloseTo(callout.x + callout.width + 4, 1);
    expect(tint.top).toBeCloseTo(holder.y + 2, 1);
    expect(tint.bottom).toBeCloseTo(holder.y + holder.height - 2, 1);
    expect(tint.background).toBe(TINT_BG);

    // Leaving the callout fades the tint out, then drops the mark.
    const tail = await contentBox(page, 'tail');

    await page.mouse.move(tail.x + 40, tail.y + tail.height - 3, { steps: 10 });
    await expect(page.locator('[data-blok-id="tail"]')).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(page.locator('[data-blok-drop-parent]')).toHaveCount(0);

    await page.mouse.up();
  });

  test('a side drop inside a callout tints the callout', async ({ page }) => {
    const inner = await contentBox(page, 'inner');

    await startDrag(page);
    // Just past the child's right edge, still inside the callout.
    await page.mouse.move(inner.x + inner.width + 8, inner.y + inner.height / 2, { steps: 15 });
    await expect(page.locator('[data-blok-id="inner"]')).toHaveAttribute('data-drop-indicator', 'right');
    await expect(page.locator('[data-blok-id="c"]')).toHaveAttribute('data-blok-drop-parent', '');

    await page.mouse.up();
  });

  test('no side bar left of a block inside a callout, so none lands on the icon', async ({ page }) => {
    const inner = await contentBox(page, 'inner');

    await startDrag(page);
    await page.mouse.move(inner.x - 4, inner.y + inner.height / 2, { steps: 15 });
    await page.mouse.move(inner.x - 3, inner.y + inner.height / 2, { steps: 2 });

    await expect(page.locator('[data-blok-id="inner"][data-drop-indicator="left"]')).toHaveCount(0);

    await page.mouse.up();
  });

  test('a right side bar inside a callout stays inside the callout', async ({ page }) => {
    const inner = await contentBox(page, 'inner');
    const callout = await contentBox(page, 'c');
    const innerRight = inner.x + inner.width;
    const calloutRight = callout.x + callout.width;

    await startDrag(page);
    await page.mouse.move(innerRight + 8, inner.y + inner.height / 2, { steps: 15 });
    await expect(page.locator('[data-blok-id="inner"]')).toHaveAttribute('data-drop-indicator', 'right');

    const bar = await pseudoBox(page, '[data-blok-id="inner"]', '::before');

    expect(bar.left).toBeGreaterThanOrEqual(innerRight - 0.5);
    expect(bar.right).toBeLessThanOrEqual(calloutRight + 0.5);
    expect((bar.left + bar.right) / 2).toBeCloseTo((innerRight + calloutRight) / 2, 1);

    await page.mouse.up();
  });

  test('a root side bar beside a callout keeps the 12px offset', async ({ page }) => {
    const callout = await contentBox(page, 'c');

    await startDrag(page);
    await page.mouse.move(callout.x + callout.width + 60, callout.y + callout.height / 2, { steps: 15 });
    await expect(page.locator('[data-blok-id="c"]')).toHaveAttribute('data-drop-indicator', 'right');

    const bar = await pseudoBox(page, '[data-blok-id="c"]', '::before');

    expect((bar.left + bar.right) / 2).toBeCloseTo(callout.x + callout.width + 12, 1);
    await expect(page.locator('[data-blok-drop-parent]')).toHaveCount(0);

    await page.mouse.up();
  });

  for (const { name, id, side } of [
    { name: 'an empty paragraph', id: 'empty', side: 'left' },
    { name: 'an empty paragraph', id: 'empty', side: 'right' },
    { name: 'the empty paragraph inside a callout', id: 'ecInner', side: 'left' },
    { name: 'a callout with no content', id: 'ec', side: 'right' },
  ] as const) {
    test(`no new column beside ${name} (${side})`, async ({ page }) => {
      const target = await contentBox(page, id);
      // Notion's side zones: more than 30px left of the block, or past its right edge.
      const x = side === 'left' ? target.x - 40 : target.x + target.width + 20;

      await startDrag(page);
      await page.mouse.move(x, target.y + target.height / 2, { steps: 15 });
      await page.mouse.move(x + 1, target.y + target.height / 2, { steps: 2 });

      await expect(page.locator('[data-drop-indicator="left"], [data-drop-indicator="right"]')).toHaveCount(0);

      await page.mouse.up();

      const saved = await page.evaluate(async () => window.blokInstance?.save());

      expect(saved?.blocks.some(block => block.type === 'column_list')).toBe(false);
    });
  }

  test('the tint is gone once the drop lands', async ({ page }) => {
    const inner = await contentBox(page, 'inner');

    await startDrag(page);
    await page.mouse.move(inner.x + 40, inner.y + inner.height - 3, { steps: 15 });
    await expect(page.locator('[data-blok-id="c"]')).toHaveAttribute('data-blok-drop-parent', '');
    await page.mouse.up();

    await expect(page.locator('[data-blok-drop-parent]')).toHaveCount(0);
  });

  test('mid-width on a tall block\'s band the line under the next block shows, and the drop lands after it, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'tl', type: 'paragraph', data: { text: Array.from({ length: 8 }, (_, i) => `Line ${i + 1}`).join('<br>') } },
        { id: 'nx', type: 'paragraph', data: { text: 'Next' } },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const holder = await page.locator('[data-blok-id="tl"]').boundingBox();

    if (!holder || holder.height <= 150) {
      throw new Error(`tall block too short: ${holder?.height}`);
    }

    const content = await contentBox(page, 'tl');

    await startDrag(page);
    // Mid-width is more than 200px in from both edges of the block box.
    await page.mouse.move(content.x + content.width / 2, holder.y + holder.height / 2 + 30, { steps: 15 });
    await expect(page.locator('[data-blok-id="nx"]')).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(page.locator('[data-blok-id="tl"]')).not.toHaveAttribute('data-drop-indicator');

    await page.mouse.up();

    await expect.poll(async () => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map(block => block.id ?? '') ?? []))
      .toEqual(['tl', 'nx', 'src', 'end']);
  });

  test('mid-width on a picture\'s band nothing shows until 85px from its bottom, then the line under the next block, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'im', type: 'image', data: { url: '/test/playwright/fixtures/image/photo.jpg', caption: '' } },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const image = page.locator('[data-blok-id="im"]');

    await expect.poll(async () => (await image.boundingBox())?.height ?? 0).toBeGreaterThan(250);
    const box = await image.boundingBox();

    if (!box) {
      throw new Error('missing box');
    }

    const content = await contentBox(page, 'im');
    const middle = content.x + content.width / 2;

    await startDrag(page);
    await page.mouse.move(middle, box.y + 140, { steps: 15 });
    await expect(page.locator('[data-blok-dragging="true"]')).toHaveCount(1);
    await expect(page.locator('[data-drop-indicator]')).toHaveCount(0);

    await page.mouse.move(middle, box.y + box.height - 50, { steps: 5 });
    await expect(page.locator('[data-blok-id="end"]')).toHaveAttribute('data-drop-indicator', 'bottom');

    await page.keyboard.press('Escape');
    await page.mouse.up();
  });

  test('an image shows no toolbar, alt text chip or grips while a block is dragged over it, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'im', type: 'image', data: { url: '/test/playwright/fixtures/image/photo.jpg', caption: '' } },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const image = page.locator('[data-blok-id="im"]');

    // The picture has loaded once the block is taller than an empty line.
    await expect.poll(async () => (await image.boundingBox())?.height ?? 0).toBeGreaterThan(100);
    const box = await image.boundingBox();

    if (!box) {
      throw new Error('missing box');
    }

    await startDrag(page);
    await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 12 });
    await page.mouse.move(box.x + 44, box.y + box.height / 2 + 4, { steps: 4 });
    await expect(page.locator('[data-blok-dragging="true"]')).toHaveCount(1);

    const shown = await image.evaluate((root) => Array.from(root.querySelectorAll('[data-role="image-overlay"], [data-action="alt-edit"], [data-role="resize-handle"]'))
      .filter((el) => {
        const style = getComputedStyle(el);

        return style.visibility !== 'hidden' && style.display !== 'none' && parseFloat(style.opacity) > 0;
      })
      .map(el => el.getAttribute('data-role') ?? el.getAttribute('data-action')));

    expect(shown).toEqual([]);

    await page.mouse.up();
  });

  test('the line under a table sits 4px under its grid, with no table controls showing, as Notion\'s', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'tb', type: 'table', data: { withHeadings: true, withHeadingColumn: false, content: [['Col A', 'Col B'], ['a1', 'b1'], ['a2', 'b2']] } },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    });
    const gridBox = async (): Promise<{ left: number; bottom: number }> => page.locator('[data-blok-id="tb"]').evaluate((holder) => {
      const rows = Array.from(holder.querySelectorAll('[data-blok-table-row]')).map(row => row.getBoundingClientRect());

      return { left: Math.min(...rows.map(r => r.left)), bottom: Math.max(...rows.map(r => r.bottom)) };
    });
    const grid = await gridBox();

    await startDrag(page);
    // Through the grid's last row first, as a pointer coming from above does.
    await page.mouse.move(grid.left + 30, grid.bottom - 10, { steps: 10 });
    await page.mouse.move(grid.left + 30, grid.bottom + 12, { steps: 6 });
    await expect(page.locator('[data-blok-id="tb"]')).toHaveAttribute('data-drop-indicator', 'bottom');

    const line = await pseudoBox(page, '[data-blok-id="tb"]', '::before');

    expect(line.top).toBeCloseTo((await gridBox()).bottom + 4, 1);

    for (const control of ['[data-blok-table-add-row]', '[data-blok-table-add-col]']) {
      const shown = await page.locator(`[data-blok-id="tb"] ${control}`).evaluate((el) => {
        const style = getComputedStyle(el);

        return style.visibility !== 'hidden' && parseFloat(style.opacity) > 0;
      });

      expect(shown, control).toBe(false);
    }

    await page.mouse.up();
  });
});

test.describe('drop into a block', () => {
  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await gotoTestPage(page);
    await createBlok(page, {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'tabs1', type: 'tabs', data: {}, content: ['t1'] },
        { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs1', content: [] },
      ],
    });
  });

  test('a drop into an empty tab fills the tab\'s block box, square, with no line or tint', async ({ page }) => {
    const empty = page.getByText('Empty tab. Click or drop blocks inside.');
    const emptyBox = await empty.boundingBox();

    if (!emptyBox) {
      throw new Error('missing empty tab box');
    }

    await startDrag(page);
    await page.mouse.move(emptyBox.x + emptyBox.width / 2, emptyBox.y + emptyBox.height / 2, { steps: 15 });

    const tab = page.locator('[data-blok-id="t1"]');

    await expect(tab).toHaveAttribute('data-drop-indicator', 'into');

    const holder = await tab.boundingBox();
    const content = await contentBox(page, 't1');
    const fill = await pseudoBox(page, '[data-blok-id="t1"]', '::before');

    if (!holder) {
      throw new Error('missing tab holder box');
    }

    expect(fill.background).toBe(INTO_BG);
    expect(fill.radius).toBe('0px');
    expect(fill.top).toBeCloseTo(holder.y, 1);
    expect(fill.bottom).toBeCloseTo(holder.y + holder.height, 1);
    expect(fill.left).toBeCloseTo(content.x - 6, 1);
    expect(fill.right).toBeCloseTo(content.x + content.width + 6, 1);
    await expect(page.locator('[data-blok-drop-parent]')).toHaveCount(0);

    await page.mouse.up();

    const saved = await page.evaluate(async () => window.blokInstance?.save());

    expect(saved?.blocks.find(block => block.id === 'src')?.parent).toBe('t1');
  });
});

/*
 * Notion r6 item 11: three open toggles and a last child. Each level's line
 * holds x from its own start to its own end; the outermost toggle's level holds
 * from 2px into its box, and only the gutter leaves it. Every line inside the
 * outermost toggle is drawn with the deeper ones, on the last row's bottom.
 */
test.describe('drop under the last child of nested toggles', () => {
  const toggle = (id: string, text: string, content: string[], parent?: string): OutputData['blocks'][number] => ({
    id, type: 'toggle', data: { text, isOpen: true }, content, ...(parent === undefined ? {} : { parent }),
  });

  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await gotoTestPage(page);
    const data: OutputData = {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        toggle('t1', 'Level one', ['t2']),
        toggle('t2', 'Level two', ['t3'], 't1'),
        toggle('t3', 'Level three', ['d1', 'd2'], 't2'),
        { id: 'd1', type: 'paragraph', data: { text: 'Deep child' }, parent: 't3' },
        { id: 'd2', type: 'paragraph', data: { text: 'Deep last' }, parent: 't3' },
        { id: 'end', type: 'paragraph', data: { text: 'After' } },
      ],
    };

    await createBlok(page, data);
    await openFixtureToggles(page, data);
  });

  const holderBox = async (page: Page, id: string): Promise<{ x: number; y: number; width: number; height: number }> => {
    const box = await page.locator(`[data-blok-id="${id}"]`).boundingBox();

    if (!box) {
      throw new Error(`missing holder box for ${id}`);
    }

    return box;
  };

  const lineOn = async (page: Page, x: number, y: number): Promise<{ id: string | null; layers: number; top: number | null }> => {
    await page.mouse.move(x, y, { steps: 3 });

    return page.evaluate(() => {
      const holder = document.querySelector('[data-drop-indicator="bottom"]');

      if (!(holder instanceof HTMLElement)) {
        return { id: null, layers: 0, top: null };
      }
      const lead = document.querySelector('[data-drop-indicator-lead]');
      const layers = lead instanceof HTMLElement ? getComputedStyle(lead, '::after').backgroundImage.split('linear-gradient').length - 1 : 0;
      const before = getComputedStyle(holder, '::before');
      const shift = new DOMMatrix(before.transform).m42;

      return { id: holder.getAttribute('data-blok-id'), layers, top: holder.getBoundingClientRect().bottom - parseFloat(before.height) + shift };
    });
  };

  test('each level takes x from its line start, with the shallower lines stacked on the last row', async ({ page }) => {
    await startDrag(page);

    const last = await holderBox(page, 'd2');
    const t1 = await contentBox(page, 't1');
    const t3 = await contentBox(page, 't3');
    const d2 = await contentBox(page, 'd2');
    const y = last.y + last.height - 6;
    const bottom = last.y + last.height;

    await page.mouse.move(d2.x + 100, y, { steps: 10 });

    expect(await lineOn(page, d2.x + 100, y)).toEqual({ id: 'd2', layers: 2, top: bottom });
    // A level's line starts at its block box, 6px out of the content.
    expect(await lineOn(page, d2.x - 5, y)).toEqual({ id: 'd2', layers: 2, top: bottom });
    expect(await lineOn(page, d2.x - 8, y)).toEqual({ id: 't3', layers: 1, top: bottom });
    expect(await lineOn(page, t3.x - 8, y)).toEqual({ id: 't2', layers: 0, top: bottom });
    // On the outermost toggle's box, left of every child: still inside it.
    expect((await lineOn(page, t1.x - 3, y)).id).toBe('t2');

    // In the gutter: after the outermost toggle, never back to a deeper level.
    const outer = await holderBox(page, 't1');

    for (const x of [t1.x - 6, t1.x - 20]) {
      expect(await lineOn(page, x, y)).toEqual({ id: 't1', layers: 0, top: outer.y + outer.height });
    }

    await page.mouse.up();
  });

  test('past each line\'s end a shallower level takes the pointer', async ({ page }) => {
    await startDrag(page);

    const last = await holderBox(page, 'd2');
    const t1 = await contentBox(page, 't1');
    const y = last.y + last.height - 6;
    // The outermost box ends 6px past its content; each level in ends 6px sooner.
    const end = t1.x + t1.width + 6;

    await page.mouse.move(end - 40, y, { steps: 10 });

    expect((await lineOn(page, end - 20, y)).id).toBe('d2');
    expect((await lineOn(page, end - 15, y)).id).toBe('t3');
    expect((await lineOn(page, end - 9, y)).id).toBe('t2');

    await page.mouse.up();
  });
});

/*
 * Notion r6 item 12: a bulleted list as the last child of a toggle and of a
 * callout. Under the last bullet a block may nest as its child. In the toggle
 * the child line stacks with the toggle-level line; in the callout the child
 * line is raised to the bullet's text and stands alone. Indent 30 (USER).
 */
test.describe('drop under the last list row of a container', () => {
  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await gotoTestPage(page);

    const data: OutputData = {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'C', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['ct', 'cb1', 'cb2'] },
        { id: 'ct', type: 'paragraph', data: { text: 'Callout title' }, parent: 'C' },
        { id: 'cb1', type: 'list', data: { text: 'Callout bullet one', style: 'unordered' }, parent: 'C' },
        { id: 'cb2', type: 'list', data: { text: 'Callout bullet two', style: 'unordered' }, parent: 'C' },
        { id: 'T', type: 'toggle', data: { text: 'Toggle box', isOpen: true }, content: ['tb1', 'tb2'] },
        { id: 'tb1', type: 'list', data: { text: 'Toggle bullet one', style: 'unordered' }, parent: 'T' },
        { id: 'tb2', type: 'list', data: { text: 'Toggle bullet two', style: 'unordered' }, parent: 'T' },
        { id: 'end', type: 'paragraph', data: { text: 'End' } },
      ],
    };

    await createBlok(page, data);
    await openFixtureToggles(page, data);
  });

  const holderBox = async (page: Page, id: string): Promise<{ x: number; y: number; width: number; height: number }> => {
    const box = await page.locator(`[data-blok-id="${id}"]`).boundingBox();

    if (!box) {
      throw new Error(`missing holder box for ${id}`);
    }

    return box;
  };

  const stateAt = async (page: Page, x: number, y: number): Promise<{ id: string | null; left: number | null; lead: boolean; tint: string | null; rise: number }> => {
    await page.mouse.move(x, y, { steps: 3 });

    return page.evaluate(() => {
      const holder = document.querySelector('[data-drop-indicator="bottom"]');
      // A container that stops being the target keeps a fading mark for a moment.
      const tint = document.querySelector('[data-blok-drop-parent=""]');

      return {
        id: holder?.getAttribute('data-blok-id') ?? null,
        // A list row bakes the depth into the line's start: read where it is drawn.
        left: holder instanceof HTMLElement ? holder.getBoundingClientRect().left + parseFloat(getComputedStyle(holder, '::before').left) : null,
        lead: document.querySelector('[data-drop-indicator-lead]') !== null,
        tint: tint?.getAttribute('data-blok-id') ?? null,
        rise: holder instanceof HTMLElement ? parseFloat(holder.style.getPropertyValue('--drop-line-shift') || '0') : 0,
      };
    });
  };

  test('in a toggle, the child line under the last bullet stacks with the toggle-level line', async ({ page }) => {
    await startDrag(page);

    const row = await holderBox(page, 'tb2');
    const text = await contentBox(page, 'tb2');
    const y = row.y + row.height - 6;

    await page.mouse.move(text.x + 200, y, { steps: 10 });

    // The row's line starts on its block box, 6px out; the child line one step (30) in.
    const child = await stateAt(page, text.x + 200, y);

    expect(child).toMatchObject({ id: 'tb2', lead: true, tint: 'tb2' });
    expect(child.left).toBeCloseTo(text.x - 6 + 30, 0);

    // Left of the child line: the toggle-level line alone, and the toggle tinted.
    const level = await stateAt(page, text.x + 10, y);

    expect(level).toMatchObject({ id: 'tb2', lead: false, tint: 'T' });
    expect(level.left).toBeCloseTo(text.x - 6, 0);

    await page.mouse.move(text.x + 200, y, { steps: 3 });
    await page.mouse.up();

    const saved = await page.evaluate(async () => window.blokInstance?.save());

    expect(saved?.blocks.find(block => block.id === 'src')?.parent).toBe('tb2');
  });

  test('in a callout, the child line under the last bullet is raised and stands alone', async ({ page }) => {
    await startDrag(page);

    const row = await holderBox(page, 'cb2');
    const text = await contentBox(page, 'cb2');
    const y = row.y + row.height - 6;

    await page.mouse.move(text.x + 200, y, { steps: 10 });

    const child = await stateAt(page, text.x + 200, y);

    expect(child).toMatchObject({ id: 'cb2', lead: false, tint: 'cb2' });
    expect(child.left).toBeCloseTo(text.x - 6 + 30, 0);
    expect(child.rise).toBeLessThan(-4);

    // The child line ends 6px before the row's box, on its content's end; past it, the callout-level line.
    const end = text.x + text.width;

    expect(await stateAt(page, end - 1, y)).toMatchObject({ id: 'cb2', tint: 'cb2' });
    expect(await stateAt(page, end + 2, y)).toMatchObject({ id: 'cb2', tint: 'C', rise: 0 });

    await page.mouse.move(text.x + 200, y, { steps: 3 });

    await page.mouse.up();

    const saved = await page.evaluate(async () => window.blokInstance?.save());

    expect(saved?.blocks.find(block => block.id === 'src')?.parent).toBe('cb2');
  });
});

/*
 * Notion r7 recheck: a toggle followed by another toggle ends its box on its last
 * row. Under that row the page-level line stacks with the row's line, and the
 * drop stays inside only from the row's line start; left of it, after the toggle.
 */
test.describe('drop under the last row of a toggle that a toggle follows', () => {
  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await gotoTestPage(page);

    const data: OutputData = {
      blocks: [
        { id: 'src', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'ot', type: 'toggle', data: { text: 'Open toggle', isOpen: true }, content: ['c1', 'c2'] },
        { id: 'c1', type: 'paragraph', data: { text: 'OT child one' }, parent: 'ot' },
        { id: 'c2', type: 'paragraph', data: { text: 'OT child two' }, parent: 'ot' },
        { id: 'ct', type: 'toggle', data: { text: 'Closed toggle', isOpen: false }, content: [] },
      ],
    };

    await createBlok(page, data);
    await openFixtureToggles(page, data);
  });

  test('the page-level line stacks under the last row, and left of the row the drop leaves the toggle', async ({ page }) => {
    await startDrag(page);

    const row = await page.locator('[data-blok-id="c2"]').boundingBox();
    const text = await contentBox(page, 'c2');

    if (!row) {
      throw new Error('missing row box');
    }
    const y = row.y + row.height - 6;

    await page.mouse.move(text.x + 200, y, { steps: 10 });
    await expect(page.locator('[data-blok-id="c2"]')).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(page.locator('[data-drop-indicator-lead]')).toHaveCount(1);

    // Left of the row's line (its block box, 6px out of the text): after the toggle.
    await page.mouse.move(text.x - 9, y, { steps: 3 });
    await expect(page.locator('[data-blok-id="ot"]')).toHaveAttribute('data-drop-indicator', 'bottom');
    await expect(page.locator('[data-drop-indicator-lead]')).toHaveCount(0);

    await page.mouse.up();
  });
});

/*
 * Notion r9 (block-side-drop-in-container, block-side-drop-toggle-child,
 * block-drop-out-of-toggle-deep-by-x): left of a container's children, the
 * side bar starts 30px out of the outermost container's block box (the box
 * is the content box plus 6). Between that and the child's own line band, at
 * a child's middle, the root line above the whole container shows, with no
 * tint. Right of a toggle's child the bar starts at the toggle's box end less
 * one nest step (6px), as under its last row.
 */
test.describe('the gutter beside a container\'s children', () => {
  const data: OutputData = {
    blocks: [
      { id: 'before', type: 'paragraph', data: { text: 'Before' } },
      { id: 'co', type: 'callout', data: { emoji: '' }, content: ['co-t', 'co1', 'co2'] },
      { id: 'co-t', type: 'paragraph', data: { text: 'Callout title' }, parent: 'co' },
      { id: 'co1', type: 'paragraph', data: { text: 'CO child one' }, parent: 'co' },
      { id: 'co2', type: 'paragraph', data: { text: 'CO child two' }, parent: 'co' },
      { id: 'ot', type: 'toggle', data: { text: 'Open toggle', isOpen: true }, content: ['ot1', 'ot2'] },
      { id: 'ot1', type: 'paragraph', data: { text: 'OT child one' }, parent: 'ot' },
      { id: 'ot2', type: 'paragraph', data: { text: 'OT child two' }, parent: 'ot' },
      { id: 'st', type: 'toggle', data: { text: 'Source toggle', isOpen: true }, content: ['src'] },
      { id: 'src', type: 'paragraph', data: { text: 'Dragged' }, parent: 'st' },
      { id: 'end', type: 'paragraph', data: { text: 'End' } },
    ],
  };

  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await gotoTestPage(page);
  });

  /** Drags `id` from its ⋮⋮; a nested source keeps the press clear of the gutter's side zones. */
  const dragFrom = async (page: Page, id: string): Promise<void> => {
    const source = await contentBox(page, id);

    await page.mouse.move(source.x + 60, source.y + source.height / 2);
    const handle = page.locator(SETTINGS_BUTTON);

    await expect(handle).toBeVisible();
    const box = await handle.boundingBox();

    if (!box) {
      throw new Error('missing handle box');
    }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 40, { steps: 6 });
  };

  const shown = async (page: Page, x: number, y: number): Promise<{ indicators: string[]; tints: number }> => {
    await page.mouse.move(x, y, { steps: 3 });

    return page.evaluate(() => ({
      indicators: Array.from(document.querySelectorAll('[data-drop-indicator]'), el => `${el.getAttribute('data-blok-id') ?? ''}:${el.getAttribute('data-drop-indicator') ?? ''}`),
      // A tint that is fading out keeps the attribute with a value.
      tints: document.querySelectorAll('[data-blok-drop-parent=""]').length,
    }));
  };

  const savedOrder = async (page: Page): Promise<Array<[string, string | null]>> => page.evaluate(async () => {
    const saved = await window.blokInstance?.save();

    return (saved?.blocks ?? []).map(block => [block.id ?? '', block.parent ?? null] as [string, string | null]);
  });

  test('beside a toggle\'s child, the root line above the toggle holds to 30px out of its box; the bar starts at its end less 6px', async ({ page }) => {
    await createBlok(page, data);
    await openFixtureToggles(page, data);
    await dragFrom(page, 'src');

    const toggle = await contentBox(page, 'ot');
    const child = await contentBox(page, 'ot1');
    const y = child.y + child.height / 2;
    const boxLeft = toggle.x - 6;

    expect((await shown(page, boxLeft - 31, y)).indicators).toEqual(['ot:left']);
    expect(await shown(page, boxLeft - 29, y)).toEqual({ indicators: ['co:bottom'], tints: 0 });
    expect(await shown(page, boxLeft - 10, y)).toEqual({ indicators: ['co:bottom'], tints: 0 });

    const end = toggle.x + toggle.width;

    expect((await shown(page, end - 1, y)).indicators).not.toContain('ot1:right');
    expect((await shown(page, end + 1, y)).indicators).toEqual(['ot1:right']);

    await shown(page, boxLeft - 10, y);
    await page.mouse.up();

    expect((await savedOrder(page)).filter(([id]) => ['co', 'src', 'ot'].includes(id))).toEqual([['co', null], ['src', null], ['ot', null]]);
  });

  test('the root line beside a toggle\'s child is not a side drop: it shows right after a press in the gutter', async ({ page }) => {
    await createBlok(page, data);
    await openFixtureToggles(page, data);

    const source = await contentBox(page, 'end');

    await page.mouse.move(source.x + 60, source.y + source.height / 2);
    const handle = page.locator(SETTINGS_BUTTON);

    await expect(handle).toBeVisible();
    const press = await handle.boundingBox();

    if (!press) {
      throw new Error('missing handle box');
    }
    await page.mouse.move(press.x + press.width / 2, press.y + press.height / 2);
    await page.mouse.down();

    const child = await contentBox(page, 'ot1');

    // Within the 12px of sideways travel that holds side drops back.
    expect(await shown(page, press.x + press.width / 2 + 4, child.y + child.height / 2)).toEqual({ indicators: ['co:bottom'], tints: 0 });

    await page.mouse.up();
  });

  test('beside a callout\'s child, the root line above the callout holds to 30px out of its box, with no tint', async ({ page }) => {
    await createBlok(page, data);
    await openFixtureToggles(page, data);
    await dragFrom(page, 'src');

    const callout = await contentBox(page, 'co');
    const child = await contentBox(page, 'co1');
    const y = child.y + child.height / 2;
    const boxLeft = callout.x - 6;

    expect((await shown(page, boxLeft - 31, y)).indicators).toEqual(['co:left']);
    expect(await shown(page, boxLeft - 29, y)).toEqual({ indicators: ['before:bottom'], tints: 0 });
    expect(await shown(page, boxLeft - 10, y)).toEqual({ indicators: ['before:bottom'], tints: 0 });

    await page.mouse.up();

    expect((await savedOrder(page)).slice(0, 3)).toEqual([['before', null], ['src', null], ['co', null]]);
  });

  test('under the last child of nested toggles, the bar starts 30px out of the outermost box, as on the page', async ({ page }) => {
    const deep: OutputData = {
      blocks: [
        { id: 'pa', type: 'paragraph', data: { text: 'Alpha' } },
        { id: 't1', type: 'toggle', data: { text: 'Level one', isOpen: true }, content: ['t2'] },
        { id: 't2', type: 'toggle', data: { text: 'Level two', isOpen: true }, content: ['t3'], parent: 't1' },
        { id: 't3', type: 'toggle', data: { text: 'Level three', isOpen: true }, content: ['d1', 'd2', 'd3'], parent: 't2' },
        { id: 'd1', type: 'paragraph', data: { text: 'Deep one' }, parent: 't3' },
        { id: 'd2', type: 'paragraph', data: { text: 'Deep two' }, parent: 't3' },
        { id: 'd3', type: 'paragraph', data: { text: 'Deep three' }, parent: 't3' },
        { id: 'pz', type: 'paragraph', data: { text: 'Last' } },
      ],
    };

    await createBlok(page, deep);
    await openFixtureToggles(page, deep);
    await dragFrom(page, 'd1');

    const outer = await contentBox(page, 't1');
    const last = await page.locator('[data-blok-id="d3"]').boundingBox();

    if (!last) {
      throw new Error('missing box');
    }
    const y = last.y + last.height * 0.85;
    const boxLeft = outer.x - 6;

    expect((await shown(page, boxLeft - 31, y)).indicators).toEqual(['t1:left']);
    expect((await shown(page, boxLeft - 29, y)).indicators).toEqual(['t1:bottom']);

    await page.mouse.up();
  });
});

/*
 * Notion r10 (tall containers): in the gutter beside a top-level callout or
 * toggle, the line above the container holds while the pointer is up to 125px
 * under the holder's top, the line after it in the holder's last 25px, and the
 * container's side bar in between. Never a line at a child.
 * - Left: up to 30px out of the block box; a toggle's children take the
 *   pointer from 30px left of their box, a callout's from its card.
 * - Callout right: past its children the same three zones; past its box the
 *   bar at every height.
 * - Toggle right: a child's own bar level with the child; else the three
 *   zones inside the box, and the toggle's bar past it.
 */
test.describe('the gutter beside a tall container', () => {
  const kids = (parent: string, prefix: string): OutputData['blocks'] => [1, 2, 3, 4, 5, 6]
    .map(i => ({ id: `${prefix}${i}`, type: 'paragraph', data: { text: `${prefix.toUpperCase()}${i}` }, parent }));
  const data: OutputData = {
    blocks: [
      { id: 'above-co', type: 'paragraph', data: { text: 'Above callout' } },
      { id: 'co', type: 'callout', data: { emoji: '💡' }, content: ['co-t', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6'] },
      { id: 'co-t', type: 'paragraph', data: { text: 'Callout title' }, parent: 'co' },
      ...kids('co', 'c'),
      { id: 'below-co', type: 'paragraph', data: { text: 'Below callout' } },
      { id: 'above-tg', type: 'paragraph', data: { text: 'Above toggle' } },
      { id: 'tg', type: 'toggle', data: { text: 'Toggle title', isOpen: true }, content: ['t1', 't2', 't3', 't4', 't5', 't6'] },
      ...kids('tg', 't'),
      { id: 'below-tg', type: 'paragraph', data: { text: 'Below toggle' } },
      { id: 'qt', type: 'quote', data: { text: 'Quote title' }, content: ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'] },
      ...kids('qt', 'q'),
      { id: 'below-qt', type: 'paragraph', data: { text: 'Below quote' } },
      // The source sits in a right column, so its press is far from every gutter.
      { id: 'cl', type: 'column_list', data: {}, content: ['cl-a', 'cl-b'] },
      { id: 'cl-a', type: 'column', data: {}, parent: 'cl', content: ['left'] },
      { id: 'left', type: 'paragraph', data: { text: 'Left column' }, parent: 'cl-a' },
      { id: 'cl-b', type: 'column', data: {}, parent: 'cl', content: ['src'] },
      { id: 'src', type: 'paragraph', data: { text: 'Dragged' }, parent: 'cl-b' },
      { id: 'end', type: 'paragraph', data: { text: 'End' } },
    ],
  };

  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 1400 });
    await gotoTestPage(page);
    await createBlok(page, data);
    await openFixtureToggles(page, data);

    const source = await contentBox(page, 'src');

    await page.mouse.move(source.x + 60, source.y + source.height / 2);
    const handle = page.locator(SETTINGS_BUTTON);

    await expect(handle).toBeVisible();
    const box = await handle.boundingBox();

    if (!box) {
      throw new Error('missing handle box');
    }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 40, box.y - 40, { steps: 6 });
  });

  test.afterEach(async ({ page }) => {
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });

  /** Notion's block box: the content box plus 6px across, the holder down. */
  const holder = async (page: Page, id: string): Promise<{ left: number; right: number; top: number; bottom: number }> => {
    const box = await page.locator(`[data-blok-id="${id}"]`).boundingBox();
    const content = await contentBox(page, id);

    if (!box) {
      throw new Error(`missing holder box for ${id}`);
    }

    return { left: content.x - 6, right: content.x + content.width + 6, top: box.y, bottom: box.y + box.height };
  };

  const shown = async (page: Page, x: number, y: number): Promise<string[]> => {
    await page.mouse.move(x, y, { steps: 2 });

    return page.evaluate(() => [
      ...Array.from(document.querySelectorAll('[data-drop-indicator]'), el => `${el.getAttribute('data-blok-id') ?? ''}:${el.getAttribute('data-drop-indicator') ?? ''}`),
      // A tint that is fading out keeps the attribute with a value.
      ...Array.from(document.querySelectorAll('[data-blok-drop-parent=""]'), el => `tint:${el.getAttribute('data-blok-id') ?? ''}`),
    ]);
  };

  /** Notion's walk: above for 125px under the top, after in the last 25px, the bar between. */
  const expectThreeZones = async (page: Page, x: number, container: string, above: string, bar: string): Promise<void> => {
    const box = await holder(page, container);
    // Mouse events carry whole pixels.
    // Notion r10b: the line above while y < top + 126.
    const lastAbove = Math.ceil(box.top + 126) - 1;
    const firstAfter = Math.ceil(box.bottom - 25);

    expect(await shown(page, x, lastAbove), 'top + 125').toEqual([above]);
    expect(await shown(page, x, lastAbove + 1), `top + 126 at x ${x}`).toEqual([bar]);
    expect(await shown(page, x, Math.round((box.top + box.bottom) / 2)), 'middle').toEqual([bar]);
    expect(await shown(page, x, firstAfter - 1), 'bottom - 26').toEqual([bar]);
    expect(await shown(page, x, firstAfter), 'bottom - 25').toEqual([`${container}:bottom`]);
  };

  test('left of a tall callout, the bar shows beside every later child, never the line above (15px out and 4px in)', async ({ page }) => {
    const box = await holder(page, 'co');
    const c3 = await holder(page, 'c3');

    // The upper part of a later child: main drew the line above the whole callout here.
    expect(await shown(page, box.left - 15, Math.round(c3.top + (c3.bottom - c3.top) * 0.25))).toEqual(['co:left']);

    await expectThreeZones(page, box.left - 15, 'co', 'above-co:bottom', 'co:left');
    await expectThreeZones(page, box.left + 4, 'co', 'above-co:bottom', 'co:left');
  });

  test('right of a tall callout\'s children the same three zones show; past its box the bar shows at every height', async ({ page }) => {
    const box = await holder(page, 'co');
    const child = await contentBox(page, 'c3');
    const c1 = await holder(page, 'c1');
    const c6 = await holder(page, 'c6');

    // Past the child's block box, 6px out of its content.
    await expectThreeZones(page, child.x + child.width + 12, 'co', 'above-co:bottom', 'co:right');

    // Past a child's block box its own bar stays (Blok's columns in a callout); the padding keeps the zones.
    expect(await shown(page, box.right - 4, box.top + 4)).toEqual(['above-co:bottom']);
    expect(await shown(page, box.right - 4, Math.round((c1.top + c1.bottom) / 2))).toEqual(['c1:right', 'tint:co']);
    expect(await shown(page, box.right - 4, Math.ceil(c6.bottom) + 1)).toEqual(['co:bottom']);

    expect(await shown(page, box.right + 6, box.top + 10)).toEqual(['co:right']);
    expect(await shown(page, box.right + 6, box.bottom - 10)).toEqual(['co:right']);
  });

  test('left of a tall toggle the three zones show 15px out; 4px in, its children take the pointer', async ({ page }) => {
    const box = await holder(page, 'tg');

    await expectThreeZones(page, box.left - 15, 'tg', 'above-tg:bottom', 'tg:left');

    const t3 = await holder(page, 't3');

    expect(await shown(page, box.left + 4, t3.top + 10)).toEqual(['t2:bottom', 'tint:tg']);
    expect(await shown(page, box.left + 4, t3.top + 30)).toEqual(['t3:bottom', 'tint:tg']);
  });

  test('left and right of a tall quote\'s children the same three zones show (Notion r10b)', async ({ page }) => {
    const box = await holder(page, 'qt');
    const child = await contentBox(page, 'q3');

    expect(await shown(page, box.left - 15, Math.round((box.top + box.bottom) / 2))).toEqual(['qt:left']);
    await expectThreeZones(page, box.left - 15, 'qt', 'below-tg:bottom', 'qt:left');
    await expectThreeZones(page, child.x + child.width + 12, 'qt', 'below-tg:bottom', 'qt:right');
  });

  test('the gutter bar shows right after a press beside it, as Notion\'s (bar 4px from the press)', async ({ page }) => {
    await page.keyboard.press('Escape');
    await page.mouse.up();

    const end = await contentBox(page, 'end');

    await page.mouse.move(end.x + 60, end.y + end.height / 2);
    const handle = page.locator(SETTINGS_BUTTON);

    await expect(handle).toBeVisible();
    const press = await handle.boundingBox();

    if (!press) {
      throw new Error('missing handle box');
    }
    const x = press.x + press.width / 2;

    await page.mouse.move(x, press.y + press.height / 2);
    await page.mouse.down();

    const box = await holder(page, 'co');

    expect(x + 4).toBeLessThan(box.left);
    expect(await shown(page, x + 4, Math.round((box.top + box.bottom) / 2))).toEqual(['co:left']);
  });

  test('between the container\'s edge and a child, the line above the child holds to its middle, as over the child (Notion x 260, r12)', async ({ page }) => {
    for (const [container, child, previous] of [['co', 'c3', 'c2'], ['tg', 't3', 't2']]) {
      const row = await holder(page, child);
      const x = row.left - 20;
      const height = row.bottom - row.top;

      expect(await shown(page, x, Math.round(row.top + height * 0.25)), `${child} 25%`).toEqual([`${previous}:bottom`, `tint:${container}`]);
      expect(await shown(page, x, Math.floor(row.top + height * 0.5)), `${child} 50%`).toEqual([`${previous}:bottom`, `tint:${container}`]);
      expect(await shown(page, x, Math.floor(row.top + height * 0.5) + 1), `${child} one px past 50%`).toEqual([`${child}:bottom`, `tint:${container}`]);
      expect(await shown(page, x, Math.round(row.top + height * 0.75)), `${child} 75%`).toEqual([`${child}:bottom`, `tint:${container}`]);
    }
  });

  test('right of a tall toggle, a child\'s row shows its bar; the title row and the bottom padding show the toggle\'s lines, or its bar past the box', async ({ page }) => {
    const box = await holder(page, 'tg');
    const t1 = await holder(page, 't1');
    const t6 = await holder(page, 't6');

    expect(await shown(page, box.right - 4, t1.top - 2)).toEqual(['above-tg:bottom']);
    expect(await shown(page, box.right - 4, t1.top + 1)).toEqual(['t1:right', 'tint:tg']);
    expect(await shown(page, box.right - 4, t6.bottom)).toEqual(['t6:right', 'tint:tg']);
    expect(await shown(page, box.right - 4, t6.bottom + 1)).toEqual(['tg:bottom']);

    expect(await shown(page, box.right + 6, t1.top - 2)).toEqual(['tg:right']);
    expect(await shown(page, box.right + 6, t1.top + 1)).toEqual(['t1:right', 'tint:tg']);
    expect(await shown(page, box.right + 6, box.bottom - 2)).toEqual(['tg:right']);
  });
});

/*
 * Notion r10c (dnd-lab research/r10c-notion.md): 1px walks 15px left of a
 * short container's holder. The 126px band above and the 25px band below do
 * not shrink; between the line above and the bar, the line under the block
 * after the container shows from the middle between the holder's top and that
 * block's bottom. Offsets are from the holder's top.
 */
test.describe('the gutter beside a short container', () => {
  const box = (id: string, kids: string[], type: 'callout' | 'toggle'): OutputData['blocks'] => [
    { id: `a-${id}`, type: 'paragraph', data: { text: `Above ${id}` } },
    type === 'callout'
      ? { id, type: 'callout', data: { emoji: '💡' }, content: [`${id}-t`, ...kids] }
      : { id, type: 'toggle', data: { text: `Toggle ${id}`, isOpen: true }, content: kids },
    ...(type === 'callout' ? [{ id: `${id}-t`, type: 'paragraph', data: { text: 'Callout title' }, parent: id }] : []),
    ...kids.map(kid => ({ id: kid, type: 'paragraph', data: { text: kid.toUpperCase() }, parent: id })),
    { id: `b-${id}`, type: 'paragraph', data: { text: `Below ${id}` } },
    { id: `s-${id}`, type: 'paragraph', data: { text: 'Spacer one' } },
  ];
  // The source sits in a right column at the end, below every container, as on Notion's pages.
  const far: OutputData['blocks'] = [
    { id: 'cl', type: 'column_list', data: {}, content: ['cl-a', 'cl-b'] },
    { id: 'cl-a', type: 'column', data: {}, parent: 'cl', content: ['left'] },
    { id: 'left', type: 'paragraph', data: { text: 'Left column' }, parent: 'cl-a' },
    { id: 'cl-b', type: 'column', data: {}, parent: 'cl', content: ['src'] },
    { id: 'src', type: 'paragraph', data: { text: 'Dragged' }, parent: 'cl-b' },
  ];

  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  const startFrom = async (page: Page, data: OutputData, source: string): Promise<void> => {
    await page.setViewportSize({ width: 1200, height: 1400 });
    await gotoTestPage(page);
    await createBlok(page, data);
    await openFixtureToggles(page, data);

    const box = await contentBox(page, source);

    await page.mouse.move(box.x + 60, box.y + box.height / 2);
    const handle = page.locator(SETTINGS_BUTTON);

    await expect(handle).toBeVisible();
    const press = await handle.boundingBox();

    if (!press) {
      throw new Error('missing handle box');
    }
    await page.mouse.move(press.x + press.width / 2, press.y + press.height / 2);
    await page.mouse.down();
    await page.mouse.move(press.x - 40, press.y - 40, { steps: 6 });
  };

  test.afterEach(async ({ page }) => {
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });

  const holder = async (page: Page, id: string): Promise<{ left: number; top: number; height: number }> => {
    const rect = await page.locator(`[data-blok-id="${id}"]`).boundingBox();
    const content = await contentBox(page, id);

    if (!rect) {
      throw new Error(`missing holder box for ${id}`);
    }

    return { left: content.x - 6, top: rect.y, height: rect.height };
  };

  const shown = async (page: Page, x: number, y: number): Promise<string[]> => {
    await page.mouse.move(x, y, { steps: 2 });

    return page.evaluate(() => [
      ...Array.from(document.querySelectorAll('[data-drop-indicator]'), el => `${el.getAttribute('data-blok-id') ?? ''}:${el.getAttribute('data-drop-indicator') ?? ''}`),
      ...Array.from(document.querySelectorAll('[data-blok-drop-parent=""]'), el => `tint:${el.getAttribute('data-blok-id') ?? ''}`),
    ]);
  };

  /** Each switch as [offset from the holder's top, cue]: the cue at the switch and the one a pixel before it. */
  const expectWalk = async (page: Page, id: string, switches: Array<[number, string]>): Promise<void> => {
    const { left, top, height } = await holder(page, id);
    const x = left - 15;
    const y = (offset: number): number => Math.ceil(top + offset);

    for (const [index, [offset, cue]] of switches.entries()) {
      expect(await shown(page, x, y(offset)), `${id} at top + ${offset}`).toEqual([cue]);
      if (index > 0) {
        expect(await shown(page, x, y(offset) - 1), `${id} a pixel before top + ${offset}`).toEqual([switches[index - 1][1]]);
      }
    }
    expect(await shown(page, x, Math.ceil(top + height) - 1), `${id} at its last pixel`).toEqual([switches[switches.length - 1][1]]);
  };

  test('a 122px and a 162px callout and a 120px toggle follow Notion\'s r10c walks', async ({ page }) => {
    const data: OutputData = {
      blocks: [
        ...box('co1', ['co1-a'], 'callout'),
        ...box('co2', ['co2-a', 'co2-b'], 'callout'),
        ...box('tg2', ['tg2-a', 'tg2-b'], 'toggle'),
        ...far,
      ],
    };

    await startFrom(page, data, 'src');

    for (const [id, height] of [['co1', 122], ['co2', 162], ['tg2', 120]] as const) {
      expect((await holder(page, id)).height, `${id} holder height`).toBe(height);
      expect((await holder(page, `b-${id}`)).height, `b-${id} holder height`).toBe(40);
    }

    // callout1: line above to t+81, the line under "Below" from t+82, after from t+97 (b − 25).
    await expectWalk(page, 'co1', [[0, 'a-co1:bottom'], [82, 'b-co1:bottom'], [97, 'co1:bottom']]);
    // callout2: the same, then the bar from t+126 to b − 26.
    await expectWalk(page, 'co2', [[0, 'a-co2:bottom'], [102, 'b-co2:bottom'], [126, 'co2:left'], [137, 'co2:bottom']]);
    // toggle2 (120px): the line under "Below" from t+81, after from t+95.
    await expectWalk(page, 'tg2', [[0, 'a-tg2:bottom'], [81, 'b-tg2:bottom'], [95, 'tg2:bottom']]);
  });

  const saved = async (page: Page): Promise<Array<[string, string | null]>> => page.evaluate(async () =>
    ((await window.blokInstance?.save())?.blocks ?? []).map(block => [block.id ?? '', block.parent ?? null] as [string, string | null]));

  test('a drop in the zone under the block after a short callout lands right after that block', async ({ page }) => {
    await startFrom(page, { blocks: [...box('co2', ['co2-a', 'co2-b'], 'callout'), ...far] }, 'src');
    const { left, top } = await holder(page, 'co2');

    expect(await shown(page, left - 15, Math.ceil(top + 110))).toEqual(['b-co2:bottom']);
    await page.mouse.up();

    await expect.poll(async () => {
      const order = (await saved(page)).filter(([, parent]) => parent === null).map(([id]) => id);

      return order.slice(order.indexOf('b-co2'), order.indexOf('b-co2') + 2);
    }).toEqual(['b-co2', 'src']);
    expect((await saved(page)).find(([id]) => id === 'src')?.[1]).toBeNull();
  });

  test('a next block with a child is past the 40px cutoff: the line above shows there, and the drop lands above the callout', async ({ page }) => {
    const data: OutputData = {
      blocks: [
        { id: 'above', type: 'paragraph', data: { text: 'Above' } },
        { id: 'co', type: 'callout', data: { emoji: '💡' }, content: ['co-t', 'c1', 'c2'] },
        { id: 'co-t', type: 'paragraph', data: { text: 'Callout title' }, parent: 'co' },
        { id: 'c1', type: 'paragraph', data: { text: 'C1' }, parent: 'co' },
        { id: 'c2', type: 'paragraph', data: { text: 'C2' }, parent: 'co' },
        { id: 'bl', type: 'list', data: { text: 'Below bullet', style: 'unordered' }, content: ['kid'] },
        { id: 'kid', type: 'list', data: { text: 'Bullet kid', style: 'unordered' }, parent: 'bl' },
        { id: 'spacer', type: 'paragraph', data: { text: 'Spacer one' } },
        ...far,
      ],
    };

    await startFrom(page, data, 'src');
    const { left, top, height } = await holder(page, 'co');

    expect(height).toBe(162);
    expect(await shown(page, left - 15, Math.ceil(top + 110))).toEqual(['above:bottom']);
    await page.mouse.up();

    await expect.poll(async () => {
      const ids = (await saved(page)).map(([id]) => id);

      return ids.indexOf('src') - ids.indexOf('above');
    }).toBe(1);
    expect((await saved(page)).find(([id]) => id === 'src')?.[1]).toBeNull();
  });

  test('left of a short toggle\'s first child, the root line holds to 31px out of the child\'s box, as Notion\'s r9 3px walk (377 root, 380 child)', async ({ page }) => {
    await startFrom(page, { blocks: [...box('tg2', ['tg2-a', 'tg2-b'], 'toggle'), ...far] }, 'src');
    const child = await contentBox(page, 'tg2-a');
    const y = Math.round(child.y + child.height / 2);
    const childFrom = Math.ceil(child.x - 6 - 27);

    expect(await shown(page, childFrom - 3, y)).toEqual(['a-tg2:bottom']);
    expect((await shown(page, childFrom, y)).some(cue => cue.startsWith('tg2-a:'))).toBe(true);
  });

  test('with the source right above a short callout, the bar runs from its top, as Notion\'s r6 item 12', async ({ page }) => {
    const data: OutputData = {
      blocks: [
        { id: 'above', type: 'paragraph', data: { text: 'Above' } },
        { id: 'src', type: 'paragraph', data: { text: 'Src para' } },
        { id: 'co', type: 'callout', data: { emoji: '💡' }, content: ['co-t', 'cb1', 'cb2'] },
        { id: 'co-t', type: 'paragraph', data: { text: 'Callout box' }, parent: 'co' },
        { id: 'cb1', type: 'list', data: { text: 'CB one', style: 'unordered' }, parent: 'co' },
        { id: 'cb2', type: 'list', data: { text: 'CB last', style: 'unordered' }, parent: 'co' },
        { id: 'mid', type: 'paragraph', data: { text: 'Mid' } },
      ],
    };

    await startFrom(page, data, 'src');
    const { height } = await holder(page, 'co');

    expect(height).toBeLessThan(202);
    await expectWalk(page, 'co', [[0, 'co:left'], [height - 25, 'co:bottom']]);
  });

  test('with the source elsewhere, the same callout shows the line under the next block at top + 125', async ({ page }) => {
    const data: OutputData = {
      blocks: [
        { id: 'above', type: 'paragraph', data: { text: 'Above' } },
        { id: 'co', type: 'callout', data: { emoji: '💡' }, content: ['co-t', 'cb1', 'cb2'] },
        { id: 'co-t', type: 'paragraph', data: { text: 'Callout box' }, parent: 'co' },
        { id: 'cb1', type: 'list', data: { text: 'CB one', style: 'unordered' }, parent: 'co' },
        { id: 'cb2', type: 'list', data: { text: 'CB last', style: 'unordered' }, parent: 'co' },
        { id: 'mid', type: 'paragraph', data: { text: 'Mid' } },
        ...far,
      ],
    };

    await startFrom(page, data, 'src');
    const { left, top, height } = await holder(page, 'co');

    expect(height).toBeLessThan(160);
    expect((await holder(page, 'mid')).height).toBeLessThanOrEqual(40);
    expect(await shown(page, left - 15, Math.ceil(top + 125))).toEqual(['mid:bottom']);
  });
});
