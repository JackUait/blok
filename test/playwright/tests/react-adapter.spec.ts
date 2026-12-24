import { test, expect, type Locator, type Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from './helpers/ensure-build';
import { definePageTitleTests } from './helpers/adapter-page-title';
import { blocksAsHtml } from './helpers/saved-as-html';

const REACT_TEST_URL = 'http://localhost:4444/test/playwright/fixtures/react-test.html';

test.describe('React adapter', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  definePageTitleTests(REACT_TEST_URL, 'editor-container');

  test('should render a functional editor and support save', async ({ page }) => {
    await page.goto(REACT_TEST_URL);

    // Wait for editor to be ready
    await expect(page.getByTestId('status')).toHaveText('ready');

    // Editor should be visible
    const editorContainer = page.getByTestId('editor-container');

    await expect(editorContainer).toBeVisible();

    // The Blok editor wrapper should exist inside the container
    await expect(editorContainer.locator('[data-blok-editor]')).toBeVisible();

    // There should be an editable paragraph with initial content
    const paragraph = editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from React' });

    await expect(paragraph).toBeVisible();
    await expect(paragraph).toContainText('Hello from React');

    // Type additional text
    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' - E2E test');

    // Save and check output
    await page.getByTestId('save').click();
    await expect(page.getByTestId('output')).toContainText('Hello from React - E2E test');
  });

  test('should toggle readOnly', async ({ page }) => {
    await page.goto(REACT_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    // Editor should initially be editable
    const editorContainer = page.getByTestId('editor-container');
    const paragraph = editorContainer.locator('[contenteditable]').filter({ hasText: 'Hello from React' });

    await expect(paragraph).toHaveAttribute('contenteditable', 'true');

    // Toggle readOnly
    await page.getByTestId('toggle-readonly').click();

    // Editor should become non-editable
    await expect(paragraph).toHaveAttribute('contenteditable', 'false');
  });

  // --- Real-editor verification of useBlocks block creation (NO fakes) ---
  // These drive the genuine useBlocks API (bound to the real built editor via
  // window.__blocksApi) and assert through editor.save(), so they exercise the
  // real editor.blocks.insert / insertMany / setBlockParent pipeline end to end
  // — proving the fixes hold against real core, not a hand-written test harness.

  type SavedBlock = {
    id: string;
    type: string;
    data: { text?: string };
    parent?: string;
    content?: string[];
  };

  const readSavedBlocks = async (page: Page): Promise<SavedBlock[]> => {
    await page.getByTestId('save').click();
    const raw = await page.getByTestId('output').textContent();

    return blocksAsHtml((JSON.parse(raw ?? '{"blocks":[]}') as { blocks: SavedBlock[] }).blocks);
  };

  test('useBlocks.insertTree builds a REAL nested block tree (real insertMany)', async ({ page }) => {
    await page.goto(REACT_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const rootId = await page.evaluate(() => {
      const api = (window as unknown as {
        __blocksApi: { insertTree: (s: unknown) => { id: string } | null };
      }).__blocksApi;
      const root = api.insertTree({
        type: 'header',
        data: { text: 'Parent' },
        children: [
          { type: 'paragraph', data: { text: 'Child A' } },
          { type: 'paragraph', data: { text: 'Child B' } },
        ],
      });

      return root?.id ?? null;
    });

    expect(rootId).not.toBeNull();

    const blocks = await readSavedBlocks(page);
    const parent = blocks.find((b) => b.type === 'header' && b.data.text === 'Parent');

    expect(parent).toBeDefined();
    if (parent === undefined) {
      throw new Error('inserted header root not found in saved output');
    }

    // Real nesting: exactly the two children name the header as their parent in
    // the genuine saved tree (Saver derives `parent` from real block.parentId).
    const children = blocks.filter((b) => b.parent === parent.id);

    expect(children.map((b) => b.data.text).sort()).toEqual(['Child A', 'Child B']);
  });

  test('a bulk insertTree re-renders a getChildren-reading component (reactivity end-to-end)', async ({ page }) => {
    await page.goto(REACT_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    // The fixture's root-count is derived in render from blocks.getChildren(null).
    // It starts at 1 (the seeded block1) and must update to 2 after a bulk
    // insertTree WITHOUT any save/click — proving editor.blocks.insertMany now
    // emits 'block changed' so useBlocks re-renders. (Pre-fix it stayed at 1.)
    await expect(page.getByTestId('root-count')).toHaveText('1');

    await page.evaluate(() => {
      const api = (window as unknown as {
        __blocksApi: { insertTree: (s: unknown) => unknown };
      }).__blocksApi;

      api.insertTree({ type: 'header', data: { text: 'Reactive' } });
    });

    await expect(page.getByTestId('root-count')).toHaveText('2');
  });

  test('a programmatic insert renders a new block holder in the React-managed container', async ({ page }) => {
    await page.goto(REACT_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');
    const editables = editorContainer.locator('[contenteditable]');

    await expect(editables).toHaveCount(1);

    await page.evaluate(() => {
      const api = (window as unknown as {
        __blocksApi: { insert: (s: unknown) => unknown };
      }).__blocksApi;

      api.insert({ type: 'paragraph', data: { text: 'Programmatically added' }, position: 'end' });
    });

    // The created block's holder is adopted into the same React-managed container
    // and rendered — a real DOM node, not just a saved-model entry.
    await expect(editables).toHaveCount(2);
    await expect(editorContainer.getByText('Programmatically added')).toBeVisible();
  });

  test('an end-user Enter-split gesture creates and renders a second block through the React mount', async ({ page }) => {
    await page.goto(REACT_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');
    const firstParagraph = editorContainer.locator('[contenteditable]').first();

    await firstParagraph.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Second block');

    // The split produced a real second block in the React-mounted editor.
    await expect(editorContainer.locator('[contenteditable]')).toHaveCount(2);

    const blocks = await readSavedBlocks(page);

    expect(blocks).toHaveLength(2);
    expect(blocks[1].data.text).toBe('Second block');
  });

  test('useBlocks move/nest/unnest/remove/update/convert run against the real bundle', async ({ page }) => {
    await page.goto(REACT_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    await page.evaluate(() => {
      const api = (window as unknown as {
        __blocksApi: {
          insert: (s: unknown) => { id: string } | null;
          nest: (id: string, parentId: string) => void;
          unnest: (id: string) => void;
          move: (id: string, target: unknown) => void;
          update: (id: string, data: unknown) => void;
          convert: (id: string, type: string) => void;
          remove: (id: string) => void;
        };
      }).__blocksApi;

      api.insert({ type: 'paragraph', id: 'A', data: { text: 'Parent' }, position: 'end' });
      api.insert({ type: 'paragraph', id: 'B', data: { text: 'Child' }, position: 'end' });
      api.insert({ type: 'paragraph', id: 'C', data: { text: 'Doomed' }, position: 'end' });
      api.insert({ type: 'paragraph', id: 'D', data: { text: 'Mover' }, position: 'end' });
      api.insert({ type: 'paragraph', id: 'E', data: { text: 'Temp' }, position: 'end' });

      api.nest('B', 'A');               // nest:   B becomes a child of A
      api.nest('E', 'A');               // (set up an unnest target)
      api.unnest('E');                  // unnest: E promoted back to root
      api.move('D', { before: 'A' });   // move:   D relocated before A
      api.update('A', { text: 'Parent updated' }); // update: A's text
      api.convert('B', 'header');       // convert: B -> header (new id, kept under A)
      api.remove('C');                  // remove:  delete the throwaway block
    });

    const blocks = await readSavedBlocks(page);
    const indexOf = (id: string): number => blocks.findIndex((b) => b.id === id);
    const parent = blocks.find((b) => b.id === 'A');
    // convert() recreates the block under a fresh id, so locate the converted
    // child by its NEW type + preserved parent link rather than the old id.
    const convertedChild = blocks.find((b) => b.type === 'header' && b.parent === 'A');

    // update
    expect(parent?.data.text).toBe('Parent updated');
    // nest + convert: the (retyped) child still names A as its parent.
    expect(convertedChild).toBeDefined();
    expect(convertedChild?.data.text).toBe('Child');
    // unnest: E is back at root (no parent link).
    expect(blocks.find((b) => b.id === 'E')?.parent ?? null).toBeNull();
    // move: D now sits before A in document order.
    expect(indexOf('D')).toBeLessThan(indexOf('A'));
    // remove: C is gone.
    expect(blocks.find((b) => b.id === 'C')).toBeUndefined();
  });

  test('useBlocks.insertMarkdown creates REAL blocks from markdown (real bundle, real converter)', async ({ page }) => {
    await page.goto(REACT_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    // Exercises the lazy dynamic import of the markdown converter in the REAL
    // built bundle — a broken chunk path would throw here, which a unit test
    // against a fake editor.blocks could never catch.
    const created = await page.evaluate(async () => {
      const api = (window as unknown as {
        __blocksApi: { insertMarkdown: (md: string) => Promise<Array<{ id: string }>> };
      }).__blocksApi;
      const nodes = await api.insertMarkdown('# Hello\n\nWorld');

      return nodes.length;
    });

    expect(created).toBe(2);

    const blocks = await readSavedBlocks(page);

    expect(blocks.some((b) => b.type === 'header' && b.data.text === 'Hello')).toBe(true);
    expect(blocks.some((b) => b.type === 'paragraph' && b.data.text === 'World')).toBe(true);
  });

  test('useBlocks.getBlockData + getBlockIndex duplicate a block without the ref (real bundle)', async ({ page }) => {
    await page.goto(REACT_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const probed = await page.evaluate(() => {
      const api = (window as unknown as {
        __blocksApi: {
          insert: (s: unknown) => { id: string } | null;
          getBlockData: (id: string) => { data: { text?: unknown } } | null;
          getBlockIndex: (id: string) => number | null;
          getById: (id: string) => { type: string } | null;
        };
      }).__blocksApi;

      api.insert({ type: 'header', id: 'ORIG', data: { text: 'Original', level: 2 }, position: 'end' });

      // Read the block's data/tunes through the hook (no ref) and re-insert it —
      // the composable duplicate flow. preservedData is the block's construction
      // data immediately, so this works without any prior save round-trip.
      const src = api.getById('ORIG');
      const content = api.getBlockData('ORIG');

      api.insert({ type: src?.type, data: content?.data, position: { after: 'ORIG' } });

      return {
        index: api.getBlockIndex('ORIG'),
        missingIndex: api.getBlockIndex('nope'),
        readText: content?.data.text ?? null,
      };
    });

    expect(probed.readText).toEqual([{ text: 'Original' }]);
    expect(typeof probed.index).toBe('number');
    expect(probed.missingIndex).toBeNull();

    const blocks = await readSavedBlocks(page);
    const headers = blocks.filter((b) => b.type === 'header' && b.data.text === 'Original');

    // The original plus the duplicate read+inserted through the hook.
    expect(headers).toHaveLength(2);
  });

  test('useBlocks.renderFromHTML replaces the document with parsed HTML blocks (real bundle)', async ({ page }) => {
    await page.goto(REACT_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    await page.evaluate(async () => {
      const api = (window as unknown as {
        __blocksApi: {
          insert: (s: unknown) => { id: string } | null;
          renderFromHTML: (html: string) => Promise<void>;
        };
      }).__blocksApi;

      api.insert({ type: 'paragraph', id: 'STALE', data: { text: 'to be replaced' }, position: 'end' });
      // renderFromHTML CLEARS the document first (unlike additive insertMarkdown),
      // so the stale block must be gone and only the parsed HTML must remain.
      await api.renderFromHTML('<h2>Imported heading</h2><p>Imported body</p>');
    });

    const blocks = await readSavedBlocks(page);

    expect(blocks.find((b) => b.id === 'STALE')).toBeUndefined();
    expect(blocks.some((b) => b.type === 'header' && b.data.text === 'Imported heading')).toBe(true);
    expect(blocks.some((b) => b.type === 'paragraph' && b.data.text === 'Imported body')).toBe(true);
  });

  test('useBlocks.insert replace of a ROOT block stays at root, not nested (bug fix)', async ({ page }) => {
    await page.goto(REACT_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    await page.evaluate(() => {
      const api = (window as unknown as {
        __blocksApi: { insert: (s: unknown) => { id: string } | null };
      }).__blocksApi;

      // A second root block to (wrongly, under the bug) nest the replacement under.
      api.insert({ type: 'paragraph', id: 'anchor', data: { text: 'anchor' }, position: 'end' });
      // Turn the initial root paragraph 'block1' into a header while passing a
      // parentId. The replaced block lives at root, so the replacement must keep
      // a null parent — the pre-fix code adopted the caller's parentId ('anchor').
      api.insert({
        type: 'header',
        data: { text: 'TURNED' },
        replace: true,
        position: { before: 'block1' },
        parentId: 'anchor',
      });
    });

    const blocks = await readSavedBlocks(page);
    const turned = blocks.find((b) => b.type === 'header' && b.data.text === 'TURNED');

    expect(turned).toBeDefined();
    if (turned === undefined) {
      throw new Error('replaced (turned) block not found in saved output');
    }

    // The replacement must remain at ROOT — not adopted under 'anchor'.
    expect(turned.parent ?? null).toBeNull();
  });
});

test.describe('BlokEditor component', () => {
  const URL = 'http://localhost:4444/test/playwright/fixtures/blok-editor.html';

  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test('saves via ref and survives theme/width/readOnly toggles', async ({ page }) => {
    await page.goto(URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const host = page.getByTestId('editor-host');
    const paragraph = host.locator('[contenteditable="true"]').filter({ hasText: 'Hello from BlokEditor' });
    await expect(paragraph).toBeVisible();

    // Type, then toggle theme + width — content must survive (no remount)
    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' - kept');
    await page.getByTestId('toggle-theme').click();
    await page.getByTestId('toggle-width').click();
    await expect(host.locator('[contenteditable]')).toContainText('Hello from BlokEditor - kept');

    // Save via the imperative ref
    await page.getByTestId('save').click();
    await expect(page.getByTestId('output')).toContainText('Hello from BlokEditor - kept');

    // readOnly toggle still works
    await page.getByTestId('toggle-readonly').click();
    await expect(host.locator('[contenteditable]').first()).toHaveAttribute('contenteditable', 'false');
  });

  test('forwards id (and other div props) to the editor container element', async ({ page }) => {
    await page.goto(URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    // Both id and data-blok-testid passed to <BlokEditor> land on the same container,
    // which holds the editor DOM — proving arbitrary div props are forwarded.
    const container = page.getByTestId('editor-container');
    await expect(container).toHaveAttribute('id', 'editor-entry-point');
    await expect(container.locator('[data-blok-editor]')).toBeVisible();
  });

  test('placeholder is reactive end-to-end (real cross-module chain, no remount)', async ({ page }) => {
    await page.goto(URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const host = page.getByTestId('editor-host');
    const paragraph = host.locator('[contenteditable="true"]').filter({ hasText: 'Hello from BlokEditor' });
    await expect(paragraph).toBeVisible();

    // The editor-level placeholder is applied to the default paragraph block.
    await expect(paragraph).toHaveAttribute('data-blok-placeholder-active', 'First placeholder');

    // Changing the placeholder prop updates the live DOM attribute through the full
    // chain (editor.placeholder.set → BlockManager → Block → Paragraph) without remount.
    await page.getByTestId('toggle-placeholder').click();
    await expect(paragraph).toHaveAttribute('data-blok-placeholder-active', 'Second placeholder');

    // Content survived (no recreation), proving an in-place update.
    await expect(paragraph).toContainText('Hello from BlokEditor');
  });
});

test.describe('React editor lifecycle', () => {
  const URL = 'http://localhost:4444/test/playwright/fixtures/react-lifecycle.html';

  type Lifecycle = {
    patch: (props: Record<string, unknown>) => void;
    editor: { save: () => Promise<{ blocks: Array<{ id: string; data: { text: string } }> }>; blocks: { update: (id: string, data: Record<string, unknown>) => Promise<unknown> } } | null;
    saves: Array<{ to: string; texts: string[] }>;
    asked: string[][];
    clicked: number;
    confirm: boolean;
  };

  /** Changes several props of the page in one React commit. */
  const patch = (page: Page, props: Record<string, unknown>): Promise<void> => page.evaluate((next) => {
    (window as unknown as { lifecycle: Lifecycle }).lifecycle.patch(next);
  }, props);

  const setNote = (page: Page, text: string): Promise<void> => page.evaluate(async (value) => {
    await (window as unknown as { lifecycle: Lifecycle }).lifecycle.editor?.blocks.update('note1', { text: value });
  }, text);

  const savesOf = (page: Page): Promise<Lifecycle['saves']> =>
    page.evaluate(() => (window as unknown as { lifecycle: Lifecycle }).lifecycle.saves);

  const bodyOf = (page: Page): Locator => page.getByTestId('editor').locator('[data-blok-id="text1"] [contenteditable]');

  const openMenuOf = async (page: Page, block: Locator): Promise<Locator> => {
    await block.hover();
    await page.getByTestId('settings-toggler').click();

    return page.getByTestId('block-tunes-popover');
  };

  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.goto(URL);
    await expect(bodyOf(page)).toHaveText('body one');
    await expect(page.getByTestId('note')).toHaveText('note one');
    await page.waitForFunction(() => (window as unknown as { lifecycle: Lifecycle }).lifecycle.editor !== null);
  });

  test('switching document, read-only and theme in one commit saves the last edit to its own document', async ({ page }) => {
    await bodyOf(page).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' typed');
    await patch(page, { id: 'two', readOnly: true, theme: 'dark' });

    await expect(bodyOf(page)).toHaveText('body two');
    await expect(bodyOf(page)).toHaveAttribute('contenteditable', 'false');
    await expect.poll(async () => (await savesOf(page)).map(({ to }) => to)).toContain('one');

    const saves = await savesOf(page);

    expect(saves.filter(({ to }) => to === 'one').at(-1)?.texts.join()).toContain('body one typed');
    expect(saves.filter(({ to, texts }) => to === 'two' && texts.join().includes('body one'))).toEqual([]);
  });

  test('text typed before the editor is hidden in <Activity> is there when it is shown', async ({ page }) => {
    await bodyOf(page).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' typed');
    await patch(page, { mode: 'hidden' });
    await expect(page.getByTestId('editor')).toBeHidden();
    await patch(page, { mode: 'visible' });

    await expect(bodyOf(page)).toHaveText('body one typed');
    await expect(page.getByTestId('note')).toHaveText('note one');
  });

  test('text typed before the editor is hidden survives a second hide right after it is shown', async ({ page }) => {
    await bodyOf(page).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' typed');
    await patch(page, { mode: 'hidden' });
    await expect(page.getByTestId('editor')).toBeHidden();
    await patch(page, { mode: 'visible' });
    await patch(page, { mode: 'hidden' });
    await expect(page.getByTestId('editor')).toBeHidden();
    await patch(page, { mode: 'visible' });

    await expect(bodyOf(page)).toHaveText('body one typed');
  });

  test('a React block that threw is drawn again once its data is fixed', async ({ page }) => {
    await setNote(page, 'broken');
    await expect(page.getByTestId('note')).toHaveCount(0);
    await setNote(page, 'fixed');

    await expect(page.getByTestId('note')).toHaveText('fixed');
  });

  test('a React block takes a pasted tag through onPaste', async ({ page }) => {
    await bodyOf(page).click();
    await bodyOf(page).evaluate((element) => {
      const clipboard: Record<string, string> = { 'text/html': '<p>before</p><hr><p>after</p>', 'text/plain': 'before after' };

      element.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
        clipboardData: { getData: (type: string): string => clipboard[type] ?? '', types: Object.keys(clipboard) },
      }));
    });

    await expect(page.getByTestId('note').filter({ hasText: 'pasted HR' })).toHaveCount(1);
  });

  test('Backspace joins the next block to a React block through merge', async ({ page }) => {
    await bodyOf(page).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');

    await expect(page.getByTestId('note')).toHaveText('note one+body one');
    await expect(bodyOf(page)).toHaveCount(0);
  });

  test('a React block adds its own menu item and may refuse a delete', async ({ page }) => {
    const note = page.getByTestId('note');
    const menu = await openMenuOf(page, note);

    await menu.getByRole('menuitem', { name: 'Settings of note one' }).click();
    expect(await page.evaluate(() => (window as unknown as { lifecycle: Lifecycle }).lifecycle.clicked)).toBe(1);

    await page.keyboard.press('Escape');
    await page.mouse.move(0, 0);
    await (await openMenuOf(page, note)).locator('[data-blok-item-name=delete]:visible').click();

    await expect.poll(() => page.evaluate(() => (window as unknown as { lifecycle: Lifecycle }).lifecycle.asked)).toEqual([['note1']]);
    await expect(note).toHaveText('note one');
  });

  test('BlokView keeps styles and values of a custom renderer and follows a tick', async ({ page }) => {
    const viewOf = (checked: boolean): Record<string, unknown> => ({
      view: {
        blocks: [
          { id: 'c', type: 'list', data: { text: 'todo', style: 'checklist', checked } },
          { id: 'r', type: 'gauge', data: { html: '<progress value="3" max="10" style="color:rgb(1, 2, 3) !important;background-image:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)"></progress>' } },
        ],
      },
    });
    const view = page.getByTestId('view');

    await patch(page, viewOf(false));
    await expect(view.getByRole('checkbox')).not.toBeChecked();
    await patch(page, viewOf(true));
    await expect(view.getByRole('checkbox')).toBeChecked();

    const bar = view.getByRole('progressbar');

    await expect(bar).toHaveJSProperty('value', 3);
    await expect(bar).toHaveCSS('color', 'rgb(1, 2, 3)');
    await expect(bar).toHaveCSS('background-image', /base64,R0lGODlhAQABAAAAACw=/);
  });
});
