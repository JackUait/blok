import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    __copied?: Record<string, string>;
  }
}

/**
 * RULES K1: what a key does on a block selection depends only on the selected
 * set, never on how the selection was made.
 *
 * Each case makes a selection one way, presses one key, and compares the
 * saved document, the selected blocks, the caret and the clipboard with the
 * same key pressed on the same set made by Escape (the reference path).
 * A case that Blok fails today is listed in PENDING with the RULES id it waits
 * on: it runs as `test.fail()`, so the lane that fixes it must delete its line.
 */

const HOLDER_ID = 'blok';
const SETTLE_MS = 250;

type Blocks = OutputData['blocks'];

const PARAGRAPHS: Blocks = [
  { id: 'p1', type: 'paragraph', data: { text: 'First line' } },
  { id: 'p2', type: 'paragraph', data: { text: 'Second line' } },
  { id: 'p3', type: 'paragraph', data: { text: 'Third line' } },
];

/** The same three lines with p2 on top: the drop origin drags it back under p1. */
const P2_FIRST: Blocks = [ PARAGRAPHS[1], PARAGRAPHS[0], PARAGRAPHS[2] ];

type Origin =
  | 'handle'
  | 'lasso'
  | 'shift-arrow'
  | 'shift-click'
  | 'cmd-a'
  | 'box-click'
  | 'drop';

/** One set per origin: [p2] where the origin makes one block, [p2, p3] where it makes a range. */
const SET_OF: Record<Origin, string[]> = {
  handle: [ 'p2' ],
  lasso: [ 'p2' ],
  'cmd-a': [ 'p2' ],
  'box-click': [ 'p2' ],
  drop: [ 'p2' ],
  'shift-arrow': [ 'p2', 'p3' ],
  'shift-click': [ 'p2', 'p3' ],
};

const KEYS = [ 'x', 'Enter', 'Backspace', 'Tab', 'ArrowDown', 'Shift+ArrowDown', 'ControlOrMeta+c', 'ControlOrMeta+d' ] as const;

type Key = typeof KEYS[number];

/** Origins that do not make their set today, with the RULES id each waits on. */
const ORIGIN_PENDING: Partial<Record<Origin, string>> = { 'box-click': 'E2' };

/**
 * Cases Blok fails today, keyed `origin | key`, with the RULES id each waits on.
 * K1: the result differs from the reference. E2: the origin makes no selection yet.
 * Delete a line when its lane lands; never add one to hide a new failure.
 */
const PENDING: Partial<Record<`${Origin} | ${Key}`, string>> = {
  'handle | x': 'K1',
  'handle | Enter': 'K1',
  'lasso | x': 'K1',
  'lasso | Enter': 'K1',
  'lasso | ArrowDown': 'K1',
  'lasso | Shift+ArrowDown': 'K1',
  'shift-arrow | x': 'K1',
  'shift-arrow | Enter': 'K1',
  'shift-arrow | ArrowDown': 'K1',
  'shift-arrow | ControlOrMeta+d': 'K1',
  'shift-click | x': 'K1',
  'shift-click | Enter': 'K1',
  'shift-click | ArrowDown': 'K1',
  'shift-click | ControlOrMeta+d': 'K1',
  'cmd-a | x': 'K1',
  'cmd-a | Tab': 'K1',
  'cmd-a | ControlOrMeta+c': 'K1',
  'cmd-a | ControlOrMeta+d': 'K1',
  'drop | x': 'K1',
  'drop | Enter': 'K1',
  'box-click | x': 'E2',
  'box-click | Enter': 'E2',
  'box-click | Backspace': 'E2',
  'box-click | Tab': 'E2',
  'box-click | ArrowDown': 'E2',
  'box-click | Shift+ArrowDown': 'E2',
  'box-click | ControlOrMeta+c': 'E2',
  'box-click | ControlOrMeta+d': 'E2',
};

const mount = async (page: Page, blocks: Blocks): Promise<void> => {
  await page.evaluate(async ({ holder, data }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '650px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);

    // Records what a copy writes, whoever handles the event.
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

    const blok = new window.Blok({ holder, data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks });
};

const settle = async (page: Page): Promise<void> => {
  await page.evaluate((wait) => new Promise((done) => {
    setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), wait);
  }), SETTLE_MS);
};

const holder = (page: Page, id: string) => page.locator(`[data-blok-id="${id}"]`);
const input = (page: Page, id: string) => holder(page, id).locator('[contenteditable="true"]').first();

const selectedIds = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => el.getAttribute('data-blok-id') ?? ''));

/** Puts the caret at the end of a block's text with a real click. */
const caretAtEnd = async (page: Page, id: string): Promise<void> => {
  await input(page, id).click();
  await page.keyboard.press('End');
};

const textMiddle = async (page: Page, id: string): Promise<{ x: number; y: number }> => {
  const box = await input(page, id).boundingBox();

  if (box === null) {
    throw new Error(`no text box for ${id}`);
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const hoverHandle = async (page: Page, id: string) => {
  await input(page, id).hover();
  const handle = page.locator('[data-blok-interface] [data-blok-testid="settings-toggler"]');

  await expect(handle).toBeVisible();

  return handle;
};

/** The reference: Escape from a caret, then Shift+ArrowDown for a two-block set. */
const byEscape = async (page: Page, set: string[]): Promise<void> => {
  await caretAtEnd(page, 'p2');
  await page.keyboard.press('Escape');
  if (set.length === 2) {
    await page.keyboard.press('Shift+ArrowDown');
  }
};

const ORIGINS: Record<Origin, { doc: Blocks; make: (page: Page) => Promise<void> }> = {
  handle: {
    doc: PARAGRAPHS,
    make: async (page) => {
      await (await hoverHandle(page, 'p2')).click();
      const menu = page.getByTestId('block-tunes-popover').getByTestId('popover-container').first();

      await expect(menu).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    },
  },
  lasso: {
    doc: PARAGRAPHS,
    make: async (page) => {
      const { x, y } = await textMiddle(page, 'p2');
      const left = await page.locator(`#${HOLDER_ID}`).evaluate((el) => el.getBoundingClientRect().left);

      // From the page margin left of the editor, across p2's text line only.
      await page.mouse.move(left - 20, y - 2);
      await page.mouse.down();
      await page.mouse.move(x, y + 2, { steps: 8 });
      await page.mouse.up();
    },
  },
  'shift-arrow': {
    doc: PARAGRAPHS,
    make: async (page) => {
      await caretAtEnd(page, 'p2');
      await page.keyboard.press('Shift+ArrowDown');
    },
  },
  'shift-click': {
    doc: PARAGRAPHS,
    make: async (page) => {
      await caretAtEnd(page, 'p2');
      await input(page, 'p3').click({ modifiers: [ 'Shift' ] });
    },
  },
  'cmd-a': {
    doc: PARAGRAPHS,
    make: async (page) => {
      // Stage one selects the text, stage two the block.
      await caretAtEnd(page, 'p2');
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('ControlOrMeta+a');
    },
  },
  'box-click': {
    doc: PARAGRAPHS,
    make: async (page) => {
      // RULES E2: the holder's space above the text line is the block's box.
      const { x } = await textMiddle(page, 'p2');
      const y = await holder(page, 'p2').evaluate((el) => {
        const top = el.getBoundingClientRect().top;
        const content = el.querySelector('[data-blok-element-content]')?.getBoundingClientRect().top ?? top;

        return (top + content) / 2;
      });

      await page.mouse.click(x, y);
    },
  },
  drop: {
    doc: P2_FIRST,
    make: async (page) => {
      const handle = await hoverHandle(page, 'p2');
      const from = await handle.boundingBox();
      const target = await holder(page, 'p1').boundingBox();

      if (from === null || target === null) {
        throw new Error('no handle or target box');
      }
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(target.x + 60, target.y + target.height * 0.8, { steps: 12 });
      await page.mouse.up();
    },
  },
};

/** What a key left behind: the document, the selection, the caret and the clipboard, with new ids numbered in order. */
const outcome = async (page: Page): Promise<unknown> => page.evaluate(async () => {
  const saved = await window.blokInstance?.save();
  const blocks = saved?.blocks ?? [];
  const known = new Set([ 'p1', 'p2', 'p3' ]);
  const fresh = new Map<string, string>();
  const name = (id: string | undefined): string | undefined => {
    if (id === undefined || known.has(id)) {
      return id;
    }
    if (!fresh.has(id)) {
      fresh.set(id, `new${fresh.size + 1}`);
    }

    return fresh.get(id);
  };
  const doc = blocks.map((block) => ({
    id: name(block.id),
    type: block.type,
    data: block.data,
    parent: name(block.parent),
    content: block.content?.map((child) => name(child)),
  }));
  const selected = Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => name(el.getAttribute('data-blok-id') ?? ''));
  const active = document.activeElement;
  const selection = window.getSelection();
  const editable = active instanceof HTMLElement && active.isContentEditable ? active : null;
  const caretBlock = editable?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? undefined;
  const caret = editable !== null && selection !== null && selection.rangeCount > 0 && editable.contains(selection.anchorNode)
    ? (() => {
      const before = document.createRange();

      before.selectNodeContents(editable);
      before.setEnd(selection.anchorNode ?? editable, selection.anchorOffset);

      return { block: name(caretBlock), offset: before.toString().length, collapsed: selection.isCollapsed };
    })()
    : null;
  const copied = window.__copied ?? {};

  return { doc, selected, caret, clipboard: { types: Object.keys(copied).sort(), text: copied['text/plain'] ?? null } };
});

const run = async (page: Page, doc: Blocks, make: (page: Page) => Promise<void>, set: string[], key: Key): Promise<unknown> => {
  await gotoTestPage(page);
  await mount(page, doc);
  await make(page);
  await settle(page);
  expect(await selectedIds(page), 'the origin selects the set').toEqual(set);
  await page.evaluate(() => {
    window.__copied = {};
  });
  await page.keyboard.press(key);
  await settle(page);

  return outcome(page);
};

test.describe('a key on a block selection does the same whatever made the selection (RULES K1)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1100, height: 800 });
  });

  // Never marked failing for a key's sake: a key case may only fail for a K1 reason.
  for (const origin of Object.keys(ORIGINS) as Origin[]) {
    const pending = ORIGIN_PENDING[origin];

    test(`${origin} selects ${SET_OF[origin].join(' and ')}${pending === undefined ? '' : ` (waits on ${pending})`}`, async ({ page }) => {
      test.fail(pending !== undefined, `RULES ${pending ?? ''}`);
      test.setTimeout(90_000);
      await gotoTestPage(page);
      await mount(page, ORIGINS[origin].doc);
      await ORIGINS[origin].make(page);
      await settle(page);

      expect(await selectedIds(page)).toEqual(SET_OF[origin]);
    });
  }

  test('the reference path selects each set', async ({ page }) => {
    test.setTimeout(90_000);
    for (const set of [ [ 'p2' ], [ 'p2', 'p3' ] ]) {
      await gotoTestPage(page);
      await mount(page, PARAGRAPHS);
      await byEscape(page, set);
      await settle(page);

      expect(await selectedIds(page)).toEqual(set);
    }
  });

  for (const origin of Object.keys(ORIGINS) as Origin[]) {
    for (const key of KEYS) {
      const pending = PENDING[`${origin} | ${key}`];

      test(`${origin} then ${key}${pending === undefined ? '' : ` (waits on ${pending})`}`, async ({ page }) => {
        test.fail(pending !== undefined, `RULES ${pending ?? ''}`);
        test.setTimeout(90_000);
        const set = SET_OF[origin];
        const expected = await run(page, PARAGRAPHS, (p) => byEscape(p, set), set, key);
        const actual = await run(page, ORIGINS[origin].doc, ORIGINS[origin].make, set, key);

        expect(actual).toEqual(expected);
      });
    }
  }
});
