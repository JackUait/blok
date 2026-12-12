import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, snapshotExact, type ExactSnapshot } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "TABLE-83 paste a Markdown pipe table as text (top)",
  "TABLE-89 local undo of add-row keeps a peer's added column, redo restores the same stand-in (top)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Undo exactness in Chromium, area TABLE part 3 (TABLE-67..TABLE-99): keys at
 * cell edges, shortcuts and slash inserts in a cell, paste, cell-block drags,
 * Tab out of the table, deleting the table, and Chromium repros of the jsdom
 * reds in test/unit/undo-audit/exact-table-3.test.ts.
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

/** Puts `inner` (whose root block is `root`) inside `ctx`, with a root paragraph `out` after it unless `bare`. */
const inCtx = (ctx: Ctx, inner: Saved[], root = 'tbl', bare = false): Saved[] => {
  const withParent = (parent: string): Saved[] => inner.map(block => (block.id === root ? { ...block, parent } : block));
  const out = bare ? [] : [P('out', 'outside')];

  switch (ctx) {
    case 'top':
      return bare ? inner : [P('before', 'before'), ...inner, ...out];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: [root] }, ...withParent('box'), ...out];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: [root] }, ...withParent('box'), ...out];
    case 'column':
    case 'column-ridden':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: [root] },
        ...withParent('box'),
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        ...out,
      ];
    case 'tab':
      return [
        { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
        { id: 'box', type: 'tab', data: { title: 'Alpha tab' }, parent: 'tabs', content: [root] },
        ...withParent('box'),
        { id: 'tab2', type: 'tab', data: { title: 'Beta tab' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 'tab2'),
        ...out,
      ];
    default:
      throw new Error(`unknown context ${String(ctx)}`);
  }
};

interface TableSpec {
  rows: number;
  cols: number;
  patch?: Record<string, Cell>;
  texts?: Record<string, string>;
}

/** A table whose cell (r,c) holds paragraph `c{r}{c}` with text `T{r}{c}`. */
const tableBlocks = ({ rows, cols, patch = {}, texts = {} }: TableSpec): Saved[] => {
  const kids: Saved[] = [];
  const content = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (__, c) => {
    const cell: Cell = { blocks: [`c${r}${c}`], id: `ck${c}`, rowId: `cr${r}`, ...patch[`${r}${c}`] };

    for (const blockId of cell.blocks as string[]) {
      kids.push(P(blockId, texts[blockId] ?? `T${r}${c}`, 'tbl'));
    }

    return cell;
  }));

  return [
    { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: kids.map(k => k.id ?? '') },
    ...kids,
  ];
};

const table = (ctx: Ctx, spec: TableSpec, bare = false): Saved[] => inCtx(ctx, tableBlocks(spec), 'tbl', bare);

const T2 = (texts: Record<string, string> = {}): TableSpec => ({ rows: 2, cols: 2, texts });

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
  // Diagnosis only: hides the keyboard-navigation highlight to see what else differs.
  if (process.env.TABLE3_STRIP_NAV === '1') {
    await page.evaluate(() => new MutationObserver(records => records.forEach(r => (r.target as HTMLElement).removeAttribute('data-blok-navigation-focused')))
      .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-blok-navigation-focused'] }));
  }
  // A real paste lazy-loads the paste pipeline; load it now so the first paste is not slower than the rest.
  await page.evaluate(async () => {
    await (window.blokInstance as unknown as { module: { paste: { load: () => Promise<void> } } }).module.paste.load();
  });
};

const box = async (locator: Locator, what: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const b = await locator.boundingBox();

  if (b === null) {
    throw new Error(`${what} has no box`);
  }

  return b;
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

/**
 * Drags block `sourceId` with Blok's own drag pipeline and a real pointer.
 * A cell block has no ⋮⋮ of its own (toolbar resolveTableCellBlock hands the
 * table's), so the handle is wired with DragManager.setupDragHandle, as the
 * toolbar does for a top-level block.
 */
const dragBlock = async (page: Page, sourceId: string, onto: Locator, fy = 0.85): Promise<void> => {
  await page.evaluate((id) => {
    const blok = window.blokInstance as unknown as {
      module: {
        blockManager: { getBlockById: (i: string) => unknown };
        dragManager: { setupDragHandle: (h: HTMLElement, b: unknown) => () => void };
      };
    };
    const handle = document.createElement('button');

    handle.setAttribute('data-test-drag-handle', '');
    handle.style.cssText = 'position:fixed;left:4px;top:4px;width:16px;height:16px;z-index:99999';
    document.body.appendChild(handle);
    blok.module.dragManager.setupDragHandle(handle, blok.module.blockManager.getBlockById(id));
  }, sourceId);
  const h = await box(page.locator('[data-test-drag-handle]'), 'drag handle');
  const t = await box(onto, 'drop target');

  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + 30, h.y + 30, { steps: 4 });
  await page.mouse.move(t.x + t.width * 0.3, t.y + t.height * fy, { steps: 12 });
  await pause(page, 150);
  await page.mouse.up();
  await page.evaluate(() => document.querySelector('[data-test-drag-handle]')?.remove());
};

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const TUNES = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';

/** Hover the table until its ⋮⋮ shows, click it, and wait for the table's own menu. */
const openTableMenu = async (page: Page): Promise<void> => {
  const b = await box(page.locator('[data-blok-id="tbl"] [data-blok-element-content]').first(), 'table');

  for (const [fx, fy] of [[0.02, 0.1], [0.5, 0.5], [0.1, 0.05], [0.9, 0.5]]) {
    await page.mouse.move(b.x + b.width * fx, b.y + Math.min(b.height * fy, b.height - 2));
    const handle = page.locator(HANDLE);

    if (!(await handle.isVisible())) {
      continue;
    }
    await handle.click();
    await expect(page.locator(TUNES)).toBeVisible();
    if (await page.locator(`${TUNES} [data-blok-item-name="table-heading-row"]`).count() > 0) {
      return;
    }
    await page.keyboard.press('Escape');
    await pause(page, 200);
  }
  // A focus in a cell shows the table's own ⋮⋮ (toolbar tableCellFocusHandler).
  await page.locator('[data-blok-id="c00"] [contenteditable="true"]').click();
  await page.locator(HANDLE).click();
  await expect(page.locator(`${TUNES} [data-blok-item-name="table-heading-row"]`)).toBeVisible();
};

// Designed: the first undo of a markdown shortcut gives back the literal marker (exact-core-2.spec.ts CORE-56), so a shortcut is two steps.
test.describe('TABLE part 3: keys and inserts inside cells (e2e)', () => {
  test('TABLE-67 Backspace at the start of a cell is no step (top)', async ({ page }) => {
    await mount(page, table('top', T2()));
    await caretIn(page, 'c01', 0);
    const after = await expectNoStepE2E(page, async () => {
      await page.keyboard.press('Backspace');
    });

    expect(json(after)).toContain('"T01"');
  });

  test('TABLE-67 Delete at the end of a cell is no step (top)', async ({ page }) => {
    await mount(page, table('top', T2()));
    await caretIn(page, 'c00');
    const after = await expectNoStepE2E(page, async () => {
      await page.keyboard.press('Delete');
    });

    expect(json(after)).toContain('"T00"');
  });

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    test(`TABLE-69 "- " in an empty cell paragraph makes a list (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T2({ c00: '' })));
      await caretIn(page, 'c00');
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.type('- ');
        await until(page, b => b.some(x => x.type === 'list' && x.parent === 'tbl'));
      }, { steps: 2 });

      expect(json(after)).toContain('"list"');
    });
  }

  test('TABLE-69 "1. " in an empty cell paragraph makes a numbered list (top)', async ({ page }) => {
    await mount(page, table('top', T2({ c00: '' })));
    await caretIn(page, 'c00');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.keyboard.type('1. ');
      await until(page, b => b.some(x => x.type === 'list' && x.parent === 'tbl'));
    }, { steps: 2 });

    expect(json(after)).toContain('"ordered"');
  });

  test('TABLE-70 "/code" Enter in an empty cell paragraph (top)', async ({ page }) => {
    await mount(page, table('top', T2({ c00: '' })));
    await caretIn(page, 'c00');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.keyboard.type('/code');
      await pause(page, 300);
      await page.keyboard.press('Enter');
      await until(page, b => b.some(x => x.type === 'code' && x.parent === 'tbl'));
    });

    expect(json(after)).toContain('"code"');
  });

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    test(`TABLE-72 paste html paragraphs inside a cell (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T2()));
      await plant(page, { 'text/html': '<p>one</p><p>two</p>', 'text/plain': 'one\ntwo' });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c00');
        await realPaste(page);
        await until(page, b => has('two')(b));
      });

      expect(json(after)).toContain('two');
    });
  }
});

test.describe('TABLE part 3: drags of cell blocks (e2e)', () => {
  for (const ctx of ['top', 'toggle', 'column-ridden'] as Ctx[]) {
    test(`TABLE-73 drag a cell block out below the table (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T2()));
      await ride(page, ctx);
      const { after } = await expectExactUndoE2E(page, async () => {
        await dragBlock(page, 'c11', page.locator('[data-blok-id="out"]'));
        await until(page, b => b.some(x => x.id === 'c11' && x.parent !== 'tbl'));
      });

      expect((after.saved as Saved[]).find(x => x.id === 'c11')?.parent).not.toBe('tbl');
    });
  }

  // Designed: a drop into another cell is redirected to the table itself (DropTargetDetector.ts:334-339).
  test('TABLE-74 a drag onto another cell lands after the table instead (top)', async ({ page }) => {
    await mount(page, table('top', T2()));
    const { after } = await expectExactUndoE2E(page, async () => {
      await dragBlock(page, 'c00', page.locator('[data-blok-id="c11"]'));
      await until(page, b => b.some(x => x.id === 'c00' && x.parent !== 'tbl'));
    });
    const content = ((after.saved as Saved[]).find(x => x.id === 'tbl')?.data.content ?? []) as Array<Array<{ blocks?: string[] }>>;

    expect(content[1]?.[1]?.blocks).toEqual(['c11']);
  });
});

test.describe('TABLE part 3: leaving and removing the table (e2e)', () => {
  test('TABLE-75 Tab in the last cell of a lone table adds a paragraph after it (top)', async ({ page }) => {
    await mount(page, table('top', T2(), true));
    await caretIn(page, 'c11');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.keyboard.press('Tab');
      await until(page, b => b.some(x => x.type === 'paragraph' && x.parent === undefined));
    });

    expect((after.saved as Saved[]).at(-1)?.parent).toBeUndefined();
  });

  test('TABLE-75 ArrowDown on the last row of a lone table adds a paragraph after it (top)', async ({ page }) => {
    await mount(page, table('top', T2(), true));
    await caretIn(page, 'c11');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.keyboard.press('ArrowDown');
      await until(page, b => b.some(x => x.type === 'paragraph' && x.parent === undefined));
    });

    expect((after.saved as Saved[]).at(-1)?.parent).toBeUndefined();
  });

  for (const ctx of ['toggle', 'column', 'callout', 'tab'] as Ctx[]) {
    test(`TABLE-76 Tab in the last cell when the table ends its container (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T2()));
      await caretIn(page, 'c11');
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.press('Tab');
        await until(page, b => b.some(x => x.type === 'paragraph' && x.parent === 'box' && x.id !== 'tbl'));
      });

      expect((after.saved as Saved[]).some(x => x.parent === 'box' && x.type === 'paragraph')).toBe(true);
    });
  }

  for (const ctx of ['top', 'toggle', 'column-ridden', 'callout'] as Ctx[]) {
    test(`TABLE-78 block menu Delete removes the whole table (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T2()));
      await ride(page, ctx);
      const { after } = await expectExactUndoE2E(page, async () => {
        if (ctx === 'callout') {
          // In a callout the ⋮⋮ never offers the table's own menu; block-select it and press Backspace instead.
          await page.locator('[data-blok-id="c00"] [contenteditable="true"]').click();
          await page.evaluate(() => {
            const blok = window.blokInstance as unknown as {
              module: { blockManager: { getBlockById: (i: string) => unknown }; blockSelection: { selectBlock: (b: unknown) => void } };
            };

            blok.module.blockSelection.selectBlock(blok.module.blockManager.getBlockById('tbl'));
          });
          await page.keyboard.press('Backspace');
        } else {
          await openTableMenu(page);
          const del = page.locator(`${TUNES} [data-blok-item-name="delete"]`);

          await del.click();
          if (await del.isVisible()) {
            await del.click();
          }
        }
        await until(page, b => !b.some(x => x.type === 'table'));
      });

      expect(json(after)).not.toContain('"table"');
    });
  }

  for (const ctx of ['top', 'toggle', 'column-ridden'] as Ctx[]) {
    test(`TABLE-77 block menu Duplicate on the table, real clicks (${ctx})`, async ({ page }) => {
      await mount(page, table(ctx, T2()));
      await ride(page, ctx);
      const { after } = await expectExactUndoE2E(page, async () => {
        await openTableMenu(page);
        await page.locator(`${TUNES} [data-blok-item-name="duplicate"]`).click();
        await until(page, b => b.filter(x => x.type === 'table').length === 2);
      });

      expect((after.saved as Saved[]).filter(x => x.type === 'table')).toHaveLength(2);
    });
  }
});

test.describe('TABLE part 3: pasting a table (e2e)', () => {
  for (const ctx of ['top', 'toggle', 'column'] as Ctx[]) {
    test(`TABLE-82 paste an html table into an empty paragraph (${ctx})`, async ({ page }) => {
      await mount(page, inCtx(ctx, [P('p', '')], 'p'));
      await plant(page, {
        'text/html': '<table><thead><tr><th>H</th></tr></thead><tbody><tr><td>a</td></tr></tbody></table>',
        'text/plain': 'H\na',
      });
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'p');
        await realPaste(page);
        await until(page, b => b.some(x => x.type === 'table') && has('"a"')(b));
      });

      expect(json(after)).toContain('"table"');
    });
  }

  test('TABLE-83 paste a Markdown pipe table as text (top)', async ({ page }) => {
    await mount(page, inCtx('top', [P('p', '')], 'p'));
    await plant(page, { 'text/plain': '| a | b |\n|---|---|\n| c | d |' });
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'p');
      await realPaste(page);
      await until(page, b => b.some(x => x.type === 'table') && has('"d"')(b));
    });

    expect(json(after)).toContain('"table"');
  });
});

test.describe('TABLE part 3: collab repro (e2e)', () => {
  test('TABLE-89 local undo of add-row keeps a peer\'s added column, redo restores the same stand-in (top)', async ({ page }) => {
    await mount(page, table('top', T2()));
    const result = await page.evaluate(async () => {
      interface Ed {
        isReady: Promise<unknown>;
        destroy: () => void;
        save: () => Promise<{ blocks: unknown[] }>;
        history: { undo: () => void; redo: () => void; canUndo: () => boolean };
        module: { yjsManager: {
          encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
          getStateVector: () => Uint8Array;
          applyRemoteUpdate: (u: Uint8Array) => void;
          stopCapturing: () => void;
        }; };
      }
      const a = window.blokInstance as unknown as Ed;
      const holder = document.createElement('div');

      holder.id = 'blok-peer';
      document.body.appendChild(holder);
      // B starts empty and takes A's document over the wire, so both share one Yjs history.
      const b = new window.Blok({ holder: 'blok-peer', data: { blocks: [] } }) as unknown as Ed;

      await b.isReady;
      const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
      const sync = (): void => {
        b.module.yjsManager.applyRemoteUpdate(a.module.yjsManager.encodeStateAsUpdate(b.module.yjsManager.getStateVector()));
        a.module.yjsManager.applyRemoteUpdate(b.module.yjsManager.encodeStateAsUpdate(a.module.yjsManager.getStateVector()));
      };
      const pump = async (): Promise<void> => {
        for (let round = 0; round < 6; round++) {
          sync();
          await wait(150);
        }
      };
      const META = new Set(['lastEditedAt', 'lastEditedBy', 'lastEditedWith']);
      const strip = (v: unknown): unknown => {
        if (Array.isArray(v)) {
          return v.map(strip);
        }
        if (v !== null && typeof v === 'object') {
          return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k]) => !META.has(k)).map(([k, x]) => [k, strip(x)]));
        }

        return v;
      };
      const saved = async (ed: Ed): Promise<string> => JSON.stringify(strip((await ed.save()).blocks));
      const press = (root: string, attr: string): void => {
        const button = document.querySelector<HTMLElement>(`#${root} [data-blok-id="tbl"] [${attr}]`);

        if (button === null) {
          throw new Error(`no ${attr} in ${root}`);
        }
        button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      };

      await pump();
      const joined = (await saved(a)) === (await saved(b));

      a.module.yjsManager.stopCapturing();
      b.module.yjsManager.stopCapturing();
      press('blok', 'data-blok-table-add-row');
      await wait(100);
      a.module.yjsManager.stopCapturing();
      press('blok-peer', 'data-blok-table-add-col');
      await wait(100);
      await pump();
      const converged = await saved(a);
      const agree = converged === (await saved(b));

      a.history.undo();
      await pump();
      const undone = await saved(a);
      const canUndo = a.history.canUndo();

      a.history.redo();
      await pump();
      const redone = await saved(a);

      a.history.undo();
      await pump();
      const undoneAgain = await saved(a);

      b.destroy();
      holder.remove();

      return { joined, agree, converged, undone, canUndo, redone, undoneAgain };
    });

    expect(result.joined, 'B shows A\'s document before the race').toBe(true);
    expect(result.agree, 'both editors agree after the race').toBe(true);
    expect(result.canUndo, 'undo: a phantom step remains').toBe(false);
    expect(JSON.parse(result.redone), 'redo').toEqual(JSON.parse(result.converged));
    expect(JSON.parse(result.undoneAgain), 'undo after redo').toEqual(JSON.parse(result.undone));
  });
});
