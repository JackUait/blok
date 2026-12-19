import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, snapshotExact, UNDO, REDO, type ExactSnapshot } from '../helpers/undo-exactness';

/**
 * Undo exactness in Chromium, area TABLE part 2: grip menus, row/column drag,
 * cell-range keys, grid paste and editing inside cells (TABLE-34..TABLE-66).
 * Menu-only cell actions are also in test/unit/undo-audit/exact-table-2.test.ts.
 *
 * Pastes and cuts use the real keys: the gesture opens on the keydown, which a
 * bare synthetic event skips. `plant` puts the flavours on the real clipboard.
 */

// One worker: a real paste reads the browser clipboard, so two tests at once could read each other's.
test.describe.configure({ mode: 'default', timeout: 60_000 });

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };
type Cell = Record<string, unknown>;
/**
 * 'column-ridden' is 'column' with the toolbar already ridden on the table before
 * the before-snapshot: the narrow column makes the table scroll sideways, and
 * the toolbar marks it data-blok-toolbar-target (UI state) on first hover.
 */
type Ctx = 'top' | 'toggle' | 'callout' | 'column' | 'column-ridden' | 'tab';

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

/** Puts `inner` (whose root block is `root`) inside `ctx`, with a root paragraph `out` after it. */
const inCtx = (ctx: Ctx, inner: Saved[], root = 'tbl'): Saved[] => {
  const withParent = (parent: string): Saved[] => inner.map(block => (block.id === root ? { ...block, parent } : block));

  switch (ctx) {
    case 'top':
      return [P('before', 'before'), ...inner, P('out', 'outside')];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: [root] }, ...withParent('box'), P('out', 'outside')];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: [root] }, ...withParent('box'), P('out', 'outside')];
    case 'column':
    case 'column-ridden':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: [root] },
        ...withParent('box'),
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        P('out', 'outside'),
      ];
    case 'tab':
      return [
        { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
        { id: 'box', type: 'tab', data: { title: 'Alpha tab' }, parent: 'tabs', content: [root] },
        ...withParent('box'),
        { id: 'tab2', type: 'tab', data: { title: 'Beta tab' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 'tab2'),
        P('out', 'outside'),
      ];
    default:
      throw new Error(`unknown context ${String(ctx)}`);
  }
};

interface TableSpec {
  rows: number;
  cols: number;
  /** Cell overrides by "rc" (merges, colours, extra blocks). */
  patch?: Record<string, Cell>;
  /** Text of a paragraph id other than the default `T{r}{c}`. */
  texts?: Record<string, string>;
  extra?: Record<string, unknown>;
  /** Block id of the table; its cell paragraphs are `{prefix}{r}{c}`. */
  id?: string;
  prefix?: string;
}

/** A table whose cell (r,c) holds paragraph `c{r}{c}` with text `T{r}{c}`. A cell with `blocks: []` gets none. */
const tableBlocks = ({ rows, cols, patch = {}, texts = {}, extra = {}, id = 'tbl', prefix = 'c' }: TableSpec): Saved[] => {
  const kids: Saved[] = [];
  const content = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (__, c) => {
    const cell: Cell = { blocks: [`${prefix}${r}${c}`], id: `${prefix}k${c}`, rowId: `${prefix}r${r}`, ...patch[`${r}${c}`] };

    for (const blockId of cell.blocks as string[]) {
      kids.push(P(blockId, texts[blockId] ?? `T${r}${c}`, id));
    }

    return cell;
  }));

  return [
    { id, type: 'table', data: { withHeadings: false, withHeadingColumn: false, content, ...extra }, content: kids.map(k => k.id ?? '') },
    ...kids,
  ];
};

const table = (ctx: Ctx, spec: TableSpec): Saved[] => inCtx(ctx, tableBlocks(spec));

/** Hovers the table first in 'column-ridden', so the toolbar's ride mark is in the before-snapshot too. */
const ride = async (page: Page, ctx: Ctx): Promise<void> => {
  if (ctx !== 'column-ridden') {
    return;
  }
  await page.locator('[data-blok-id="tbl"] [data-blok-table-cell-row="0"][data-blok-table-cell-col="0"]').hover();
  await expect(page.locator('[data-blok-id="tbl"]')).toHaveAttribute('data-blok-toolbar-target', '');
  await page.mouse.move(1, 1);
  await pause(page);
};

const mount = async (page: Page, blocks: Saved[]): Promise<void> => {
  await mountExact(page, blocks);
  // A real paste lazy-loads the paste pipeline; load it now so the first paste is not slower than the rest.
  await page.evaluate(async () => {
    await (window.blokInstance as unknown as { module: { paste: { load: () => Promise<void> } } }).module.paste.load();
  });
};

const cell = (page: Page, row: number, col: number, tableId = 'tbl'): Locator =>
  page.locator(`[data-blok-id="${tableId}"] [data-blok-table-cell-row="${row}"][data-blok-table-cell-col="${col}"]`);

const box = async (locator: Locator, what: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const b = await locator.boundingBox();

  if (b === null) {
    throw new Error(`${what} has no box`);
  }

  return b;
};

/** What the grid shows: per row, each rendered cell's text plus its span when merged. */
const grid = (page: Page, tableId = 'tbl'): Promise<string[][]> => page.evaluate((tid) =>
  Array.from(document.querySelectorAll(`[data-blok-id="${tid}"] [data-blok-table-row]`)).map(row =>
    Array.from(row.querySelectorAll(':scope > [data-blok-table-cell]')).map(c => {
      const text = Array.from(c.querySelectorAll('[contenteditable="true"]')).map(e => (e.textContent ?? '').trim()).join('|');
      const span = `${c.getAttribute('colspan') ?? '1'}x${c.getAttribute('rowspan') ?? '1'}`;

      return span === '1x1' ? text : `${text}@${span}`;
    })), tableId);

const selectCells = async (page: Page, from: [number, number], to: [number, number], tableId = 'tbl'): Promise<void> => {
  const a = await box(cell(page, ...from, tableId), 'start cell');
  const b = await box(cell(page, ...to, tableId), 'end cell');

  await page.mouse.move(a.x + a.width * 0.3, a.y + a.height * 0.7);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.6, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('[data-blok-table-cell-selected]')).not.toHaveCount(0);
};

const openGrip = async (page: Page, kind: 'row' | 'col', index: number): Promise<Locator> => {
  await (kind === 'row' ? cell(page, index, 0) : cell(page, 0, index)).click();
  const grip = page.locator(`[data-blok-id="tbl"] [data-blok-table-grip-${kind}="${index}"]`);

  await expect(grip).toBeVisible();

  return grip;
};

const dragBy = async (page: Page, locator: Locator, dx: number, dy: number): Promise<void> => {
  const b = await box(locator, 'drag handle');
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
};

/** Drags row grip `from` until the pointer is just below row `belowRow` (or above row 0 when -1). */
const dragRow = async (page: Page, from: number, belowRow: number): Promise<void> => {
  const grip = await openGrip(page, 'row', from);
  const g = await box(grip, 'row grip');
  const target = await box(cell(page, Math.max(belowRow, 0), 2), 'target row');
  const y = belowRow < 0 ? target.y + 4 : target.y + target.height + 4;

  await dragBy(page, grip, 0, y - (g.y + g.height / 2));
};

const dragRowUpTo = async (page: Page, from: number, aboveRow: number): Promise<void> => {
  const grip = await openGrip(page, 'row', from);
  const g = await box(grip, 'row grip');
  const target = await box(cell(page, aboveRow, 2), 'target row');

  await dragBy(page, grip, 0, target.y + target.height * 0.25 - (g.y + g.height / 2));
};

/** The caret `offset` characters into block `id`'s own editable, or at its end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first().click();
  await page.evaluate(({ blockId, at }) => {
    const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(holder?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? []).find(e => e.closest('[data-blok-id]') === holder);

    if (el === undefined) {
      throw new Error(`no editable in ${blockId}`);
    }
    el.focus();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];

    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      texts.push(n as Text);
    }
    const range = document.createRange();
    const total = texts.reduce((s, t) => s + t.length, 0);
    let left = at === null ? total : at;

    if (texts.length === 0) {
      range.setStart(el, 0);
    } else {
      const hit = texts.find((t) => {
        if (left <= t.length) {
          return true;
        }
        left -= t.length;

        return false;
      }) ?? texts[texts.length - 1];

      range.setStart(hit, Math.min(left, hit.length));
    }
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, { blockId: id, at: offset ?? null });
  await pause(page, 100);
};

const savedBlocks = (page: Page): Promise<Saved[]> => page.evaluate(async () =>
  ((await window.blokInstance?.save())?.blocks ?? []) as never);

const until = async (page: Page, landed: (blocks: Saved[]) => boolean, timeout = 8000): Promise<void> => {
  await expect.poll(async () => landed(await savedBlocks(page)), { timeout }).toBe(true);
};

/** A block's text: saved text is a string or a list of runs `{ text, marks }`. */
const text = (b: Saved | undefined): string => {
  const value = b?.data.text;

  if (Array.isArray(value)) {
    return value.map(run => (typeof (run as { text?: unknown }).text === 'string' ? (run as { text: string }).text : '')).join('');
  }

  return typeof value === 'string' ? value : '';
};
const json = (snap: { saved: unknown }): string => JSON.stringify(snap.saved);
const has = (needle: string) => (b: Saved[]): boolean => JSON.stringify(b).includes(needle);

/**
 * Puts `flavours` on the browser clipboard through a real Cmd/Ctrl+C: a
 * one-shot capture listener fills the copy event before Blok sees it.
 */
const plant = async (page: Page, flavours: Record<string, string>): Promise<void> => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate((f) => {
    const w = window as unknown as { planted?: boolean };

    w.planted = false;
    window.addEventListener('copy', (event) => {
      Object.entries(f).forEach(([type, value]) => event.clipboardData?.setData(type, value));
      event.preventDefault();
      event.stopImmediatePropagation();
      w.planted = true;
    }, { capture: true, once: true });
  }, flavours);
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => page.evaluate(() => (window as unknown as { planted?: boolean }).planted)).toBe(true);
};

const realPaste = (page: Page): Promise<void> => page.keyboard.press('ControlOrMeta+v');

/** Blok's own table-cell clipboard (table-cell-clipboard.ts buildClipboardHtml) around `cells`. */
const cellClip = (cells: unknown[][], plain: string): Record<string, string> => {
  const payload = { rows: cells.length, cols: (cells[0] ?? []).length, cells };
  const attr = JSON.stringify(payload).replace(/&/g, '&amp;').replace(/'/g, '&#39;');

  return { 'text/html': `<table data-blok-table-cells='${attr}'><tr><td>${plain}</td></tr></table>`, 'text/plain': plain };
};

/** A gesture that must not be an undo step: the document stays exact and nothing is undoable. */
const expectNoStepE2E = async (page: Page, gesture: () => Promise<void>): Promise<ExactSnapshot> => {
  const before = await snapshotExact(page);

  await gesture();
  await pause(page);
  const after = await snapshotExact(page);

  expect(after.saved, 'no-op: saved').toEqual(before.saved);
  expect(after.model, 'no-op: model').toEqual(before.model);
  expect(after.dom, 'no-op: dom').toEqual(before.dom);
  expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'no-op: left an undo step').toBe(false);

  return after;
};

const T3 = (): TableSpec => ({ rows: 3, cols: 3 });

test.describe('TABLE part 2: grip menus and drags (e2e)', () => {
  for (const ctx of ['top', 'toggle', 'column', 'column-ridden'] as Ctx[]) {
    test(`TABLE-34 row grip Clear contents (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T3()));
      await ride(page, ctx);
      const { after } = await expectExactUndoE2E(page, async () => {
        await (await openGrip(page, 'row', 1)).click();
        await page.getByRole('menuitem', { name: 'Clear contents', exact: true }).click();
        await expect.poll(async () => (await grid(page))[1]).toEqual(['', '', '']);
      });

      expect(json(after)).not.toContain('T11');
    });
  }

  test('TABLE-34 column grip Clear contents (top)', async ({ page }) => {
    await mount(page, table('top', T3()));
    const { after } = await expectExactUndoE2E(page, async () => {
      await (await openGrip(page, 'col', 1)).click();
      await page.getByRole('menuitem', { name: 'Clear contents', exact: true }).click();
      await expect.poll(async () => (await grid(page)).map(r => r[1])).toEqual(['', '', '']);
    });

    expect(json(after)).not.toContain('T11');
  });

  test('TABLE-35 row grip Color background (top)', async ({ page }) => {
    await mount(page, table('top', T3()));
    const { after } = await expectExactUndoE2E(page, async () => {
      await (await openGrip(page, 'row', 1)).click();
      await page.getByRole('menuitem', { name: 'Color', exact: true }).hover();
      await page.locator('[data-blok-testid="cell-color-swatch-backgroundColor-green"]').click({ force: true });
      await page.mouse.click(5, 5);
    });

    expect(json(after)).toContain('"color"');
  });

  for (const ctx of ['top', 'toggle', 'column', 'column-ridden'] as Ctx[]) {
    test(`TABLE-36 drag row 0 below row 1 (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T3()));
      await ride(page, ctx);
      const { after } = await expectExactUndoE2E(page, async () => {
        await dragRow(page, 0, 1);
        await expect.poll(async () => (await grid(page))[0][0]).toBe('T10');
      });

      expect(json(after)).toContain('T00');
    });
  }

  for (const ctx of ['top', 'column', 'column-ridden'] as Ctx[]) {
    test(`TABLE-37 drag column 0 right of column 1 (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, { rows: 2, cols: 3, extra: { colWidths: [120, 160, 200] } }));
      await ride(page, ctx);
      const { after } = await expectExactUndoE2E(page, async () => {
        const grip = await openGrip(page, 'col', 0);
        const g = await box(grip, 'col grip');
        const target = await box(cell(page, 0, 1), 'column 1');

        await dragBy(page, grip, target.x + target.width + 4 - (g.x + g.width / 2), 0);
        await expect.poll(async () => (await grid(page))[0][0]).toBe('T01');
      });

      expect(json(after)).toContain('colWidths');
    });
  }

  const ROWSPAN_00: Record<string, Cell> = { '00': { rowspan: 2 }, 10: { blocks: [], mergedInto: [0, 0] } };

  test('TABLE-38 control: dragging row 2 between rows 0 and 1 moves it on a grid with no merge', async ({ page }) => {
    await mount(page, table('top', T3()));
    await dragRowUpTo(page, 2, 1);
    await expect.poll(async () => (await grid(page))[1][0]).toBe('T20');
  });

  test('TABLE-38 a row drag that would tear a merge is refused and leaves no step (top)', async ({ page }) => {
    await mount(page, table('top', { rows: 3, cols: 3, patch: ROWSPAN_00 }));
    const before = await grid(page);

    await expectNoStepE2E(page, async () => {
      await dragRowUpTo(page, 2, 1);
    });
    expect(await grid(page)).toEqual(before);
  });
});

test.describe('TABLE part 2: cell-range keys (e2e)', () => {
  for (const ctx of ['top', 'toggle', 'column', 'column-ridden'] as Ctx[]) {
    for (const key of ['Delete', 'Backspace']) {
      test(`TABLE-39 ${key} on a 2x2 range (${ctx})`, async ({ page }) => {
        await mount(page, table(ctx, T3()));
      await ride(page, ctx);
        const { after } = await expectExactUndoE2E(page, async () => {
          await selectCells(page, [0, 0], [1, 1]);
          await page.keyboard.press(key);
          await expect.poll(async () => (await grid(page))[1][1]).toBe('');
        });

        expect(json(after)).not.toContain('T11');
      });
    }
  }

  test('TABLE-40 a second Delete on the cleared range adds no step (top)', async ({ page }) => {
    await mount(page, table('top', T3()));
    const original = await snapshotExact(page);

    await selectCells(page, [0, 0], [1, 1]);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await grid(page))[1][1]).toBe('');
    await pause(page);
    const mid = await snapshotExact(page);

    await page.keyboard.press('Delete');
    await pause(page);
    const again = await snapshotExact(page);

    expect(again.saved, 'second Delete: saved').toEqual(mid.saved);
    expect(again.model, 'second Delete: model').toEqual(mid.model);
    expect(again.dom, 'second Delete: dom').toEqual(mid.dom);

    await page.keyboard.press(UNDO);
    await pause(page, 300);
    const undone = await snapshotExact(page);

    expect(undone.saved, 'one undo: saved').toEqual(original.saved);
    expect(undone.model, 'one undo: model').toEqual(original.model);
    expect(undone.dom, 'one undo: dom').toEqual(original.dom);
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'a dead step remains').toBe(false);
    await page.keyboard.press(REDO);
    await pause(page, 300);
    expect((await snapshotExact(page)).saved, 'redo: saved').toEqual(mid.saved);
  });

  for (const ctx of ['column', 'column-ridden'] as Ctx[]) {
  test(`TABLE-42 Cut a 2x2 cell range (${ctx})`, async ({ page }) => {
    await mount(page, table(ctx, T3()));
    await ride(page, ctx);
    await plant(page, { 'text/plain': 'seed' });
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectCells(page, [0, 0], [1, 1]);
      await page.keyboard.press('ControlOrMeta+x');
      await until(page, b => !has('"T00"')(b) && !has('"T11"')(b));
    });

    expect(json(after)).not.toContain('"T11"');
  });
  }

  for (const ctx of ['top', 'column', 'column-ridden'] as Ctx[]) {
    test(`TABLE-49 bold a 2x2 range with Cmd/Ctrl+B (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T3()));
      await ride(page, ctx);
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectCells(page, [0, 0], [1, 1]);
        await page.keyboard.press('ControlOrMeta+b');
        await until(page, b => JSON.stringify(b.find(x => x.id === 'c11')).includes('"bold":true'));
      });

      expect(JSON.stringify((after.saved as Saved[]).find(x => x.id === 'c00'))).toContain('"bold":true');
    });
  }

  for (const [key, mark] of [['ControlOrMeta+i', '"italic":true'], ['ControlOrMeta+u', '"underline":true'], ['ControlOrMeta+e', '"code":true'], ['ControlOrMeta+Shift+s', '"strikethrough":true']]) {
    test(`TABLE-49 ${key} on a 2x2 range (top)`, async ({ page }) => {
      await mount(page, table('top', T3()));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectCells(page, [0, 0], [1, 1]);
        await page.keyboard.press(key);
        await until(page, b => JSON.stringify(b.find(x => x.id === 'c11')).includes(mark));
      });

      expect(json(after)).toContain(mark);
    });
  }

  test('TABLE-49 Cmd/Ctrl+B on a fully bold range removes the bold (top)', async ({ page }) => {
    const texts = { c00: '<b>T00</b>', c01: '<b>T01</b>', c10: '<b>T10</b>', c11: '<b>T11</b>' };

    await mount(page, table('top', { ...T3(), texts }));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectCells(page, [0, 0], [1, 1]);
      await page.keyboard.press('ControlOrMeta+b');
      await until(page, b => !JSON.stringify(b.find(x => x.id === 'c11')).includes('"bold"'));
    });

    expect(json(after)).not.toContain('"bold"');
  });

  for (const [key, dir] of [['ControlOrMeta+r', 'right'], ['ControlOrMeta+d', 'down']]) {
    test(`TABLE-50 fill ${dir} over a 2x3 range (top)`, async ({ page }) => {
      await mount(page, table('top', T3()));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectCells(page, [0, 0], [1, 2]);
        await page.keyboard.press(key);
        await expect.poll(async () => (await grid(page))[1][2]).toBe(dir === 'right' ? 'T10' : 'T02');
      });

      expect(json(after)).not.toContain('"T12"');
    });
  }

  test('TABLE-50 fill right from an empty source column (top)', async ({ page }) => {
    await mount(page, table('top', { ...T3(), texts: { c00: '', c10: '' } }));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectCells(page, [0, 0], [1, 2]);
      await page.keyboard.press('ControlOrMeta+r');
      await expect.poll(async () => (await grid(page))[1][2]).toBe('');
    });

    expect(json(after)).not.toContain('"T12"');
  });
});

test.describe('TABLE part 2: grid paste (e2e)', () => {
  const HTML_2X2 = {
    'text/html': '<table><tr><td>X1</td><td>Y1</td></tr><tr><td>X2</td><td>Y2</td></tr></table>',
    'text/plain': 'X1\tY1\nX2\tY2',
  };

  for (const ctx of ['top', 'toggle', 'column', 'column-ridden'] as Ctx[]) {
    test(`TABLE-51 paste a 2x2 html table over cells (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T3()));
      await ride(page, ctx);
      await plant(page, HTML_2X2);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c00');
        await realPaste(page);
        await until(page, has('Y2'));
      });

      expect(json(after)).not.toContain('"T11"');
    });
  }

  test('TABLE-53 paste a 2x2 html table over a merged region (top)', async ({ page }) => {
    await mount(page, table('top', { ...T3(), patch: { '00': { colspan: 2 }, '01': { blocks: [], mergedInto: [0, 0] } } }));
    await plant(page, HTML_2X2);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c00');
      await realPaste(page);
      await until(page, has('Y2'));
    });

    expect(json(after)).not.toContain('mergedInto');
  });

  test('TABLE-54 paste a real cell copy that carries a merge into another table (top)', async ({ page }) => {
    const source = tableBlocks({ rows: 2, cols: 2, patch: { '00': { colspan: 2 }, '01': { blocks: [], mergedInto: [0, 0] } } });
    const dest = tableBlocks({ rows: 3, cols: 3, id: 'tb2', prefix: 'd' });

    await mount(page, [P('before', 'before'), ...source, P('mid', 'between'), ...dest, P('out', 'outside')]);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await selectCells(page, [0, 0], [1, 1]);
    await page.keyboard.press('ControlOrMeta+c');
    await expect.poll(() => page.evaluate(async () => {
      const items = await navigator.clipboard.read();
      const html = items[0]?.types.includes('text/html') ? await (await items[0].getType('text/html')).text() : '';

      return html.includes('data-blok-table-cells') && html.includes('colspan');
    })).toBe(true);
    await page.mouse.click(5, 5);
    await pause(page);

    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'd00');
      await realPaste(page);
      await expect.poll(async () => (await grid(page, 'tb2'))[0][0]).toBe('T00@2x1');
    });

    expect(json(after)).toContain('"colspan":2');
  });

  test('TABLE-55 paste an html row with an empty cell (top)', async ({ page }) => {
    await mount(page, table('top', T3()));
    await plant(page, { 'text/html': '<table><tr><td>A</td><td></td></tr></table>', 'text/plain': 'A\t' });
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c00');
      await realPaste(page);
      await until(page, b => !has('"T01"')(b) && has('"A"')(b));
    });

    expect(json(after)).not.toContain('"T01"');
  });

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    test(`TABLE-56 paste a 1x1 html table inline mid-text (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T3()));
      await ride(page, ctx);
      await plant(page, { 'text/html': '<table><tr><td>xyz</td></tr></table>', 'text/plain': 'xyz' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c11', 1);
        await realPaste(page);
        await until(page, has('Txyz11'));
      });

      expect(json(after)).toContain('Txyz11');
    });
  }

  test('TABLE-57 paste a 1x1 list payload at the end of a filled cell paragraph (top)', async ({ page }) => {
    await mount(page, table('top', T3()));
    await plant(page, { ...cellClip([[{ blocks: [{ tool: 'list', data: { text: 'Item', style: 'unordered', depth: 0 } }] }]], 'Item') });
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c11');
      await realPaste(page);
      await until(page, b => b.some(x => x.type === 'list' && text(x) === 'Item'));
    });

    expect(json(after)).toContain('"T11"');
  });

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    test(`TABLE-59 paste an html table with content around it (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T3()));
      await ride(page, ctx);
      await plant(page, {
        'text/html': '<p>intro</p><table><tr><td>Q1</td><td>Q2</td></tr><tr><td>Q3</td><td>Q4</td></tr></table><p>outro</p>',
        'text/plain': 'intro\nQ1\tQ2\nQ3\tQ4\noutro',
      });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c00');
        await realPaste(page);
        await until(page, b => has('Q4')(b) && b.some(x => text(x) === 'outro')
          && !b.some(x => x.parent !== 'tbl' && x.type === 'paragraph' && text(x) === ''));
      });

      expect(json(after)).toContain('outro');
    });
  }

  test('TABLE-61 paste plain-text TSV with no html (top)', async ({ page }) => {
    await mount(page, table('top', T3()));
    await plant(page, { 'text/plain': 'a\tb\nc\td' });
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c00');
      await realPaste(page);
      await expect.poll(async () => (await grid(page))[1][1]).toBe('d');
    });

    expect(json(after)).not.toContain('"T11"');
  });
});

test.describe('TABLE part 2: editing inside a cell (e2e)', () => {
  for (const ctx of ['top', 'toggle', 'callout', 'column', 'column-ridden', 'tab'] as Ctx[]) {
    test(`TABLE-62 type in a cell paragraph (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T3()));
      await ride(page, ctx);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c11');
        await page.keyboard.type('xyz');
      });

      expect(json(after)).toContain('T11xyz');
    });
  }

  for (const ctx of ['top', 'toggle', 'column', 'column-ridden'] as Ctx[]) {
    test(`TABLE-63 Enter at the end of a cell paragraph, then type (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T3()));
      await ride(page, ctx);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c11');
        await page.keyboard.press('Enter');
        await page.keyboard.type('x');
        await until(page, b => b.some(x => x.parent === 'tbl' && text(x) === 'x'));
      // Enter then typing are two steps however fast, as in Notion (window-splits-merges.spec.ts U033).
      }, { steps: 2 });

      expect(json(after)).toContain('"x"');
    });

    test(`TABLE-63 Enter at the end of a cell paragraph (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T3()));
      await ride(page, ctx);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c11');
        await page.keyboard.press('Enter');
        await until(page, b => b.filter(x => x.parent === 'tbl').length === 10);
      });

      expect(JSON.stringify((after.saved as Saved[]).find(x => x.id === 'tbl'))).toContain('"c11",');
    });
  }

  test('TABLE-64 Enter at the start of a cell first paragraph (top)', async ({ page }) => {
    await mount(page, table('top', T3()));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c01', 0);
      await page.keyboard.press('Enter');
      await until(page, b => b.filter(x => x.parent === 'tbl').length === 10);
    });

    expect(json(after)).toContain('T01');
  });

  const TWO_IN_00 = (): TableSpec => ({ ...T3(), patch: { '00': { blocks: ['c00', 'c00b'] } }, texts: { c00: 'a', c00b: 'b' } });

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    test(`TABLE-65 Backspace at the start of a cell second paragraph (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, TWO_IN_00()));
      await ride(page, ctx);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c00b', 0);
        await page.keyboard.press('Backspace');
        await until(page, b => !b.some(x => x.id === 'c00b'));
      });

      expect(json(after)).toContain('"ab"');
    });
  }

  test('TABLE-66 Delete at the end of a cell first paragraph (top)', async ({ page }) => {
    await mount(page, table('top', TWO_IN_00()));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c00');
      await page.keyboard.press('Delete');
      await until(page, b => !b.some(x => x.id === 'c00b'));
    });

    expect(json(after)).toContain('"ab"');
  });
});

