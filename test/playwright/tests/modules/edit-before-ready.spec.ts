/**
 * Blocks can be edited as soon as they are drawn, before isReady. An edit made
 * then must reach the document, onChange, onSave and undo, and a page nobody
 * touched must write nothing.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

interface Told {
  changes: number;
  /** onChange calls made before isReady. */
  early: number;
  saves: number;
  lastSave: string;
}

declare global {
  interface Window {
    blokInstance?: Blok;
    told?: Told;
    /** Runs the idle callbacks held since the page opened and waits for isReady. */
    letReady?: () => Promise<void>;
  }
}

const HOLDER_ID = 'blok';
/** Longer than the write buffer and the onChange window. */
const SETTLE = 1500;

const BLOCKS: OutputBlockData[] = [
  { id: 'a', type: 'paragraph', data: { text: 'first' } },
  { id: 'b', type: 'paragraph', data: { text: 'second' } },
  { id: 'todo', type: 'list', data: { text: 'task', style: 'checklist', checked: false } },
  {
    id: 'db',
    type: 'database',
    data: {
      schema: [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        { id: 'p-done', name: 'Done', type: 'checkbox', position: 'a1' },
      ],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['p-title', 'p-done'] }],
      activeViewId: 'v1',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { 'p-title': 'Alpha', 'p-done': false } } },
];

/** Draws the blocks and stops there: the page is too busy to get ready. */
const openDrawn = async (page: Page, options: { readOnly?: boolean } = {}): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(({ holderId, blocks, readOnly }) => {
    const holder = document.createElement('div');

    holder.id = holderId;
    holder.style.cssText = 'max-width:900px;margin:40px auto 0';
    document.body.appendChild(holder);

    const real = window.requestIdleCallback.bind(window);
    const held: IdleRequestCallback[] = [];
    const told: Told = { changes: 0, early: 0, saves: 0, lastSave: '' };
    const state = { ready: false };

    window.requestIdleCallback = (callback) => held.push(callback);
    window.told = told;

    const editor = new window.Blok({
      holder,
      readOnly,
      data: { blocks },
      onChange: () => {
        told.changes += 1;
        told.early += state.ready ? 0 : 1;
      },
      onSave: (data: unknown) => {
        told.saves += 1;
        told.lastSave = JSON.stringify(data);
      },
    });

    window.blokInstance = editor;
    window.letReady = async () => {
      window.requestIdleCallback = real;
      held.splice(0).forEach((callback) => real(callback));
      await editor.isReady;
      state.ready = true;
    };
  }, { holderId: HOLDER_ID, blocks: BLOCKS, readOnly: options.readOnly === true });
  await expect(page.locator('[data-blok-id="a"]')).toBeVisible();
  await expect(page.locator('[data-row-id="r1"] [data-property-id="p-done"]').first()).toBeVisible();
};

const letReady = async (page: Page): Promise<void> => {
  await page.evaluate(() => window.letReady?.());
  await page.evaluate((ms) => new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  }), SETTLE);
};

/** The shared document, which other people and undo read. Never save(): it reads the page. */
const documentOf = (page: Page): Promise<string> => page.evaluate(() => {
  const { module } = window.blokInstance as unknown as { module: { yjsManager: { toJSON: () => unknown } } };

  return JSON.stringify(module.yjsManager.toJSON());
});

const told = (page: Page): Promise<Told> => page.evaluate(() => window.told ?? { changes: -1, early: -1, saves: -1, lastSave: '' });
const canUndo = (page: Page): Promise<boolean> => page.evaluate(() => window.blokInstance?.history.canUndo() ?? false);
const text = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

const caretAtEnd = async (page: Page, id: string): Promise<void> => {
  await text(page, id).click();
  await page.keyboard.press('End');
};

/** Everyone an edit must reach. onChange must wait until the editor is ready. */
const KEPT = { inDocument: true, onChange: true, onChangeBeforeReady: false, onSave: true, inSavedData: true };

const whereIs = async (page: Page, written: RegExp): Promise<typeof KEPT> => {
  const heard = await told(page);

  return {
    inDocument: written.test(await documentOf(page)),
    onChange: heard.changes > 0,
    onChangeBeforeReady: heard.early > 0,
    onSave: heard.saves > 0,
    inSavedData: written.test(heard.lastSave),
  };
};

// Every edit stamps its block, and the page was opened without stamps.
const SILENT = { stampedBlock: false, changes: 0, saves: 0, undoStep: false };

const traces = async (page: Page): Promise<typeof SILENT> => {
  const { changes, saves } = await told(page);

  return { stampedBlock: (await documentOf(page)).includes('lastEditedAt'), changes, saves, undoStep: await canUndo(page) };
};

test.beforeAll(ensureBlokBundleBuilt);

test.describe('an edit made before the editor is ready', () => {
  test('typing is kept, and one undo removes it', async ({ page }) => {
    await openDrawn(page);
    await caretAtEnd(page, 'a');
    await page.keyboard.type(' typed');
    await letReady(page);

    expect(await whereIs(page, /typed/)).toEqual(KEPT);
    expect(await documentOf(page)).toContain('lastEditedAt');
    await caretAtEnd(page, 'a');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(text(page, 'a')).toHaveText('first');
    await expect.poll(() => documentOf(page)).not.toContain('typed');
    expect(await canUndo(page)).toBe(false);
  });

  test('pasted text is kept', async ({ page }) => {
    await openDrawn(page);
    await caretAtEnd(page, 'a');
    await page.evaluate(() => {
      const clipboardData = new DataTransfer();

      clipboardData.setData('text/plain', ' pasted');
      document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    await expect(text(page, 'a')).toContainText('pasted');
    await letReady(page);

    expect(await whereIs(page, /pasted/)).toEqual(KEPT);
  });

  test('Enter and typing in the new block are kept', async ({ page }) => {
    await openDrawn(page);
    await caretAtEnd(page, 'a');
    await page.keyboard.press('Enter');
    await page.keyboard.type('newline');
    await letReady(page);

    expect(await whereIs(page, /"first"[^]*newline/)).toEqual(KEPT);
  });

  test('several pasted blocks and typing after them are kept', async ({ page }) => {
    await openDrawn(page);
    await caretAtEnd(page, 'b');
    await page.evaluate(() => {
      const clipboardData = new DataTransfer();

      clipboardData.setData('text/html', '<p>part one</p><h2>part two</h2><p>part three</p>');
      clipboardData.setData('text/plain', 'part one\n\npart two\n\npart three');
      document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    await expect(page.getByText('part three')).toBeVisible();
    await page.keyboard.type(' more');
    await expect(page.getByText('part three more')).toBeVisible();
    await letReady(page);

    expect(await whereIs(page, /part one[^]*part two[^]*part three more/)).toEqual(KEPT);
  });

  test('Backspace that joins two blocks is kept, with the typing after it', async ({ page }) => {
    await openDrawn(page);
    await text(page, 'b').click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await expect(text(page, 'a')).toHaveText('firstsecond');
    await page.keyboard.type('+');
    await expect(text(page, 'a')).toHaveText('first+second');
    await letReady(page);

    expect(await whereIs(page, /first\+second/)).toEqual(KEPT);
    expect(await documentOf(page)).not.toContain('"id":"b"');
  });

  test('bold from the keyboard is kept', async ({ page }) => {
    await openDrawn(page);
    await caretAtEnd(page, 'a');
    await page.keyboard.press('Shift+Home');
    await page.keyboard.press('ControlOrMeta+b');
    await letReady(page);

    expect(await whereIs(page, /bold|<b>|<strong>/)).toEqual(KEPT);
  });

  test('a ticked to-do is kept', async ({ page }) => {
    await openDrawn(page);
    await page.locator('[data-blok-id="todo"]').getByRole('checkbox').click();
    await letReady(page);

    expect(await whereIs(page, /"checked":true/)).toEqual(KEPT);
  });

  test('a ticked database cell is kept', async ({ page }) => {
    await openDrawn(page);
    await page.locator('[data-row-id="r1"] [data-property-id="p-done"]').first().click();
    await letReady(page);

    expect(await whereIs(page, /"p-done":true/)).toEqual(KEPT);
    // The cell writes itself, so telling the host must not write it again as another step.
    await page.evaluate(() => window.blokInstance?.history.undo());
    await expect.poll(() => documentOf(page)).not.toContain('"p-done":true');
    expect(await canUndo(page)).toBe(false);
  });

  test('composed text is kept', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium can compose from a test');
    await openDrawn(page);
    await caretAtEnd(page, 'a');
    const session = await page.context().newCDPSession(page);

    await session.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
    await session.send('Input.insertText', { text: '日本' });
    await letReady(page);

    expect(await whereIs(page, /日本/)).toEqual(KEPT);
  });

  test('text put in without a key is kept when the page hears an input event', async ({ page }) => {
    await openDrawn(page);
    await text(page, 'a').evaluate((element) => {
      element.replaceChildren('by extension');
      // eslint-disable-next-line internal-playwright/no-direct-event-dispatch -- extensions change the text and send only this
      element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
    });
    await letReady(page);

    expect(await whereIs(page, /by extension/)).toEqual(KEPT);
  });
});

test.describe('a page nobody edited before it was ready', () => {
  test('writes and reports nothing', async ({ page }) => {
    await openDrawn(page);
    await letReady(page);

    expect(await traces(page)).toEqual(SILENT);
  });

  test('writes and reports nothing after a click that changed nothing', async ({ page }) => {
    await openDrawn(page);
    await text(page, 'a').click();
    await letReady(page);

    expect(await traces(page)).toEqual(SILENT);
  });

  test('writes nothing for a block that redraws itself next to a touched one', async ({ page }) => {
    await openDrawn(page);
    await text(page, 'a').click();
    await text(page, 'b').evaluate((element) => {
      element.replaceChildren('redrawn');
    });
    await letReady(page);

    expect.soft(await documentOf(page)).not.toContain('redrawn');
    expect(await traces(page)).toEqual(SILENT);
  });

  test('writes and reports nothing in read-only', async ({ page }) => {
    await openDrawn(page, { readOnly: true });
    await page.locator('[data-blok-id="a"]').click();
    await page.keyboard.type('x');
    await letReady(page);

    expect(await traces(page)).toEqual(SILENT);
  });
});

/** Which events each way of putting text in sends. The fix hears beforeinput, composition and input. */
test('dictation and extensions reach the editor as expected events', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'uses the Chromium protocol');
  await openDrawn(page);
  const heardBy = async (put: () => Promise<unknown>): Promise<string[]> => {
    await caretAtEnd(page, 'a');
    await page.evaluate(() => {
      const heard: string[] = [];

      Object.assign(window, { heard });
      ['keydown', 'beforeinput', 'compositionstart', 'input', 'paste'].forEach((type) =>
        window.addEventListener(type, () => heard.push(type), { capture: true }));
    });
    await put();

    return page.evaluate(() => [...new Set((window as unknown as { heard: string[] }).heard)]);
  };

  const session = await page.context().newCDPSession(page);

  // The browser's own path for dictation, emoji panels and text services.
  expect.soft(await heardBy(() => session.send('Input.insertText', { text: ' said' }))).toEqual(['beforeinput', 'input']);
  // What many extensions call.
  expect.soft(await heardBy(() => page.evaluate(() => document.execCommand('insertText', false, ' put')))).toContain('input');
  expect.soft(await heardBy(() => text(page, 'a').evaluate((element) => {
    element.replaceChildren('set');
  }))).toEqual([]);
});
