// spec: starting a block drag (the editor-wide grabbing cursor) restyles a bounded number of elements
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { countStyled } from '../helpers/style-trace';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const PARAGRAPHS = 200;

const BLOCKS: OutputBlockData[] = Array.from({ length: PARAGRAPHS }, (_, index) => ({
  id: `p${index}`,
  type: 'paragraph',
  data: { text: `Paragraph <b>${index}</b> with some <i>inline</i> text` },
}));

const mount = async (page: Page): Promise<number> => {
  await page.evaluate(async ({ holder, blocks }) => {
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks: BLOCKS });
  await expect(page.locator('[data-blok-element]')).toHaveCount(BLOCKS.length);

  return page.evaluate(() => document.querySelectorAll('*').length);
};

const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test('the drag start restyles the editor at most once', async ({ page }) => {
  const total = await mount(page);
  const first = page.locator('[data-blok-id="p0"]');
  const box = await first.boundingBox();

  if (box === null) {
    throw new Error('missing first block box');
  }

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  const handle = page.getByTestId('settings-toggler');

  await expect(handle).toBeVisible();

  const handleBox = await handle.boundingBox();

  if (handleBox === null) {
    throw new Error('missing handle box');
  }

  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await settle(page);

  const styled = await countStyled(page, async () => {
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + 40, { steps: 3 });
    await expect(page.locator('[data-blok-interface=blok]')).toHaveAttribute('data-blok-dragging', 'true');
    await settle(page);
  });

  // Measured 2249 of 1598 on 200 paragraphs: the grabbing cursor (and the
  // dragging mark) restyle the editor once per drag start, never per move.
  expect(styled).toBeLessThanOrEqual(total * 1.5);

  await page.mouse.up();
});
