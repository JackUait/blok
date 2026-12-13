import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { gotoTestPage } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, snapshotExact, type ExactSnapshot } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * GAP part 1 in Chromium: gestures jsdom cannot drive (paste, menus, keys) and
 * repros of the reds in test/unit/undo-audit/exact-gap-1.test.ts.
 */

type Block = Record<string, unknown>;
type Api = Record<string, (...args: unknown[]) => unknown>;

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const OUT = P('out', 'outside');

/** c1..cn under `box` in every container, plus a root `out`. */
const ctxOf = (name: string, n = 2): Block[] => {
  const content = ['c1', 'c2', 'c3'].slice(0, n);
  const kids = (parent?: string): Block[] => ['first', 'second', 'third'].slice(0, n).map((text, i) => P(`c${i + 1}`, text, parent));

  switch (name) {
    case 'top':
      return [...kids(), OUT];
    case 'toggle':
    case 'toggle-collapsed':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: name === 'toggle' }, content }, ...kids('box'), OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content }, ...kids('box'), OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content },
        ...kids('box'),
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'table-cell':
      return [
        P('before', 'before'),
        {
          id: 'box',
          type: 'table',
          data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: content, id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }]] },
          content: [...content, 'c01'],
        },
        ...kids('box'),
        P('c01', 'B1', 'box'),
        OUT,
      ];
    case 'list-nested':
      return [
        { id: 'box', type: 'list', data: { text: 'parent', style: 'unordered' }, content },
        ...['first', 'second', 'third'].slice(0, n).map((text, i) => ({ id: `c${i + 1}`, type: 'list', parent: 'box', data: { text, style: 'unordered', depth: 1 } })),
        OUT,
      ];
    default:
      throw new Error(`no context ${name}`);
  }
};
const parentOf = (name: string): string | null => (name === 'top' ? null : 'box');

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const TUNES_POPOVER = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';
const NESTED_POPOVER = '[data-blok-nested="true"] [data-blok-testid="popover-container"]';

const tune = (page: Page, name: string): Locator =>
  page.locator(`${TUNES_POPOVER} [data-blok-testid="popover-item"][data-blok-item-name="${name}"]`);

const openTunes = async (page: Page, id: string): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`).first().hover();
  await page.locator(HANDLE).click();
  await expect(page.locator(TUNES_POPOVER)).toBeVisible();
};

/**
 * The harness check with one attribute dropped: data-blok-navigation-focused is the
 * keyboard navigation-mode focus marker (blockSelection.ts sets it on the focused
 * holder), a focus state. Used only to see whether anything else differs.
 */
const UNDO_KEY = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const REDO_KEY = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z';
const withoutNavFocus = (x: ExactSnapshot): ExactSnapshot => ({
  ...x,
  dom: (x.dom as Array<{ attrs: Record<string, string> }>).map((row) => {
    const { 'data-blok-navigation-focused': _focus, ...attrs } = row.attrs;

    return { ...row, attrs };
  }),
});
const exactWithoutNavFocus = async (page: Page, gesture: () => Promise<void>): Promise<{ before: ExactSnapshot; after: ExactSnapshot }> => {
  const look = async (): Promise<ExactSnapshot> => withoutNavFocus(await snapshotExact(page));
  const before = await look();

  await gesture();
  await pause(page);
  const after = await look();

  expect(after).not.toEqual(before);
  await page.keyboard.press(UNDO_KEY);
  await pause(page, 300);
  expect(await look(), 'undo').toEqual(before);
  expect(await page.evaluate(() => window.blokInstance?.history.canUndo())).toBe(false);
  await page.keyboard.press(REDO_KEY);
  await pause(page, 300);
  expect(await look(), 'redo').toEqual(after);
  await page.keyboard.press(UNDO_KEY);
  await pause(page, 300);
  expect(await look(), 'undo after redo').toEqual(before);

  return { before, after };
};

const savedOf = (s: ExactSnapshot, id: string): Block | undefined =>
  (s.saved as Block[]).find(block => block.id === id);

/** Pastes `html` where the caret is, as the browser's paste event would. */
const pasteHtml = (page: Page, html: string): Promise<void> => page.evaluate((markup) => {
  const target = document.activeElement ?? document.body;
  const data = new DataTransfer();

  data.setData('text/html', markup);
  data.setData('text/plain', 'A\tB');
  target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
}, html);

/** The HTML Blok writes for a copied 1x2 cell range (table-cell-clipboard.ts buildClipboardHtml). */
const CELLS_HTML = ((): string => {
  const payload = {
    rows: 1,
    cols: 2,
    cells: [[
      { blocks: [{ tool: 'paragraph', data: { text: 'A' } }] },
      { blocks: [{ tool: 'paragraph', data: { text: 'B' } }] },
    ]],
  };

  return `<table data-blok-table-cells='${JSON.stringify(payload)}'><tr><td>A</td><td>B</td></tr></table>`;
})();

test.describe('GAP part 1: undo restores the exact document (Chromium)', () => {
  test.describe('GAP-1 paste a table-cell payload outside any table', () => {
    for (const name of ['top', 'toggle', 'callout', 'column']) {
      test(`GAP-1 paste into an empty paragraph replaces it (${name})`, async ({ page }) => {
        const blocks = ctxOf(name).map(block => (block.id === 'c2' ? P('c2', '', parentOf(name) ?? undefined) : block));

        await mountExact(page, blocks as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await page.locator('[data-blok-id="c2"] [contenteditable="true"]').first().click();
          await pasteHtml(page, CELLS_HTML);
          await expect.poll(() => page.locator('[data-blok-id] table, [data-blok-component="table"]').count()).toBeGreaterThan(0);
        });

        expect((after.saved as Block[]).some(block => block.type === 'table')).toBe(true);
      });

      test(`GAP-1 paste into a non-empty paragraph inserts after it (${name})`, async ({ page }) => {
        await mountExact(page, ctxOf(name) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await page.getByText('second', { exact: true }).click();
          await page.keyboard.press('End');
          await pasteHtml(page, CELLS_HTML);
          await expect.poll(() => page.locator('[data-blok-component="table"]').count()).toBeGreaterThan(0);
        });

        expect((after.saved as Block[]).some(block => block.type === 'table')).toBe(true);
      });
    }
  });

  test.describe('GAP-33 the same action via the API and via the UI', () => {
    interface Action {
      name: string;
      api: (name: string) => (page: Page) => Promise<void>;
      ui: (page: Page) => Promise<void>;
    }
    const ACTIONS: Action[] = [
      {
        name: 'convert to quote',
        api: () => async (page) => {
          await page.evaluate(async () => {
            await (window.blokInstance?.blocks as unknown as Api).convert('c2', 'quote');
          });
        },
        ui: async (page) => {
          await openTunes(page, 'c2');
          await tune(page, 'convert-to').click();
          await page.locator(NESTED_POPOVER).getByRole('menuitem', { name: 'Quote', exact: true }).click();
        },
      },
      {
        name: 'delete',
        api: () => async (page) => {
          await page.evaluate(async () => {
            const blocks = window.blokInstance?.blocks as unknown as Api;

            await blocks.delete(blocks.getBlockIndex('c2'));
          });
        },
        ui: async (page) => {
          await openTunes(page, 'c2');
          await tune(page, 'delete').click();
        },
      },
      {
        name: 'move up',
        api: name => async (page) => {
          await page.evaluate((parentId) => {
            (window.blokInstance?.blocks as unknown as Api).moveTo('c2', { parentId, position: { before: 'c1' } });
          }, parentOf(name));
        },
        ui: async (page) => {
          await page.getByText('second', { exact: true }).click();
          await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+ArrowUp' : 'Control+Shift+ArrowUp');
        },
      },
    ];

    for (const name of ['top', 'toggle', 'callout', 'column', 'table-cell']) {
      // A table-cell block has no block menu of its own: the handle opens the table's menu.
      for (const action of ACTIONS.filter(a => !(name === 'table-cell' && a.name !== 'move up'))) {
        test(`GAP-33 ${action.name}: API and UI agree (${name})`, async ({ page }) => {
          await mountExact(page, ctxOf(name) as never);
          const viaApi = await expectExactUndoE2E(page, () => action.api(name)(page), { via: 'api' });

          await mountExact(page, ctxOf(name) as never);
          const viaUi = await expectExactUndoE2E(page, () => action.ui(page));

          expect(viaUi.after.saved, 'saved after the gesture').toEqual(viaApi.after.saved);
          expect(viaUi.after.model, 'model after the gesture').toEqual(viaApi.after.model);
        });

        test(`GAP-33 ${action.name}: API and UI agree, navigation focus marker dropped (${name})`, async ({ page }) => {
          await mountExact(page, ctxOf(name) as never);
          const viaApi = await expectExactUndoE2E(page, () => action.api(name)(page), { via: 'api' });

          await mountExact(page, ctxOf(name) as never);
          const viaUi = await exactWithoutNavFocus(page, () => action.ui(page));

          expect(viaUi.after.saved, 'saved after the gesture').toEqual(viaApi.after.saved);
          expect(viaUi.after.model, 'model after the gesture').toEqual(viaApi.after.model);
        });
      }
    }
  });

  test.describe('GAP-33 a callout deleted from its menu, children promoted', () => {
    test('GAP-33 delete the callout via its block menu: redo leaves no stale depth (callout)', async ({ page }) => {
      await mountExact(page, ctxOf('callout') as never);
      const { after } = await exactWithoutNavFocus(page, async () => {
        // A callout's first child carries its text, so this handle is the callout's (CORE-54).
        await openTunes(page, 'c1');
        await tune(page, 'delete').click();
      });

      expect(savedOf(after, 'box')).toBeUndefined();
    });

    test('GAP-33 delete the callout via the API: redo leaves no stale depth (callout)', async ({ page }) => {
      await mountExact(page, ctxOf('callout') as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.evaluate(async () => {
          const blocks = window.blokInstance?.blocks as unknown as Api;

          await blocks.delete(blocks.getBlockIndex('box'));
        });
      }, { via: 'api' });

      expect(savedOf(after, 'box')).toBeUndefined();
    });
  });

  test.describe('repros of the jsdom reds', () => {
    test('GAP-2 moveChild down one keeps the order it asks for (toggle)', async ({ page }) => {
      await mountExact(page, ctxOf('toggle', 3) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.evaluate(() => {
          (window.blokInstance?.blocks.getById('box') as unknown as { moveChild: (id: string, d: number) => void }).moveChild('c1', 1);
        });
      }, { via: 'api' });

      expect((after.saved as Block[]).filter(block => block.parent === 'box').map(block => block.id)).toEqual(['c2', 'c1', 'c3']);
    });

    test('GAP-2 moveChild to the last slot keeps the child in its parent (toggle)', async ({ page }) => {
      await mountExact(page, ctxOf('toggle', 3) as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.evaluate(() => {
          (window.blokInstance?.blocks.getById('box') as unknown as { moveChild: (id: string, d: number) => void }).moveChild('c1', 2);
        });
      }, { via: 'api' });

      expect(savedOf(after, 'c1')?.parent).toBe('box');
    });

    test('GAP-5 delete then undo keeps a loaded block tune (top)', async ({ page }) => {
      await gotoTestPage(page);
      await page.waitForFunction(() => typeof window.Blok === 'function');
      await page.evaluate(async () => {
        if (window.blokInstance) {
          await window.blokInstance.destroy?.();
          window.blokInstance = undefined;
        }
        document.getElementById('blok')?.remove();
        const holder = document.createElement('div');

        holder.id = 'blok';
        document.body.appendChild(holder);

        /** A block tune that stores data. */
        class MarkTune {
          public static isTune = true;
          private readonly data: { on: boolean };

          constructor({ data }: { data?: { on: boolean } }) {
            this.data = data ?? { on: false };
          }

          public render(): HTMLElement {
            return document.createElement('div');
          }

          public save(): { on: boolean } {
            return this.data;
          }
        }
        const blok = new window.Blok({
          holder: 'blok',
          tools: { mark: MarkTune as never },
          tunes: ['mark'],
          data: { blocks: [
            { id: 'c1', type: 'paragraph', data: { text: 'first' } },
            { id: 's1', type: 'paragraph', data: { text: 'tuned' }, tunes: { mark: { on: true } } },
            { id: 'out', type: 'paragraph', data: { text: 'outside' } },
          ] },
        });

        window.blokInstance = blok;
        await blok.isReady;
      });
      await pause(page);
      const { before } = await expectExactUndoE2E(page, async () => {
        await page.evaluate(async () => {
          const blocks = window.blokInstance?.blocks as unknown as Api;

          await blocks.delete(blocks.getBlockIndex('s1'));
        });
      }, { via: 'api' });

      expect(savedOf(before, 's1')?.tunes).toEqual({ mark: { on: true } });
    });

    for (const [label, command, args] of [
      ['blocks.update widthRatio', null, {}],
      ['agent column_list.setWidths', 'column_list.setWidths', { id: 'cl', ratios: [2, 1] }],
      ['agent column_list.addColumn', 'column_list.addColumn', { id: 'cl', at: 1 }],
      ['agent column_list.removeColumn', 'column_list.removeColumn', { id: 'cl', index: 0 }],
    ] as Array<[string, string | null, Record<string, unknown>]>) {
      test(`GAP-6 undo of ${label} keeps the column list (top)`, async ({ page }) => {
        await mountExact(page, [
          { id: 'cl', type: 'column_list', data: {}, content: ['col0', 'col1'] },
          { id: 'col0', type: 'column', data: {}, parent: 'cl', content: ['k0'] },
          P('k0', 'zero', 'col0'),
          { id: 'col1', type: 'column', data: {}, parent: 'cl', content: ['k1'] },
          P('k1', 'one', 'col1'),
          OUT,
        ] as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await page.evaluate(async ({ cmd, cmdArgs }) => {
            const blok = window.blokInstance as unknown as {
              blocks: Api;
              agent: { begin: (o: unknown) => { execute: (b: unknown) => Promise<{ ok: boolean }>; end: () => void } };
            };

            if (cmd === null) {
              await blok.blocks.update('col0', { widthRatio: 2 });

              return;
            }
            const turn = blok.agent.begin({ agent: { id: 'bot', name: 'Bot' } });
            const result = await turn.execute({ commands: [{ name: cmd, args: cmdArgs }] });

            turn.end();
            if (!result.ok) {
              throw new Error(JSON.stringify(result));
            }
          }, { cmd: command, cmdArgs: args });
        }, { via: 'api' });

        expect(after.saved).not.toEqual([]);
      });
    }

    // A cell refuses a heading (table-restrictions.ts): the convert changes nothing.
    test('GAP-19 convert a table-cell paragraph to header changes nothing and adds no step (table-cell)', async ({ page }) => {
      await mountExact(page, ctxOf('table-cell') as never);
      const before = await snapshotExact(page);

      await page.evaluate(async () => {
        await (window.blokInstance?.blocks as unknown as Api).convert('c1', 'header');
      });
      await pause(page);

      expect(await snapshotExact(page)).toEqual(before);
      expect(await page.evaluate(() => window.blokInstance?.history.canUndo())).toBe(false);
    });

    for (const name of ['toggle-collapsed']) {
      test(`GAP-38 update of a hidden child keeps it hidden; undo opens the toggle (lab 3 answer 4) (${name})`, async ({ page }) => {
        await mountExact(page, ctxOf(name) as never);
        const hidden = (): Promise<boolean> => page.evaluate(() => {
          const holder = document.querySelector<HTMLElement>('[data-blok-id="c1"]');

          return holder !== null && getComputedStyle(holder).display === 'none';
        });

        expect(await hidden(), 'the fixture child starts hidden').toBe(true);
        const before = await snapshotExact(page);

        await page.evaluate(async () => {
          await (window.blokInstance?.blocks as unknown as Api).update('c1', { text: 'x' });
        });
        await pause(page);
        expect(await hidden(), 'the update showed a child of a closed toggle').toBe(true);
        const after = await snapshotExact(page);

        await page.evaluate(() => window.blokInstance?.history.undo());
        await pause(page);
        // Lab 3 answer 4 (USER, 2026-12-12): undo of an API change opens the toggle so the change shows.
        expect(await hidden(), 'undo left the changed child hidden').toBe(false);
        const undone = await snapshotExact(page);

        expect(undone.saved).toEqual(before.saved);
        expect(undone.model).toEqual(before.model);
        expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'undo: a phantom step remains').toBe(false);

        await page.evaluate(() => window.blokInstance?.history.redo());
        await pause(page);
        const redone = await snapshotExact(page);

        expect(redone.saved).toEqual(after.saved);
        expect(redone.model).toEqual(after.model);
      });
    }

    test('GAP-21 moveTo a nested list item out to the root (list-nested)', async ({ page }) => {
      await mountExact(page, ctxOf('list-nested') as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.evaluate(() => {
          (window.blokInstance?.blocks as unknown as Api).moveTo('c1', { parentId: null, position: 'end' });
        });
      }, { via: 'api' });

      expect(savedOf(after, 'c1')?.parent).toBeUndefined();
    });

    for (const name of ['top', 'toggle']) {
      test(`GAP-35 dispatchChange then undo in the same task (${name})`, async ({ page }) => {
        await mountExact(page, ctxOf(name) as never);
        const before = await snapshotExact(page);

        await page.evaluate(() => {
          const editable = document.querySelector<HTMLElement>('[data-blok-id="c1"] [contenteditable="true"]');

          if (editable === null) {
            throw new Error('no editable');
          }
          editable.textContent = 'typed';
          (window.blokInstance?.blocks.getById('c1') as unknown as { dispatchChange: () => void }).dispatchChange();
          window.blokInstance?.history.undo();
        });
        await pause(page);
        const undone = await snapshotExact(page);

        expect(undone.saved, 'undo in the same task: saved').toEqual(before.saved);
        expect(undone.model, 'undo in the same task: model').toEqual(before.model);
        expect(undone.dom, 'undo in the same task: dom').toEqual(before.dom);
      });
    }

    test('GAP-12 agent moveRowTo inside a toggle: redo keeps the slot depth (toggle)', async ({ page }) => {
      const db = (id: string, rows: string[], title: string): Block => ({
        id,
        type: 'database',
        parent: 'box',
        content: rows,
        data: {
          title,
          schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
          views: [{ id: `${id}-v`, name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }],
          activeViewId: `${id}-v`,
        },
      });

      await mountExact(page, [
        { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['db', 'db2'] },
        db('db', ['r1', 'r2'], 'Tasks'),
        { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One' }, position: 'a0' } },
        { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two' }, position: 'a1' } },
        db('db2', [], 'Other'),
        OUT,
      ] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.evaluate(async () => {
          const blok = window.blokInstance as unknown as { agent: { begin: (o: unknown) => { execute: (b: unknown) => Promise<{ ok: boolean }>; end: () => void } } };
          const turn = blok.agent.begin({ agent: { id: 'bot', name: 'Bot' } });
          const result = await turn.execute({ commands: [{ name: 'database.moveRowTo', args: { id: 'db', rowId: 'r1', databaseId: 'db2' } }] });

          turn.end();
          if (!result.ok) {
            throw new Error(JSON.stringify(result));
          }
        });
      }, { via: 'api' });

      expect(savedOf(after, 'r1')?.parent).toBe('db2');
    });
  });

  test.describe('GAP-SEED blocks another client wrote, edited by gestures', () => {
    /** Mounts an editor whose blocks all came from another client's Yjs update. */
    const mountSeeded = async (page: Page, blocks: Block[]): Promise<void> => {
      await gotoTestPage(page);
      await page.waitForFunction(() => typeof window.Blok === 'function');
      await page.evaluate(async (list) => {
        type Yjs = { encodeStateAsUpdate: () => Uint8Array; applyRemoteUpdate: (u: Uint8Array) => void };
        const yjsOf = (editor: unknown): Yjs => (editor as { module: { yjsManager: Yjs } }).module.yjsManager;

        if (window.blokInstance) {
          await window.blokInstance.destroy?.();
          window.blokInstance = undefined;
        }
        document.getElementById('blok')?.remove();
        document.getElementById('author')?.remove();
        window.localStorage.clear();
        const authorHolder = document.createElement('div');

        authorHolder.id = 'author';
        document.body.appendChild(authorHolder);
        const author = new window.Blok({ holder: 'author', data: { blocks: list as never } });

        await author.isReady;
        await new Promise(r => setTimeout(r, 300));
        const update = yjsOf(author).encodeStateAsUpdate();

        await author.destroy?.();
        authorHolder.remove();

        const holder = document.createElement('div');

        holder.id = 'blok';
        document.body.appendChild(holder);
        const blok = new window.Blok({ holder: 'blok', data: { blocks: [{ id: 'local-default', type: 'paragraph', data: { text: '' } }] } });

        window.blokInstance = blok;
        await blok.isReady;
        yjsOf(blok).applyRemoteUpdate(update);
        await new Promise(r => setTimeout(r, 300));
        await blok.blocks.delete(blok.blocks.getBlockIndex('local-default'));
        await new Promise(r => setTimeout(r, 300));
        for (const block of list as Array<{ id: string; type: string; data: { isOpen?: boolean } }>) {
          if (block.type === 'toggle' && block.data.isOpen === true) {
            blok.blocks.getById(block.id)?.call('expand');
          }
        }
        blok.history.clear();
      }, blocks);
      await pause(page);
      const ids = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.map(block => block.id));

      expect(ids, 'the seeded blocks reached the editor').toEqual(blocks.map(block => block.id));
      expect(await page.evaluate(() => window.blokInstance?.history.canUndo())).toBe(false);
    };

    const MOVE_DOWN = process.platform === 'darwin' ? 'Meta+Shift+ArrowDown' : 'Control+Shift+ArrowDown';

    for (const name of ['top', 'toggle']) {
      test(`GAP-SEED-7 type into a seeded block (${name})`, async ({ page }) => {
        await mountSeeded(page, ctxOf(name));
        const { after } = await expectExactUndoE2E(page, async () => {
          await page.getByText('first', { exact: true }).click();
          await page.keyboard.press('End');
          await page.keyboard.type(' more');
        });

        expect(JSON.stringify(after.saved)).toContain('first more');
      });

      test(`GAP-SEED-8 turn a seeded block into a heading from the block menu (${name})`, async ({ page }) => {
        await mountSeeded(page, ctxOf(name));
        const { after } = await expectExactUndoE2E(page, async () => {
          await openTunes(page, 'c1');
          await tune(page, 'convert-to').click();
          await page.locator(NESTED_POPOVER).getByRole('menuitem', { name: 'Heading 2', exact: true }).click();
        });

        expect(savedOf(after, 'c1')?.type).toBe('header');
      });

      test(`GAP-SEED-9 delete a seeded block from the block menu (${name})`, async ({ page }) => {
        await mountSeeded(page, ctxOf(name));
        const { after } = await expectExactUndoE2E(page, async () => {
          await openTunes(page, 'c1');
          await tune(page, 'delete').click();
        });

        expect(savedOf(after, 'c1')).toBeUndefined();
      });

      test(`GAP-SEED-8 turn into, navigation focus marker dropped (${name})`, async ({ page }) => {
        await mountSeeded(page, ctxOf(name));
        const { after } = await exactWithoutNavFocus(page, async () => {
          await openTunes(page, 'c1');
          await tune(page, 'convert-to').click();
          await page.locator(NESTED_POPOVER).getByRole('menuitem', { name: 'Heading 2', exact: true }).click();
        });

        expect(savedOf(after, 'c1')?.type).toBe('header');
      });

      test(`GAP-SEED-9 delete, navigation focus marker dropped (${name})`, async ({ page }) => {
        await mountSeeded(page, ctxOf(name));
        const { after } = await exactWithoutNavFocus(page, async () => {
          await openTunes(page, 'c1');
          await tune(page, 'delete').click();
        });

        expect(savedOf(after, 'c1')).toBeUndefined();
      });

      test(`GAP-SEED-10 control: move a seeded block with Cmd+Shift+Down (${name})`, async ({ page }) => {
        await mountSeeded(page, ctxOf(name));
        const { after } = await expectExactUndoE2E(page, async () => {
          await page.getByText('first', { exact: true }).click();
          await page.keyboard.press(MOVE_DOWN);
        });

        expect((after.saved as Block[]).map(block => block.id).indexOf('c1')).toBeGreaterThan((after.saved as Block[]).map(block => block.id).indexOf('c2'));
      });
    }
  });
});
