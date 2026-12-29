import type { Page, Locator } from '@playwright/test';
import type { OutputData } from '@/types';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';
import { ensureBlokBundleBuilt, createBlok } from './_helpers';

const BLOK = '[data-blok-interface=blok]';
const SETTINGS_BUTTON = `${BLOK} [data-blok-testid="settings-toggler"]`;

/**
 * A document tall enough that the drop point has real content underneath, and
 * whose dropped block is a heading — narrow columns wrap heading text into
 * several lines, which is what made the row transiently tall.
 */
const fixture = (): OutputData => ({
  blocks: [
    { id: 'lead', type: 'paragraph', data: { text: 'A lead paragraph above the drop point.' } },
    { id: 'sub', type: 'header', data: { text: 'A sub-heading that wraps when its column is narrow', level: 4 } },
    { id: 'target', type: 'paragraph', data: { text: 'A second paragraph — the editor keeps inline marks on save/reload.' } },
    { id: 'below1', type: 'paragraph', data: { text: 'First block below the drop point' } },
    { id: 'below2', type: 'paragraph', data: { text: 'Second block below the drop point' } },
    { id: 'below3', type: 'paragraph', data: { text: 'Third block below the drop point' } },
  ] as OutputData['blocks'],
});

/** Reveal a leaf block's drag handle by hovering its holder. */
const grabLeafHandle = async (page: Page, blockId: string): Promise<Locator> => {
  const holder = page.locator(`[data-blok-id="${blockId}"]`).first();
  const box = await holder.boundingBox();

  if (!box) {
    throw new Error(`missing bounding box for ${blockId}`);
  }

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  const handle = page.locator(SETTINGS_BUTTON);

  await expect(handle).toBeVisible();

  return handle;
};

/** Drag `sourceHandle` just past the right edge of `targetId` (Notion's side zone), stopping at mouseup. */
const sideDrop = async (page: Page, sourceHandle: Locator, targetId: string): Promise<void> => {
  const sourceBox = await sourceHandle.boundingBox();
  const targetBox = await page
    .locator(`[data-blok-id="${targetId}"] [data-blok-element-content]`)
    .first()
    .boundingBox();

  if (!sourceBox || !targetBox) {
    throw new Error('missing bounding box for side drop');
  }

  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width + 20, targetBox.y + targetBox.height / 2, { steps: 15 });

  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
    { timeout: 2000 }
  );

  await page.mouse.up();
};

test.beforeAll(async () => {
  await ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

const BELOW = ['below1', 'below2', 'below3'];

test.describe('column drop motion follows Notion', () => {
  test('a new row plays no motion: the blocks below are in place on the first frame', async ({ page }) => {
    await createBlok(page, fixture());

    const handle = await grabLeafHandle(page, 'sub');

    await sideDrop(page, handle, 'target');

    const firstFrame = await page.evaluate(
      blockIds => new Promise<{ moving: number; animating: boolean }>(resolve => {
        requestAnimationFrame(() => {
          const moving = blockIds
            .map(id => document.querySelector(`[data-blok-id="${id}"]`))
            .filter(element => element !== null && element.getAnimations().length > 0).length;

          resolve({ moving, animating: document.querySelector('[data-blok-column-drop-animating]') !== null });
        });
      }),
      BELOW
    );

    expect(firstFrame.moving).toBe(0);
    expect(firstFrame.animating).toBe(false);
    await expect(page.locator('[data-blok-testid="drag-preview"]')).toHaveCount(0);
  });

  test('the columns row never grows past its settled height while the widths interpolate', async ({ page }) => {
    await createBlok(page, fixture());

    const handle = await grabLeafHandle(page, 'sub');

    await sideDrop(page, handle, 'target');

    // Sample the new row's height across the whole 200ms interpolation.
    const heights = await page.evaluate(
      () =>
        new Promise<number[]>(resolve => {
          const samples: number[] = [];
          const row = document.querySelector('[data-blok-columns]');
          const start = performance.now();

          const sample = (): void => {
            if (row !== null) {
              samples.push(Math.round(row.getBoundingClientRect().height));
            }
            if (performance.now() - start < 500) {
              requestAnimationFrame(sample);
            } else {
              resolve(samples);
            }
          };

          requestAnimationFrame(sample);
        })
    );

    const settled = heights[heights.length - 1];

    expect(Math.max(...heights), 'peak row height during the interpolation').toBeLessThanOrEqual(settled + 4);
  });

  test('every column stays on one line while a new one joins the row', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'sub', type: 'paragraph', data: { text: 'Dragged' } },
        { id: 'row', type: 'column_list', data: {}, content: ['left', 'right'] },
        { id: 'left', type: 'column', parent: 'row', data: {}, content: ['one'] },
        { id: 'one', type: 'paragraph', parent: 'left', data: { text: 'One' } },
        { id: 'right', type: 'column', parent: 'row', data: {}, content: ['two'] },
        { id: 'two', type: 'paragraph', parent: 'right', data: { text: 'Two' } },
        { id: 'below', type: 'paragraph', data: { text: 'Below' } },
      ] as OutputData['blocks'],
    });

    const handle = await grabLeafHandle(page, 'sub');

    await sideDrop(page, handle, 'two');
    await expect(page.locator('[data-blok-component="column"]')).toHaveCount(3);

    const lines = await page.evaluate(
      () => new Promise<number[]>(resolve => {
        const samples: number[] = [];
        const columns = [...document.querySelectorAll('[data-blok-component="column"]')];
        const start = performance.now();
        const sample = (): void => {
          samples.push(new Set(columns.map(column => Math.round(column.getBoundingClientRect().top))).size);
          if (performance.now() - start < 500) {
            requestAnimationFrame(sample);
          } else {
            resolve(samples);
          }
        };

        requestAnimationFrame(sample);
      })
    );

    expect(Math.max(...lines)).toBe(1);
  });
});
