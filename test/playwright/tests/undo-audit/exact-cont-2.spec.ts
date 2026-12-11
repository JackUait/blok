import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set([
  "CONT-41 Cmd/Ctrl+Enter checks a to-do in place (column)",
  "CONT-41 Cmd/Ctrl+Enter checks a to-do in place (top)",
  "CONT-57 drag a list item right nests it under the item above (list-nested)",
  "CONT-57 drag a list item right nests it under the item above (top)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Area CONT, part 2 (Chromium half): keyboard, paste, markdown, toolbox and
 * drag gestures on quotes, lists and callouts, in the containers they can
 * live in. Each must undo to the exact document before it.
 */

type Block = Record<string, unknown> & { id: string; parent?: string };
type Saved = Array<{ id: string; type: string; parent?: string; content?: string[]; data: Record<string, unknown> }>;

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const L = (id: string, text: string, extra: Record<string, unknown> = {}, parent?: string, content?: string[]): Block =>
  ({
    id,
    type: 'list',
    data: { text, style: 'unordered', ...extra },
    ...(parent === undefined ? {} : { parent }),
    ...(content === undefined ? {} : { content }),
  });

const Q = (id: string, text: string): Block => ({ id, type: 'quote', data: { text, size: 'default' } });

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
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: rootIds }, ...inBox, OUT];
    case 'list-nested':
      return [{ id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: rootIds }, ...inBox, OUT];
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
    case 'table-cell': {
      const tableInBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'tbl' } : bl));
      const others = [P('c01', 'B1', 'tbl'), P('c10', 'A2', 'tbl'), P('c11', 'B2', 'tbl')];
      const content = [
        [{ blocks: rootIds, id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
        [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
      ];

      return [
        P('before', 'before'),
        {
          id: 'tbl',
          type: 'table',
          data: { withHeadings: false, withHeadingColumn: false, content },
          content: [...rootIds, ...others.map(o => o.id)],
        },
        ...tableInBox,
        ...others,
        OUT,
      ];
    }
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

const editable = (page: Page, id: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

/** Puts the caret in block `id`'s own first editable at `offset` characters, or at the end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  await editable(page, id).click();
  await page.evaluate(({ blockId, at }) => {
    const el = document.querySelector(`[data-blok-id="${blockId}"] [contenteditable="true"]`);

    if (el === null) {
      return;
    }
    const text = el.firstChild;
    const range = document.createRange();

    if (text === null) {
      range.setStart(el, 0);
    } else {
      const length = text.textContent?.length ?? 0;

      range.setStart(text, at === null ? length : Math.min(at, length));
    }
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, { blockId: id, at: offset ?? null });
  await pause(page, 100);
};

/** Selects all of block `id`'s own text. */
const selectAllIn = async (page: Page, id: string): Promise<void> => {
  await editable(page, id).click();
  await page.evaluate((blockId) => {
    const el = document.querySelector(`[data-blok-id="${blockId}"] [contenteditable="true"]`);

    if (el === null) {
      return;
    }
    const range = document.createRange();

    range.selectNodeContents(el);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, id);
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
const depthOf = (block: Saved[number] | undefined): number => Number(block?.data.depth ?? 0);

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const INDENT_PER_LEVEL = 27;

const ALL5 = ['top', 'toggle', 'callout', 'column', 'tab'];

test.describe('CONT part 2: quote, list and callout gestures undo exactly (e2e)', () => {
  for (const ctx of ['top', 'column']) {
    test(`CONT-36 '" ' in an empty paragraph makes a quote (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pe', '')]) as never);
      // The conversion, then the typed marker: two steps by design.
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pe');
        await page.keyboard.type('" ');
      }, { steps: 2 });

      expect(saved(after).some(bl => bl.type === 'quote')).toBe(true);
    });

    test(`CONT-37 Backspace at the start of a paragraph merges it into the quote above (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [Q('qq', 'Said'), P('pn', 'next')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pn', 0);
        await page.keyboard.press('Backspace');
      });

      expect(textOf(byId(after, 'qq'))).toBe('Saidnext');
    });

    test(`CONT-37 Enter in the middle of a quote splits it (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [Q('qq', 'Saidthat')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'qq', 4);
        await page.keyboard.press('Enter');
      });

      expect(textOf(byId(after, 'qq'))).toBe('Said');
    });
  }

  test('CONT-38 paste a blockquote makes a quote (top)', async ({ page }) => {
    await mountExact(page, place('top', [P('pe', '')]) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'pe');
      await paste(page, { 'text/html': '<blockquote>Q</blockquote>', 'text/plain': 'Q' });
    });

    expect(textOf(saved(after).find(bl => bl.type === 'quote'))).toBe('Q');
  });

  for (const ctx of ['top', 'table-cell']) {
    test(`CONT-40 click a checklist checkbox (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [L('l', 'Task', { style: 'checklist' })]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-id="l"] input[type="checkbox"]').first().click();
      });

      expect(byId(after, 'l')?.data.checked).toBe(true);
    });
  }

  for (const ctx of ['top', 'column']) {
    test(`CONT-60 callout emoji pick from the built-in picker (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [
        { id: 'co', type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null }, content: ['ck'] },
        P('ck', 'body', 'co'),
      ]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-id="co"] [data-blok-testid="callout-emoji-btn"]').first().click();
        const picker = page.getByRole('dialog', { name: 'Edit icon' });

        await expect(picker).toBeVisible();
        await picker.getByRole('searchbox').fill('fire');
        await picker.locator('[data-emoji-native="🔥"]').first().click();
      });

      expect(byId(after, 'co')?.data.emoji).toBe('🔥');
    });
  }

  test('CONT-61 callout emoji removed from the built-in picker (top)', async ({ page }) => {
    await mountExact(page, place('top', [
      { id: 'co', type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null }, content: ['ck'] },
      P('ck', 'body', 'co'),
    ]) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-id="co"] [data-blok-testid="callout-emoji-btn"]').first().click();
      const picker = page.getByRole('dialog', { name: 'Edit icon' });

      await expect(picker).toBeVisible();
      await picker.locator('[data-emoji-picker-remove]').click();
    });

    expect(byId(after, 'co')?.data.emoji).toBe('');
  });

  for (const ctx of ['top', 'list-nested', 'column']) {
    test(`CONT-41 Cmd/Ctrl+Enter checks a to-do in place (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [L('l', 'Task', { style: 'checklist' })]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'l', 2);
        await page.keyboard.press('ControlOrMeta+Enter');
      });

      expect(byId(after, 'l')?.data.checked).toBe(true);
    });
  }

  for (const ctx of ['top', 'list-nested', 'toggle', 'callout', 'column', 'tab']) {
    test(`CONT-42 Enter in the middle of a numbered item splits it (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [L('l1', 'onetwo', { style: 'ordered' }), L('l2', 'three', { style: 'ordered' })]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'l1', 3);
        await page.keyboard.press('Enter');
      });

      expect(textOf(byId(after, 'l1'))).toBe('one');
    });
  }

  for (const ctx of ['top', 'list-nested']) {
    test(`CONT-43 Enter at the end of a checked to-do adds an unchecked one (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [L('l', 'Done', { style: 'checklist', checked: true })]) as never);
      const { after, before } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'l');
        await page.keyboard.press('Enter');
      });

      expect(saved(after)).toHaveLength(saved(before).length + 1);
      expect(saved(after).filter(bl => bl.type === 'list' && bl.data.style === 'checklist' && bl.data.checked !== true)).toHaveLength(1);
    });
  }

  for (const ctx of ALL5) {
    test(`CONT-44 Enter on an empty top-level item makes a paragraph (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [L('l1', 'one'), L('le', '')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'le');
        await page.keyboard.press('Enter');
      });

      expect(saved(after).filter(bl => bl.type === 'list' && bl.id !== 'box')).toHaveLength(1);
    });

    test(`CONT-47 Backspace at the start of a top-level item makes a paragraph (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [L('l1', 'one'), L('l2', 'two')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'l2', 0);
        await page.keyboard.press('Backspace');
      });

      expect(saved(after).find(bl => textOf(bl) === 'two')?.type).toBe('paragraph');
    });
  }

  /** A list parent `lp` with an empty structural child `lc`, plus a sibling `ls`. */
  const NESTED_EMPTY = (childText: string): Block[] => [
    L('lp', 'Parent', {}, undefined, ['lc']),
    L('lc', childText, { depth: 1 }, 'lp'),
    L('ls', 'Sibling'),
  ];

  for (const ctx of ['top', 'toggle', 'column']) {
    test(`CONT-45 Enter on an empty nested item outdents it (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, NESTED_EMPTY('')) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'lc');
        await page.keyboard.press('Enter');
      });

      expect(byId(after, 'lc')?.parent).not.toBe('lp');
    });
  }

  test('CONT-46 Enter on an empty flat-depth item outdents it (top)', async ({ page }) => {
    await mountExact(page, place('top', [L('l0', 'zero'), L('l1', '', { depth: 1 }), L('l2', 'deep', { depth: 2 })]) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'l1');
      await page.keyboard.press('Enter');
    });

    expect(depthOf(byId(after, 'l1'))).toBe(0);
    expect(depthOf(byId(after, 'l2'))).toBe(1);
  });

  test('CONT-48 Backspace at the start of a nested item outdents it (list-nested)', async ({ page }) => {
    await mountExact(page, place('top', NESTED_EMPTY('child')) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'lc', 0);
      await page.keyboard.press('Backspace');
    });

    expect(byId(after, 'lc')?.parent).toBeUndefined();
  });

  test('CONT-49 Backspace at the start of a flat-depth item outdents it with its followers (top)', async ({ page }) => {
    await mountExact(page, place('top', [L('l0', 'zero'), L('l1', 'one', { depth: 1 }), L('l2', 'deep', { depth: 2 })]) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'l1', 0);
      await page.keyboard.press('Backspace');
    });

    expect(depthOf(byId(after, 'l1'))).toBe(0);
    expect(depthOf(byId(after, 'l2'))).toBe(1);
  });

  for (const ctx of ['top', 'list-nested']) {
    test(`CONT-50 Backspace with the whole item selected clears it (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [L('l', 'Words'), L('l2', 'after')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectAllIn(page, 'l');
        await page.keyboard.press('Backspace');
      });

      expect(textOf(byId(after, 'l'))).toBe('');
    });
  }

  test('CONT-51 Tab on a flat-depth item indents it (top)', async ({ page }) => {
    await mountExact(page, place('top', [L('l0', 'zero'), L('l1', 'one', { depth: 1 }), L('l2', 'two', { depth: 1 }), L('l3', 'three', { depth: 2 })]) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'l2', 1);
      await page.keyboard.press('Tab');
    });

    expect(depthOf(byId(after, 'l2'))).toBe(2);
    expect(depthOf(byId(after, 'l3'))).toBe(3);
  });

  test('CONT-51 Shift+Tab on a flat-depth item outdents it (top)', async ({ page }) => {
    await mountExact(page, place('top', [L('l0', 'zero'), L('l1', 'one', { depth: 1 }), L('l2', 'two', { depth: 2 })]) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'l1', 1);
      await page.keyboard.press('Shift+Tab');
    });

    expect(depthOf(byId(after, 'l1'))).toBe(0);
    expect(depthOf(byId(after, 'l2'))).toBe(1);
  });

  for (const ctx of ['top', 'list-nested', 'toggle', 'column']) {
    test(`CONT-52 Tab nests a list item that has its own child (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [
        L('l1', 'one'),
        L('l2', 'two', {}, undefined, ['l2k']),
        L('l2k', 'kid', { depth: 1 }, 'l2'),
      ]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'l2', 1);
        await page.keyboard.press('Tab');
      });

      expect(byId(after, 'l2')?.parent).toBe('l1');
    });

    test(`CONT-52 Shift+Tab outdents a nested list item that has its own child (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [
        L('l1', 'one', {}, undefined, ['l2']),
        L('l2', 'two', { depth: 1 }, 'l1', ['l2k']),
        L('l2k', 'kid', { depth: 2 }, 'l2'),
      ]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'l2', 1);
        await page.keyboard.press('Shift+Tab');
      });

      expect(byId(after, 'l2')?.parent).not.toBe('l1');
    });
  }

  for (const ctx of ['top', 'column']) {
    test(`CONT-53 Delete at the end of a list item joins the paragraph below (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [L('l', 'item'), P('pn', 'next')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'l');
        await page.keyboard.press('Delete');
      });

      expect(textOf(byId(after, 'l'))).toBe('itemnext');
    });

    test(`CONT-53 Backspace at the start of a paragraph merges it into the list item above (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [L('l', 'item'), P('pn', 'next')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pn', 0);
        await page.keyboard.press('Backspace');
      });

      expect(textOf(byId(after, 'l'))).toBe('itemnext');
    });
  }

  const MARKERS: Array<{ marker: string; style: string; checked?: boolean }> = [
    { marker: '1. ', style: 'ordered' },
    { marker: '- ', style: 'unordered' },
    { marker: '* ', style: 'unordered' },
    { marker: '[] ', style: 'checklist' },
    { marker: '[x] ', style: 'checklist', checked: true },
  ];

  for (const m of MARKERS) {
    test(`CONT-54 "${m.marker}" in an empty paragraph makes a list (top)`, async ({ page }) => {
      await mountExact(page, place('top', [P('pe', '')]) as never);
      // The conversion, then the typed marker: two steps by design.
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pe');
        await page.keyboard.type(m.marker);
      }, { steps: 2 });
      const list = saved(after).find(bl => bl.type === 'list');

      expect(list?.data.style).toBe(m.style);
      expect(list?.data.checked === true).toBe(m.checked === true);
    });
  }

  for (const ctx of ['toggle', 'callout', 'column', 'tab']) {
    test(`CONT-54 "1. " in an empty paragraph makes a numbered list (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pe', '')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pe');
        await page.keyboard.type('1. ');
      }, { steps: 2 });

      expect(saved(after).find(bl => bl.type === 'list')?.data.style).toBe('ordered');
    });
  }

  for (const ctx of ['top', 'list-nested']) {
    test(`CONT-57 drag a list item right nests it under the item above (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [L('first', 'First'), L('second', 'Second'), L('third', 'Third')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        const third = page.getByTestId('block-wrapper').filter({ hasText: 'Third' }).last();

        await third.hover();
        const handle = page.locator(HANDLE);

        await expect(handle).toBeVisible();
        const first = page.getByTestId('block-wrapper').filter({ hasText: 'First' }).last();
        const contentLeft = await page.evaluate(() => document.querySelector('[data-blok-element-content]')?.getBoundingClientRect().left ?? 0);
        const source = await handle.boundingBox();
        const target = await first.boundingBox();

        if (source === null || target === null) {
          throw new Error('no box');
        }
        const dropY = target.y + target.height - 1;

        await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
        await page.mouse.down();
        await page.mouse.move(target.x + target.width / 2, dropY, { steps: 12 });
        await page.waitForFunction(() => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true');
        await page.mouse.move(contentLeft + Math.round((ctx === 'top' ? 1.3 : 2.3) * INDENT_PER_LEVEL), dropY, { steps: 8 });
        await page.mouse.up();
        await page.waitForFunction(() => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true');
      });

      expect(byId(after, 'third')?.parent).toBe('first');
    });
  }

  for (const ctx of ['top', 'column']) {
    test(`CONT-58 paste an ordered list with a start number (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pe', '')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pe');
        await paste(page, { 'text/html': '<ol start="3"><li>a</li><li>b</li></ol>', 'text/plain': 'a\nb' });
      });

      expect(saved(after).find(bl => bl.type === 'list' && textOf(bl) === 'a')?.data.start).toBe(3);
    });
  }

  for (const ctx of ['top', 'toggle', 'column', 'tab']) {
    test(`CONT-62 inserting a callout from the toolbox seeds its body in one step (${ctx})`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('pe', '')]) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'pe');
        await page.keyboard.type('/callout');
        await expect(page.locator('[data-blok-item-name="callout"]').first()).toBeVisible();
        await page.keyboard.press('Enter');
      });
      const callout = saved(after).find(bl => bl.type === 'callout' && bl.id !== 'box');

      expect(saved(after).filter(bl => bl.parent === callout?.id)).toHaveLength(1);
    });
  }

  test('CONT-67 paste an aside with a background makes a colored callout (top)', async ({ page }) => {
    await mountExact(page, place('top', [P('pe', '')]) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'pe');
      await paste(page, { 'text/html': '<aside style="background-color:#fbecdd">x</aside>', 'text/plain': 'x' });
    });

    expect(saved(after).find(bl => bl.type === 'callout')?.data.backgroundColor).toBeTruthy();
  });

  test('CONT-68 Enter at the end of a callout child adds a sibling child (callout)', async ({ page }) => {
    await mountExact(page, place('callout', [P('k1', 'body')]) as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'k1');
      await page.keyboard.press('Enter');
    });

    expect(byId(after, 'box')?.content).toHaveLength(2);
  });

  test('CONT-68 Enter on an empty last callout child (callout)', async ({ page }) => {
    await mountExact(page, place('callout', [P('k1', 'body'), P('k2', '')]) as never);
    const { after, before } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'k2');
      await page.keyboard.press('Enter');
    });

    expect(after.saved).not.toEqual(before.saved);
  });
});
