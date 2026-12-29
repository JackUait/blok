import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { Finger, PHONE, barTool, garden, holdForMenu, middleOf, openBlok } from '../helpers/touch';

test.beforeAll(() => ensureBlokBundleBuilt());

type Blocks = OutputData['blocks'];

const line = (id: string, parent?: string): Blocks[number] => ({ id, type: 'paragraph', data: { text: `Text of ${id}` }, ...(parent === undefined ? {} : { parent }) });
const menus = (page: Page): Locator => page.locator('[data-blok-testid="block-tunes-popover"][data-blok-popover-opened="true"]');
const bar = (page: Page): Locator => page.locator('[data-blok-mobile-bar]');
const chosen = (page: Page): Locator => page.locator('[data-blok-testid="block-wrapper"][data-blok-selected="true"]').first();
const saved = (page: Page): Promise<string[]> => page.evaluate(async () => ((await window.blokInstance?.save())?.blocks ?? [])
  .filter(({ parent }) => parent === undefined || parent === null).map(({ type }) => type));

const TABLE: Blocks = [{ id: 'box', type: 'table', data: { withHeadings: false, content: [['Rye', 'Oat']] } }];
const CALLOUT: Blocks = [{ id: 'box', type: 'callout', data: { emoji: '💡' }, content: ['one'] }, line('one', 'box')];
const TABS: Blocks = [
  { id: 'box', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'box', content: ['one'] }, line('one', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'box', content: ['two'] }, line('two', 't2'),
];
const COLUMNS: Blocks = [
  { id: 'box', type: 'column_list', data: {}, content: ['c1', 'c2'] },
  { id: 'c1', type: 'column', data: {}, parent: 'box', content: ['one'] }, line('one', 'c1'),
  { id: 'c2', type: 'column', data: {}, parent: 'box', content: ['two'] }, line('two', 'c2'),
];
const PICTURE = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22600%22 height=%22400%22%3E%3Crect width=%22600%22 height=%22400%22 fill=%22%23789%22/%3E%3C/svg%3E';
const cell = (page: Page): Locator => page.locator('[data-blok-table-cell]').first();
const calloutLine = (page: Page): Locator => page.getByText('Text of one', { exact: true });
const tab = (page: Page): Locator => page.getByRole('tab', { name: 'Beta' });

test.describe('on a phone', () => {
  test.use(PHONE);

  for (const [name, blocks, spot] of [['table', TABLE, cell], ['callout', CALLOUT, calloutLine], ['tabs', TABS, tab]] satisfies Array<[string, Blocks, (page: Page) => Locator]>) {
    test(`${name}: a hold opens its menu once, and no + and handle stand beside it`, async ({ page }) => {
      await openBlok(page, blocks);
      await spot(page).tap();
      await expect(page.getByTestId('settings-toggler')).toBeHidden();
      await expect(page.getByTestId('plus-button')).toBeHidden();
      await page.keyboard.press('Escape');

      await holdForMenu(page, spot(page));
      await expect(menus(page)).toHaveCount(1);
      await expect(chosen(page)).toHaveAttribute('data-blok-id', 'box');
    });

    test(`${name} at the end of a page: a block can be added under it by touch`, async ({ page }) => {
      await openBlok(page, [line('above'), ...blocks]);
      await holdForMenu(page, spot(page));
      await menus(page).getByRole('menuitem', { name: 'Insert below' }).tap();
      await page.getByRole('option', { name: 'Quote', exact: true }).tap();
      await expect.poll(() => saved(page)).toEqual(['paragraph', blocks[0].type, 'quote']);
    });
  }

  test('a block can be added above a table that starts the page, with the caret in it, in one undo step', async ({ page }) => {
    await openBlok(page, [...TABLE, line('after')]);
    await holdForMenu(page, cell(page));
    await menus(page).getByRole('menuitem', { name: 'Insert above', exact: true }).tap();
    await page.getByRole('option', { name: 'Quote', exact: true }).tap();
    await expect.poll(() => saved(page)).toEqual(['quote', 'table', 'paragraph']);
    await expect(page.locator('[data-blok-component="quote"] [contenteditable="true"]').first()).toBeFocused();

    await bar(page).getByRole('button', { name: 'Undo', exact: true }).tap();
    await expect.poll(() => saved(page)).toEqual(['table', 'paragraph']);
  });

  test('a block can be added above a picture that starts the page', async ({ page }) => {
    await openBlok(page, [{ id: 'pic', type: 'image', data: { url: PICTURE } }, line('after')]);
    await page.locator('[data-blok-id="pic"]').getByRole('button', { name: 'More options', exact: true }).tap();
    await menus(page).getByRole('menuitem', { name: 'Insert above', exact: true }).tap();
    await page.getByRole('option', { name: 'Quote', exact: true }).tap();
    await expect.poll(() => saved(page)).toEqual(['quote', 'image', 'paragraph']);
  });

  for (const [row, order] of [['Insert above', ['quote', 'database']], ['Insert below', ['database', 'quote']]] satisfies Array<[string, string[]]>) {
    test(`${row}: a block can stand beside a locked database, which stays as it is`, async ({ page }) => {
      const database = (): Promise<unknown> => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.find(({ id }) => id === 'garden')?.data);

      await openBlok(page, garden('table', true));
      const before = await database();

      await holdForMenu(page, page.locator('[data-blok-database-title]').first());
      await expect(menus(page).getByRole('menuitem', { name: 'Duplicate' })).toHaveCount(0);
      await menus(page).getByRole('menuitem', { name: row, exact: true }).tap();
      await page.getByRole('option', { name: 'Quote', exact: true }).tap();
      await expect.poll(() => saved(page)).toEqual(order);
      expect(await database()).toEqual(before);
    });
  }

  test('a hold in the text that is typed in opens one menu, the bar is not over it and comes back with the caret', async ({ page }) => {
    await openBlok(page, [line('one'), line('two')]);
    await calloutLine(page).tap();
    await expect(bar(page)).toBeVisible();
    await holdForMenu(page, calloutLine(page));
    await expect(menus(page)).toHaveCount(1);
    await expect(bar(page)).toBeHidden();

    await menus(page).getByTestId('popover-header-close').tap();
    await expect(menus(page)).toHaveCount(0);
    await calloutLine(page).tap();
    await expect(bar(page)).toBeVisible();
    await page.keyboard.type('x');
    await expect(page.locator('[data-blok-id="one"]')).toContainText('x');
  });

  test('a finger let go after a hold on a divider opens one menu, not a second by the tap', async ({ page }) => {
    await openBlok(page, [line('one'), { id: 'rule', type: 'divider', data: {} }, line('two')]);
    await holdForMenu(page, page.locator('[data-blok-id="rule"]'));
    await expect(menus(page)).toHaveCount(1);
    await expect(chosen(page)).toHaveAttribute('data-blok-id', 'rule');
    await menus(page).getByTestId('popover-header-close').tap();
    await expect(menus(page)).toHaveCount(0);

    await page.locator('[data-blok-id="rule"]').tap();
    await expect(menus(page)).toHaveCount(1);
  });

  test('a hold on the menu button of a block with no text opens one menu too', async ({ page }) => {
    await openBlok(page, [line('one'), { id: 'part', type: 'table_of_contents', data: {} }]);
    const button = page.locator('[data-blok-id="part"]').getByRole('button', { name: 'More options', exact: true });

    await holdForMenu(page, button);
    await expect(menus(page)).toHaveCount(1);
    await menus(page).getByTestId('popover-header-close').tap();
    await expect(menus(page)).toHaveCount(0);
    await button.tap();
    await expect(menus(page)).toHaveCount(1);
  });

  test('the menu of a block in columns, opened by a hold, leads to the menu of the columns', async ({ page }) => {
    await openBlok(page, COLUMNS);
    await holdForMenu(page, page.getByText('Text of two', { exact: true }));
    await menus(page).getByRole('menuitem', { name: 'Columns', exact: true }).tap();
    await expect(menus(page)).toHaveCount(1);
    await expect(chosen(page)).toHaveAttribute('data-blok-id', 'box');
  });

  test('a database, a toggle and a toggle heading have their menu through the bar', async ({ page }) => {
    await openBlok(page, [
      { id: 'fold', type: 'toggle', data: { text: 'Packing list' }, content: ['one'] }, line('one', 'fold'),
      { id: 'head', type: 'header', data: { text: 'Harvest', level: 2, isToggleable: true }, content: ['two'] }, line('two', 'head'), ...garden('table'),
    ]);
    for (const [spot, id] of [[page.getByText('Packing list', { exact: true }), 'fold'], [page.getByText('Harvest', { exact: true }), 'head'], [page.locator('[data-blok-database-title]').first(), 'garden']] satisfies Array<[Locator, string]>) {
      await spot.tap();
      await barTool(page, 'More options').tap();
      await expect(menus(page)).toHaveCount(1);
      await expect(chosen(page)).toHaveAttribute('data-blok-id', id);
      await menus(page).getByTestId('popover-header-close').tap();
      await expect(menus(page)).toHaveCount(0);
    }
  });

  test('a hold that moves the block opens no menu', async ({ page }) => {
    await openBlok(page, [line('one'), line('two'), line('three')]);
    const last = await page.locator('[data-blok-id="three"]').boundingBox();
    const finger = await Finger.down(page, middleOf(await calloutLine(page).boundingBox()));

    await finger.hold();
    await finger.move({ x: 100, y: (last?.y ?? 0) + (last?.height ?? 0) * 0.85 });
    await finger.up();
    await expect.poll(() => page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map(({ id }) => id))).toEqual(['two', 'three', 'one']);
    await expect(menus(page)).toHaveCount(0);
  });
});

test.describe('in a narrow window with a mouse', () => {
  test.use({ viewport: PHONE.viewport });

  test('a click in text shows the buttons beside the line and no bar, and selected text has its card', async ({ page }) => {
    await openBlok(page, [line('one'), { id: 'part', type: 'table_of_contents', data: {} }], 80);
    await calloutLine(page).click();
    await expect(page.getByTestId('settings-toggler')).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
    await expect(page.locator('[data-blok-phone-block-menu]')).toHaveCount(0);
    // On the first word: the middle of the line is past the end of its text.
    await calloutLine(page).dblclick({ position: { x: 10, y: 12 } });
    await expect(page.getByTestId('inline-toolbar').getByTestId('popover-container').first()).toBeVisible();
    await expect(page.locator('[data-blok-inline-toolbar-bar]')).toHaveCount(0);
  });
});

test.describe('on a tablet by touch', () => {
  test.use({ ...PHONE, viewport: { width: 820, height: 1180 } });

  test('a tap in text shows both buttons beside the line, and no bar', async ({ page }) => {
    await openBlok(page, [line('one')], 80);
    await calloutLine(page).tap();
    await expect(page.getByTestId('settings-toggler')).toBeVisible();
    await expect(page.getByTestId('plus-button')).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
  });
});
