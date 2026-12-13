import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { dragBetweenCharacters } from '../helpers/text-drag';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
// Needs a decision: undo leaves open a collapsed toggle that the gesture opened.
// decision-lab2-state.test.ts says open state is view state and undo may leave
// it open; the exactness goal says undo restores it collapsed.
const OPEN_DEFECTS = new Set<string>([
  'NA-60 Shift+Tab on a nested collapsed toggle takes the lines after it (top)',
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Features that landed after the scenario map (2026-12-10), real key and
 * mouse gestures:
 * - 125eccbe, 0b64d11e: Backspace or Delete on a selected toggle heading,
 *   toggle or callout takes its children.
 * - 610540d2, fb39ab36: Turn into Toggle list from the menu; Alt-drag copy of
 *   a collapsed toggle.
 * - a9a79abb, ddbbebbd, 1230e53a: a mouse range into or out of a table cell,
 *   a column, a tab or a callout, then Backspace, Delete, typing or cut.
 * - fba4c938, 46cdf6fd: keys on the visible neighbour and at container edges,
 *   quote children inside the quote.
 * Menu and API paths are in exact-new-a.test.ts.
 */

type Block = Record<string, unknown> & { id: string; parent?: string };
type Saved = Array<{ id: string; type: string; parent?: string; content?: string[]; data: Record<string, unknown> }>;

const P = (id: string, text: string, parent?: string, content?: string[]): Block => ({
  id, type: 'paragraph', data: { text },
  ...(parent === undefined ? {} : { parent }),
  ...(content === undefined ? {} : { content }),
});
const toggle = (id: string, text: string, content: string[], open: boolean, parent?: string): Block => ({
  id, type: 'toggle', data: { text, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});
const toggleHeading = (id: string, text: string, content: string[], open: boolean, parent?: string): Block => ({
  id, type: 'header', data: { text, level: 2, isToggleable: true, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }),
});
const callout = (id: string, content: string[], parent?: string): Block => ({
  id, type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content, ...(parent === undefined ? {} : { parent }),
});
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const OUT = P('out', 'outside');

/** Puts `blocks` (roots get the parent) inside the container `ctx`, with a root block `out` after. */
const place = (ctx: string, blocks: Block[]): Block[] => {
  const rootIds = blocks.filter(bl => bl.parent === undefined).map(bl => bl.id);
  const inBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'box' } : bl));

  switch (ctx) {
    case 'top':
      return [...blocks, OUT];
    case 'toggle':
      return [toggle('box', 'Outer', rootIds, true), ...inBox, OUT];
    case 'callout':
      return [callout('box', rootIds), ...inBox, OUT];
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
    case 'cell':
      // Every block of the cell's subtree is a child of the table: a cell is not a block.
      return [
        P('a', 'above'),
        {
          id: 'box',
          type: 'table',
          data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: rootIds }, { blocks: ['z'] }]] },
          content: [...rootIds, 'z'],
        },
        ...inBox,
        P('z', 'other cell', 'box'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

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

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';

/** A point that belongs to block `id` itself: its title, or a callout's top edge (lower points sit over a child). */
const ownPoint = async (page: Page, id: string): Promise<{ x: number; y: number }> => {
  const isCallout = id === 'co';
  const box = await (isCallout ? page.locator(`[data-blok-id="${id}"]`) : editable(page, id)).boundingBox();

  if (box === null) {
    throw new Error(`no box for ${id}`);
  }

  return isCallout ? { x: box.x + box.width / 2, y: box.y + 3 } : { x: box.x + 10, y: box.y + box.height / 2 };
};

/** Opens block `id`'s ⋮⋮ menu from the toolbar. */
const openBlockMenu = async (page: Page, id: string): Promise<void> => {
  const at = await ownPoint(page, id);

  await page.mouse.move(at.x, at.y);
  await expect(page.getByTestId('toolbar').locator('xpath=..')).toHaveAttribute('data-blok-id', id);
  await page.locator(HANDLE).click();
  await expect(page.getByRole('menuitem', { name: 'Delete', exact: true })).toBeVisible();
};

/**
 * Selects block `id` as a whole: its menu, then Escape. A table cell's lines
 * and a callout's first line get no ⋮⋮ (toolbar/index.ts overlapsCalloutEmoji).
 * There: a click in the title, then Escape; a callout has no title, so Escape
 * on its first line, then ArrowUp to the callout.
 */
const selectBlock = async (page: Page, id: string, ctx: string): Promise<void> => {
  if (ctx === 'cell' || ctx === 'callout') {
    if (id === 'co') {
      await editable(page, 'k1').click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('ArrowUp');
    } else {
      await editable(page, id).click();
      await page.keyboard.press('Escape');
    }
  } else {
    await openBlockMenu(page, id);
    await page.keyboard.press('Escape');
  }
  await expect(page.locator(`[data-blok-id="${id}"]`)).toHaveAttribute('data-blok-selected', 'true');
};

const drag = (page: Page, from: [string, number], to: [string, number]): Promise<void> => dragBetweenCharacters(
  page,
  { editable: editable(page, from[0]), offset: from[1] },
  { editable: editable(page, to[0]), offset: to[1] }
);

const savedOf = (snap: { saved: unknown }): Saved => snap.saved as Saved;
const idsOf = (snap: { saved: unknown }): string[] => savedOf(snap).map(bl => bl.id);
const byId = (snap: { saved: unknown }, id: string): Saved[number] | undefined => savedOf(snap).find(bl => bl.id === id);
/** Saved text is a string or a list of runs; this reads either as plain text. */
const textOf = (snap: { saved: unknown }, id: string): string | undefined => {
  const text = byId(snap, id)?.data.text;

  if (text === undefined || typeof text === 'string') {
    return text;
  }

  return (Array.isArray(text) ? text : []).map(run => (run as { text?: string }).text ?? '').join('');
};

const HEADING_CTX = ['top', 'toggle', 'callout', 'column', 'tab'];
const ALL_CTX = [...HEADING_CTX, 'cell'];

test.describe('new features after the scenario map, part A (e2e)', () => {
  test.describe('125eccbe and 0b64d11e: a selected container deleted with a key takes its children', () => {
    for (const ctx of HEADING_CTX) {
      for (const open of [true, false]) {
        const state = open ? 'open' : 'collapsed';

        test(`NA-20 Backspace on a selected ${state} toggle heading takes its children (${ctx})`, async ({ page }) => {
          await mountExact(page, place(ctx, [toggleHeading('th', 'Heading', ['k1', 'k2'], open), P('k1', 'kid one', 'th'), P('k2', 'kid two', 'th')]) as never);
          const { after } = await expectExactUndoE2E(page, async () => {
            await selectBlock(page, 'th', ctx);
            await page.keyboard.press('Backspace');
          });

          expect(idsOf(after).filter(id => ['th', 'k1', 'k2'].includes(id))).toEqual([]);
        });
      }
    }

    for (const ctx of ALL_CTX) {
      test(`NA-21 Delete on a selected collapsed toggle takes its children (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [toggle('tg', 'Title', ['k1', 'k2'], false), P('k1', 'kid one', 'tg'), P('k2', 'kid two', 'tg')]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await selectBlock(page, 'tg', ctx);
          await page.keyboard.press('Delete');
        });

        expect(idsOf(after).filter(id => ['tg', 'k1', 'k2'].includes(id))).toEqual([]);
      });

      test(`NA-22 Backspace on a selected callout takes its children (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [callout('co', ['k1', 'k2']), P('k1', 'kid one', 'co'), P('k2', 'kid two', 'co')]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await selectBlock(page, 'co', ctx);
          await page.keyboard.press('Backspace');
        });

        expect(idsOf(after).filter(id => ['co', 'k1', 'k2'].includes(id))).toEqual([]);
      });
    }

    test('NA-26 cut of a selected collapsed toggle takes its hidden lines (top)', async ({ page }) => {
      await mountExact(page, [P('a', 'above'), toggle('tg', 'Title', ['k1'], false), P('k1', 'kid', 'tg'), OUT] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectBlock(page, 'tg', 'top');
        await page.keyboard.press('ControlOrMeta+x');
      });

      expect(idsOf(after)).toEqual(['a', 'out']);
    });

    test('NA-23 block menu Delete on a collapsed toggle heading takes its children (top)', async ({ page }) => {
      await mountExact(page, [P('a', 'above'), toggleHeading('th', 'Heading', ['k1'], false), P('k1', 'kid', 'th'), OUT] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await openBlockMenu(page, 'th');
        await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
      }, { via: 'api' });

      expect(idsOf(after)).toEqual(['a', 'out']);
    });
  });

  test.describe('610540d2 and fb39ab36: Turn into and Alt-drag copy', () => {
    for (const ctx of ['top', 'column']) {
      test(`NA-24 Turn into Toggle list from the menu keeps an open toggle heading's children (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [toggleHeading('th', 'Heading', ['k1', 'k2'], true), P('k1', 'kid one', 'th'), P('k2', 'kid two', 'th')]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await openBlockMenu(page, 'th');
          await page.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
          await page.getByRole('menuitem', { name: 'Toggle list', exact: true }).click();
        }, { via: 'api' });

        expect(byId(after, 'th')?.type).toBe('toggle');
        expect(byId(after, 'th')?.content).toEqual(['k1', 'k2']);
      });
    }

    test('NA-25 Alt-drag copy of a collapsed toggle is collapsed (top)', async ({ page }) => {
      await mountExact(page, [toggle('tg', 'Folded', ['k'], false), P('k', 'Inside', 'tg'), P('t', 'Target line'), OUT] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        const title = await editable(page, 'tg').boundingBox();

        if (title === null) {
          throw new Error('no title box');
        }
        await page.mouse.move(title.x + 10, title.y + title.height / 2);
        await expect(page.locator(HANDLE)).toBeVisible();
        const handle = await page.locator(HANDLE).boundingBox();
        const target = await editable(page, 't').boundingBox();
        const content = await page.locator('[data-blok-id="t"] [data-blok-element-content]').boundingBox();

        if (handle === null || target === null || content === null) {
          throw new Error('no handle or target box');
        }
        const start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };

        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x, start.y + 6, { steps: 3 });
        await page.waitForFunction(() => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true');
        await page.keyboard.down('Alt');
        // Low on the target row, mid-width: the bottom edge. Near the sides a drop makes columns.
        await page.mouse.move(content.x + content.width / 2, target.y + target.height * 0.8, { steps: 15 });
        await page.mouse.up();
        await page.keyboard.up('Alt');
        await page.waitForFunction(() => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true');
      }, { via: 'api' });

      const copy = savedOf(after)[3];

      expect(idsOf(after).slice(0, 3)).toEqual(['tg', 'k', 't']);
      expect(copy?.type).toBe('toggle');
      expect(copy?.content).toHaveLength(1);
    });
  });

  test.describe('a9a79abb and ddbbebbd: a mouse range between a line and a table cell', () => {
    const table = (): Block[] => [
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }], [{ blocks: ['x3'] }, { blocks: ['x4'] }]] },
        content: ['x1', 'x2', 'x3', 'x4'],
      },
      P('x1', 'cellA', 'tbl'),
      P('x2', 'cellB', 'tbl'),
      P('x3', 'cellC', 'tbl'),
      P('x4', 'cellD', 'tbl'),
    ];
    const twoLineCell = (): Block[] => [
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1', 'x1b'] }, { blocks: ['x2'] }]] },
        content: ['x1', 'x1b', 'x2'],
      },
      P('x1', 'cellA', 'tbl'),
      P('x1b', 'lower', 'tbl'),
      P('x2', 'cellB', 'tbl'),
    ];

    for (const [key, press] of [
      ['Backspace', (page: Page) => page.keyboard.press('Backspace')],
      ['Delete', (page: Page) => page.keyboard.press('Delete')],
      ['a typed letter', (page: Page) => page.keyboard.type('Q')],
      ['cut', (page: Page) => page.keyboard.press('ControlOrMeta+x')],
    ] as Array<[string, (page: Page) => Promise<void>]>) {
      test(`NA-30 line above a table -> a cell, then ${key}`, async ({ page }) => {
        await mountExact(page, [P('a', 'alpha'), ...table(), OUT] as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await drag(page, ['a', 2], ['x1', 2]);
          await press(page);
        });

        expect(textOf(after, 'x1')).toBe('llA');
        expect(idsOf(after)).toContain('tbl');
      });
    }

    test('NA-31 table cell -> line below the table, then Backspace', async ({ page }) => {
      await mountExact(page, [...table(), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['x3', 2], ['zz', 1]);
        await page.keyboard.press('Backspace');
      });

      expect([textOf(after, 'x3'), textOf(after, 'zz')]).toEqual(['ce', 'ed']);
    });

    test('NA-32 line above a table -> the second row, then Backspace', async ({ page }) => {
      await mountExact(page, [P('a', 'alpha'), ...table()] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['a', 2], ['x4', 2]);
        await page.keyboard.press('Backspace');
      });

      expect([textOf(after, 'a'), textOf(after, 'x4')]).toEqual(['al', 'llD']);
    });

    test('NA-33 line above a table -> the second line of a two-line cell, then Backspace', async ({ page }) => {
      await mountExact(page, [P('a', 'alpha'), ...twoLineCell()] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['a', 2], ['x1b', 2]);
        await page.keyboard.press('Backspace');
      });

      expect(idsOf(after)).not.toContain('x1');
    });

    test('NA-34 first line of a two-line cell -> the line below, then Backspace', async ({ page }) => {
      await mountExact(page, [...twoLineCell(), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['x1', 2], ['zz', 1]);
        await page.keyboard.press('Backspace');
      });

      expect(idsOf(after)).not.toContain('x1b');
    });
  });

  test.describe('1230e53a: a mouse range out of a container', () => {
    const columns = (): Block[] => [
      { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
      { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['l1', 'l2'] },
      P('l1', 'left', 'c1'),
      P('l2', 'lower', 'c1'),
      { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
      P('r1', 'right', 'c2'),
    ];
    const tabs = (): Block[] => [
      { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['t1p', 't1q'] },
      P('t1p', 'one', 't1'),
      P('t1q', 'two', 't1'),
      { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['t2p'] },
      P('t2p', 'secret', 't2'),
    ];

    test('NA-40 column 1 line -> column 2 line, then Backspace', async ({ page }) => {
      await mountExact(page, [...columns(), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['l1', 2], ['r1', 2]);
        await page.keyboard.press('Backspace');
      });

      expect([textOf(after, 'l1'), textOf(after, 'r1')]).toEqual(['le', 'ght']);
    });

    test('NA-41 column 1 line -> column 2 line, then a typed letter', async ({ page }) => {
      await mountExact(page, [...columns(), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['l1', 2], ['r1', 2]);
        await page.keyboard.type('Q');
      });

      expect(textOf(after, 'l1')).toBe('leQ');
    });

    test('NA-42 column 1 start -> column 2 line, then Backspace: the emptied column goes', async ({ page }) => {
      await mountExact(page, [...columns(), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['l1', 0], ['r1', 2]);
        await page.keyboard.press('Backspace');
      });

      expect(idsOf(after)).not.toContain('c1');
    });

    test('NA-43 column 1 line -> column 2 end, then Backspace: the emptied column goes', async ({ page }) => {
      await mountExact(page, [...columns(), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['l1', 2], ['r1', 5]);
        await page.keyboard.press('Backspace');
      });

      expect(idsOf(after)).not.toContain('c2');
    });

    test('NA-44 column line -> line below the row, then Backspace joins', async ({ page }) => {
      await mountExact(page, [...columns(), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['l2', 1], ['zz', 1]);
        await page.keyboard.press('Backspace');
      });

      expect(textOf(after, 'l2')).toBe('led');
    });

    test('NA-45 active tab line -> line below the tabs, then Backspace: the hidden tab stays', async ({ page }) => {
      await mountExact(page, [...tabs(), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['t1q', 1], ['zz', 1]);
        await page.keyboard.press('Backspace');
      });

      expect([textOf(after, 't1q'), textOf(after, 'zz'), textOf(after, 't2p')]).toEqual(['t', 'ed', 'secret']);
    });

    test('NA-46 line above the tabs -> active tab line, then Backspace', async ({ page }) => {
      await mountExact(page, [P('a', 'alpha'), ...tabs()] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['a', 2], ['t1p', 1]);
        await page.keyboard.press('Backspace');
      });

      expect([textOf(after, 'a'), textOf(after, 't1p')]).toEqual(['al', 'ne']);
    });

    test('NA-47 line above -> the only line of a callout, then Backspace: the callout goes', async ({ page }) => {
      await mountExact(page, [P('a', 'alpha'), callout('co', ['c1p']), P('c1p', 'one', 'co'), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['a', 2], ['c1p', 1]);
        await page.keyboard.press('Backspace');
      });

      expect(idsOf(after)).toEqual(['a', 'zz']);
    });

    test('NA-48 collapsed toggle title -> line above, then Backspace: the hidden line goes under the joined line', async ({ page }) => {
      await mountExact(page, [P('a', 'alpha'), toggle('t', 'Title', ['k'], false), P('k', 'kid', 't'), OUT] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['t', 2], ['a', 2]);
        await page.keyboard.press('Backspace');
      });

      expect(byId(after, 'k')?.parent).toBe('a');
    });

    test('NA-49 line above a collapsed toggle -> line below it, then Backspace takes the toggle and its hidden line', async ({ page }) => {
      await mountExact(page, [P('a', 'alpha'), toggle('t', 'Title', ['k'], false), P('k', 'kid', 't'), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await drag(page, ['a', 2], ['zz', 1]);
        await page.keyboard.press('Backspace');
      });

      expect(idsOf(after)).toEqual(['a']);
    });

    test('NA-64 Shift+ArrowDown from a column line out of the row, then Backspace', async ({ page }) => {
      await mountExact(page, [...columns(), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'l2', 1);
        await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press('Backspace');
      });

      expect(idsOf(after)).toContain('l1');
    });

    test('NA-65 Shift+ArrowDown from the last line of the active tab out of the tabs, then Backspace: the hidden tab stays', async ({ page }) => {
      await mountExact(page, [...tabs(), P('zz', 'zed')] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 't1q', 1);
        await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press('Backspace');
      });

      expect(textOf(after, 't2p')).toBe('secret');
    });
  });

  test.describe('fba4c938 and 46cdf6fd: keys on the visible neighbour and at container edges', () => {
    for (const ctx of HEADING_CTX) {
      test(`NA-50 Delete at the end of a line before a collapsed toggle joins its title (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [
          P('cur', 'para'),
          toggle('t', 'Title', ['k1', 'k2'], false),
          P('k1', 'one', 't', ['k1k']),
          P('k1k', 'deep', 'k1'),
          P('k2', 'two', 't'),
        ]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await caretIn(page, 'cur');
          await page.keyboard.press('Delete');
        });

        expect(textOf(after, 'cur')).toBe('paraTitle');
        expect(idsOf(after)).not.toContain('t');
      });
    }

    for (const ctx of HEADING_CTX) {
      for (const [name, title] of [
        ['a collapsed toggle', toggle('t', 'Title', ['k'], false)],
        ['an open toggle', toggle('t', 'Title', ['k'], true)],
        ['a collapsed toggle heading', toggleHeading('t', 'Title', ['k'], false)],
      ] as Array<[string, Block]>) {
        test(`NA-51 Delete on an empty line before ${name} removes the line (${ctx})`, async ({ page }) => {
          await mountExact(page, place(ctx, [P('cur', ''), title, P('k', 'kid', 't')]) as never);
          const { after } = await expectExactUndoE2E(page, async () => {
            await caretIn(page, 'cur');
            await page.keyboard.press('Delete');
          });

          expect(idsOf(after)).not.toContain('cur');
          expect(byId(after, 'k')?.parent).toBe('t');
        });
      }
    }

    for (const ctx of HEADING_CTX) {
      test(`NA-52 Delete on an empty first line of a callout removes it (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [callout('co', ['e', 'c']), P('e', '', 'co'), P('c', 'second', 'co')]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await caretIn(page, 'e');
          await page.keyboard.press('Delete');
        });

        expect(byId(after, 'co')?.content).toEqual(['c']);
      });

      test(`NA-53 Backspace on an empty first line of an open toggle removes it (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [toggle('t', 'Details', ['e', 'm'], true), P('e', '', 't'), P('m', 'second', 't')]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await caretIn(page, 'e');
          await page.keyboard.press('Backspace');
        });

        expect(byId(after, 't')?.content).toEqual(['m']);
      });
    }

    test('NA-54 Delete on an empty first line of a callout before a toggle removes the line (top)', async ({ page }) => {
      await mountExact(page, [callout('co', ['cur', 't']), P('cur', '', 'co'), toggle('t', 'Title', ['k'], false, 'co'), P('k', 'kid', 't'), OUT] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'cur');
        await page.keyboard.press('Delete');
      });

      expect(byId(after, 'co')?.content).toEqual(['t']);
    });

    for (const ctx of HEADING_CTX) {
      test(`NA-55 Backspace at the start of a collapsed toggle heading makes a plain heading (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [P('xx', 'Text'), { ...toggleHeading('h', 'Details', ['k'], false), data: { text: 'Details', level: 3, isToggleable: true } }, P('k', 'milk', 'h')]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await caretIn(page, 'h', 0);
          await page.keyboard.press('Backspace');
        });

        expect(byId(after, 'h')?.data).not.toHaveProperty('isToggleable');
        expect(byId(after, 'k')?.parent).toBe('h');
      });

      test(`NA-56 Backspace at the start of an open toggle's first line joins it to the title (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [toggle('t', 'Details', ['k', 'm'], true), P('k', 'first', 't', ['kk']), P('kk', 'deep', 'k'), P('m', 'second', 't')]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await caretIn(page, 'k', 0);
          await page.keyboard.press('Backspace');
        });

        expect(textOf(after, 't')).toBe('Detailsfirst');
      });
    }

    for (const ctx of HEADING_CTX) {
      test(`NA-57 Delete at the end of an open toggle title joins its first line (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [toggle('t', 'Details', ['k', 'k2'], true), P('k', 'first', 't', ['kk']), P('kk', 'deep', 'k'), P('k2', 'second', 't')]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await caretIn(page, 't');
          await page.keyboard.press('Delete');
        });

        expect(textOf(after, 't')).toBe('Detailsfirst');
      });
    }

    for (const ctx of HEADING_CTX) {
      test(`NA-58 Delete at the end of a line joins its nested line (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [P('p', 'Parent', undefined, ['n', 'n2']), P('n', 'nested', 'p'), P('n2', 'more', 'p')]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await caretIn(page, 'p');
          await page.keyboard.press('Delete');
        });

        expect(textOf(after, 'p')).toBe('Parentnested');
      });
    }

    for (const ctx of HEADING_CTX) {
      test(`NA-59 Backspace on an empty line below an image removes the line (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [P('a', 'above'), { id: 'im', type: 'image', data: { url: PNG, caption: '' } }, P('e', '')]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await caretIn(page, 'e');
          await page.keyboard.press('Backspace');
        });

        expect(idsOf(after)).not.toContain('e');
      });
    }

    test('NA-60 Shift+Tab on a nested collapsed toggle takes the lines after it (top)', async ({ page }) => {
      await mountExact(page, [P('p', 'Parent', undefined, ['t', 's']), toggle('t', 'Title', ['k'], false, 'p'), P('k', 'kid', 't'), P('s', 'sibling', 'p'), OUT] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 't');
        await page.keyboard.press('Shift+Tab');
      });

      expect(byId(after, 't')?.parent).toBeUndefined();
    });

    for (const ctx of HEADING_CTX) {
      test(`NA-61 Backspace at the start of the first line nested in a quote joins it to the quote (${ctx})`, async ({ page }) => {
        await mountExact(page, place(ctx, [{ id: 'q', type: 'quote', data: { text: 'said', size: 'default' }, content: ['n', 'm'] }, P('n', 'nested', 'q'), P('m', 'more', 'q')]) as never);
        const { after } = await expectExactUndoE2E(page, async () => {
          await caretIn(page, 'n', 0);
          await page.keyboard.press('Backspace');
        });

        expect(textOf(after, 'q')).toBe('saidnested');
      });
    }

    test('NA-62 Tab nests the line below into the quote (top)', async ({ page }) => {
      await mountExact(page, [{ id: 'q', type: 'quote', data: { text: 'said', size: 'default' }, content: ['n'] }, P('n', 'nested', 'q'), P('zz', 'zed'), OUT] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'zz');
        await page.keyboard.press('Tab');
      });

      expect(byId(after, 'zz')?.parent).toBe('q');
    });

    test('NA-63 Enter at the end of the quote text puts the new line first inside the quote (top)', async ({ page }) => {
      await mountExact(page, [{ id: 'q', type: 'quote', data: { text: 'said', size: 'default' }, content: ['n'] }, P('n', 'nested', 'q'), OUT] as never);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'q');
        await page.keyboard.press('Enter');
      });

      expect(byId(after, 'q')?.content).toHaveLength(2);
    });
  });
});
