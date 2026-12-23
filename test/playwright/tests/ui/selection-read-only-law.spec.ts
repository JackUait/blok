import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    __copied?: Record<string, string>;
    __enterHook?: number;
  }
}

/**
 * RULES L1–L3: a read-only editor still has block selections. Arrows,
 * Shift+arrows, Escape and Cmd+A move, grow or clear them as on an editable
 * page. Every edit key does nothing to the document, Cmd+C copies, and the
 * ⋮⋮ menu offers no row that edits (Q10 keeps the menu).
 */

const HOLDER_ID = 'blok';
const SECOND_ID = 'second';
const SETTLE_MS = 250;

type Blocks = OutputData['blocks'];

const LINES: Blocks = [
  { id: 'p1', type: 'paragraph', data: { text: 'First line' } },
  { id: 'p2', type: 'paragraph', data: { text: 'Second line' } },
  { id: 'p3', type: 'paragraph', data: { text: 'Third line' } },
  { id: 'p4', type: 'paragraph', data: { text: 'Fourth line' } },
];

/** A tool with only the Enter hook, which opens an editor: read-only must never call it. */
const ENTER_ONLY_TOOL = `class EnterOnly {
  static get isReadOnlySupported() { return true; }
  constructor({ data }) { this.data = data; }
  render() { const el = document.createElement('div'); el.textContent = this.data.text; return el; }
  save() { return this.data; }
  onNavigationEnter() { window.__enterHook = (window.__enterHook ?? 0) + 1; return true; }
}`;

const mount = async (page: Page, blocks: Blocks, toolCode?: string): Promise<void> => {
  await gotoTestPage(page);
  await page.context().grantPermissions([ 'clipboard-read', 'clipboard-write' ]);
  await page.evaluate(async ({ holder, data, code }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '650px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);

    // Records what a copy or cut writes, whoever handles the event.
    // The shared page keeps its prototypes between tests, so patch once.
    if (window.__copied === undefined) {
      const original = DataTransfer.prototype.setData;

      DataTransfer.prototype.setData = function setData(format: string, value: string): void {
        if (window.__copied !== undefined) {
          window.__copied[format] = value;
        }
        original.call(this, format, value);
      };
    }
    window.__copied = {};

    // eslint-disable-next-line no-new-func, @typescript-eslint/no-unsafe-call -- a custom tool goes in as source (CLAUDE.md)
    const tools = code === null ? {} : { enterOnly: { class: new Function(`return (${code});`)() as unknown } };
    const blok = new window.Blok({ holder, readOnly: true, tools, data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks, code: toolCode ?? null });
};

const settle = async (page: Page): Promise<void> => {
  await page.evaluate((wait) => new Promise((done) => {
    setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), wait);
  }), SETTLE_MS);
};

const holder = (page: Page, id: string) => page.locator(`[data-blok-id="${id}"]`);

const selectedIds = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => el.getAttribute('data-blok-id') ?? ''));

interface Snapshot { id: string; tool: string; parent: string | null; depth: string | null; html: string; style: string | null; checked: string | null }

/** The document as the page shows it: save() refuses to run in read-only. */
const saved = (page: Page): Promise<Snapshot[]> => page.evaluate((id) =>
  Array.from(document.querySelectorAll(`#${id} [data-blok-id]`)).map((block) => {
    const content = block.querySelector('[data-blok-element-content]');
    const text = content?.querySelector('[contenteditable]');

    return {
      id: block.getAttribute('data-blok-id') ?? '',
      tool: block.getAttribute('data-blok-component') ?? '',
      parent: block.parentElement?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null,
      depth: block.getAttribute('data-blok-depth'),
      html: text?.innerHTML ?? '',
      // A block color is an inline style on this element, which innerHTML leaves out.
      style: text?.getAttribute('style') ?? null,
      checked: content?.querySelector('[data-checked]')?.getAttribute('data-checked') ?? null,
    };
  }), HOLDER_ID);

/** Puts text on the real clipboard through a real copy, so a paste has something to paste. */
const plant = async (page: Page, text: string): Promise<void> => {
  await page.evaluate((value) => {
    window.addEventListener('copy', (event) => {
      event.clipboardData?.setData('text/plain', value);
      event.preventDefault();
      event.stopImmediatePropagation();
    }, { capture: true, once: true });
  }, text);
  await page.keyboard.press('ControlOrMeta+c');
};

/** A lasso from the page margin across one block's text line. */
const lasso = async (page: Page, id: string, editor = HOLDER_ID): Promise<void> => {
  const box = await holder(page, id).locator('[data-blok-element-content]').first().boundingBox();
  const left = await page.locator(`#${editor}`).evaluate((el) => el.getBoundingClientRect().left);

  if (box === null) {
    throw new Error(`no box for ${id}`);
  }
  const y = box.y + box.height / 2;

  await page.mouse.move(left - 20, y - 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 3, y + 2, { steps: 8 });
  await page.mouse.up();
  await settle(page);
};

/** What a key does to [p2] on a read-only page (RULES L1). */
const MOVES: Array<{ key: string; expected: string[] }> = [
  { key: 'ArrowDown', expected: [ 'p3' ] },
  { key: 'ArrowUp', expected: [ 'p1' ] },
  { key: 'Shift+ArrowDown', expected: [ 'p2', 'p3' ] },
  { key: 'Shift+ArrowUp', expected: [ 'p1', 'p2' ] },
  { key: 'Escape', expected: [] },
  { key: 'ControlOrMeta+a', expected: [ 'p1', 'p2', 'p3', 'p4' ] },
];

/** Keys that would edit: on a read-only page none of them touches the document (RULES L2, L3). */
const EDITS = [
  'x',
  '/',
  'Space',
  'Enter',
  'Shift+Enter',
  'Backspace',
  'Delete',
  'Tab',
  'Shift+Tab',
  'ControlOrMeta+x',
  'ControlOrMeta+v',
  'ControlOrMeta+d',
  'ControlOrMeta+Shift+d',
  'ControlOrMeta+Shift+p',
  'ControlOrMeta+Shift+Enter',
  'ControlOrMeta+Shift+5',
  'ControlOrMeta+Shift+6',
  'ControlOrMeta+Alt+1',
  'ControlOrMeta+Shift+7',
  'ControlOrMeta+b',
  'ControlOrMeta+i',
  'ControlOrMeta+u',
  'ControlOrMeta+Shift+s',
  'ControlOrMeta+Shift+h',
  'ControlOrMeta+Shift+ArrowUp',
  'ControlOrMeta+Shift+ArrowDown',
];

test.describe('a block selection on a read-only page (RULES L1–L4)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1100, height: 800 });
  });

  test('the lasso selects a block', async ({ page }) => {
    await mount(page, LINES);
    await lasso(page, 'p2');

    expect(await selectedIds(page)).toEqual([ 'p2' ]);
  });

  for (const { key, expected } of MOVES) {
    test(`${key} moves the selection as on an editable page (L1)`, async ({ page }) => {
      await mount(page, LINES);
      await lasso(page, 'p2');
      expect(await selectedIds(page), 'the lasso selects p2').toEqual([ 'p2' ]);

      await page.keyboard.press(key);
      await settle(page);

      expect(await selectedIds(page)).toEqual(expected);
    });
  }

  test('ArrowDown after Escape selects the block it left (L1, K11)', async ({ page }) => {
    await mount(page, LINES);
    await lasso(page, 'p2');
    await page.keyboard.press('Escape');
    await settle(page);
    expect(await selectedIds(page), 'Escape clears').toEqual([]);

    await page.keyboard.press('ArrowDown');
    await settle(page);

    expect(await selectedIds(page)).toEqual([ 'p2' ]);
  });

  test('an arrow goes to the editor with the selection, not one left with a pivot (L1, K11)', async ({ page }) => {
    await mount(page, LINES);
    await page.evaluate(async (id) => {
      const host = document.createElement('div');

      host.id = id;
      host.style.width = '650px';
      host.style.margin = '40px auto';
      document.body.appendChild(host);
      const second = new window.Blok({ holder: id, readOnly: true, data: { blocks: [
        { id: 'b1', type: 'paragraph', data: { text: 'B first' } },
        { id: 'b2', type: 'paragraph', data: { text: 'B second' } },
        { id: 'b3', type: 'paragraph', data: { text: 'B third' } },
      ] } });

      await second.isReady;
    }, SECOND_ID);
    await lasso(page, 'p2');
    await page.keyboard.press('Escape');
    await settle(page);
    expect(await selectedIds(page), 'Escape clears, leaving a pivot on p2').toEqual([]);

    await lasso(page, 'b2', SECOND_ID);
    expect(await selectedIds(page), 'the lasso selects b2').toEqual([ 'b2' ]);

    await page.keyboard.press('ArrowDown');
    await settle(page);

    expect(await selectedIds(page)).toEqual([ 'b3' ]);
  });

  for (const key of EDITS) {
    test(`${key} leaves the document as it was (L2)`, async ({ page }) => {
      await mount(page, LINES);
      const before = await saved(page);

      if (key === 'ControlOrMeta+v') {
        await plant(page, 'Pasted line');
      }
      await lasso(page, 'p2');
      expect(await selectedIds(page), 'the lasso selects p2').toEqual([ 'p2' ]);
      await page.evaluate(() => {
        window.__copied = {};
      });

      await page.keyboard.press(key);
      await settle(page);

      expect(await saved(page)).toEqual(before);
      expect(await selectedIds(page), 'the selection stays').toEqual([ 'p2' ]);
      await expect(page.locator('[data-blok-testid="block-tunes-popover"][data-blok-popover-opened="true"]'), 'no menu opens').toHaveCount(0);
    });
  }

  test('Cmd+X puts nothing on the clipboard (L3)', async ({ page }) => {
    await mount(page, LINES);
    await lasso(page, 'p2');
    await page.evaluate(() => {
      window.__copied = {};
    });

    await page.keyboard.press('ControlOrMeta+x');
    await settle(page);

    expect(await page.evaluate(() => Object.keys(window.__copied ?? {}))).toEqual([]);
  });

  test('Cmd+C copies the selected block (L3)', async ({ page }) => {
    await mount(page, LINES);
    await lasso(page, 'p2');
    await page.evaluate(() => {
      window.__copied = {};
    });

    await page.keyboard.press('ControlOrMeta+c');
    await settle(page);

    expect(await page.evaluate(() => window.__copied?.['text/plain'] ?? null)).toBe('Second line');
  });

  test('Cmd+Enter opens a selected toggle; a to-do does not flip (L2)', async ({ page }) => {
    await mount(page, [
      { id: 't1', type: 'toggle', data: { text: 'A toggle', isOpen: false } },
      { id: 'c1', type: 'paragraph', data: { text: 'Inside' }, parent: 't1' },
      { id: 'd1', type: 'list', data: { text: 'A to-do', style: 'checklist', checked: false } },
    ]);
    const before = await saved(page);

    expect(before.find((block) => block.id === 'd1')?.checked, 'the to-do starts unchecked').toBe('false');
    const toggle = holder(page, 't1').locator('[data-blok-toggle-open]').first();

    await expect(toggle).toHaveAttribute('data-blok-toggle-open', 'false');
    await lasso(page, 't1');
    expect(await selectedIds(page), 'the lasso selects the toggle').toEqual([ 't1' ]);
    await page.keyboard.press('ControlOrMeta+Enter');
    await settle(page);

    await expect(toggle).toHaveAttribute('data-blok-toggle-open', 'true');

    await page.keyboard.press('Escape');
    await lasso(page, 'd1');
    expect(await selectedIds(page), 'the lasso selects the to-do').toEqual([ 'd1' ]);
    await page.keyboard.press('ControlOrMeta+Enter');
    await settle(page);

    const after = await saved(page);

    expect(after.find((block) => block.id === 'd1')?.checked).toBe(before.find((block) => block.id === 'd1')?.checked);
  });

  for (const key of [ 'ControlOrMeta+Enter', 'ControlOrMeta+Shift+Enter' ]) {
    test(`${key} never runs a tool's Enter hook, which opens its editor (L2)`, async ({ page }) => {
      await mount(page, [
        { id: 'f1', type: 'enterOnly', data: { text: 'A formula' } },
        { id: 'p1', type: 'paragraph', data: { text: 'After' } },
      ], ENTER_ONLY_TOOL);
      await page.evaluate(() => {
        window.__enterHook = 0;
      });
      await lasso(page, 'f1');
      expect(await selectedIds(page), 'the lasso selects the block').toEqual([ 'f1' ]);

      await page.keyboard.press(key);
      await settle(page);

      expect(await page.evaluate(() => window.__enterHook)).toBe(0);
    });
  }

  test('the ⋮⋮ menu on a selection offers no row that edits (L4, Q10 keeps the menu)', async ({ page }) => {
    await mount(page, LINES);
    await lasso(page, 'p2');
    await holder(page, 'p2').locator('[data-blok-element-content]').first().hover();
    const handle = page.locator('[data-blok-interface] [data-blok-testid="settings-toggler"]');

    await expect(handle).toBeVisible();
    await handle.click();
    const menu = page.getByTestId('block-tunes-popover');

    await expect(menu.getByTestId('popover-container').first()).toBeVisible();
    const rows = await menu.locator('[data-blok-testid="popover-item"]:visible').evaluateAll((items) =>
      items.map((item) => item.getAttribute('data-blok-item-name') ?? item.textContent?.trim() ?? ''));

    expect(rows).toEqual([ 'copy-link' ]);
  });
});
