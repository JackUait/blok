import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set([
  "CONT-14 API delete of a closed toggle with children (top)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Area CONT, part 1 (Chromium half): keyboard, paste and markdown gestures on
 * toggles, toggle headings, headings and paragraphs, in the containers they
 * can live in. Each must undo to the exact document before it.
 */

type Block = Record<string, unknown> & { id: string; parent?: string };
type Saved = Array<{ id: string; type: string; parent?: string; content?: string[]; data: Record<string, unknown> }>;

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const OUT = P('out', 'outside');

/** Puts `blocks` (roots get the parent) inside the container `ctx`, with a root block `out` after. */
const place = (ctx: string, blocks: Block[]): Block[] => {
  const rootIds = blocks.filter(bl => bl.parent === undefined).map(bl => bl.id);
  const inBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'box' } : bl));

  switch (ctx) {
    case 'top':
      return [...blocks, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'header-toggle':
      return [{ id: 'box', type: 'header', data: { text: 'Section', level: 2, isToggleable: true, isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: rootIds }, ...inBox, OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: rootIds },
        ...inBox,
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'tab':
      return [
        { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
        { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: rootIds },
        ...inBox,
        { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 'tab2'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

const TOGGLE = (isOpen: boolean, text = 'Title'): Block[] => [
  { id: 'tg', type: 'toggle', data: { text, isOpen }, content: ['k1'] },
  P('k1', 'kid', 'tg'),
];
const TOGGLE_HEADING = (isOpen: boolean, text = 'Heading'): Block[] => [
  { id: 'th', type: 'header', data: { text, level: 2, isToggleable: true, isOpen }, content: ['k1'] },
  P('k1', 'kid', 'th'),
];

const editable = (page: Page, id: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

/** Puts the caret in block `id`'s first editable at `offset` characters, or at the end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  await editable(page, id).click();
  await page.evaluate(({ blockId, at }) => {
    const el = document.querySelector(`[data-blok-id="${blockId}"] [contenteditable="true"]`);
    const text = el?.firstChild;

    if (el === null || text === null || text === undefined) {
      return;
    }
    const range = document.createRange();
    const length = text.textContent?.length ?? 0;

    range.setStart(text, at === null ? length : Math.min(at, length));
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, { blockId: id, at: offset ?? null });
  await pause(page, 100);
};

const paste = (page: Page, payload: Record<string, string>): Promise<void> => page.evaluate((data) => {
  const transfer = new DataTransfer();

  for (const [format, value] of Object.entries(data)) {
    transfer.setData(format, value);
  }
  (document.activeElement ?? document.body).dispatchEvent(
    new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer })
  );
}, payload);

const saved = (after: { saved: unknown }): Saved => after.saved as Saved;
/** Saved text is a string or a list of runs; this reads either as plain text. */
const textOf = (block: Saved[number] | undefined): string => {
  const text = block?.data.text;

  if (typeof text === 'string') {
    return text;
  }

  const runs: unknown[] = Array.isArray(text) ? text : [];

  return runs.map(run => (run as { text?: unknown }).text).filter((t): t is string => typeof t === 'string').join('');
};
const byId = (after: { saved: unknown }, id: string): Saved[number] | undefined => saved(after).find(bl => bl.id === id);

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const TUNES_POPOVER = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';

const ALL5 = ['top', 'toggle', 'callout', 'column', 'tab'];

test.describe('CONT part 1: toggle and heading gestures undo exactly (e2e)', () => {
  for (const ctx of ALL5) {
    test(`CONT-3 Enter at the end of an open toggle title adds a first child (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, TOGGLE(true)) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'tg');
        await page.keyboard.press('Enter');
      });

      expect(byId(after, 'tg')?.content).toHaveLength(2);
    });

    test(`CONT-4 Enter in the middle of a toggle title splits it (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, TOGGLE(true)) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'tg', 2);
        await page.keyboard.press('Enter');
      });

      expect(saved(after).filter(bl => bl.type === 'toggle' && bl.id !== 'box')).toHaveLength(2);
    });

    test(`CONT-5 Enter at the start of a toggle title adds an empty block above (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, TOGGLE(true)) as never);
      const { after, before } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'tg', 0);
        await page.keyboard.press('Enter');
      });

      expect(saved(after)).toHaveLength(saved(before).length + 1);
    });

    test(`CONT-7 Backspace at the start of a toggle title turns it into a paragraph (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, TOGGLE(true)) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'tg', 0);
        await page.keyboard.press('Backspace');
      });

      expect(saved(after).find(bl => textOf(bl) === 'Title')?.type).toBe('paragraph');
    });

    test(`CONT-12 paste a details element makes a toggle (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pe', '')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pe');
        await paste(page, { 'text/html': '<details><summary>T</summary>x</details>', 'text/plain': 'T x' });
      });

      expect(saved(after).some(bl => bl.type === 'toggle' && textOf(bl) === 'T')).toBe(true);
    });

    test(`CONT-13 "> " in an empty paragraph makes a toggle (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pe', '')]) as never);
      // The conversion, then the typed marker: two steps by design.
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pe');
        await page.keyboard.type('> ');
      }, { steps: 2 });

      expect(saved(after).some(bl => bl.type === 'toggle' && bl.id !== 'box')).toBe(true);
    });

    test(`CONT-27 "## " in an empty paragraph makes a heading (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pe', '')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pe');
        await page.keyboard.type('## ');
      }, { steps: 2 });

      expect(saved(after).find(bl => bl.type === 'header')?.data.level).toBe(2);
    });

    test(`CONT-28 Backspace at the start of a paragraph merges it into the heading above (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [{ id: 'hx', type: 'header', data: { text: 'Head', level: 2 } }, P('pn', 'next')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pn', 0);
        await page.keyboard.press('Backspace');
      });

      expect(textOf(byId(after, 'hx'))).toBe('Headnext');
    });

    test(`CONT-33 Backspace at the start of a paragraph merges it into the paragraph above (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pa', 'first'), P('pn', 'next')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pn', 0);
        await page.keyboard.press('Backspace');
      });

      expect(textOf(byId(after, 'pa'))).toBe('firstnext');
    });

    test(`CONT-30 paste an h2 with an id makes a heading with an anchor (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pe', '')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pe');
        await paste(page, { 'text/html': '<h2 id="sec">Title</h2>', 'text/plain': 'Title' });
      });

      expect(textOf(saved(after).find(bl => bl.type === 'header'))).toBe('Title');
      expect(saved(after).find(bl => bl.type === 'header')?.data.anchor).toBe('sec');
    });
  }

  for (const ctx of ['top', 'toggle']) {
    test(`CONT-6 Enter at the end of a closed toggle title makes a new toggle (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, TOGGLE(false)) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'tg');
        await page.keyboard.press('Enter');
      });

      expect(saved(after).filter(bl => bl.type === 'toggle' && bl.id !== 'box')).toHaveLength(2);
    });

    test(`CONT-11 Backspace at the start of a paragraph merges it into a closed toggle above (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [{ id: 'tg', type: 'toggle', data: { text: 'Title', isOpen: false }, content: [] }, P('pn', 'next')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pn', 0);
        await page.keyboard.press('Backspace');
      });

      expect(textOf(byId(after, 'tg'))).toBe('Titlenext');
    });
  }

  test('CONT-14 API delete of a closed toggle with children (top)', async ({ page }) => {
    await mountExact(page, place('top', TOGGLE(false)) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        const blocks = window.blokInstance?.blocks;

        await blocks?.delete(blocks.getBlockIndex('tg'));
      });
    }, { via: 'api' });

    expect(byId(after, 'tg')).toBeUndefined();
  });

  test('CONT-14 block menu Delete of a closed toggle with children (top)', async ({ page }) => {
    await mountExact(page, place('top', TOGGLE(false)) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'tg');
      await page.locator('[data-blok-id="tg"] [data-blok-element-content]').first().hover();
      await page.locator(HANDLE).click();
      await expect(page.locator(TUNES_POPOVER)).toBeVisible();
      await page.locator(`${TUNES_POPOVER} [data-blok-testid="popover-item"][data-blok-item-name="delete"]`).click();
    });

    expect(byId(after, 'tg')).toBeUndefined();
  });

  for (const ctx of ['top', 'header-toggle', 'toggle', 'callout', 'column', 'tab']) {
    test(`CONT-15 Enter at the end of an open toggle heading adds a last child (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, TOGGLE_HEADING(true)) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'th');
        await page.keyboard.press('Enter');
      });

      expect(byId(after, 'th')?.content?.[0]).toBe('k1');
      expect(byId(after, 'th')?.content).toHaveLength(2);
    });
  }

  for (const ctx of ['top', 'header-toggle']) {
    test(`CONT-16 Enter at the end of a closed toggle heading adds a sibling after it (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, TOGGLE_HEADING(false)) as never);
      const { after, before } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'th');
        await page.keyboard.press('Enter');
      });

      expect(saved(after)).toHaveLength(saved(before).length + 1);
      expect(byId(after, 'th')?.content).toEqual(['k1']);
    });

    test(`CONT-18 Enter at the start of a toggle heading adds an empty block above (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, TOGGLE_HEADING(true)) as never);
      const { after, before } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'th', 0);
        await page.keyboard.press('Enter');
      });

      expect(saved(after)).toHaveLength(saved(before).length + 1);
    });
  }

  for (const ctx of ['top', 'header-toggle', 'column']) {
    test(`CONT-17 Enter in the middle of a toggle heading splits it (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, TOGGLE_HEADING(true)) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'th', 3);
        await page.keyboard.press('Enter');
      });

      expect(saved(after).filter(bl => bl.type === 'header' && bl.id !== 'box')).toHaveLength(2);
    });

    test(`CONT-19 Backspace in an empty toggle heading makes a plain heading (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, TOGGLE_HEADING(true, '')) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'th', 0);
        await page.keyboard.press('Backspace');
      });

      expect(saved(after).find(bl => bl.type === 'header' && bl.id !== 'box')?.data.isToggleable).not.toBe(true);
    });
  }

  for (const ctx of ['top', 'toggle', 'column']) {
    test(`CONT-21 ">## " in an empty paragraph makes a toggle heading (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pe', '')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pe');
        await page.keyboard.type('>## ');
      }, { steps: 2 });

      expect(saved(after).find(bl => bl.type === 'header')?.data).toMatchObject({ level: 2, isToggleable: true });
    });
  }

  for (const ctx of ['top', 'column']) {
    test(`CONT-29 Delete at the end of a paragraph joins the heading below (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pn', 'para'), { id: 'hx', type: 'header', data: { text: 'Head', level: 2 } }]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pn');
        await page.keyboard.press('Delete');
      });

      expect(byId(after, 'hx')).toBeUndefined();
    });

    test(`CONT-34 Backspace empties a paragraph (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pn', 'x'), P('p2', 'after')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pn');
        await page.keyboard.press('Backspace');
      });

      expect(textOf(byId(after, 'pn'))).toBe('');
    });
  }

  test('CONT-34 Backspace empties a quote (top)', async ({ page }) => {
    await mountExact(page, place('top', [{ id: 'qq', type: 'quote', data: { text: 'x' } }, P('p2', 'after')]) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'qq');
      await page.keyboard.press('Backspace');
    });

    expect(textOf(byId(after, 'qq'))).toBe('');
  });
});
