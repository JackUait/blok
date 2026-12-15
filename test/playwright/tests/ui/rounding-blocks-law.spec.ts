/**
 * Rounding law for blocks: every built-in tool, at the top level and inside every container, follows the
 * corner rules (CLAUDE.md "Corner rules"), at rest and with every hover, focus and selected style on.
 * A selected block's tint is a flat 4, whatever the block's own frame.
 * The tool list is the selection paint fixture table, which its own coverage law keeps complete.
 */
import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';

import { expectedRadius } from '../../fixtures/rounding-rules';
import { checkRounding, installHighlights, setHighlights } from '../../fixtures/rounding-check';
import { CONTAINER_FIXTURES, LEAF_FIXTURES } from '../../fixtures/selection-paint-fixtures';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const EMBED_ROUTE = 'https://codepen.io/**';

/**
 * Waits for every finite animation and transition, a second at most. Highlight attributes start transitions
 * (a bar fading in), and a mid-transition read would judge half-drawn chrome. Endless loops are skipped.
 * The limit runs in Node: a scenario may hold its state on a paused page clock, where page timers never fire.
 */
const settle = (page: Page): Promise<unknown> => Promise.race([
  page.evaluate(() => Promise.allSettled(document.getAnimations()
    .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
    .map((animation) => animation.finished))),
  new Promise((resolve) => {
    setTimeout(resolve, 1000);
  }),
]);

/** Parts the corner rules do not judge. Each says why. */
const SKIP: { selector: string; reason: string }[] = [];

const documentBlocks = (): OutputData['blocks'] => {
  const blocks: OutputData['blocks'] = [];

  for (const leaf of LEAF_FIXTURES) {
    blocks.push(...leaf.blocks(null, `top-${leaf.tool}`));
  }
  for (const container of CONTAINER_FIXTURES) {
    const prefix = `in-${container.tool}`;
    const parentId = container.childParentId(prefix);
    // The tab block refuses a tabs child.
    const leaves = LEAF_FIXTURES.filter((leaf) => !(container.tool === 'tab' && leaf.tool === 'tabs'));
    const children = leaves.flatMap((leaf) => leaf.blocks(parentId, `${prefix}-${leaf.tool}`));
    const childIds = children.filter((block) => block.parent === parentId).map((block) => block.id ?? '');

    blocks.push(...container.blocks(prefix, childIds), ...children);
  }

  return blocks;
};

const mount = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await page.evaluate(async (data) => {
    const host = document.createElement('div');

    host.id = 'blok';
    host.style.cssText = 'width:760px;margin:40px auto';
    document.body.appendChild(host);
    const blok = new window.Blok({ holder: 'blok', data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, blocks);
  await openFixtureToggles(page, { blocks });
  await settle(page);
};

/** The content wrapper of every top-level block. */
const topLevel = (page: Page) => page.locator('xpath=//*[@data-blok-editor]//*[@data-blok-element][not(ancestor::*[@data-blok-element])]/*[@data-blok-element-content]');

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
  await page.route(EMBED_ROUTE, (route) => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }));
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(`window.__blokRoundRule = ${expectedRadius.toString()}`);
});

test.afterEach(async ({ page }) => {
  await page.unroute(EMBED_ROUTE);
});

test('every tool, everywhere, follows the corner rules', async ({ page }) => {
  test.setTimeout(180_000);
  await mount(page, documentBlocks());
  await page.mouse.move(0, 0);
  const wrappers = await topLevel(page).all();
  const breaks: Record<string, unknown[]> = {};

  await page.evaluate(installHighlights);
  for (const wrapper of wrappers) {
    const id = await wrapper.evaluate((el) => el.parentElement?.getAttribute('data-blok-id') ?? '?');
    const atRest = await wrapper.evaluate(checkRounding, { card: 'block', skip: SKIP } as const);

    await wrapper.evaluate(setHighlights, true);
    await settle(page);
    const highlighted = await wrapper.evaluate(checkRounding, { card: 'block', skip: SKIP } as const);

    await wrapper.evaluate(setHighlights, false);
    if (atRest.length + highlighted.length > 0) {
      breaks[id] = [...atRest, ...highlighted];
    }
  }

  expect(breaks).toEqual({});
});

// A framed block's plate shares its frame's centre: selection-plate-geometry-law.spec.ts checks that.
test('a selected block with no frame is tinted with a flat 4 corner', async ({ page }) => {
  await mount(page, documentBlocks());
  await page.locator('[data-blok-id="top-paragraph"] [data-blok-element-content]').click();
  for (let press = 0; press < 4; press++) {
    await page.keyboard.press('ControlOrMeta+a');
  }
  await expect(page.locator('[data-blok-selected="true"]').first()).toBeAttached();
  const corners = await page.evaluate(() => Array.from(document.querySelectorAll('[data-blok-selected="true"]:not([data-blok-component="table"]) > [data-blok-element-content]:not(:has(> [data-blok-frame-spans]))'))
    .map((el) => ({ id: el.parentElement?.getAttribute('data-blok-id') ?? '?', radius: getComputedStyle(el, '::after').borderTopLeftRadius }))
    .filter((c) => c.radius !== '4px'));

  expect(corners).toEqual([]);
});
