import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * Area TABLE, part 1: table structure and settings driven through Blok's own
 * controls (block menu, grip menus, add buttons) and the blocks API. Each must
 * undo to the exact document. Layout-dependent gestures live in
 * test/playwright/tests/undo-audit/exact-table-1.spec.ts.
 */

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined; currentBlock: Block | undefined };
  blockSettings: { open: (block: Block) => Promise<void>; close: () => void };
}

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;

const tableData = (snap: { saved: unknown }): Record<string, unknown> =>
  (snap.saved as Array<{ id: string; data: Record<string, unknown> }>).find(bl => bl.id === 'tbl')?.data ?? {};

type Api = Record<string, (...args: unknown[]) => unknown>;
const api = (b: Booted): Api => b.editor.blocks as unknown as Api;

/** A real press: the gesture starts on pointerdown, and mousedown clears the block selection. */
const press = (el: HTMLElement): void => {
  const init = { bubbles: true, cancelable: true, button: 0, composed: true };

  el.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mousedown', init));
  el.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mouseup', init));
  el.click();
};

/** Clicks the newest row of that name, so a submenu row wins over a same-named parent. */
const pick = async (name: string): Promise<void> => {
  const findRow = (): HTMLElement | undefined =>
    Array.from(document.querySelectorAll<HTMLElement>(`[data-blok-item-name="${name}"]`)).at(-1);

  const openMore = async (): Promise<HTMLElement | undefined> => {
    const more = document.querySelector<HTMLElement>('[data-blok-item-name="more-options"]');

    if (more === null) {
      return undefined;
    }
    press(more);
    await settle();

    return findRow();
  };

  const row = findRow() ?? await openMore();

  if (row === undefined) {
    const shown = Array.from(document.querySelectorAll('[data-blok-item-name]')).map(el => el.getAttribute('data-blok-item-name'));

    throw new Error(`no menu row "${name}"; shown: ${shown.join(',')}`);
  }
  press(row);
  await settle();
};

const blockMenu = (b: Booted, rows: string[]) => async (): Promise<void> => {
  const block = mod(b).blockManager.getBlockById('tbl');

  if (block === undefined) {
    throw new Error('no table block');
  }
  mod(b).blockManager.currentBlock = block;
  await mod(b).blockSettings.open(block);
  await settle();
  for (const row of rows) {
    await pick(row);
  }
  mod(b).blockSettings.close();
};

const grip = (b: Booted, kind: 'row' | 'col', index: number): HTMLElement => {
  const el = holderOf(b.root, 'tbl').querySelector<HTMLElement>(`[data-blok-table-grip-${kind}="${index}"]`);

  if (el === null) {
    throw new Error(`no ${kind} grip ${index}`);
  }

  return el;
};

/** Opens a row/column grip menu the keyboard way. */
const openGrip = async (b: Booted, kind: 'row' | 'col', index: number): Promise<void> => {
  grip(b, kind, index).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
  await settle();
};

const gripAction = (b: Booted, kind: 'row' | 'col', index: number, item: string) => async (): Promise<void> => {
  await openGrip(b, kind, index);
  await pick(item);
};

const gripSwitch = (b: Booted, kind: 'row' | 'col') => async (): Promise<void> => {
  await openGrip(b, kind, 0);
  const sw = document.querySelector<HTMLElement>('[data-blok-table-heading-toggle]');

  if (sw === null) {
    throw new Error('no heading switch in the grip menu');
  }
  sw.click();
  await settle();
  document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
};

const addButton = (b: Booted, axis: 'row' | 'col'): HTMLElement => {
  const el = holderOf(b.root, 'tbl').querySelector<HTMLElement>(`[data-blok-table-add-${axis}]`);

  if (el === null) {
    throw new Error(`no add-${axis} button`);
  }

  return el;
};

type Ctx = 'top' | 'toggle' | 'callout' | 'column' | 'tab';

const OUT = P('out', 'outside');
const CELLS = ['a', 'b', 'c', 'd'];
const GRID = [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c'] }, { blocks: ['d'] }]];

/** The table block `tbl` (2x2, cells a-d) or `blocks` in place of it, inside `ctx`. */
const inCtx = (ctx: Ctx, inner: OutputBlockData[], innerTop: string[]): OutputBlockData[] => {
  const withParent = (parent: string): OutputBlockData[] =>
    inner.map(block => (innerTop.includes(block.id ?? '') ? { ...block, parent } : block));

  switch (ctx) {
    case 'top':
      return [P('before', 'before'), ...inner, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: innerTop }, ...withParent('box'), OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: innerTop }, ...withParent('box'), OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: innerTop },
        ...withParent('box'),
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'tab':
      return [
        { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
        { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: innerTop },
        ...withParent('box'),
        { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 'tab2'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${String(ctx)}`);
  }
};

const tableDoc = (ctx: Ctx, extra: Record<string, unknown> = {}, grid: unknown[][] = GRID): OutputBlockData[] => inCtx(ctx, [
  { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content: grid, ...extra }, content: CELLS },
  P('a', 'A', 'tbl'), P('b', 'B', 'tbl'), P('c', 'C', 'tbl'), P('d', 'D', 'tbl'),
], ['tbl']);

const containerOf = (ctx: Ctx): string | null => (ctx === 'top' ? null : 'box');

const PX = { colWidths: [160, 160] };

/** A change that must not be an undo step: the document stays exact and nothing is undoable. */
const expectNoStep = async (b: Booted, action: () => Promise<void>): Promise<void> => {
  const before = await snapshot(b.editor, b.root);

  await action();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  expect(await snapshot(b.editor, b.root), 'the no-op changed the document').toEqual(before);
  expect(b.editor.history.canUndo(), 'the no-op left an undo step').toBe(false);
};

// Each test boots a full editor and settles many times; the default 5 s is too tight under load.
describe('TABLE part 1: table edits undo exactly', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks));
    // Diagnosis only: hides the keyboard-navigation highlight to see what else differs.
    if (process.env.TABLE1_STRIP_NAV === '1') {
      new MutationObserver(records => records.forEach(r => (r.target as HTMLElement).removeAttribute('data-blok-navigation-focused')))
        .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-blok-navigation-focused'] });
    }

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no layout; pointer handlers ask what is under the press.
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  });

  afterEach(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
    await booted?.destroy();
    booted = undefined;
    Reflect.deleteProperty(document, 'elementFromPoint');
    vi.restoreAllMocks();
  });

  describe('fixtures load clean', () => {
    for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab'] as Ctx[]) {
      it(`${ctx}: a loaded table leaves nothing to undo`, async () => {
        const b = await boot(tableDoc(ctx));

        await expectNoStep(b, async () => undefined);
      });
    }
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab'] as Ctx[]) {
    it(`TABLE-1 insert a new empty table (${ctx})`, async () => {
      const b = await boot(inCtx(ctx, [P('p', 'para')], ['p']));

      await expectExactUndo(b, async () => {
        api(b).insertAt('table', {}, { parentId: containerOf(ctx), position: { after: 'p' }, id: 'nt' });
      });
    });
  }

  for (const ctx of ['top', 'toggle', 'column'] as Ctx[]) {
    it(`TABLE-2 insert a table with legacy string cells (${ctx})`, async () => {
      const b = await boot(inCtx(ctx, [P('p', 'para')], ['p']));

      await expectExactUndo(b, async () => {
        api(b).insertAt('table', { withHeadings: false, content: [['a', 'b'], ['c', 'd']] }, { parentId: containerOf(ctx), position: { after: 'p' }, id: 'nt' });
      });
    });
  }

  it('TABLE-3 loading legacy string cells is not an undo step', async () => {
    const b = await boot([P('before', 'before'), { id: 'tbl', type: 'table', data: { withHeadings: false, content: [['a', 'b']] } }, OUT]);

    expect(b.editor.history.canUndo(), 'the load conversion left an undo step').toBe(false);
    await expectNoStep(b, async () => {
      b.editor.history.undo();
      await settle();
    });
  });

  for (const ctx of ['top', 'toggle', 'column'] as Ctx[]) {
    it(`TABLE-4 block menu Header row switch (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx));

      const { after } = await expectExactUndo(b, blockMenu(b, ['table-heading-row']));

      expect(tableData(after).withHeadings).toBe(true);
    });

    it(`TABLE-5 block menu Header column switch (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx));

      const { after } = await expectExactUndo(b, blockMenu(b, ['table-heading-column']));

      expect(tableData(after).withHeadingColumn).toBe(true);
    });

    it(`TABLE-8 block menu Full width (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx));

      const { after } = await expectExactUndo(b, blockMenu(b, ['table-full-width']));

      expect(tableData(after).stretched).toBe(true);
    });
  }

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    it(`TABLE-6 text size to Comfortable from the default (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx));

      const { after } = await expectExactUndo(b, blockMenu(b, ['table-text-size', 'table-text-comfortable']));

      expect(tableData(after).textSize).toBe('comfortable');
    });

    it(`TABLE-6 text size back to Compact (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx, { textSize: 'comfortable' }));

      const { after } = await expectExactUndo(b, blockMenu(b, ['table-text-size', 'table-text-compact']));

      expect(tableData(after).textSize).not.toBe('comfortable');
    });
  }

  it('TABLE-7 choosing the active text size is not an undo step', async () => {
    const b = await boot(tableDoc('top'));

    await expectNoStep(b, blockMenu(b, ['table-text-size', 'table-text-compact']));
  });

  for (const ctx of ['top', 'column'] as Ctx[]) {
    it(`TABLE-9 Fit to page width drops pixel widths (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx, PX));

      const { after } = await expectExactUndo(b, blockMenu(b, ['table-fit-to-page-width']));

      expect(tableData(after).colWidths).toBeUndefined();
    });
  }

  it('TABLE-16 Enter on the focused add-row button', async () => {
    const b = await boot(tableDoc('top'));

    await expectExactUndo(b, async () => {
      const btn = addButton(b, 'row');

      btn.focus();
      btn.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }));
    });
  });

  it('TABLE-16 Space on the focused add-row button', async () => {
    const b = await boot(tableDoc('top'));

    await expectExactUndo(b, async () => {
      const btn = addButton(b, 'row');

      btn.focus();
      btn.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: ' ' }));
    });
  });

  it('TABLE-16 Enter on the focused add-column button (pixel table)', async () => {
    const b = await boot(tableDoc('top', PX));

    await expectExactUndo(b, async () => {
      const btn = addButton(b, 'col');

      btn.focus();
      btn.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }));
    });
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column'] as Ctx[]) {
    it(`TABLE-23 row grip Insert row above (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx));

      await expectExactUndo(b, gripAction(b, 'row', 1, 'table-insert-row-above'));
    });

    it(`TABLE-32 row grip Delete row (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx));

      await expectExactUndo(b, gripAction(b, 'row', 1, 'table-delete-row'));
    });
  }

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    it(`TABLE-24 row grip Insert row below the last row (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx));

      await expectExactUndo(b, gripAction(b, 'row', 1, 'table-insert-row-below'));
    });

    it(`TABLE-26 row-0 grip Header row switch (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx));

      await expectExactUndo(b, gripSwitch(b, 'row'));
    });
  }

  for (const ctx of ['top', 'column'] as Ctx[]) {
    it(`TABLE-25 column grip Insert column left (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx, PX));

      await expectExactUndo(b, gripAction(b, 'col', 1, 'table-insert-column-left'));
    });

    it(`TABLE-25 column grip Insert column right (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx, PX));

      await expectExactUndo(b, gripAction(b, 'col', 1, 'table-insert-column-right'));
    });

    it(`TABLE-29 column grip Duplicate (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx, PX));

      await expectExactUndo(b, gripAction(b, 'col', 0, 'table-duplicate-col'));
    });

    it(`TABLE-33 column grip Delete column with pixel widths and colours (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx, { colWidths: [120, 160, 200] }, [
        [{ blocks: ['a'], color: '#ff0000' }, { blocks: ['b'], textColor: '#00ff00' }, { blocks: ['e'] }],
        [{ blocks: ['c'] }, { blocks: ['d'], color: '#0000ff' }, { blocks: ['f'] }],
      ]).map(block => (block.id === 'tbl' ? { ...block, content: ['a', 'b', 'e', 'c', 'd', 'f'] } : block))
        .flatMap(block => (block.id === 'd' ? [block, P('e', 'E', 'tbl'), P('f', 'F', 'tbl')] : [block])));

      await expectExactUndo(b, gripAction(b, 'col', 1, 'table-delete-column'));
    });
  }

  it('TABLE-27 column-0 grip Header column switch', async () => {
    const b = await boot(tableDoc('top'));

    await expectExactUndo(b, gripSwitch(b, 'col'));
  });

  for (const ctx of ['top', 'toggle', 'column'] as Ctx[]) {
    it(`TABLE-28 row grip Duplicate (${ctx})`, async () => {
      const b = await boot(tableDoc(ctx));

      await expectExactUndo(b, gripAction(b, 'row', 0, 'table-duplicate-row'));
    });
  }

  it('TABLE-28 row grip Duplicate of an empty row', async () => {
    const b = await boot(inCtx('top', [
      { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c'] }, { blocks: ['d'] }]] }, content: CELLS },
      P('a', '', 'tbl'), P('b', '', 'tbl'), P('c', 'C', 'tbl'), P('d', 'D', 'tbl'),
    ], ['tbl']));

    await expectExactUndo(b, gripAction(b, 'row', 0, 'table-duplicate-row'));
  });

  it('TABLE-30 Cmd/Ctrl+D in an open row grip menu duplicates the row once', async () => {
    const b = await boot(tableDoc('top'));

    const { after } = await expectExactUndo(b, async () => {
      await openGrip(b, 'row', 0);
      const menu = document.querySelector<HTMLElement>('[data-blok-item-name="table-duplicate-row"]')?.closest<HTMLElement>('[data-blok-popover]')
        ?? document.activeElement as HTMLElement | null;

      if (menu === null) {
        throw new Error('no open grip menu');
      }
      menu.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'd', metaKey: true, ctrlKey: true }));
    });

    // save() holds rich text and the model plain strings; count the text either way.
    const saved = JSON.stringify(after.saved);

    expect(saved.match(/"text":"A"/g), 'row 0 copied exactly once').toHaveLength(2);
    expect(saved.match(/"text":"C"/g), 'other cells not copied').toHaveLength(1);
  });
});
