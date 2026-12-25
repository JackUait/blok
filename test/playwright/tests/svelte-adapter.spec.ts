import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from './helpers/ensure-build';
import { definePageTitleTests } from './helpers/adapter-page-title';
import { selectAllInEditable } from './helpers/selection';

declare global {
  interface Window {
    __blokEditor?: Blok | null;
  }
}

const SVELTE_TEST_URL = 'http://localhost:4444/test/playwright/fixtures/svelte-test.html';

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

test.describe('Svelte adapter', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  definePageTitleTests(SVELTE_TEST_URL, 'editor-container');

  test('renders a functional editor and supports save', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);

    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');

    await expect(editorContainer).toBeVisible();
    await expect(editorContainer.locator('[data-blok-editor]')).toBeVisible();

    const paragraph = editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from Svelte' });

    await expect(paragraph).toBeVisible();
    await expect(paragraph).toContainText('Hello from Svelte');

    await placeCaretAtEnd(paragraph);
    await page.keyboard.type(' - E2E test');

    await page.getByTestId('save').click();
    await expect(page.getByTestId('output')).toContainText('Hello from Svelte - E2E test');
  });

  test('toggles readOnly without remount', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');
    const paragraph = editorContainer.locator('[contenteditable]').filter({ hasText: 'Hello from Svelte' });

    await expect(paragraph).toHaveAttribute('contenteditable', 'true');

    await page.getByTestId('toggle-readonly').click();

    await expect(paragraph).toHaveAttribute('contenteditable', 'false');

    await page.getByTestId('toggle-readonly').click();
    await expect(paragraph).toHaveAttribute('contenteditable', 'true');
    await placeCaretAtEnd(paragraph);
    await page.keyboard.type(' again');
    await expect(page.getByTestId('bound')).toContainText('Hello from Svelte again');
  });

  test('survives theme + width toggles without losing content (no remount)', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');
    const paragraph = editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from Svelte' });

    await placeCaretAtEnd(paragraph);
    await page.keyboard.type(' - kept');

    await page.getByTestId('toggle-theme').click();
    await page.getByTestId('toggle-width').click();

    await expect(editorContainer.locator('[contenteditable]')).toContainText('Hello from Svelte - kept');

    // Save round-trips the edited content through bind:data and bind:this.
    await page.getByTestId('save').click();
    await expect(page.getByTestId('output')).toContainText('Hello from Svelte - kept');
  });

  test('forwards id and data-* attributes to the editor container', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const container = page.getByTestId('editor-container');

    await expect(container).toHaveAttribute('id', 'editor-container');
    await expect(container.locator('[data-blok-editor]')).toBeVisible();
  });

  test('bind:data follows typing, and the caret stays while it does', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const paragraph = page.getByTestId('editor-container').locator('[contenteditable="true"]').filter({ hasText: 'Hello from Svelte' });

    await placeCaretAtEnd(paragraph);
    await page.keyboard.type(' one');
    await expect(page.getByTestId('bound')).toContainText('Hello from Svelte one');

    // The parent wrote the save back into `data`. A redraw here would lose the caret.
    await page.keyboard.type(' two');
    await expect(page.getByTestId('bound')).toContainText('Hello from Svelte one two');
    await expect(paragraph).toBeFocused();
  });

  test('a new document in the bound variable is drawn in place of the old one', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');

    await page.getByTestId('open-second').click();

    await expect(editorContainer.getByText('Second document')).toBeVisible();
    await expect(editorContainer.getByText('Hello from Svelte')).toHaveCount(0);
  });

  test('unmounting right after typing keeps the last words in the bound variable', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');

    await placeCaretAtEnd(editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from Svelte' }));
    await page.keyboard.type(' last');
    // A click from code: a real one would first wait, and give the save time to run.
    await page.getByTestId('toggle-editor').evaluate((button) => (button as HTMLElement).click());

    await expect(editorContainer).toHaveCount(0);
    await expect(page.getByTestId('bound')).toContainText('Hello from Svelte last');

    await page.getByTestId('toggle-editor').click();
    await expect(editorContainer.getByText('Hello from Svelte last')).toBeVisible();
  });

  test('switching documents right after typing keeps the last words in the right document', async ({ page }) => {
    await page.goto(`${SVELTE_TEST_URL}?documents=1`);
    await expect(page.getByTestId('status')).toHaveText('ready a');

    const editorContainer = page.getByTestId('editor-container');

    await placeCaretAtEnd(editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Document A' }));
    await page.keyboard.type(' last');
    // A click from code: a real one would first wait, and give the save time to run.
    await page.getByTestId('open-b').evaluate((button) => (button as HTMLElement).click());

    await expect(page.getByTestId('status')).toHaveText('ready b');
    await expect(editorContainer.getByText('Document B')).toBeVisible();
    await expect(page.getByTestId('bound-a')).toContainText('Document A last');

    // An edit of B stays out of A.
    await placeCaretAtEnd(editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Document B' }));
    await page.keyboard.type(' too');
    await expect(page.getByTestId('bound-b')).toContainText('Document B too');
    await expect(page.getByTestId('bound-a')).not.toContainText('Document B');

    await page.getByTestId('open-a').click();
    await expect(page.getByTestId('status')).toHaveText('ready a');
    await expect(editorContainer.getByText('Document A last')).toBeVisible();
    await expect(editorContainer.getByText('Document B')).toHaveCount(0);
  });

  test.describe('custom tools', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`${SVELTE_TEST_URL}?blocks=1`);
      await expect(page.getByTestId('status')).toHaveText('ready');
    });

    test('a block draws its data, sees the app context and saves a commit', async ({ page }) => {
      await expect(page.getByTestId('counter-value')).toHaveText('3');
      await expect(page.getByTestId('counter-team')).toHaveText('Docs team');

      await page.getByTestId('counter-add').click();

      await expect(page.getByTestId('counter-value')).toHaveText('4');
      await expect(page.getByTestId('bound')).toContainText('"count":4');
    });

    test('undo changes a block in place and keeps its local state', async ({ page }) => {
      await page.getByTestId('counter-add').click();
      await expect(page.getByTestId('counter-value')).toHaveText('4');

      await page.evaluate(() => window.__blokEditor?.history.undo());

      await expect(page.getByTestId('counter-value')).toHaveText('3');
      await expect(page.getByTestId('counter-clicks')).toHaveText('1');
    });

    test('the undo key takes back typing in a child block and tells the bound variable', async ({ page }) => {
      const child = page.getByTestId('panel').locator('[contenteditable="true"]');

      await placeCaretAtEnd(child);
      await page.keyboard.type('Typed');
      await expect(page.getByTestId('bound')).toContainText('First stepTyped');

      await page.keyboard.press('ControlOrMeta+z');

      await expect(child).toHaveText('First step');
      await expect(page.getByTestId('bound')).not.toContainText('Typed');
    });

    test('read-only mode reaches a block in place', async ({ page }) => {
      await page.getByTestId('counter-add').click();
      await page.getByTestId('toggle-readonly').click();

      await expect(page.getByTestId('counter-add')).toHaveCount(0);
      await expect(page.getByTestId('counter-clicks')).toHaveText('1');
    });

    test('Enter in a container block adds a child inside it, with its attributes', async ({ page }) => {
      const steps = page.getByTestId('panel').locator('[data-step]');

      await expect(steps).toHaveCount(1);
      await placeCaretAtEnd(steps.locator('[contenteditable="true"]'));
      await page.keyboard.press('Enter');
      await page.keyboard.type('Second step');

      await expect(steps).toHaveCount(2);
      await expect(steps.nth(1)).toHaveText('Second step');
      await expect(steps.nth(1)).toHaveAttribute('data-step', '2');
    });

    test('an inline tool marks the selection, and its icon follows', async ({ page }) => {
      const container = page.getByTestId('editor-container');
      const paragraph = container.locator('[contenteditable="true"]').filter({ hasText: 'Mark this' });
      const icon = page.getByTestId('highlight-icon');

      await selectAllInEditable(paragraph);
      await expect(icon).toHaveText('off');
      await icon.click();

      await expect.poll(() => paragraph.innerHTML()).toMatch(/<mark[^>]*>Mark this<\/mark>/);
      await expect(icon).toHaveText('on');
      await expect(page.getByTestId('bound')).toContainText('"marks":{"highlight":true}');
    });
  });

  test.describe('tool hooks and live options', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`${SVELTE_TEST_URL}?features=1`);
      await expect(page.getByTestId('ready-count')).toHaveText('1');
      await expect(page.getByTestId('note')).toHaveText('note one');
    });

    const bodyOf = (page: Page): Locator =>
      page.getByTestId('editor-container').locator('[data-blok-id="text1"] [contenteditable]');

    const openMenuOf = async (page: Page, block: Locator): Promise<Locator> => {
      await block.hover();
      await page.getByTestId('settings-toggler').click();

      return page.getByTestId('block-tunes-popover');
    };

    const openToolbox = async (page: Page): Promise<Locator> => {
      await placeCaretAtEnd(bodyOf(page));
      await page.keyboard.press('Enter');
      await page.keyboard.type('/');

      return page.getByTestId('toolbox-popover');
    };

    test('a block takes a pasted tag through onPaste', async ({ page }) => {
      await bodyOf(page).click();
      await bodyOf(page).evaluate((element) => {
        const clipboard: Record<string, string> = { 'text/html': '<p>before</p><hr><p>after</p>', 'text/plain': 'before after' };

        element.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
          clipboardData: { getData: (type: string): string => clipboard[type] ?? '', types: Object.keys(clipboard) },
        }));
      });

      await expect(page.getByTestId('note').filter({ hasText: 'pasted HR' })).toHaveCount(1);
    });

    test('Backspace joins the next block to a block with merge', async ({ page }) => {
      await bodyOf(page).click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Backspace');

      await expect(page.getByTestId('note')).toHaveText('note one+body one');
      await expect(bodyOf(page)).toHaveCount(0);
    });

    test('a block may refuse a delete, and adds its own menu item', async ({ page }) => {
      const note = page.getByTestId('note');

      await (await openMenuOf(page, note)).locator('[data-blok-item-name=delete]:visible').click();
      await expect(page.getByTestId('asked')).toHaveText('note1');
      await expect(note).toHaveText('note one');

      await page.keyboard.press('Escape');
      await page.mouse.move(0, 0);
      await (await openMenuOf(page, note)).getByRole('menuitem', { name: 'Clear note one' }).click();
      await expect(note).toHaveText('cleared');
    });

    test('new tool options reach a mounted block without a new editor', async ({ page }) => {
      await expect(page.getByTestId('note-label')).toHaveText('label 1');
      await page.getByTestId('next-step').click();
      await expect(page.getByTestId('note-label')).toHaveText('label 2');
      await page.getByTestId('note-pick').click();

      await expect(page.getByTestId('note')).toHaveText('picked 2');
      await expect(page.getByTestId('ready-count')).toHaveText('1');
    });

    test('the toolbox shows a live component title, and follows the toolbox setting', async ({ page }) => {
      await page.getByTestId('toggle-note').click();
      const popover = await openToolbox(page);

      await expect(popover.locator('[data-blok-item-name="paragraph"]')).toBeVisible();
      await expect(popover.locator('[data-blok-item-name="note"]')).toHaveCount(0);
      await page.keyboard.press('Escape');

      await page.getByTestId('toggle-note').click();
      await page.getByTestId('rename').click();
      await expect((await openToolbox(page)).locator('[data-blok-item-name="note"]')).toContainText('Svelte Notiz');
    });

    test('setReadOnly() draws viewComponent, and clear() empties the document', async ({ page }) => {
      await page.getByTestId('switch-read-only').click();
      await expect(page.getByTestId('note-view')).toHaveText('note one');
      await expect(page.getByTestId('note')).toHaveCount(0);

      await page.getByTestId('switch-read-only').click();
      await expect(page.getByTestId('note')).toHaveText('note one');

      await page.getByTestId('clear').click();
      await expect(page.getByTestId('note')).toHaveCount(0);
      await expect(bodyOf(page)).toHaveCount(0);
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

    test('BlokView draws the bound document and follows an edit', async ({ page }) => {
      const view = page.getByTestId('view');

      await expect(view).toHaveText('view of note onebody one');
      await page.getByTestId('note-pick').click();

      await expect(view).toHaveText('view of picked 1body one');
    });
  });

  test.describe('useBlok in a div of the page', () => {
    const lineOf = (page: Page, index: number): Locator => page.locator(`[data-blok-id="line${index}"]`);

    test('scrolls to the block named in the URL', async ({ page }) => {
      await page.goto(`${SVELTE_TEST_URL}?hooks=1#line70`);

      await expect(lineOf(page, 70)).toBeInViewport();
      await expect(lineOf(page, 0)).not.toBeInViewport();
    });

    test('useBlocks follows an insert, also while the editor is hidden', async ({ page }) => {
      await page.goto(`${SVELTE_TEST_URL}?hooks=1`);
      await expect(page.getByTestId('count')).toHaveText('80');
      await expect(page.getByTestId('is-ready')).toHaveText('true');

      await page.getByTestId('show').click();
      await expect(lineOf(page, 0)).toHaveCount(0);
      await page.getByTestId('add').click();
      await expect(page.getByTestId('count')).toHaveText('81');

      await page.getByTestId('show').click();
      await expect(page.getByTestId('editor-container').getByText('Added')).toBeVisible();
    });

    test('a crumb calls pages.open', async ({ page }) => {
      await page.goto(`${SVELTE_TEST_URL}?hooks=1`);
      await page.getByTestId('crumbs').getByText('Home', { exact: true }).click();

      await expect(page.getByTestId('opened')).toHaveText('home');
    });

    test('leaves the page without an error', async ({ page }) => {
      const errors: string[] = [];

      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') {
          errors.push(message.text());
        }
      });
      await page.goto(`${SVELTE_TEST_URL}?hooks=1`);
      await expect(page.getByTestId('count')).toHaveText('80');
      errors.length = 0;
      await page.getByTestId('leave').click();

      await expect(lineOf(page, 0)).toHaveCount(0);
      await expect(page.getByTestId('count')).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  });
});
