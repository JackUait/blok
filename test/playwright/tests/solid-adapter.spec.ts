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

const FIXTURE = 'http://localhost:4444/test/playwright/fixtures/solid-test.html';

/** One app source and one adapter source, compiled for each major. */
const MAJORS = [
  { name: 'Solid 2', url: FIXTURE },
  { name: 'Solid 1', url: `${FIXTURE}?solid1=1` },
];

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

for (const { name, url } of MAJORS) {
  test.describe(`${name} adapter`, () => {
    test.beforeAll(() => {
      ensureBlokBundleBuilt();
    });

    const open = async (page: Page, query: Record<string, string> = {}, hash = ''): Promise<void> => {
      const address = new URL(url);

      Object.entries(query).forEach(([key, value]) => address.searchParams.set(key, value));
      address.hash = hash;
      await page.goto(address.href);
    };

    definePageTitleTests(url, 'editor-container');

    test('renders a functional editor and supports save', async ({ page }) => {
      await open(page);

      await expect(page.getByTestId('status')).toHaveText('ready');

      const editorContainer = page.getByTestId('editor-container');

      await expect(editorContainer).toBeVisible();
      await expect(editorContainer.locator('[data-blok-editor]')).toBeVisible();

      const paragraph = editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from Solid' });

      await expect(paragraph).toBeVisible();
      await expect(paragraph).toContainText('Hello from Solid');

      await placeCaretAtEnd(paragraph);
      await page.keyboard.type(' - E2E test');

      await page.getByTestId('save').click();
      await expect(page.getByTestId('output')).toContainText('Hello from Solid - E2E test');
    });

    test('toggles readOnly without remount', async ({ page }) => {
      await open(page);
      await expect(page.getByTestId('status')).toHaveText('ready');

      const editorContainer = page.getByTestId('editor-container');
      const paragraph = editorContainer.locator('[contenteditable]').filter({ hasText: 'Hello from Solid' });

      await expect(paragraph).toHaveAttribute('contenteditable', 'true');

      await page.getByTestId('toggle-readonly').click();

      await expect(paragraph).toHaveAttribute('contenteditable', 'false');

      await page.getByTestId('toggle-readonly').click();
      await expect(paragraph).toHaveAttribute('contenteditable', 'true');
      await placeCaretAtEnd(paragraph);
      await page.keyboard.type(' again');
      await expect(page.getByTestId('bound')).toContainText('Hello from Solid again');
    });

    test('survives theme + width toggles without losing content (no remount)', async ({ page }) => {
      await open(page);
      await expect(page.getByTestId('status')).toHaveText('ready');

      const editorContainer = page.getByTestId('editor-container');
      const paragraph = editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from Solid' });

      await placeCaretAtEnd(paragraph);
      await page.keyboard.type(' - kept');

      await page.getByTestId('toggle-theme').click();
      await page.getByTestId('toggle-width').click();

      await expect(editorContainer.locator('[contenteditable]')).toContainText('Hello from Solid - kept');

      // Save round-trips the edited content through onSave and ref.
      await page.getByTestId('save').click();
      await expect(page.getByTestId('output')).toContainText('Hello from Solid - kept');
    });

    test('forwards id and data-* attributes to the editor container', async ({ page }) => {
      await open(page);
      await expect(page.getByTestId('status')).toHaveText('ready');

      const container = page.getByTestId('editor-container');

      await expect(container).toHaveAttribute('id', 'editor-container');
      await expect(container.locator('[data-blok-editor]')).toBeVisible();
    });

    test('data follows typing through onSave, and the caret stays while it does', async ({ page }) => {
      await open(page);
      await expect(page.getByTestId('status')).toHaveText('ready');

      const paragraph = page.getByTestId('editor-container').locator('[contenteditable="true"]').filter({ hasText: 'Hello from Solid' });

      await placeCaretAtEnd(paragraph);
      await page.keyboard.type(' one');
      await expect(page.getByTestId('bound')).toContainText('Hello from Solid one');

      // The parent wrote the save back into `data`. A redraw here would lose the caret.
      await page.keyboard.type(' two');
      await expect(page.getByTestId('bound')).toContainText('Hello from Solid one two');
      await expect(paragraph).toBeFocused();
    });

    test('a new document in the signal is drawn in place of the old one', async ({ page }) => {
      await open(page);
      await expect(page.getByTestId('status')).toHaveText('ready');

      const editorContainer = page.getByTestId('editor-container');

      await page.getByTestId('open-second').click();

      await expect(editorContainer.getByText('Second document')).toBeVisible();
      await expect(editorContainer.getByText('Hello from Solid')).toHaveCount(0);
    });

    test('unmounting right after typing keeps the last words in the signal', async ({ page }) => {
      await open(page);
      await expect(page.getByTestId('status')).toHaveText('ready');

      const editorContainer = page.getByTestId('editor-container');

      await placeCaretAtEnd(editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from Solid' }));
      await page.keyboard.type(' last');
      // A click from code: a real one would first wait, and give the save time to run.
      await page.getByTestId('toggle-editor').evaluate((button) => (button as HTMLElement).click());

      await expect(editorContainer).toHaveCount(0);
      await expect(page.getByTestId('bound')).toContainText('Hello from Solid last');

      await page.getByTestId('toggle-editor').click();
      await expect(editorContainer.getByText('Hello from Solid last')).toBeVisible();
    });

    test('switching documents right after typing keeps the last words in the right document', async ({ page }) => {
      await open(page, { documents: '1' });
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

    for (const [way, documents] of [['recreateKey', '1'], ['a keyed Show', 'keyed']] as const) {
      test(`a slow last save goes to its own document after a switch with ${way}`, async ({ page }) => {
        await open(page, { documents, slow: '1' });
        await expect(page.getByTestId('status')).toHaveText('ready a');

        const editorContainer = page.getByTestId('editor-container');

        await placeCaretAtEnd(editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Document A' }));
        await page.keyboard.type(' last');
        await page.getByTestId('open-b').evaluate((button) => (button as HTMLElement).click());
        await expect(page.getByTestId('status')).toHaveText('ready b');

        // Typed while the save of A is still on its way.
        const paragraph = editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Document B' });

        await placeCaretAtEnd(paragraph);
        await page.keyboard.type(' too');

        await expect(page.getByTestId('bound-a')).toContainText('Document A last');
        await expect(page.getByTestId('bound-b')).toContainText('Document B too');
        await expect(page.getByTestId('bound-a')).not.toContainText('Document B');
        await expect(page.getByTestId('bound-b')).not.toContainText('Document A');
        await expect(paragraph).toHaveText('Document B too');
        await expect(paragraph).toBeFocused();
      });
    }

    test.describe('custom tools', () => {
      test.beforeEach(async ({ page }) => {
        await open(page, { blocks: '1' });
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

      test('the undo key takes back typing in a child block and tells the signal', async ({ page }) => {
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

      test('typing in the middle of a text box keeps the caret, and undo takes it back', async ({ page }) => {
        const field = page.getByTestId('field');

        await field.focus();
        await field.evaluate((input) => (input as HTMLInputElement).setSelectionRange(2, 2));
        await page.keyboard.type('XYZ', { delay: 30 });

        await expect(field).toHaveValue('fiXYZeld');
        await expect(page.getByTestId('bound')).toContainText('"text":"fiXYZeld"');
        // The save came back through `data`. A redraw would lose the place.
        await page.keyboard.type('!');
        await expect(field).toHaveValue('fiXYZ!eld');

        await page.evaluate(() => window.__blokEditor?.history.undo());
        await expect(field).not.toHaveValue('fiXYZ!eld');
        await page.evaluate(() => window.__blokEditor?.history.redo());
        await expect(field).toHaveValue('fiXYZ!eld');
      });

      test('a dragged block keeps its local state, and undo puts it back', async ({ page }) => {
        const blocks = page.getByTestId('editor-container').locator('[data-blok-id]');
        const orderOf = (): Promise<(string | null)[]> =>
          blocks.evaluateAll((elements) => elements.map((element) => element.getAttribute('data-blok-id')));
        const counter = blocks.filter({ has: page.getByTestId('counter-value') });

        await page.getByTestId('counter-add').click();
        await counter.hover();

        const handle = await page.getByTestId('settings-toggler').boundingBox();
        const target = await page.locator('[data-blok-id="field1"]').boundingBox();

        if (handle === null || target === null) {
          throw new Error('the handle or the target has no box');
        }
        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
        await page.mouse.down();
        await page.mouse.move(target.x + target.width / 2, target.y + target.height - 1, { steps: 15 });
        await page.mouse.up();

        await expect.poll(orderOf).toEqual(['text1', 'panel1', 'inner1', 'field1', 'counter1']);
        await expect(page.getByTestId('counter-clicks')).toHaveText('1');
        await page.getByTestId('counter-add').click();
        await expect(page.getByTestId('counter-value')).toHaveText('5');

        await page.evaluate(() => {
          window.__blokEditor?.history.undo();
          window.__blokEditor?.history.undo();
        });
        await expect.poll(orderOf).toEqual(['text1', 'counter1', 'panel1', 'inner1', 'field1']);
        await expect(page.getByTestId('counter-value')).toHaveText('4');
      });

      for (const [look, id, html, saved] of [
        ['a span', 'highlight-icon', /<mark[^>]*>Mark this<\/mark>/, '"marks":{"highlight":true}'],
        ['a button of its own', 'underline-icon', /<u[^>]*>Mark this<\/u>/, '"marks":'],
      ] as const) {
        test(`an inline tool with ${look} as its icon marks the selection, and the icon follows`, async ({ page }) => {
          const container = page.getByTestId('editor-container');
          const paragraph = container.locator('[contenteditable="true"]').filter({ hasText: 'Mark this' });
          const icon = page.getByTestId(id);

          await selectAllInEditable(paragraph);
          await expect(icon).toHaveText('off');
          await icon.click();

          await expect.poll(() => paragraph.innerHTML()).toMatch(html);
          await expect(icon).toHaveText('on');
          await expect(page.getByTestId('bound')).toContainText(saved);
        });
      }

      test('a swatch in an inline tool colors the selection, and the next swatch changes the color', async ({ page }) => {
        const errors: string[] = [];

        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
          if (message.type() === 'error' || message.type() === 'warning') {
            errors.push(message.text());
          }
        });

        const container = page.getByTestId('editor-container');
        const paragraph = container.locator('[contenteditable="true"]').filter({ hasText: 'Mark this' });

        await selectAllInEditable(paragraph);
        await page.getByTestId('swatch-#d97706').click();

        // The saved text comes later than the click, so it also shows a mark that was lost again.
        await expect(page.getByTestId('bound')).toContainText('217, 119, 6');
        await expect.poll(() => paragraph.innerHTML()).toMatch(/^<mark style="color: rgb\(217, 119, 6\);?">Mark this<\/mark>$/);
        await expect(page.getByTestId('color-menu')).toHaveAttribute('data-active', 'true');

        await page.getByTestId('swatch-#2563eb').click();

        await expect(page.getByTestId('bound')).toContainText('37, 99, 235');
        await expect.poll(() => paragraph.innerHTML()).toMatch(/^<mark style="color: rgb\(37, 99, 235\);?">Mark this<\/mark>$/);
        expect(errors).toEqual([]);
      });
    });

    test.describe('tool hooks and live options', () => {
      test.beforeEach(async ({ page }) => {
        await open(page, { features: '1' });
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
        await expect((await openToolbox(page)).locator('[data-blok-item-name="note"]')).toContainText('Solid Notiz');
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
        // The locale loads, then the toolbar is built again: a handle hovered before that goes away.
        await expect(page.getByTestId('toolbox-popover')).toContainText('Absatz');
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

    test.describe('createBlok, useBlocks and Breadcrumbs', () => {
      const lineOf = (page: Page, index: number): Locator => page.locator(`[data-blok-id="line${index}"]`);

      test('scrolls to the block named in the URL', async ({ page }) => {
        await open(page, { hooks: '1' }, '#line70');

        await expect(lineOf(page, 70)).toBeInViewport();
        await expect(lineOf(page, 0)).not.toBeInViewport();
      });

      test('stays at the top without a block in the URL', async ({ page }) => {
        await open(page, { hooks: '1' });

        await expect(lineOf(page, 0)).toBeInViewport();
        await expect(lineOf(page, 70)).not.toBeInViewport();
      });

      test('useBlocks follows an insert, also while the editor is hidden', async ({ page }) => {
        await open(page, { hooks: '1' });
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
        await open(page, { hooks: '1' });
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
        await open(page, { hooks: '1' });
        await expect(page.getByTestId('count')).toHaveText('80');
        errors.length = 0;
        await page.getByTestId('leave').click();

        await expect(lineOf(page, 0)).toHaveCount(0);
        await expect(page.getByTestId('count')).toHaveCount(0);
        expect(errors).toEqual([]);
      });
    });
  });
}
