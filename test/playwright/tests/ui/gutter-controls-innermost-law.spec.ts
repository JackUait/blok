/**
 * Only the innermost controls show (USER 2026-12-15, as in Notion): while the pointer is on a part
 * that shows its own + and ⋮⋮ (a database row in any view), every outer block's + and ⋮⋮ hide.
 * Nested blocks in a container share Blok's one toolbar, so they show one set too.
 * Each case: exactly one visible + and one visible ⋮⋮, each wholly inside the viewport and not covered.
 */

import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

const PLUS = [
  '[data-blok-testid="plus-button"]',
  '[data-blok-database-table-row-add]',
  '[data-blok-database-list-row-add]',
  '[data-blok-database-timeline-table-row-add]',
].join(', ');
const HANDLE = [
  '[data-blok-testid="settings-toggler"]',
  '[data-blok-database-table-row-handle]',
  '[data-blok-database-list-row-handle]',
  '[data-blok-database-timeline-table-row-handle]',
  '[data-blok-database-timeline-row-handle]',
].join(', ');

const database = (id: string, type: string): OutputData['blocks'] => [
  { id, type: 'database', data: {
    title: 'Tasks',
    schema: [
      { id: `${id}-name`, name: 'Name', type: 'title', position: 'a0' },
      { id: `${id}-date`, name: 'Date', type: 'date', position: 'a1' },
      { id: `${id}-stage`, name: 'Stage', type: 'select', position: 'a2', config: { options: [ { id: `${id}-todo`, label: 'Todo', color: 'gray', position: 'a0' } ] } },
    ],
    views: [ { id: `${id}-v`, name: type, type, position: 'a0', sorts: [], filters: [], visibleProperties: [], groupBy: type === 'board' ? `${id}-stage` : undefined } ],
    activeViewId: `${id}-v`,
  }, content: [ `${id}-r1` ] },
  { id: `${id}-r1`, type: 'database-row', parent: id, data: { position: 'a0', properties: { [`${id}-name`]: 'Row one', [`${id}-date`]: { start: '2026-12-15' }, [`${id}-stage`]: `${id}-todo` } } },
];

const nested = (container: string, blocks: (child: string) => OutputData['blocks']): OutputData['blocks'] => blocks(`${container}-child`);

const CASES: Array<{ name: string; blocks: OutputData['blocks']; hover: string }> = [
  { name: 'a database table row', blocks: database('db-table', 'table'), hover: '[data-blok-id="db-table"] [data-blok-database-table-row] [role="gridcell"]' },
  { name: 'a database list row', blocks: database('db-list', 'list'), hover: '[data-blok-id="db-list"] [data-blok-database-list-row]' },
  { name: 'a database board card', blocks: database('db-board', 'board'), hover: '[data-blok-id="db-board"] [data-blok-database-card]' },
  { name: 'a database gallery card', blocks: database('db-gallery', 'gallery'), hover: '[data-blok-id="db-gallery"] [data-blok-database-gallery-card]' },
  { name: 'the database title', blocks: database('db-title', 'table'), hover: '[data-blok-id="db-title"] [data-blok-database-title]' },
  { name: 'a line in a toggle', blocks: nested('toggle', (c) => [
    { id: 'toggle', type: 'toggle', data: { text: 'A toggle', isOpen: true }, content: [ c ] },
    { id: c, type: 'paragraph', data: { text: 'Inside the toggle' }, parent: 'toggle' },
  ]), hover: '[data-blok-id="toggle-child"] [contenteditable]' },
  { name: 'a line in a callout', blocks: nested('callout', (c) => [
    { id: 'callout', type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null }, content: [ c ] },
    { id: c, type: 'paragraph', data: { text: 'Inside the callout' }, parent: 'callout' },
  ]), hover: '[data-blok-id="callout-child"] [contenteditable]' },
  { name: 'a line in a quote', blocks: nested('quote', (c) => [
    { id: 'quote', type: 'quote', data: { text: 'A quote', size: 'default' }, content: [ c ] },
    { id: c, type: 'paragraph', data: { text: 'Inside the quote' }, parent: 'quote' },
  ]), hover: '[data-blok-id="quote-child"] [contenteditable]' },
  { name: 'a line in a column', blocks: nested('cols', (c) => [
    { id: 'cols', type: 'column_list', data: {}, content: [ 'cols-a', 'cols-b' ] },
    { id: 'cols-a', type: 'column', data: {}, parent: 'cols', content: [ c ] },
    { id: 'cols-b', type: 'column', data: {}, parent: 'cols', content: [ 'cols-b-p' ] },
    { id: c, type: 'paragraph', data: { text: 'Inside a column' }, parent: 'cols-a' },
    { id: 'cols-b-p', type: 'paragraph', data: { text: 'Second column' }, parent: 'cols-b' },
  ]), hover: '[data-blok-id="cols-child"] [contenteditable]' },
  { name: 'a line in a tab', blocks: nested('tabs', (c) => [
    { id: 'tabs', type: 'tabs', data: {}, content: [ 'tabs-t' ] },
    { id: 'tabs-t', type: 'tab', data: { title: 'First tab' }, parent: 'tabs', content: [ c ] },
    { id: c, type: 'paragraph', data: { text: 'Inside a tab' }, parent: 'tabs-t' },
  ]), hover: '[data-blok-id="tabs-child"] [contenteditable]' },
];

const mount = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await page.evaluate(async ({ holder, data }) => {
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

/** Controls a user can see: rendered, opaque, and wholly in the viewport, not covered by anything. */
const shown = (page: Page, selector: string): Promise<Array<{ fits: boolean; covered: boolean }>> => page.evaluate(async (sel) => {
  // A fade still running would count a set that is on its way in or out.
  const finite = document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity);

  await Promise.allSettled(finite.map((animation) => animation.finished));

  return Array.from(document.querySelectorAll<HTMLElement>(sel))
    .filter((el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 0)
    .map((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);

      return {
        fits: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
        covered: hit === null || !el.contains(hit),
      };
    });
}, selector);

test.describe('only the innermost + and ⋮⋮ show', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  for (const scenario of CASES) {
    test(`hovering ${scenario.name} shows one + and one ⋮⋮`, async ({ page }) => {
      await mount(page, scenario.blocks);
      const target = page.locator(scenario.hover).first();

      await target.scrollIntoViewIfNeeded();
      await target.hover();

      // The controls fade in and out; poll until the set has settled.
      await expect.poll(async () => [ ...await shown(page, PLUS), ...await shown(page, HANDLE) ], { timeout: 3000 })
        .toEqual([ { fits: true, covered: false }, { fits: true, covered: false } ]);
    });
  }

  test('a click on a table row\'s empty end selects the row and still shows one + and one ⋮⋮', async ({ page }) => {
    await mount(page, database('db', 'table'));
    const row = page.locator('[data-blok-id="db"] [data-blok-database-table-row]').first();

    await row.locator('[data-blok-database-table-filler]').click();
    await expect(row).toHaveAttribute('aria-selected', 'true');

    await expect.poll(async () => [ (await shown(page, PLUS)).length, (await shown(page, HANDLE)).length ]).toEqual([ 1, 1 ]);
  });

  test('a table row shows its own controls, and the title brings back the database\'s', async ({ page }) => {
    await mount(page, database('db', 'table'));

    await page.locator('[data-blok-id="db"] [data-blok-database-table-row] [role="gridcell"]').first().hover();
    await expect(page.locator('[data-blok-id="db"] [data-blok-database-table-row-handle]').first()).toHaveCSS('opacity', '1');
    await expect.poll(async () => (await shown(page, '[data-blok-testid="settings-toggler"]')).length).toBe(0);

    await page.locator('[data-blok-id="db"] [data-blok-database-title]').hover();
    await expect.poll(async () => (await shown(page, '[data-blok-testid="settings-toggler"]')).length).toBe(1);
  });
});
