import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { savedAsHtml } from '../helpers/saved-as-html';

const HOLDER_ID = 'blok';
const UNDO = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const EMPTY_TAB_TEXT = 'Empty tab. Click or drop blocks inside.';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

type Blocks = OutputData['blocks'];

const createBlok = async (page: Page, blocks?: Blocks, config: Record<string, unknown> = {}): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks, extra }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({
      holder,
      ...(initialBlocks ? { data: { blocks: initialBlocks } } : {}),
      ...extra,
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks ?? null, extra: config });
};

const saveBlok = async (page: Page): Promise<OutputData> =>
  savedAsHtml(await page.evaluate(async () => {
    if (!window.blokInstance) {
      throw new Error('Blok instance not found');
    }

    return await window.blokInstance.save();
  }));

/** Three tabs, each holding one paragraph. */
const threeTabs: Blocks = [
  { id: 'tabs1', type: 'tabs', data: {}, content: ['t1', 't2', 't3'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs1', content: ['p1'] },
  { id: 'p1', type: 'paragraph', data: { text: 'Alpha body' }, parent: 't1' },
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs1', content: ['p2'] },
  { id: 'p2', type: 'paragraph', data: { text: 'Beta body' }, parent: 't2' },
  { id: 't3', type: 'tab', data: { title: 'Gamma' }, parent: 'tabs1', content: ['p3'] },
  { id: 'p3', type: 'paragraph', data: { text: 'Gamma body' }, parent: 't3' },
];

const tab = (page: Page, name: string): ReturnType<Page['getByRole']> =>
  page.getByRole('tab', { name, exact: true });

/** The tabpanel named by a tab (aria-labelledby points at the pill). */
const panel = (page: Page, name: string): ReturnType<Page['getByRole']> =>
  page.getByRole('tabpanel', { name, exact: true, includeHidden: true });

const insertTabsViaSlash = async (page: Page): Promise<void> => {
  await createBlok(page);
  await page.locator('[data-blok-element] [contenteditable="true"]').first().click();
  await page.keyboard.type('/tabs');

  const toolbox = page.getByTestId('toolbox-popover');

  await expect(toolbox).toHaveAttribute('data-blok-popover-opened', 'true');
  await toolbox.locator('[data-blok-item-name="tabs"]:not([data-blok-hidden])').click();
  await expect(page.getByRole('tab')).toHaveCount(3);
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('Tabs tool', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('/tabs in an empty paragraph inserts three tabs with the first one open and empty', async ({ page }) => {
    await insertTabsViaSlash(page);

    await expect(page.getByRole('tab')).toHaveText(['Tab 1', 'Tab 2', 'Tab 3']);
    await expect(tab(page, 'Tab 1')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'Tab 2')).toHaveAttribute('aria-selected', 'false');
    await expect(tab(page, 'Tab 3')).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByText(EMPTY_TAB_TEXT)).toHaveCount(3);
    await expect(panel(page, 'Tab 1').getByText(EMPTY_TAB_TEXT)).toBeVisible();

    const saved = await saveBlok(page);
    const tabsBlock = saved.blocks.find(block => block.type === 'tabs');
    const tabBlocks = saved.blocks.filter(block => block.type === 'tab');

    expect(tabsBlock).toBeDefined();
    expect(tabBlocks.map(block => block.data)).toEqual([{ title: 'Tab 1' }, { title: 'Tab 2' }, { title: 'Tab 3' }]);
    expect(tabBlocks.every(block => block.parent === tabsBlock?.id)).toBe(true);
  });

  test('clicking a tab shows its panel and hides the others', async ({ page }) => {
    await createBlok(page, threeTabs);

    await expect(panel(page, 'Alpha')).toBeVisible();
    await expect(panel(page, 'Beta')).toBeHidden();
    await expect(page.getByText('Beta body')).toBeHidden();

    await tab(page, 'Beta').click();

    await expect(tab(page, 'Beta')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'Alpha')).toHaveAttribute('aria-selected', 'false');
    await expect(panel(page, 'Beta')).toBeVisible();
    await expect(page.getByText('Beta body')).toBeVisible();
    await expect(panel(page, 'Alpha')).toBeHidden();
    await expect(panel(page, 'Gamma')).toBeHidden();
  });

  /** Whether the page holds a text range, hidden or not. toString() reads '' over a hidden pane. */
  const holdsRange = (page: Page): Promise<boolean> =>
    page.evaluate(() => {
      const selection = window.getSelection();

      return selection !== null && selection.rangeCount > 0 && !selection.isCollapsed;
    });

  const twoLineTabs: Blocks = [
    { id: 'above', type: 'paragraph', data: { text: 'Above the tabs' } },
    { id: 'tabs1', type: 'tabs', data: {}, content: ['t1', 't2'] },
    { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs1', content: ['p0', 'p1'] },
    { id: 'p0', type: 'paragraph', data: { text: 'Alpha intro' }, parent: 't1' },
    { id: 'p1', type: 'paragraph', data: { text: 'Alpha body' }, parent: 't1' },
    { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs1', content: ['p2'] },
    { id: 'p2', type: 'paragraph', data: { text: 'Beta body' }, parent: 't2' },
    { id: 'below', type: 'paragraph', data: { text: 'Below the tabs' } },
  ];

  for (const { caretIn, wiggle } of [
    { caretIn: 'Alpha body', wiggle: 0 },
    { caretIn: 'Alpha body', wiggle: 2 },
    { caretIn: 'Above the tabs', wiggle: 2 },
    { caretIn: 'Below the tabs', wiggle: 2 },
  ]) {
    test(`a tab click (moved ${wiggle}px) with the caret in "${caretIn}" selects no text`, async ({ page }) => {
      await createBlok(page, twoLineTabs);

      await page.getByText(caretIn).click();
      await page.keyboard.press('End');
      await page.keyboard.type(' more');

      const box = await tab(page, 'Beta').boundingBox();

      if (box === null) {
        throw new Error('Beta tab has no box');
      }

      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;

      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let step = 1; step <= wiggle; step++) {
        await page.mouse.move(x + step, y + 1);
      }

      expect(await holdsRange(page)).toBe(false);

      await page.mouse.up();

      await expect(page.getByText('Beta body')).toBeVisible();
      expect(await holdsRange(page)).toBe(false);
      await expect(page.getByTestId('inline-toolbar').filter({ visible: true })).toHaveCount(0);
    });
  }

  test('arrow keys, Home and End move the selection along the strip', async ({ page }) => {
    await createBlok(page, threeTabs);
    await tab(page, 'Alpha').focus();

    await page.keyboard.press('ArrowRight');
    await expect(tab(page, 'Beta')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'Beta')).toBeFocused();
    await expect(page.getByText('Beta body')).toBeVisible();

    await page.keyboard.press('ArrowLeft');
    await expect(tab(page, 'Alpha')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'Alpha')).toBeFocused();

    await page.keyboard.press('End');
    await expect(tab(page, 'Gamma')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'Gamma')).toBeFocused();
    await expect(page.getByText('Gamma body')).toBeVisible();

    await page.keyboard.press('Home');
    await expect(tab(page, 'Alpha')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'Alpha')).toBeFocused();
    await expect(page.getByText('Gamma body')).toBeHidden();
  });

  test('the Add tab button appends a new tab, opens it, and edits its title', async ({ page }) => {
    await insertTabsViaSlash(page);

    await page.getByTestId('tabs').hover();
    await page.getByRole('button', { name: 'Add tab' }).click();

    const input = page.getByRole('textbox', { name: 'Tab title' });

    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Tab 4');
    await expect.poll(() => input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]))
      .toEqual([0, 'Tab 4'.length]);
    await input.press('Enter');

    await expect(page.getByRole('tab')).toHaveCount(4);
    await expect(tab(page, 'Tab 4')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'Tab 1')).toHaveAttribute('aria-selected', 'false');
    await expect(panel(page, 'Tab 4')).toBeVisible();

    const saved = await saveBlok(page);

    expect(saved.blocks.filter(block => block.type === 'tab').map(block => block.data)).toEqual([
      { title: 'Tab 1' }, { title: 'Tab 2' }, { title: 'Tab 3' }, { title: 'Tab 4' },
    ]);
  });

  for (const name of ['Alpha', 'Beta']) {
    test(`pressing tab ${name} does not shrink it`, async ({ page }) => {
      await createBlok(page, threeTabs);

      const box = await tab(page, name).boundingBox();

      if (box === null) {
        throw new Error(`${name} tab has no box`);
      }

      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();

      // After any running transition, so a scale would have landed.
      const transform = await tab(page, name).evaluate(async (el) => {
        await Promise.all(el.getAnimations().map(animation => animation.finished));

        return getComputedStyle(el).transform;
      });

      await page.mouse.up();

      expect(transform).toBe('none');
    });
  }

  test('Delete and Backspace on a focused tab keep it', async ({ page }) => {
    await createBlok(page, [
      { id: 'tabs1', type: 'tabs', data: {}, content: ['t1', 't2'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs1', content: [] },
      { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs1', content: [] },
    ]);

    await tab(page, 'Alpha').focus();
    await page.keyboard.press('Delete');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Backspace');

    await expect(page.getByRole('tab')).toHaveText(['Alpha', 'Beta']);
    expect((await saveBlok(page)).blocks.filter(block => block.type === 'tab')).toHaveLength(2);
  });

  test('Backspace in the emptied name of an empty tab removes the tab', async ({ page }) => {
    await createBlok(page, threeTabs);

    await page.getByTestId('tabs').hover();
    await page.getByRole('button', { name: 'Add tab' }).click();

    const input = page.getByRole('textbox', { name: 'Tab title' });

    await expect(input).toBeFocused();
    await input.press('Backspace');
    await expect(input).toHaveValue('');
    await expect(page.getByRole('tab')).toHaveCount(4);

    await input.press('Backspace');

    await expect(page.getByRole('tab')).toHaveText(['Alpha', 'Beta', 'Gamma']);
    await expect(input).toHaveCount(0);
    await expect(tab(page, 'Gamma')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'Gamma')).toBeFocused();
    await expect.poll(async () => (await saveBlok(page)).blocks.filter(block => block.type === 'tab').length).toBe(3);
  });

  test('Backspace in the emptied name of a tab with content keeps the tab', async ({ page }) => {
    await createBlok(page, threeTabs);

    await tab(page, 'Alpha').dblclick();
    await page.getByRole('menuitem', { name: 'Rename' }).click();

    const input = page.getByRole('textbox', { name: 'Tab title' });

    await input.press('Backspace');
    await input.press('Backspace');

    await expect(page.getByRole('tab')).toHaveCount(3);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
  });

  test('typing a tab name never shifts the row', async ({ page }) => {
    await createBlok(page, [
      { id: 'tabs1', type: 'tabs', data: {}, content: ['t1', 't2', 't3'] },
      { id: 't1', type: 'tab', data: { title: 'Overview' }, parent: 'tabs1', content: [] },
      { id: 't2', type: 'tab', data: { title: 'Setup' }, parent: 'tabs1', content: [] },
      { id: 't3', type: 'tab', data: { title: 'FAQ' }, parent: 'tabs1', content: [] },
    ]);

    await page.getByTestId('tabs').hover();
    await page.getByRole('button', { name: 'Add tab' }).click();
    await page.getByRole('textbox', { name: 'Tab title' }).press('Backspace');

    // Read in a frame callback: after scroll events, before paint, so it is what the user sees.
    const firstLeft = (): Promise<number> => tab(page, 'Overview').evaluate(el => new Promise<number>((resolve) => {
      requestAnimationFrame(() => resolve(el.getBoundingClientRect().left));
    }));
    const start = await firstLeft();
    const lefts: number[] = [];

    // Each length gives the row a different fractional width.
    for (const char of 'Testing') {
      await page.keyboard.type(char);
      lefts.push(await firstLeft());
    }

    expect(lefts).toEqual(lefts.map(() => start));
  });

  test('typing right after Add tab names the new tab', async ({ page }) => {
    await insertTabsViaSlash(page);

    await page.getByTestId('tabs').hover();
    await page.getByRole('button', { name: 'Add tab' }).click();
    await expect(page.getByRole('textbox', { name: 'Tab title' })).toBeFocused();
    await page.keyboard.type('Notes');
    await page.keyboard.press('Enter');

    await expect(tab(page, 'Notes')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(async () => (await saveBlok(page)).blocks.filter(block => block.type === 'tab').map(block => block.data))
      .toEqual([{ title: 'Tab 1' }, { title: 'Tab 2' }, { title: 'Tab 3' }, { title: 'Notes' }]);
  });

  for (const name of ['Beta', 'Alpha']) {
    test(`double-clicking tab ${name} opens its menu, and Rename edits the title`, async ({ page }) => {
      await createBlok(page, threeTabs);

      await tab(page, name).dblclick();

      const input = page.getByRole('textbox', { name: 'Tab title' });

      await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeVisible();
      await expect(page.getByRole('menu')).toHaveCount(1);
      await expect(input).toHaveCount(0);

      await page.getByRole('menuitem', { name: 'Rename' }).click();
      await expect(input).toBeFocused();
      await input.fill('Renamed');
      await input.press('Enter');

      await expect(tab(page, 'Renamed')).toBeVisible();
      await expect(input).toHaveCount(0);
      await expect.poll(async () => (await saveBlok(page)).blocks.find(block => block.data.title === 'Renamed')?.id)
        .toBe(name === 'Alpha' ? 't1' : 't2');
    });
  }

  test('clicking the open tab opens its menu, and Delete removes the tab with its content', async ({ page }) => {
    await createBlok(page, threeTabs);

    await tab(page, 'Alpha').click();

    await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Edit icon' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible();

    await page.getByRole('menuitem', { name: 'Delete' }).click();

    await expect(page.getByRole('tab')).toHaveCount(2);
    await expect(tab(page, 'Beta')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(async () => (await saveBlok(page)).blocks.map(block => block.id))
      .toEqual(['tabs1', 't2', 'p2', 't3', 'p3']);
  });

  test('the tab menu opens 4px under the tab, with regular-weight labels', async ({ page }) => {
    await createBlok(page, threeTabs);

    await tab(page, 'Alpha').click();

    const rename = page.getByRole('menuitem', { name: 'Rename' });

    await expect(rename).toBeVisible();

    const pill = await tab(page, 'Alpha').boundingBox();
    const card = await page.getByTestId('popover-container').filter({ has: rename }).boundingBox();

    if (pill === null || card === null) {
      throw new Error('tab or menu has no box');
    }

    expect(card.y - (pill.y + pill.height)).toBeCloseTo(4, 0);
    await expect(rename.getByTestId('popover-item-title')).toHaveCSS('font-weight', '400');
  });

  test('clicking the empty placeholder adds a paragraph inside that tab', async ({ page }) => {
    await insertTabsViaSlash(page);
    await tab(page, 'Tab 2').click();

    await panel(page, 'Tab 2').getByText(EMPTY_TAB_TEXT).click();
    await page.keyboard.type('Inside tab two');

    await expect(panel(page, 'Tab 2').getByText('Inside tab two')).toBeVisible();
    await expect(panel(page, 'Tab 2').getByText(EMPTY_TAB_TEXT)).toBeHidden();

    const saved = await saveBlok(page);
    const tabTwo = saved.blocks.find(block => block.type === 'tab' && (block.data as { title: string }).title === 'Tab 2');
    const paragraph = saved.blocks.find(block => block.type === 'paragraph' && (block.data as { text: string }).text === 'Inside tab two');

    expect(tabTwo).toBeDefined();
    expect(paragraph?.parent).toBe(tabTwo?.id);
  });

  test('one undo after inserting tabs removes the whole block', async ({ page }) => {
    await insertTabsViaSlash(page);

    await page.keyboard.press(UNDO);

    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect(page.getByTestId('tabs')).toHaveCount(0);

    const saved = await saveBlok(page);

    expect(saved.blocks.filter(block => block.type === 'tabs' || block.type === 'tab')).toEqual([]);
  });

  test('read-only: tabs still switch, but there is no Add tab button', async ({ page }) => {
    await createBlok(page, threeTabs, { readOnly: true });

    await expect(tab(page, 'Alpha')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'Add tab' })).toHaveCount(0);

    await tab(page, 'Gamma').click();

    await expect(tab(page, 'Gamma')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Gamma body')).toBeVisible();
    await expect(page.getByText('Alpha body')).toBeHidden();
    await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
  });

  test('a plain tabs block that does not fit scrolls, with no "more" button', async ({ page }) => {
    const names = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta'];

    await createBlok(page, [
      { id: 'tabs1', type: 'tabs', data: {}, content: names.map((_, i) => `t${i}`) },
      ...names.flatMap((name, i): Blocks => [
        { id: `t${i}`, type: 'tab', data: { title: name }, parent: 'tabs1', content: [`p${i}`] },
        { id: `p${i}`, type: 'paragraph', data: { text: `${name} body` }, parent: `t${i}` },
      ]),
    ]);
    await page.evaluate((holder) => {
      document.getElementById(holder)?.style.setProperty('width', '420px');
    }, HOLDER_ID);

    const tablist = page.getByRole('tablist');

    await expect(tablist).toHaveAttribute('data-overflow-end', '');
    await expect(page.getByRole('button', { name: /more…$/ })).toHaveCount(0);
    await tab(page, 'Theta').click();
    await expect(tab(page, 'Theta')).toBeInViewport();
    await expect(tab(page, 'Theta')).toHaveAttribute('aria-selected', 'true');
  });

  test('find-in-page opens the tab that holds a hidden match', async ({ page }) => {
    await createBlok(page, [
      { id: 'tabs1', type: 'tabs', data: {}, content: ['t1', 't2'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs1', content: ['p1'] },
      { id: 'p1', type: 'paragraph', data: { text: 'Alpha body' }, parent: 't1' },
      { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs1', content: ['p2'] },
      { id: 'p2', type: 'paragraph', data: { text: 'secret needle' }, parent: 't2' },
    ]);

    await expect(page.getByText('secret needle')).toBeHidden();
    await page.getByText('Alpha body', { exact: true }).click();

    await page.keyboard.press('ControlOrMeta+f');
    await expect(page.getByTestId('find-input')).toBeFocused();
    await page.getByTestId('find-input').fill('needle');
    // The search is debounced: Enter before it lands has no match to step to.
    await expect(page.getByTestId('find-counter')).toHaveText('1 of 1');
    await expect(tab(page, 'Beta')).toHaveAttribute('aria-selected', 'false');

    await page.keyboard.press('Enter');

    await expect(tab(page, 'Beta')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('secret needle')).toBeVisible();
  });

  // The hint stands in for the first block: when a click swaps it for an
  // empty paragraph, nothing below the tabs may move and the text must not jump.
  test('clicking the empty-tab hint adds a paragraph without resizing the tab', async ({ page }) => {
    await createBlok(page, [
      { id: 'tabs1', type: 'tabs', data: {}, content: ['t1'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs1', content: [] },
      { id: 'below', type: 'paragraph', data: { text: 'Below the tabs' } },
    ]);

    const hint = panel(page, 'Alpha').getByText(EMPTY_TAB_TEXT);
    const below = page.getByText('Below the tabs');
    const textStart = (locator: ReturnType<Page['getByText']>): Promise<number> =>
      locator.evaluate((element) => {
        const range = document.createRange();

        range.selectNodeContents(element);

        return range.getClientRects()[0]?.left ?? element.getBoundingClientRect().left + parseFloat(getComputedStyle(element).paddingInlineStart);
      });

    const belowBefore = await below.boundingBox();
    const hintTextStart = await textStart(hint);

    await hint.click();

    const paragraph = panel(page, 'Alpha').locator('[contenteditable="true"]');

    await expect(paragraph).toBeFocused();

    const belowAfter = await below.boundingBox();
    const paragraphTextStart = await paragraph.evaluate(element =>
      element.getBoundingClientRect().left + parseFloat(getComputedStyle(element).paddingInlineStart));

    expect(belowAfter?.y).toBeCloseTo(belowBefore?.y ?? Number.NaN, 0);
    expect(paragraphTextStart).toBeCloseTo(hintTextStart, 0);
  });

  // The hint is not a block, so it shows no handles; the block a click adds
  // gets its own on its own row. Reached from the strip (same block) and from below.
  test('shows no block handles over the empty-tab hint, then the new block\'s own', async ({ page }) => {
    await createBlok(page, [
      { id: 'tabs1', type: 'tabs', data: {}, content: ['t1'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs1', content: [] },
      { id: 'below', type: 'paragraph', data: { text: 'Below the tabs' } },
    ]);

    const hint = panel(page, 'Alpha').getByText(EMPTY_TAB_TEXT);
    const plus = page.getByTestId('plus-button');
    const box = await hint.boundingBox();
    const belowBox = await page.getByText('Below the tabs').boundingBox();

    if (box === null || belowBox === null) {
      throw new Error('missing boxes');
    }

    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    await tab(page, 'Alpha').hover();
    await expect(plus).toBeVisible();
    await page.mouse.move(x, y, { steps: 6 });
    await expect(plus).toBeHidden();

    await page.mouse.move(x, belowBox.y + belowBox.height / 2, { steps: 6 });
    await expect(plus).toBeVisible();
    await page.mouse.move(x, y, { steps: 6 });
    await expect(plus).toBeHidden();

    await page.mouse.click(x, y);

    const paragraph = panel(page, 'Alpha').locator('[contenteditable="true"]');

    await expect(paragraph).toBeFocused();
    await expect(plus).toBeVisible();

    const plusBox = await plus.boundingBox();
    const paragraphBox = await paragraph.boundingBox();
    const plusCenter = (plusBox?.y ?? 0) + (plusBox?.height ?? 0) / 2;

    expect(plusCenter).toBeGreaterThan(paragraphBox?.y ?? Number.NaN);
    expect(plusCenter).toBeLessThan((paragraphBox?.y ?? 0) + (paragraphBox?.height ?? 0));
  });
  for (const direction of ['ltr', 'rtl'] as const) {
    test(`${direction}: the first tab sits on the card's edge, and the card's corner under it is square only while it is open`, async ({ page }) => {
      await createBlok(page, threeTabs, { i18n: { direction } });

      const look = (): Promise<{ gap: number; corner: string; neck: string }> =>
        tab(page, 'Alpha').evaluate((pill, dir) => {
          const root = pill.closest('[data-blok-tabs]');
          const card = root?.querySelector('[data-blok-tabs-panels]');
          const indicator = root?.querySelector('[data-blok-tabs-indicator]');

          if (!card || !indicator) {
            throw new Error('tabs parts not found');
          }
          const p = pill.getBoundingClientRect();
          const c = card.getBoundingClientRect();
          const style = getComputedStyle(card);

          return {
            gap: dir === 'rtl' ? c.right - p.right : p.left - c.left,
            corner: dir === 'rtl' ? style.borderTopRightRadius : style.borderTopLeftRadius,
            neck: getComputedStyle(indicator, '::before').opacity,
          };
        }, direction);

      // The pill starts just inside the card's hairline, so the open tab's
      // outline lands on the card's outline.
      await expect.poll(async () => Math.round((await look()).gap)).toBe(1);
      await expect.poll(async () => (await look()).corner).toBe('0px');
      await expect.poll(async () => (await look()).neck).toBe('0');

      await tab(page, 'Beta').click();

      await expect.poll(async () => (await look()).corner).toBe('16px');
      await expect.poll(async () => (await look()).neck).toBe('1');
      expect(Math.round((await look()).gap)).toBe(1);
    });
  }

  for (const direction of ['ltr', 'rtl'] as const) {
    test(`${direction}: the panel text starts where the first tab's label starts`, async ({ page }) => {
      // Latin text stays left-to-right inside an RTL editor, so RTL uses Hebrew.
      const [title, body] = direction === 'rtl' ? ['אלפא', 'גוף אלפא'] : ['Alpha', 'Alpha body'];

      await createBlok(page, [
        { id: 'tabs1', type: 'tabs', data: {}, content: ['t1'] },
        { id: 't1', type: 'tab', data: { title }, parent: 'tabs1', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: body }, parent: 't1' },
      ], { i18n: { direction } });

      const textEdge = (text: string): Promise<number> => page.evaluate(({ needle, dir }) => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.textContent?.trim() === needle) {
            const range = document.createRange();

            range.selectNodeContents(node);
            const box = range.getBoundingClientRect();

            return dir === 'rtl' ? box.right : box.left;
          }
        }
        throw new Error(`text "${needle}" not found`);
      }, { needle: text, dir: direction });

      await expect(page.getByText(body)).toBeVisible();
      expect(Math.abs(await textEdge(body) - await textEdge(title))).toBeLessThan(0.5);
    });
  }

  test('a strip scrolled past the open first tab gives the card its round corner back', async ({ page }) => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

    await createBlok(page, [
      { id: 'tabs1', type: 'tabs', data: {}, content: ids },
      ...ids.map(id => ({ id, type: 'tab', data: { title: `Section ${id}` }, parent: 'tabs1', content: [] })),
    ]);
    // Narrow the holder, not the viewport: the page is shared with later tests.
    await page.evaluate(holder => {
      document.getElementById(holder)?.style.setProperty('width', '360px');
    }, HOLDER_ID);

    const tablist = page.getByRole('tablist');
    const corner = (): Promise<string> => tablist.evaluate(list => {
      const card = list.closest('[data-blok-tabs]')?.querySelector('[data-blok-tabs-panels]');

      if (!card) {
        throw new Error('card not found');
      }

      return getComputedStyle(card).borderTopLeftRadius;
    });

    await expect.poll(corner).toBe('0px');
    await tablist.evaluate(list => list.scrollTo({ left: 120 }));
    await expect.poll(corner).toBe('16px');
  });

  test.describe('tabs on the side', () => {
    const sideTabs: Blocks = [{ ...threeTabs[0], data: { layout: 'side' } }, ...threeTabs.slice(1)];

    const savedLayout = async (page: Page): Promise<unknown> =>
      (await saveBlok(page)).blocks.find(block => block.type === 'tabs')?.data;

    const boxOf = async (locator: ReturnType<Page['getByRole']>): Promise<{ x: number; y: number; width: number; height: number }> => {
      const box = await locator.boundingBox();

      if (box === null) {
        throw new Error('no box');
      }

      return box;
    };

    test('a saved side view stands the tabs in a column beside the card', async ({ page }) => {
      await createBlok(page, sideTabs);

      const alpha = await boxOf(tab(page, 'Alpha'));
      const beta = await boxOf(tab(page, 'Beta'));
      const body = await boxOf(page.getByText('Alpha body'));

      expect(beta.x).toBe(alpha.x);
      expect(beta.y).toBeGreaterThan(alpha.y + alpha.height);
      expect(body.x).toBeGreaterThan(alpha.x + alpha.width);
      await expect(page.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
    });

    test('on the side the add button is a row with its name, as wide as a tab', async ({ page }) => {
      await createBlok(page, sideTabs);

      const add = page.getByRole('button', { name: 'Add tab' });
      const box = await boxOf(add);

      await expect(add).toHaveText('Add tab');
      expect(box.height).toBe(28);
      expect(box.width).toBeGreaterThan(150);

      await add.click();
      await expect(page.getByRole('tab')).toHaveCount(4);
    });

    test('the block menu moves the tabs to the side and back, with a check on the current view', async ({ page }) => {
      await createBlok(page, threeTabs);

      const openMenu = async (): Promise<void> => {
        await tab(page, 'Beta').hover();
        await page.getByTestId('settings-toggler').click();
      };

      await openMenu();

      const onTop = page.getByRole('menuitem', { name: 'Tabs on top' });
      const onSide = page.getByRole('menuitem', { name: 'Tabs on the side' });

      await expect(onTop.getByTestId('popover-item-trailing-icon')).toBeVisible();
      await expect(onSide.getByTestId('popover-item-trailing-icon')).toHaveCount(0);

      await onSide.click();
      await expect(page.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
      expect(await savedLayout(page)).toEqual({ layout: 'side' });

      await openMenu();
      await expect(page.getByRole('menuitem', { name: 'Tabs on the side' }).getByTestId('popover-item-trailing-icon')).toBeVisible();
      await page.getByRole('menuitem', { name: 'Tabs on top' }).click();
      await expect(page.getByRole('tablist')).toHaveAttribute('aria-orientation', 'horizontal');
      expect(await savedLayout(page)).toEqual({});
    });

    test('pulling a tab off the strip lifts every tab, and the tray takes them to the side', async ({ page }) => {
      await createBlok(page, threeTabs);

      const strip = await boxOf(page.getByRole('tablist'));
      const tabs = await boxOf(page.getByTestId('tabs'));
      const alpha = await boxOf(tab(page, 'Alpha'));

      await page.mouse.move(alpha.x + alpha.width / 2, alpha.y + alpha.height / 2);
      await page.mouse.down();
      await page.mouse.move(alpha.x + alpha.width / 2 + 4, strip.y + strip.height + 20, { steps: 6 });
      await page.mouse.move(tabs.x + 80, tabs.y + 60, { steps: 6 });
      await page.mouse.up();

      await expect(page.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
      expect(await savedLayout(page)).toEqual({ layout: 'side' });
      // The drag was not a block selection, and did not switch or reorder tabs.
      await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(0);
      await expect(page.getByRole('tab')).toHaveText(['Alpha', 'Beta', 'Gamma']);
      await expect(tab(page, 'Alpha')).toHaveAttribute('aria-selected', 'true');
    });

    test('lifted tabs let go away from the tray go back where they were', async ({ page }) => {
      await createBlok(page, threeTabs);

      const tabs = await boxOf(page.getByTestId('tabs'));
      const alpha = await boxOf(tab(page, 'Alpha'));

      await page.mouse.move(alpha.x + alpha.width / 2, alpha.y + alpha.height / 2);
      await page.mouse.down();
      await page.mouse.move(tabs.x + tabs.width - 60, tabs.y + 70, { steps: 8 });
      await page.mouse.up();

      await expect(page.getByRole('tablist')).toHaveAttribute('aria-orientation', 'horizontal');
      expect(await savedLayout(page)).toEqual({});
      await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(0);
    });

    test('a column of tabs reorders by dragging a tab down', async ({ page }) => {
      await createBlok(page, sideTabs);

      const alpha = await boxOf(tab(page, 'Alpha'));
      const gamma = await boxOf(tab(page, 'Gamma'));

      await page.mouse.move(alpha.x + 30, alpha.y + alpha.height / 2);
      await page.mouse.down();
      await page.mouse.move(alpha.x + 32, gamma.y + gamma.height / 2 + 6, { steps: 8 });
      await page.mouse.up();

      await expect(page.getByRole('tab')).toHaveText(['Beta', 'Gamma', 'Alpha']);
      await expect(page.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
    });

    test('up and down arrows move between the tabs of a column', async ({ page }) => {
      await createBlok(page, sideTabs);

      await tab(page, 'Alpha').focus();
      await page.keyboard.press('ArrowDown');

      await expect(tab(page, 'Beta')).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByText('Beta body')).toBeVisible();
    });

    test('a block too narrow for a column shows the saved side view on top', async ({ page }) => {
      const viewport = page.viewportSize();

      // The page is shared with the next test: give it its width back.
      try {
        await page.setViewportSize({ width: 420, height: 800 });
        await createBlok(page, sideTabs);

        await expect(page.getByRole('tablist')).toHaveAttribute('aria-orientation', 'horizontal');
        expect(await savedLayout(page)).toEqual({ layout: 'side' });
      } finally {
        if (viewport !== null) {
          await page.setViewportSize(viewport);
        }
      }
    });

    test('read-only keeps the side view and cannot lift the tabs', async ({ page }) => {
      await createBlok(page, sideTabs, { readOnly: true });

      const alpha = await boxOf(tab(page, 'Alpha'));

      await page.mouse.move(alpha.x + 30, alpha.y + alpha.height / 2);
      await page.mouse.down();
      await page.mouse.move(alpha.x + 300, alpha.y - 10, { steps: 6 });
      await page.mouse.up();

      await expect(page.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
    });
  });
});
