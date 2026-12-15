import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
// Not undo defects: the gesture changes nothing or is not offered on current main.
const GESTURE_GAPS = new Set<string>([
  // A block in a cell has no handle: hovering it puts the toolbar on the table (toolbar resolveTableCellBlock).
  "NEWB-8 drag a list item right to nest it under the item above (table-cell)",
  // Move to is not offered: checkMove refuses leaving a cell or a column (placement-rules.ts TABLE_CELL_BOUNDARY, COLUMN_BOUNDARY).
  "NEWB-9 Move to a row page from the block menu is one undo step (column)",
  "NEWB-9 Move to a row page from the block menu is one undo step (table-cell)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
  testInfo.fixme(GESTURE_GAPS.has(testInfo.title), 'gesture changes nothing on current main');
});

/**
 * Undo exactness in Chromium for gestures that landed after the scenario map:
 * date mentions ("@today", the "@" date row, the chip's date picker), a list
 * item dragged right, Move to a row page, "/callout · Turn into" and
 * Cmd/Ctrl+Enter on block-selected to-dos, in each container they apply to.
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };
type Point = { x: number; y: number };

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const TUNES_POPOVER = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';
const MENU = process.platform === 'darwin' ? 'Meta+/' : 'Control+/';

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const L = (id: string, text: string, style = 'unordered'): Saved => ({ id, type: 'list', data: { text, style } });

const ids = (blocks: Saved[]): string[] => blocks.map(bl => bl.id ?? '');
const under = (blocks: Saved[], parent: string): Saved[] => blocks.map(bl => ({ ...bl, parent }));

/** `kids` at the top level or inside a container `box`, with p-after below. */
const CONTAINERS: Record<string, (kids: Saved[]) => Saved[]> = {
  top: kids => [...kids, P('p-after', 'after')],
  toggle: kids => [
    { id: 'box', type: 'toggle', data: { text: 'Box title', isOpen: true }, content: ids(kids) },
    ...under(kids, 'box'),
    P('p-after', 'after'),
  ],
  callout: kids => [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ids(kids) },
    ...under(kids, 'box'),
    P('p-after', 'after'),
  ],
  column: kids => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: ids(kids) },
    ...under(kids, 'box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    P('p-after', 'after'),
  ],
  'table-cell': kids => [
    {
      id: 'box',
      type: 'table',
      data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ids(kids), id: 'k0', rowId: 'r0' }, { blocks: ['x'], id: 'k1', rowId: 'r0' }]] },
      content: [...ids(kids), 'x'],
    },
    ...under(kids, 'box'),
    P('x', 'right', 'box'),
    P('p-after', 'after'),
  ],
};

const editable = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

const caretAtEnd = async (page: Page, id: string): Promise<void> => {
  await editable(page, id).click();
  await page.evaluate((blockId) => {
    const el = document.querySelector(`[data-blok-id="${blockId}"] [contenteditable="true"]`);

    if (el === null) {
      return;
    }
    const range = document.createRange();

    range.selectNodeContents(el);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, id);
  await pause(page, 100);
};

/** Types a space at the end of `id` as its own step: "/" opens the menu only after a space or at the start. */
const typeSpaceAtEnd = async (page: Page, id: string): Promise<void> => {
  await caretAtEnd(page, id);
  await page.keyboard.type(' ');
  await pause(page);
};

const blockById = (saved: unknown, id: string): Saved | undefined => (saved as Saved[]).find(bl => bl.id === id);
const textOf = (saved: unknown, id: string): string => JSON.stringify(blockById(saved, id)?.data.text ?? '');

/** Today, as a date mention key. The browser runs on this machine's clock and zone. */
const todayKey = (): string => {
  const now = new Date();

  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

/** Another day in this month, so the picker shows it without paging. */
const otherDayKey = (key: string): string => {
  const day = Number(key.slice(8, 10));

  return `${key.slice(0, 8)}${String(day === 15 ? 16 : 15).padStart(2, '0')}`;
};

const chipText = (key: string): string => `Due <time data-blok-date="${key}">${key}</time> end`;

// ---- drag helpers, as in exact-clip-4.spec.ts ----

const boxOf = async (page: Page, id: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await page.evaluate((blockId) => {
    const holder = document.querySelector<HTMLElement>(`[data-blok-id="${blockId}"]`);
    const own = Array.from(holder?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
      .find(el => el.closest('[data-blok-id]') === holder && el.getBoundingClientRect().height > 0);
    const el = own ?? holder?.querySelector<HTMLElement>(':scope > [data-blok-element-content]') ?? holder;
    const r = el?.getBoundingClientRect();

    return r === undefined ? null : { x: r.x, y: r.y, width: r.width, height: r.height };
  }, id);

  if (box === null) {
    throw new Error(`no box for ${id}`);
  }

  return box;
};

const at = async (page: Page, id: string, xf: number, yf: number): Promise<Point> => {
  const b = await boxOf(page, id);

  return { x: b.x + b.width * xf, y: b.y + b.height * yf };
};

const handleOf = async (page: Page, id: string): Promise<Point> => {
  const p = await at(page, id, 0.5, 0.5);

  await page.mouse.move(p.x, p.y);
  await expect(page.locator(HANDLE)).toBeVisible();
  await page.waitForFunction(
    (blockId) => (window.blokInstance as unknown as { module: { toolbar: { hoveredBlock: { id: string } | null } } })
      .module.toolbar.hoveredBlock?.id === blockId,
    id,
    { timeout: 2000 }
  );
  const box = await page.locator(HANDLE).boundingBox();

  if (box === null) {
    throw new Error('no handle box');
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const dragging = (page: Page, on: boolean): Promise<unknown> => page.waitForFunction(
  (want) => (document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true') === want,
  on,
  { timeout: 3000 }
);

const drag = async (page: Page, sourceId: string, to: Point): Promise<void> => {
  const from = await handleOf(page, sourceId);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 18 });
  await dragging(page, true);
  await page.mouse.up();
  await dragging(page, false);
  await page.waitForFunction(() => document.querySelector('[data-blok-testid="drag-preview"]') === null, undefined, { timeout: 2000 });
};

// ---- Move to ----

const ROWS: Saved[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [
        { id: 'prop-title', name: 'Title', type: 'title', position: 'a0' },
        { id: 'prop-status', name: 'Status', type: 'select', position: 'a1', config: { options: [{ id: 'opt-todo', label: 'Todo', color: 'gray', position: 'a0' }] } },
      ],
      views: [{ id: 'view-1', name: 'Board', type: 'board', position: 'a0', groupBy: 'prop-status', sorts: [], filters: [], visibleProperties: ['prop-title'] }],
      activeViewId: 'view-1',
    },
    content: ['row-1', 'row-2'],
  },
  { id: 'row-1', type: 'database-row', parent: 'db-1', data: { position: 'a0', title: 'Card one', properties: { 'prop-title': 'Card one', 'prop-status': 'opt-todo' } }, content: ['row-1-body'] },
  P('row-1-body', 'Body text', 'row-1'),
  { id: 'row-2', type: 'database-row', parent: 'db-1', data: { position: 'a1', title: 'Card two', properties: { 'prop-title': 'Card two', 'prop-status': 'opt-todo' } } },
];

const openTunes = async (page: Page, id: string): Promise<void> => {
  const box = await page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`).first().boundingBox();

  if (box === null) {
    throw new Error(`no box for ${id}`);
  }
  await page.mouse.move(box.x + box.width * 0.5, box.y + 4);
  await page.waitForFunction(
    (blockId) => (window.blokInstance as unknown as { module: { toolbar: { hoveredBlock: { id: string } | null } } })
      .module.toolbar.hoveredBlock?.id === blockId,
    id,
    { timeout: 2000 }
  );
  await page.locator(HANDLE).click();
  await expect(page.locator(TUNES_POPOVER)).toBeVisible();
};

const moveToItem = (page: Page): Locator =>
  page.locator(`${TUNES_POPOVER} [data-blok-testid="popover-item"][data-blok-item-name="move-to"]`);

const pickRow = async (page: Page, title: string): Promise<void> => {
  await moveToItem(page).click();
  await page.getByRole('listbox', { name: 'Move to' }).getByRole('option').filter({ hasText: title }).click();
  await expect(page.getByTestId('page-picker-search-input')).toHaveCount(0);
};

test.describe('undo exactness, new gestures part B (Chromium)', () => {
  test.describe.configure({ timeout: 45_000 });

  for (const ctx of Object.keys(CONTAINERS)) {
    test(`NEWB-3 Enter on the "@today" row turns the typed query into a chip, one step back to the query (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'Due')]));
      await caretAtEnd(page, 'c1');
      await page.keyboard.type(' @today');
      await expect(page.getByRole('option', { name: /Today/ })).toBeVisible();
      await pause(page);
      const key = todayKey();
      const { before, after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.press('Enter');
        await expect(editable(page, 'c1').locator(`[data-blok-date="${key}"]`)).toHaveCount(1);
      }, { freshLoad: false });

      expect(textOf(before.saved, 'c1')).toContain('@today');
      expect(textOf(after.saved, 'c1')).toContain(`data-blok-date=\\"${key}\\"`);
      expect(textOf(after.saved, 'c1')).not.toContain('@today');
    });

    test(`NEWB-3b picking a person in the "@" menu turns the query into a chip, one step back to the query (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'Ask')]), { people: [{ id: 'u-ada', name: 'Ada Lovelace' }] });
      await caretAtEnd(page, 'c1');
      await page.keyboard.type(' @ada');
      await expect(page.getByRole('option', { name: /Ada Lovelace/ })).toBeVisible();
      await pause(page);
      const { before, after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.press('Enter');
        await expect(editable(page, 'c1').locator('[data-blok-person="u-ada"]')).toHaveCount(1);
      }, { freshLoad: false });

      expect(textOf(before.saved, 'c1')).toContain('@ada');
      expect(textOf(after.saved, 'c1')).toContain('data-blok-person=\\"u-ada\\"');
    });

    test(`NEWB-4 typing "@today" and Enter undoes in two steps: the chip, then the typing (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'Due')]));
      const key = todayKey();
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretAtEnd(page, 'c1');
        await page.keyboard.type(' @today');
        await expect(page.getByRole('option', { name: /Today/ })).toBeVisible();
        await page.keyboard.press('Enter');
        await expect(editable(page, 'c1').locator(`[data-blok-date="${key}"]`)).toHaveCount(1);
      }, { steps: 2 });

      expect(textOf(after.saved, 'c1')).toContain(`data-blok-date=\\"${key}\\"`);
    });

    test(`NEWB-5 a day picked in a chip's date picker is one undo step (${ctx})`, async ({ page }) => {
      const key = todayKey();
      const next = otherDayKey(key);

      await mountExact(page, CONTAINERS[ctx]([P('c1', chipText(key))]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator(`[data-blok-id="c1"] [data-blok-date]`).click();
        await page.locator(`[data-blok-database-date-day="${next}"]`).click();
        await expect(page.locator(`[data-blok-id="c1"] [data-blok-date]`)).toHaveAttribute('data-blok-date', next);
        await page.keyboard.press('Escape');
        await expect(page.locator('[data-blok-database-date-editor]')).toHaveCount(0);
      });

      expect(textOf(after.saved, 'c1')).toContain(`data-blok-date=\\"${next}\\"`);
    });

    test(`NEWB-6 Clear in a chip's date picker removes the chip in one undo step (${ctx})`, async ({ page }) => {
      const key = todayKey();

      await mountExact(page, CONTAINERS[ctx]([P('c1', chipText(key))]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator(`[data-blok-id="c1"] [data-blok-date]`).click();
        await page.locator('[data-blok-database-date-clear]').click();
        await expect(page.locator(`[data-blok-id="c1"] [data-blok-date]`)).toHaveCount(0);
        await page.keyboard.press('Escape');
      });

      expect(textOf(after.saved, 'c1')).not.toMatch(/data-blok-date/);
    });

    test(`NEWB-7 a date format picked in a chip's date picker is one undo step (${ctx})`, async ({ page }) => {
      const key = todayKey();

      await mountExact(page, CONTAINERS[ctx]([P('c1', chipText(key))]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator(`[data-blok-id="c1"] [data-blok-date]`).click();
        await page.locator('[data-blok-database-date-setting="dateFormat"]').click();
        await page.locator('[data-blok-database-date-setting-option="year_month_day"]').click();
        await page.keyboard.press('Escape');
        await expect(page.locator('[data-blok-database-date-editor]')).toHaveCount(0);
      });

      expect(textOf(after.saved, 'c1')).toMatch(/data-blok-date-format=\\"year_month_day\\"/);
    });
  }

  for (const ctx of ['callout', 'column', 'table-cell']) {
    test(`NEWB-8 drag a list item right to nest it under the item above (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([L('a', 'Alpha'), L('c', 'Charlie')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        // c's holder covers a's bottom edge, so aim at a's lower half.
        const a = await at(page, 'a', 0.5, 0.5);
        const cTop = (await page.locator('[data-blok-id="c"]').boundingBox())?.y ?? a.y;

        await drag(page, 'c', { x: a.x, y: (a.y + cTop) / 2 });
      });

      expect(blockById(after.saved, 'c')?.parent).toBe('a');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell']) {
    test(`NEWB-9 Move to a row page from the block menu is one undo step (${ctx})`, async ({ page }) => {
      await mountExact(page, [...CONTAINERS[ctx]([P('stay', 'Stay'), P('mv', 'Move me')]), ...ROWS]);
      const { after } = await expectExactUndoE2E(page, async () => {
        // The keyboard opens the block menu: a cell block and a container's first line have no handle of their own.
        await editable(page, 'mv').click();
        await page.keyboard.press('Escape');
        await expect(page.locator('[data-blok-id="mv"][data-blok-selected="true"]')).toHaveCount(1);
        await page.keyboard.press(MENU);
        await expect(page.locator(TUNES_POPOVER)).toBeVisible();
        await pickRow(page, 'Card two');
      });

      expect(blockById(after.saved, 'mv')?.parent).toBe('row-2');
    });
  }

  test('NEWB-10 Move to a row page with a toggle and its child is one undo step (top)', async ({ page }) => {
    await mountExact(page, [
      P('p-before', 'before'),
      { id: 'tg', type: 'toggle', data: { text: 'Move me' }, content: ['tg-kid'] },
      P('tg-kid', 'kid', 'tg'),
      P('p-after', 'after'),
      ...ROWS,
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await openTunes(page, 'tg');
      await pickRow(page, 'Card two');
    });

    expect(blockById(after.saved, 'tg')?.parent).toBe('row-2');
    expect(blockById(after.saved, 'tg-kid')?.parent).toBe('tg');
  });

  test('NEWB-11 Move to a row page with two selected blocks is one undo step (top)', async ({ page }) => {
    await mountExact(page, [P('p-a', 'alpha'), P('p-b', 'beta'), P('p-after', 'after'), ...ROWS]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await editable(page, 'p-a').click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Shift+ArrowDown');
      await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(2);
      await page.keyboard.press(MENU);
      await expect(page.locator(TUNES_POPOVER)).toBeVisible();
      await pickRow(page, 'Card one');
    });

    expect(blockById(after.saved, 'row-1')?.content).toEqual(['row-1-body', 'p-a', 'p-b']);
  });

  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    test(`NEWB-12 "/callout" then "Callout · Turn into" makes the line a callout in one undo step (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'hello'), P('c2', 'below')]));
      await typeSpaceAtEnd(page, 'c1');
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.type('/callout', { delay: 30 });
        await page.locator('[data-blok-item-name="callout-turn-into"]').click();
      }, { freshLoad: false });

      expect((after.saved as Saved[]).some(bl => bl.type === 'callout' && bl.id !== 'box')).toBe(true);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    test(`NEWB-13 Cmd/Ctrl+Enter with to-dos Shift+ArrowDown-selected checks each (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([L('t1', 'One', 'checklist'), L('t2', 'Two', 'checklist'), L('t3', 'Three', 'checklist')]));
      const selected = (): Promise<string[]> => page.locator('[data-blok-selected="true"]').evaluateAll(els => els.map(el => el.getAttribute('data-blok-id') ?? ''));
      const picked: string[] = [];
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretAtEnd(page, 't1');
        for (let i = 0; i < 4 && (await selected()).length < 2; i++) {
          await page.keyboard.press('Shift+ArrowDown');
        }
        picked.push(...await selected());
        expect(picked.length).toBeGreaterThanOrEqual(2);
        await page.keyboard.press('ControlOrMeta+Enter');
      });

      expect(picked.map(id => blockById(after.saved, id)?.data.checked)).toEqual(picked.map(() => true));
    });
  }

  test('NEWB-13b Cmd/Ctrl+Enter after Escape and Shift+ArrowDown checks each selected to-do (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([L('t1', 'One', 'checklist'), L('t2', 'Two', 'checklist'), L('t3', 'Three', 'checklist')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await editable(page, 't1').click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Shift+ArrowDown');
      await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(2);
      await page.keyboard.press('ControlOrMeta+Enter');
    });

    expect(['t1', 't2'].map(id => blockById(after.saved, id)?.data.checked)).toEqual([true, true]);
  });

  test('NEWB-15 the "/callout" row puts a gray first callout below in one undo step (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([P('c1', 'hello')]));
    await typeSpaceAtEnd(page, 'c1');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.keyboard.type('/callout', { delay: 30 });
      await page.locator('[data-blok-item-name="callout"]').click();
    }, { freshLoad: false });

    expect((after.saved as Saved[]).find(bl => bl.type === 'callout')?.data.backgroundColor).not.toBeNull();
  });

  for (const row of ['callout', 'callout-turn-into']) {
    test(`NEWB-16 a callout made from "/callout" (${row}) takes the remembered color and icon in one undo step (top)`, async ({ page }) => {
      await mountExact(page, CONTAINERS.top([P('c1', 'hello')]));
      await page.evaluate(() => {
        window.localStorage.setItem('blok-callout-colors', JSON.stringify({ textColor: 'red', backgroundColor: 'blue' }));
        window.localStorage.setItem('blok-callout-emoji', '🔥');
      });
      await typeSpaceAtEnd(page, 'c1');
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.type('/callout', { delay: 30 });
        await page.locator(`[data-blok-item-name="${row}"]`).click();
      }, { freshLoad: false });
      const callout = (after.saved as Saved[]).find(bl => bl.type === 'callout');

      expect(callout?.data).toMatchObject({ textColor: 'red', backgroundColor: 'blue', emoji: '🔥' });
    });
  }
});
