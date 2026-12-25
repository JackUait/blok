import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from './helpers/ensure-build';
import { definePageTitleTests } from './helpers/adapter-page-title';

const VUE_TEST_URL = 'http://localhost:4444/test/playwright/fixtures/vue-test.html';
const VUE_TOOLS_URL = 'http://localhost:4444/test/playwright/fixtures/vue-tools-test.html';
const VUE_RECREATE_URL = 'http://localhost:4444/test/playwright/fixtures/vue-recreate-test.html';

const placeCaretAtEnd = async (editable: Locator): Promise<void> => {
  await editable.focus();
  await editable.evaluate((element) => {
    const range = element.ownerDocument.createRange();

    range.selectNodeContents(element);
    range.collapse(false);

    const selection = element.ownerDocument.getSelection();

    selection?.removeAllRanges();
    selection?.addRange(range);
  });
};

const block = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"]`);

/** Types, then presses a page button before the editor's save delay ends. */
const typeThenPress = async (page: Page, text: string, button: string): Promise<void> => {
  await placeCaretAtEnd(block(page, 'text').locator('[contenteditable="true"]'));
  await page.evaluate(async ([typed, name]) => {
    document.execCommand('insertText', false, typed);
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    document.querySelector<HTMLElement>(`[data-blok-testid="${name}"]`)?.click();
  }, [text, button]);
};

test.describe('Vue adapter', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  definePageTitleTests(VUE_TEST_URL, 'editor-container');

  test('renders a functional editor and supports save', async ({ page }) => {
    await page.goto(VUE_TEST_URL);

    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');

    await expect(editorContainer).toBeVisible();
    await expect(editorContainer.locator('[data-blok-editor]')).toBeVisible();

    const paragraph = editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from Vue' });

    await expect(paragraph).toBeVisible();
    await expect(paragraph).toContainText('Hello from Vue');

    await placeCaretAtEnd(paragraph);
    await page.keyboard.type(' - E2E test');

    await page.getByTestId('save').click();
    await expect(page.getByTestId('output')).toContainText('Hello from Vue - E2E test');
  });

  test('toggles readOnly without remount', async ({ page }) => {
    await page.goto(VUE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');
    const paragraph = editorContainer.locator('[contenteditable]').filter({ hasText: 'Hello from Vue' });

    await expect(paragraph).toHaveAttribute('contenteditable', 'true');

    await page.getByTestId('toggle-readonly').click();

    await expect(paragraph).toHaveAttribute('contenteditable', 'false');
  });

  test('survives theme + width toggles without losing content (no remount)', async ({ page }) => {
    await page.goto(VUE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');
    const paragraph = editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from Vue' });

    await placeCaretAtEnd(paragraph);
    await page.keyboard.type(' - kept');

    await page.getByTestId('toggle-theme').click();
    await page.getByTestId('toggle-width').click();

    await expect(editorContainer.locator('[contenteditable]')).toContainText('Hello from Vue - kept');

    // Save round-trips the edited content through v-model:data + the ref facade.
    await page.getByTestId('save').click();
    await expect(page.getByTestId('output')).toContainText('Hello from Vue - kept');
  });

  test('forwards id and data-* attributes to the editor container', async ({ page }) => {
    await page.goto(VUE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const container = page.getByTestId('editor-container');

    await expect(container).toHaveAttribute('id', 'editor-container');
    await expect(container.locator('[data-blok-editor]')).toBeVisible();
  });
});

test.describe('Vue adapter, recreate and leave', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  const open = async (page: Page, hash = ''): Promise<void> => {
    await page.goto(`${VUE_RECREATE_URL}${hash}`);
    await expect(page.getByTestId('ready-count')).toHaveText('1');
  };

  test('scrolls to the block named in the URL', async ({ page }) => {
    await open(page, '#target');

    await expect(block(page, 'target')).toBeInViewport();
  });

  test('stays at the top without a block in the URL', async ({ page }) => {
    await open(page);

    await expect(block(page, 'text')).toBeInViewport();
    await expect(block(page, 'target')).not.toBeInViewport();
  });

  test('keeps text typed right before a recreate, and one holder', async ({ page }) => {
    await open(page);
    await typeThenPress(page, ' typed', 'reload');
    await expect(page.getByTestId('ready-count')).toHaveText('2');

    await expect(block(page, 'text')).toContainText('Document A typed');
    await expect(page.getByTestId('editor-container')).toHaveJSProperty('childElementCount', 1);
  });

  test('saves the last edit to the old document on a switch', async ({ page }) => {
    await open(page);
    await typeThenPress(page, ' typed', 'open-b');
    await expect(page.getByTestId('ready-count')).toHaveText('2');

    await expect(page.getByTestId('saves')).toContainText('"a: Document A typed"');
    await expect(page.getByTestId('saves')).not.toContainText('b: Document A');
    await expect(block(page, 'text')).toHaveText('Document B');
  });

  test('leaves the page of useBlok and useBlocks without an error', async ({ page }) => {
    await open(page);
    await page.getByTestId('show-composable').click();
    await expect(page.getByTestId('block-count')).toHaveText('1');
    await page.getByTestId('leave').click();

    await expect(page.getByText('The next page')).toBeVisible();
    await expect(page.getByTestId('block-count')).toHaveCount(0);
    await expect(page.getByTestId('errors')).toHaveText('[]');
  });

  test('saves every edit of a block that commits its own ref array', async ({ page }) => {
    await open(page);
    await page.getByTestId('add-task').click();
    await expect(page.getByTestId('model-tasks')).toHaveText('task 1');
    await page.getByTestId('add-task').click();

    await expect(page.getByTestId('model-tasks')).toHaveText('task 1, task 2');
    await expect(page.getByTestId('first-changes')).toHaveText('1');
  });

  test('moves the child attributes a block defined once in setup', async ({ page }) => {
    await open(page);
    await expect(block(page, 'step1')).toHaveAttribute('data-active', 'true');
    await page.getByTestId('next-step').click();

    await expect(block(page, 'step1')).toHaveAttribute('data-active', 'false');
    await expect(block(page, 'step2')).toHaveAttribute('data-active', 'true');
  });

  test('reports an error inside a block to the app', async ({ page }) => {
    await open(page);
    await page.getByTestId('break').click();

    await expect(page.getByTestId('errors')).toHaveText('["Error: broken block"]');
  });
});

test.describe('Vue adapter, tools drawn by Vue', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.goto(VUE_TOOLS_URL);
    await expect(page.getByTestId('ready-count')).toHaveText('1');
    await expect(page.getByTestId('note')).toHaveText('note one');
  });

  const textOf = (page: Page): Locator => block(page, 'text1').locator('[contenteditable]');

  const openMenuOf = async (page: Page, target: Locator): Promise<Locator> => {
    await target.hover();
    await page.getByTestId('settings-toggler').click();

    return page.getByTestId('block-tunes-popover');
  };

  const openToolbox = async (page: Page): Promise<Locator> => {
    await textOf(page).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');

    return page.getByTestId('toolbox-popover');
  };

  test('Backspace joins the next block to a Vue block through merge', async ({ page }) => {
    await textOf(page).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');

    await expect(page.getByTestId('note')).toHaveText('note one+body one');
    await expect(block(page, 'text1')).toHaveCount(0);
  });

  test('a Vue block adds a menu item and may refuse a delete', async ({ page }) => {
    const note = page.getByTestId('note');

    await (await openMenuOf(page, note)).locator('[data-blok-item-name=delete]:visible').click();
    await expect(page.getByTestId('asked')).toHaveText('["note1"]');
    await expect(note).toHaveText('note one');

    await page.keyboard.press('Escape');
    await page.mouse.move(0, 0);
    await (await openMenuOf(page, note)).getByRole('menuitem', { name: 'Clear note one' }).click();
    await expect(note).toHaveText('cleared');
  });

  test('changed tool options reach a mounted block without a new editor', async ({ page }) => {
    await expect(page.getByTestId('label')).toHaveText('label 1');
    await page.getByTestId('next-step').click();
    await expect(page.getByTestId('label')).toHaveText('label 2');
    await page.getByTestId('pick').click();

    await expect(page.getByTestId('note')).toHaveText('picked 2');
    await expect(page.getByTestId('ready-count')).toHaveText('1');
  });

  test('the toolbox shows a live Vue title, and follows the toolbox setting', async ({ page }) => {
    await page.getByTestId('hide-note').click();
    const popover = await openToolbox(page);

    await expect(popover.locator('[data-blok-item-name="paragraph"]')).toBeVisible();
    await expect(popover.locator('[data-blok-item-name="note"]')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.getByTestId('show-note').click();
    await page.getByTestId('rename').click();
    await expect((await openToolbox(page)).locator('[data-blok-item-name="note"]')).toContainText('Vue Notiz');
  });

  test('a Vue inline tool marks the selection and draws its state', async ({ page }) => {
    await textOf(page).selectText();
    const icon = page.getByTestId('highlight-icon');

    await expect(icon).toHaveText('team color1 off');
    await icon.click();
    await expect(icon).toHaveText('team color1 on');

    await page.getByTestId('save').click();
    await expect(page.getByTestId('output')).toContainText('note-highlight');
  });

  test('setReadOnly() draws viewSetup, and clear() empties the document', async ({ page }) => {
    await page.getByTestId('switch-read-only').click();
    await expect(page.getByTestId('note-view')).toHaveText('note one');
    await expect(page.getByTestId('note')).toHaveCount(0);

    await page.getByTestId('switch-read-only').click();
    await expect(page.getByTestId('note')).toHaveText('note one');

    await page.getByTestId('clear').click();
    await expect(block(page, 'note1')).toHaveCount(0);
    await expect(block(page, 'text1')).toHaveCount(0);
  });

  test('the locale prop relabels the running editor', async ({ page }) => {
    await page.getByTestId('german').click();
    // The new language rebuilds the toolbar, so a hover before that would be lost.
    await expect(async () => {
      await page.mouse.move(0, 0);
      await page.getByTestId('note').hover();
      await expect(page.getByTestId('settings-toggler')).toHaveAttribute('aria-roledescription', 'Ziehgriff', { timeout: 500 });
    }).toPass();
    const menu = await openMenuOf(page, page.getByTestId('note'));

    await expect(menu.locator('[data-blok-item-name=delete]:visible')).toContainText('Löschen');
    await expect(page.getByTestId('ready-count')).toHaveText('1');
  });
});
