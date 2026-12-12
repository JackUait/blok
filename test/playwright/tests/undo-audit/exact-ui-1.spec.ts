import type { Locator, Page } from '@playwright/test';

import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, mountExact, pause, REDO, snapshotExact } from '../helpers/undo-exactness';

/**
 * Area UI, part 1 (e2e): block menu and "+" gestures that need a real press,
 * a real selection, a dialog, a toast or a picker. Each must undo exactly.
 */

interface B {
  id: string;
  type: string;
  data: Record<string, unknown>;
  parent?: string;
  content?: string[];
}

const P = (id: string, text: string, parent?: string): B =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const OUT = P('out', 'outside');
const TEXTS: Record<string, string> = { c1: 'first', c2: 'second', c3: 'third' };

/** Each context holds c1, c2 (and c3 with `three`) under `box`, then a root block `out`. */
const ctx = (name: string, three = false): B[] => {
  const ids = three ? ['c1', 'c2', 'c3'] : ['c1', 'c2'];
  const kids = (parent?: string): B[] => ids.map(id => P(id, TEXTS[id], parent));

  switch (name) {
    case 'top':
      return [...kids(), OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ids }, ...kids('box'), OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ids }, ...kids('box'), OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: ids },
        ...kids('box'),
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'table-cell':
      return [
        P('a', 'above'),
        { id: 'box', type: 'table', data: { withHeadings: false, content: [[{ blocks: ids }, { blocks: ['z'] }]] }, content: [...ids, 'z'] },
        ...kids('box'),
        P('z', 'other cell', 'box'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${name}`);
  }
};

/** Puts `blocks` (roots get the parent) inside the container of `name`, after a paragraph `pre`. */
const place = (name: string, blocks: B[]): B[] => {
  const rootIds = blocks.filter(bl => bl.parent === undefined).map(bl => bl.id);
  const inBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'box' } : bl));
  const PRE = P('pre', 'before');

  switch (name) {
    case 'top':
      return [PRE, ...blocks, OUT];
    case 'toggle':
      return [PRE, { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'column':
      return [
        PRE,
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: rootIds },
        ...inBox,
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${name}`);
  }
};

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const TUNES_POPOVER = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';
const NESTED_POPOVER = '[data-blok-nested="true"] [data-blok-testid="popover-container"]';
const MENU_KEY = process.platform === 'darwin' ? 'Meta+/' : 'Control+/';

const editable = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

/** Hover the block until its handle shows, click it, and wait for its menu on that block. */
const openTunes = async (page: Page, id: string): Promise<void> => {
  const box = await page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`).first().boundingBox();

  if (box === null) {
    throw new Error(`no box for ${id}`);
  }
  for (const [fx, fy] of [[0.5, 0.5], [0.1, 0.1], [0.5, 0.05], [0.9, 0.5]]) {
    await page.mouse.move(box.x + box.width * fx, box.y + Math.min(box.height * fy, box.height - 2));
    const handle = page.locator(HANDLE);

    if (!(await handle.isVisible())) {
      continue;
    }
    await handle.click();
    await expect(page.locator(TUNES_POPOVER)).toBeVisible();
    if (await page.locator(`[data-blok-id="${id}"][data-blok-selected="true"]`).count() > 0) {
      return;
    }
    await page.keyboard.press('Escape');
    await pause(page, 200);
  }
  throw new Error(`could not open the block menu for ${id}`);
};

const tune = (page: Page, name: string): Locator =>
  page.locator(`${TUNES_POPOVER} [data-blok-testid="popover-item"][data-blok-item-name="${name}"]`);

const nested = (page: Page, name: string): Locator =>
  page.locator(`${NESTED_POPOVER} [data-blok-item-name="${name}"]`);

const convert = async (page: Page, id: string, to: string): Promise<void> => {
  await openTunes(page, id);
  await tune(page, 'convert-to').click();
  await nested(page, to).click();
  await expect(page.locator(TUNES_POPOVER)).toBeHidden();
};

/** Caret in `first`, then Shift+ArrowDown to select `count` blocks, then the menu by shortcut. */
const selectAndOpenMenu = async (page: Page, first: string, count: number, next: string[] = []): Promise<void> => {
  await editable(page, first).click();
  if (next.length === 0) {
    for (let i = 1; i < count; i++) {
      await page.keyboard.press('Shift+ArrowDown');
    }
  } else {
    // Inside a table cell neither Shift+ArrowDown nor Shift+click selects blocks,
    // so the selection is set through Blok's own BlockSelection; the menu pick stays real.
    await page.keyboard.press('Escape');
    await page.evaluate((ids) => {
      const mod = (window.blokInstance as unknown as {
        module: {
          blockSelection: { selectBlock: (b: unknown) => void };
          blockManager: { getBlockById: (id: string) => unknown };
        };
      }).module;

      ids.forEach(id => mod.blockSelection.selectBlock(mod.blockManager.getBlockById(id)));
    }, [first, ...next]);
  }
  await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(count);
  await pause(page);
  await page.keyboard.press(MENU_KEY);
  await expect(page.locator(TUNES_POPOVER)).toBeVisible();
};

/** The menu's Delete-key listener sits on the menu; the search field keeps Delete for text. */
const pressDeleteInMenu = async (page: Page): Promise<void> => {
  await tune(page, 'duplicate').evaluate((el) => {
    el.setAttribute('tabindex', '-1');
    (el as HTMLElement).focus();
  });
  await page.keyboard.press('Delete');
  await expect(page.locator(TUNES_POPOVER)).toBeHidden();
};

/** A typed edit just before the gesture, so its own step must stay apart from the gesture's. */
const typeBefore = async (page: Page, id: string): Promise<void> => {
  await editable(page, id).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' typed');
  await pause(page);
};

const mount = async (page: Page, blocks: B[]): Promise<void> => {
  await mountExact(page, blocks);
};

/** Like mountExact, with extra tool classes given as source text. */
const mountWithTools = async (page: Page, blocks: B[], classCode: Record<string, string>): Promise<void> => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ list, sources }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    window.localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    const tools = Object.fromEntries(Object.entries(sources).map(([name, code]) => {
      // eslint-disable-next-line no-new-func -- the tool class arrives as source text
      const make = new Function(`return (${code});`) as () => unknown;

      return [name, { class: make() }];
    }));
    const blok = new window.Blok({ holder: 'blok', tools, data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { list: blocks, sources: classCode });
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

const MULTI_ITEM_TOOL = `class MultiItem {
  static get toolbox() { return { title: 'Multi', icon: '<svg></svg>' }; }
  static get conversionConfig() {
    return {
      export: (data) => data.items.map((item) => item.content).join('\\n'),
      import: (text) => ({ items: text.split('\\n').map((content) => ({ content })) }),
    };
  }
  constructor({ data }) { this.data = { items: (data && data.items) || [{ content: '' }] }; }
  render() { const el = document.createElement('div'); el.textContent = this.data.items.map((i) => i.content).join(' / '); return el; }
  save() { return this.data; }
}`;

const SCHEMA = [
  { id: 'prop-title', name: 'Title', type: 'title', position: 'a0' },
  { id: 'prop-status', name: 'Status', type: 'select', position: 'a1', config: { options: [{ id: 'opt-todo', label: 'Todo', color: 'gray', position: 'a0' }] } },
];

const database = (id: string, rows: string[]): B => ({
  id,
  type: 'database',
  data: {
    title: 'Tasks',
    schema: SCHEMA,
    views: [{ id: `${id}-v`, name: 'Board', type: 'board', position: 'a0', groupBy: 'prop-status', sorts: [], filters: [], visibleProperties: ['prop-title'] }],
    activeViewId: `${id}-v`,
  },
  content: rows,
});

const row = (id: string, parent: string, title: string, position: string, content?: string[]): B => ({
  id,
  type: 'database-row',
  parent,
  data: { position, title, properties: { 'prop-title': title, 'prop-status': 'opt-todo' } },
  ...(content === undefined ? {} : { content }),
});

const rowsOf = (dbId: string): B[] => [
  database(dbId, ['row-1', 'row-2']),
  row('row-1', dbId, 'Card one', 'a0', ['row-1-body']),
  P('row-1-body', 'Body text', 'row-1'),
  row('row-2', dbId, 'Card two', 'a1'),
];

test.describe('UI part 1 (e2e): block menu gestures undo exactly', () => {
  test.describe.configure({ timeout: 60_000 });

  test('UI-1 turn into heading 2 (top)', async ({ page }) => {
    await mount(page, ctx('top'));
    const { after } = await expectExactUndoE2E(page, () => convert(page, 'c1', 'header-2'));

    expect(JSON.stringify(after.saved)).toContain('"type":"header"');
  });

  test('UI-1 turn into callout (top)', async ({ page }) => {
    await mount(page, ctx('top'));
    const { after } = await expectExactUndoE2E(page, () => convert(page, 'c1', 'callout'));

    expect(JSON.stringify(after.saved)).toContain('"type":"callout"');
  });

  test('UI-2 heading to toggle heading 2 (top)', async ({ page }) => {
    await mount(page, place('top', [{ id: 'hx', type: 'header', data: { text: 'Section', level: 2 } }, P('p-after', 'after'), P('p-more', 'more')]));
    const { after } = await expectExactUndoE2E(page, () => convert(page, 'hx', 'toggle-header-2'));

    expect(JSON.stringify(after.saved)).toContain('"isToggleable":true');
  });

  test('UI-3 two blocks to heading 2 (top)', async ({ page }) => {
    await mount(page, ctx('top', true));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectAndOpenMenu(page, 'c1', 2, []);
      await tune(page, 'convert-to').click();
      await nested(page, 'header-2').click();
      await expect(page.locator(TUNES_POPOVER)).toBeHidden();
    });

    expect(JSON.stringify(after.saved).match(/"type":"header"/g)).toHaveLength(2);
  });

  // A cell's Turn into menu lists no heading (table-restrictions.ts).
  test('UI-3 two blocks to a bulleted list (table-cell)', async ({ page }) => {
    await mount(page, ctx('table-cell', true));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectAndOpenMenu(page, 'c1', 2, ['c2']);
      await tune(page, 'convert-to').click();
      await nested(page, 'bulleted-list').click();
      await expect(page.locator(TUNES_POPOVER)).toBeHidden();
    });

    expect(JSON.stringify(after.saved).match(/"type":"list"/g)).toHaveLength(2);
  });

  test('UI-4 three paragraphs merge into one multi-item block (top)', async ({ page }) => {
    await mountWithTools(page, ctx('top', true), { multi: MULTI_ITEM_TOOL });
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectAndOpenMenu(page, 'c1', 3);
      await tune(page, 'convert-to').click();
      await nested(page, 'multi').click();
      await expect(page.locator(TUNES_POPOVER)).toBeHidden();
    });

    expect(JSON.stringify(after.saved)).toContain('"type":"multi"');
  });

  for (const c of ['top', 'toggle']) {
    test(`UI-12 Delete key in the open block menu (${c})`, async ({ page }) => {
      await mount(page, ctx(c));
      const { after } = await expectExactUndoE2E(page, async () => {
        await openTunes(page, 'c1');
        await pressDeleteInMenu(page);
      });

      expect(JSON.stringify(after.saved)).not.toContain('"id":"c1"');
    });
  }

  for (const c of ['top', 'toggle', 'callout', 'column', 'table-cell']) {
    test(`UI-13 delete two of three selected blocks (${c})`, async ({ page }) => {
      await mount(page, ctx(c, true));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectAndOpenMenu(page, 'c1', 2, c === 'table-cell' ? ['c2'] : []);
        await tune(page, 'delete').click();
      });

      expect(JSON.stringify(after.saved)).not.toContain('"id":"c1"');
    });

    test(`UI-13 delete two of three selected blocks with the Delete key (${c})`, async ({ page }) => {
      await mount(page, ctx(c, true));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectAndOpenMenu(page, 'c1', 2, c === 'table-cell' ? ['c2'] : []);
        await pressDeleteInMenu(page);
      });

      expect(JSON.stringify(after.saved)).not.toContain('"id":"c1"');
    });
  }

  for (const c of ['toggle', 'callout', 'column']) {
    test(`UI-13 delete every child of the container (${c})`, async ({ page }) => {
      await mount(page, ctx(c));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectAndOpenMenu(page, 'c1', 2);
        await tune(page, 'delete').click();
      });

      expect(JSON.stringify(after.saved)).not.toContain('"id":"c2"');
    });

    test(`UI-13 delete every child of the container with the Delete key (${c})`, async ({ page }) => {
      await mount(page, ctx(c));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectAndOpenMenu(page, 'c1', 2);
        await pressDeleteInMenu(page);
      });

      expect(JSON.stringify(after.saved)).not.toContain('"id":"c2"');
    });
  }

  test('UI-14 delete a selection of every block (top)', async ({ page }) => {
    await mount(page, ctx('top'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectAndOpenMenu(page, 'c1', 3);
      await tune(page, 'delete').click();
    });

    expect(JSON.stringify(after.saved)).not.toContain('"id":"out"');
  });

  test('UI-14 delete a selection of every block with the Delete key (top)', async ({ page }) => {
    await mount(page, ctx('top'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectAndOpenMenu(page, 'c1', 3);
      await pressDeleteInMenu(page);
    });

    expect(JSON.stringify(after.saved)).not.toContain('"id":"out"');
  });

  test('UI-15 delete every block of a table cell (table-cell)', async ({ page }) => {
    await mount(page, ctx('table-cell'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectAndOpenMenu(page, 'c1', 2, ['c2']);
      await tune(page, 'delete').click();
    });

    expect(JSON.stringify(after.saved)).not.toContain('"id":"c1"');
  });

  test('UI-15 delete every block of a table cell with the Delete key (table-cell)', async ({ page }) => {
    await mount(page, ctx('table-cell'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectAndOpenMenu(page, 'c1', 2, ['c2']);
      await pressDeleteInMenu(page);
    });

    expect(JSON.stringify(after.saved)).not.toContain('"id":"c1"');
  });

  for (const c of ['top', 'column', 'toggle']) {
    test(`UI-16 Move to Trash on a database after its confirm dialog (${c})`, async ({ page }) => {
      await mount(page, place(c, rowsOf('db')));
      await typeBefore(page, 'pre');
      const { after } = await expectExactUndoE2E(page, async () => {
        await openTunes(page, 'db');
        await tune(page, 'delete').click();
        const dialog = page.getByRole('alertdialog');

        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: 'Move to Trash' }).click();
        await expect(page.locator('[data-blok-id="db"]')).toHaveCount(0);
      }, { freshLoad: false });

      expect(JSON.stringify(after.saved)).toContain('before typed');
    });
  }

  for (const c of ['top', 'toggle']) {
    test(`UI-17 page Move to Trash, Restore from the toast, then redo (${c})`, async ({ page }) => {
      const blocks = c === 'top'
        ? [P('pre', 'before'), { id: 'sub', type: 'page', data: { pageId: 'child-page' } }, OUT]
        : [P('pre', 'before'), { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['sub'] }, { id: 'sub', type: 'page', data: { pageId: 'child-page' }, parent: 'box' }, OUT];

      await mount(page, blocks);
      const before = await snapshotExact(page);

      await openTunes(page, 'sub');
      await tune(page, 'delete').click();
      const dialog = page.getByRole('alertdialog');

      if (await dialog.isVisible()) {
        await dialog.getByRole('button', { name: 'Move to Trash' }).click();
      }
      const toast = page.getByTestId('notification').filter({ hasText: 'Moved to Trash' });

      await expect(toast).toBeVisible();
      await pause(page);
      const after = await snapshotExact(page);

      expect(after).not.toEqual(before);
      await toast.getByRole('button', { name: 'Restore' }).click();
      await pause(page);
      const restored = await snapshotExact(page);

      expect(restored.saved, 'restore: saved').toEqual(before.saved);
      expect(restored.model, 'restore: model').toEqual(before.model);
      expect(restored.dom, 'restore: dom').toEqual(before.dom);
      expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'restore: a phantom step remains').toBe(false);

      await editable(page, 'pre').click();
      await page.keyboard.press(REDO);
      await pause(page, 300);
      const redone = await snapshotExact(page);

      expect(redone.saved, 'redo: saved').toEqual(after.saved);
      expect(redone.model, 'redo: model').toEqual(after.model);
      expect(redone.dom, 'redo: dom').toEqual(after.dom);
    });

    test(`UI-17 page Move to Trash undone with Cmd+Z (${c})`, async ({ page }) => {
      const blocks = c === 'top'
        ? [P('pre', 'before'), { id: 'sub', type: 'page', data: { pageId: 'child-page' } }, OUT]
        : [P('pre', 'before'), { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['sub'] }, { id: 'sub', type: 'page', data: { pageId: 'child-page' }, parent: 'box' }, OUT];

      await mount(page, blocks);
      const { after } = await expectExactUndoE2E(page, async () => {
        await openTunes(page, 'sub');
        await tune(page, 'delete').click();
        const dialog = page.getByRole('alertdialog');

        if (await dialog.isVisible()) {
          await dialog.getByRole('button', { name: 'Move to Trash' }).click();
        }
        await expect(page.getByTestId('notification').filter({ hasText: 'Moved to Trash' })).toBeVisible();
      });

      expect(JSON.stringify(after.saved)).not.toContain('"id":"sub"');
    });
  }

  // Columns refuse moves across their edge, so a block in one offers no Move to.
  test('UI-18 Move to is not offered inside a column (column)', async ({ page }) => {
    await mount(page, [...place('column', [P('mv', 'move me')]), ...rowsOf('db')]);
    await openTunes(page, 'mv');
    await expect(tune(page, 'duplicate')).toBeVisible();
    await expect(tune(page, 'move-to')).toHaveCount(0);
  });

  test('UI-19 Move to is not offered for a selection inside a column (column)', async ({ page }) => {
    await mount(page, [...ctx('column'), ...rowsOf('db')]);
    await selectAndOpenMenu(page, 'c1', 2);
    await expect(tune(page, 'duplicate')).toBeVisible();
    await expect(tune(page, 'move-to')).toHaveCount(0);
  });

  for (const c of ['top', 'toggle']) {
    test(`UI-18 Move to a row page (${c})`, async ({ page }) => {
      await mount(page, [...place(c, [P('mv', 'move me')]), ...rowsOf('db')]);
      await typeBefore(page, 'pre');
      const { after } = await expectExactUndoE2E(page, async () => {
        await openTunes(page, 'mv');
        await tune(page, 'move-to').click();
        await page.getByRole('listbox', { name: 'Move to' }).getByRole('option').filter({ hasText: 'Card two' }).click();
        await expect(page.getByTestId('page-picker-search-input')).toHaveCount(0);
      }, { freshLoad: false });

      expect(JSON.stringify(after.saved)).toContain('"parent":"row-2"');
    });
  }

  for (const c of ['top']) {
    test(`UI-19 Move to with two selected blocks (${c})`, async ({ page }) => {
      await mount(page, [...ctx(c), ...rowsOf('db')]);
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectAndOpenMenu(page, 'c1', 2);
        await tune(page, 'move-to').click();
        await page.getByRole('listbox', { name: 'Move to' }).getByRole('option').filter({ hasText: 'Card one' }).click();
        await expect(page.getByTestId('page-picker-search-input')).toHaveCount(0);
      });

      expect(JSON.stringify(after.saved)).toContain('"content":["row-1-body","c1","c2"]');
    });
  }

  test('UI-23 two swatches picked in one open menu (top)', async ({ page }) => {
    await mount(page, ctx('top'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await openTunes(page, 'c1');
      await tune(page, 'block-color').click();
      await page.getByTestId('block-color-swatch-textColor-red').click();
      await pause(page);
      await page.getByTestId('block-color-swatch-backgroundColor-blue').click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(page.locator(TUNES_POPOVER)).toBeHidden();
    }, { steps: 2 });

    expect(JSON.stringify(after.saved)).toContain('"backgroundColor":"blue"');
  });

  for (const tool of ['header-2', 'bulleted-list', 'toggle', 'quote', 'code', 'divider']) {
    test(`UI-29 plus button then ${tool} (top)`, async ({ page }) => {
      await mount(page, ctx('top'));
      const { after } = await expectExactUndoE2E(page, async () => {
        await editable(page, 'c1').hover();
        await page.getByTestId('plus-button').click();
        await page.locator(`[data-blok-testid="popover-item"][data-blok-item-name="${tool}"]`).click();
      });

      expect((after.saved as unknown[]).length).toBe(4);
    });
  }

  for (const c of ['top', 'column', 'toggle']) {
    for (const tool of ['table', 'callout', 'column_list-2']) {
      test(`UI-30 plus button then ${tool} (${c})`, async ({ page }) => {
        await mount(page, ctx(c));
        const { after } = await expectExactUndoE2E(page, async () => {
          await editable(page, 'c1').hover();
          await page.getByTestId('plus-button').click();
          await page.locator(`[data-blok-testid="popover-item"][data-blok-item-name="${tool}"]`).click();
        });

        expect(JSON.stringify(after.saved)).toContain(`"type":"${tool.replace(/-\d$/, '')}"`);
      });
    }
  }
});
