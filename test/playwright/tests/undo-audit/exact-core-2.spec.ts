import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, snapshotExact } from '../helpers/undo-exactness';

type Block = Record<string, unknown>;

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const toggle = (id: string, content: string[], parent?: string): Block =>
  ({ id, type: 'toggle', data: { text: `T ${id}`, isOpen: true }, content, ...(parent === undefined ? {} : { parent }) });
const callout = (id: string, content: string[], parent?: string): Block =>
  ({ id, type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content, ...(parent === undefined ? {} : { parent }) });
const list = (id: string, text: string, parent?: string, content?: string[]): Block =>
  ({ id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }) });
const table = (cells: string[][]): Block => ({
  id: 'tbl',
  type: 'table',
  data: { withHeadings: false, content: [cells.map(ids => ({ blocks: ids }))] },
  content: cells.flat(),
});
const headerToggle = (id: string, content: string[]): Block =>
  ({ id, type: 'header', data: { text: `H ${id}`, level: 2, isToggleable: true, isOpen: true }, content });

const mount = (page: Page, blocks: Block[]): Promise<void> => mountExact(page, blocks as never);

/** Puts the caret in the block's editable, at its start or end. */
const caretIn = async (page: Page, id: string, at: 'start' | 'end'): Promise<void> => {
  const target = page.locator(`[data-blok-id="${id}"] [contenteditable]:not([contenteditable="false"])`).first();

  await target.click();
  await page.keyboard.press(at === 'end' ? 'End' : 'Home');
};

interface ModuleWindow {
  blokInstance?: {
    module: {
      blockManager: { getBlockById: (id: string) => unknown };
      blockSelection: { selectBlock: (block: unknown) => void };
    };
  };
}

test.describe('core structural writes undo exactly (part 2, e2e)', () => {
  // ---- CORE-35: typing over a block selection ----
  const typeOver: Array<[string, Block[], string, string]> = [
    ['top', [P('a', 'First'), P('b', 'Second'), P('c', 'Third'), P('out', 'out')], 'a', 'b'],
    ['toggle', [toggle('box', ['c1', 'c2', 'c3']), P('c1', 'First', 'box'), P('c2', 'Second', 'box'), P('c3', 'Third', 'box'), P('out', 'out')], 'c1', 'c2'],
    ['callout', [callout('box', ['c1', 'c2', 'c3']), P('c1', 'First', 'box'), P('c2', 'Second', 'box'), P('c3', 'Third', 'box'), P('out', 'out')], 'c1', 'c2'],
  ];

  // RULES K2: a letter on a block selection does nothing.
  for (const [name, blocks, from, to] of typeOver) {
    test(`CORE-35 typing over a block selection changes nothing: ${name}`, async ({ page }) => {
      await mount(page, blocks);
      await caretIn(page, from, 'end');
      await page.keyboard.down('Shift');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.up('Shift');
      await expect.poll(() => page.locator('[data-blok-selected="true"]').count()).toBe(2);
      const before = await snapshotExact(page);

      await page.keyboard.type('Z');
      await pause(page);
      const after = await snapshotExact(page);

      expect(after.saved).toEqual(before.saved);
      expect(JSON.stringify(after.saved)).toContain(`"id":"${to}"`);
      expect(await page.locator('[data-blok-selected="true"]').count()).toBe(2);
    });
  }

  // ---- CORE-48: Tab and Shift+Tab nesting ----
  const tabCases: Array<[string, Block[], string, 'Tab' | 'Shift+Tab']> = [
    ['top Tab', [P('a', 'one'), P('b', 'two'), P('out', 'out')], 'b', 'Tab'],
    ['top Shift+Tab', [{ ...P('a', 'one'), content: ['b'] }, P('b', 'two', 'a'), P('out', 'out')], 'b', 'Shift+Tab'],
    ['nested list Tab', [list('a', 'one'), list('b', 'two'), P('out', 'out')], 'b', 'Tab'],
    ['nested list Shift+Tab', [list('a', 'one', undefined, ['b']), list('b', 'two', 'a'), P('out', 'out')], 'b', 'Shift+Tab'],
    ['toggle Tab', [toggle('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')], 'c2', 'Tab'],
    ['callout Tab', [callout('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')], 'c2', 'Tab'],
  ];

  for (const [name, blocks, id, keyName] of tabCases) {
    test(`CORE-48 keyboard nesting: ${name}`, async ({ page }) => {
      await mount(page, blocks);
      const { after, before } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, id, 'end');
        await page.keyboard.press(keyName);
      });

      expect(after.saved).not.toEqual(before.saved);
    });
  }

  // ---- CORE-56: markdown shortcuts. Designed: the first undo gives back the literal marker. ----
  const shortcutCases: Array<[string, Block[], string, string]> = [
    ['top ##', [P('a', 'a'), P('e', ''), P('out', 'out')], 'e', '## '],
    ['top -', [P('a', 'a'), P('e', ''), P('out', 'out')], 'e', '- '],
    ['top >', [P('a', 'a'), P('e', ''), P('out', 'out')], 'e', '> '],
    ['toggle ##', [toggle('box', ['c1', 'e']), P('c1', 'one', 'box'), P('e', '', 'box'), P('out', 'out')], 'e', '## '],
    ['callout -', [callout('box', ['c1', 'e']), P('c1', 'one', 'box'), P('e', '', 'box'), P('out', 'out')], 'e', '- '],
    ['table cell -', [P('a', 'a'), table([['c1', 'e'], ['c3']]), P('c1', 'one', 'tbl'), P('e', '', 'tbl'), P('c3', 'three', 'tbl'), P('out', 'out')], 'e', '- '],
  ];

  for (const [name, blocks, id, typed] of shortcutCases) {
    test(`CORE-56 markdown shortcut converts in place: ${name}`, async ({ page }) => {
      await mount(page, blocks);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, id, 'start');
        await page.keyboard.type(typed);
      }, { steps: 2 });

      expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id, type: expect.not.stringMatching(/^paragraph$/) })]));
    });
  }

  // ---- Chromium repros of jsdom reds ----
  test('CORE-29 delete a top-level toggle with children (browser)', async ({ page }) => {
    await mount(page, [toggle('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        const blok = window.blokInstance;

        await blok?.blocks.delete(blok.blocks.getBlockIndex('box'));
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).not.toContain('"id":"box"');
  });

  test('CORE-29 delete a toggle inside a toggle (browser)', async ({ page }) => {
    await mount(page, [toggle('outer', ['box']), toggle('box', ['c1', 'c2'], 'outer'), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        const blok = window.blokInstance;

        await blok?.blocks.delete(blok.blocks.getBlockIndex('box'));
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).not.toContain('"id":"box"');
  });

  test('CORE-29 delete a list item with nested items (browser)', async ({ page }) => {
    await mount(page, [list('box', 'parent', undefined, ['c1', 'c2']), list('c1', 'one', 'box'), list('c2', 'two', 'box'), P('out', 'out')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        const blok = window.blokInstance;

        await blok?.blocks.delete(blok.blocks.getBlockIndex('box'));
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).not.toContain('"id":"box"');
  });

  const moreDeletes: Array<[string, Block[]]> = [
    ['top callout', [callout('box', ['c1', 'c2']), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
    ['top paragraph with children', [{ ...P('box', 'parent'), content: ['c1', 'c2'] }, P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
    ['inside a callout', [callout('outer', ['box']), toggle('box', ['c1', 'c2'], 'outer'), P('c1', 'one', 'box'), P('c2', 'two', 'box'), P('out', 'out')]],
  ];

  for (const [name, blocks] of moreDeletes) {
    test(`CORE-29 delete container promoting children: ${name} (browser)`, async ({ page }) => {
      await mount(page, blocks);
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.evaluate(async () => {
          const blok = window.blokInstance;

          await blok?.blocks.delete(blok.blocks.getBlockIndex('box'));
        });
      }, { via: 'api' });

      expect(JSON.stringify(after.saved)).not.toContain('"id":"box"');
    });
  }

  test('CORE-34 Backspace on every selected line of a table cell (browser)', async ({ page }) => {
    await mount(page, [P('a', 'a'), table([['c1', 'c2'], ['c3']]), P('c1', 'one', 'tbl'), P('c2', 'two', 'tbl'), P('c3', 'three', 'tbl'), P('out', 'out')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c1', 'end');
      await page.evaluate(() => {
        const blok = (window as unknown as ModuleWindow).blokInstance;

        for (const id of ['c1', 'c2']) {
          blok?.module.blockSelection.selectBlock(blok.module.blockManager.getBlockById(id));
        }
      });
      await expect.poll(() => page.locator('[data-blok-selected="true"]').count()).toBe(2);
      await page.keyboard.press('Backspace');
    });

    expect(JSON.stringify(after.saved)).not.toContain('"id":"c1"');
  });

  test('CORE-34 Backspace on selected table-cell lines with focus off the editor (browser)', async ({ page }) => {
    await mount(page, [P('a', 'a'), table([['c1', 'c2'], ['c3']]), P('c1', 'one', 'tbl'), P('c2', 'two', 'tbl'), P('c3', 'three', 'tbl'), P('out', 'out')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(() => {
        const blok = (window as unknown as ModuleWindow).blokInstance;

        (document.activeElement as HTMLElement | null)?.blur();
        for (const id of ['c1', 'c2']) {
          blok?.module.blockSelection.selectBlock(blok.module.blockManager.getBlockById(id));
        }
      });
      await expect.poll(() => page.locator('[data-blok-selected="true"]').count()).toBe(2);
      await page.keyboard.press('Backspace');
    });

    expect(JSON.stringify(after.saved)).not.toContain('"id":"c1"');
  });

  test('CORE-36 clear right after an update is its own undo step (browser)', async ({ page }) => {
    await mount(page, [P('a', 'a'), P('out', 'out')]);
    await page.evaluate(async () => {
      await window.blokInstance?.blocks.update('a', { text: 'edited' });
    });
    await page.evaluate(async () => {
      await window.blokInstance?.blocks.clear();
    });
    await pause(page);
    await page.evaluate(() => {
      window.blokInstance?.history.undo();
    });
    await pause(page, 300);

    expect(await page.evaluate(async () => JSON.stringify((await window.blokInstance?.save())?.blocks))).toContain('edited');
  });

  // A cell refuses a heading, so this converts to a quote.
  test('CORE-49 convert a table-cell paragraph to quote (browser)', async ({ page }) => {
    await mount(page, [P('a', 'a'), table([['c1', 'c2'], ['c3']]), P('c1', 'one', 'tbl'), P('c2', 'two', 'tbl'), P('c3', 'three', 'tbl'), P('out', 'out')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        await window.blokInstance?.blocks.convert('c1', 'quote');
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.model)).toContain('"type":"quote"');
  });

  test('CORE-52 toggle heading to plain heading releases children (browser)', async ({ page }) => {
    await mount(page, [headerToggle('h', ['k1', 'k2']), P('k1', 'one', 'h'), P('k2', 'two', 'h'), P('out', 'out')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        await window.blokInstance?.blocks.convert('h', 'header', { isToggleable: false });
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).not.toContain('"parent":"h"');
  });
});
