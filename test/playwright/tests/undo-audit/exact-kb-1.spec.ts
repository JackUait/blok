import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

/**
 * Undo exactness in Chromium, area KB part 1: typing, native deletes, soft
 * breaks, type-over, IME (KB-1..KB-9), and the browser runs of the jsdom reds
 * in test/unit/undo-audit/exact-kb-1.test.ts.
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const L = (id: string, text: string, extra: Record<string, unknown> = {}, parent?: string): Saved =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...extra }, ...(parent === undefined ? {} : { parent }) });

const withParent = (blocks: Saved[], parent: string): Saved[] =>
  blocks.map(x => (x.parent === undefined ? { ...x, parent } : x));
const topIds = (blocks: Saved[]): string[] => blocks.filter(x => x.parent === undefined).map(x => x.id ?? '');

/** Puts `kids` (blocks with no parent) inside a container, with a root block `out` after it. */
const CONTAINERS: Record<string, (kids: Saved[]) => Saved[]> = {
  top: kids => [...kids, P('out', 'outside')],
  toggle: kids => [
    { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  callout: kids => [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  'header-toggle': kids => [
    { id: 'box', type: 'header', data: { text: 'Section', level: 2, isToggleable: true, isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  column: kids => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    P('out', 'outside'),
  ],
  tab: kids => [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
    { id: 'box', type: 'tab', data: { title: 'Alpha tab' }, parent: 'tabs', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'tab2', type: 'tab', data: { title: 'Beta tab' }, parent: 'tabs', content: ['y'] },
    P('y', 'beta body', 'tab2'),
    P('out', 'outside'),
  ],
  // Blocks Tab-nested under a list item.
  'list-nested': kids => [
    { id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  // All kids in cell (0,0) of a 2x2 table.
  'table-cell': kids => {
    const others = [P('c01', 'B1', 'tbl'), P('c10', 'A2', 'tbl'), P('c11', 'B2', 'tbl')];
    const content = [
      [{ blocks: topIds(kids), id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
      [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
    ];

    return [
      P('before', 'before'),
      { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: [...topIds(kids), ...others.map(o => o.id ?? '')] },
      ...withParent(kids, 'tbl'),
      ...others,
      P('out', 'outside'),
    ];
  },
};

/** Clicks block `id`'s own editable and puts a collapsed caret `offset` characters in, or at the end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  const holder = page.locator(`[data-blok-id="${id}"]`);
  const own = holder.locator('[contenteditable="true"], [contenteditable="plaintext-only"]').first();

  await own.click();
  await page.evaluate(({ blockId, at }) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(h?.querySelectorAll<HTMLElement>('[contenteditable="true"], [contenteditable="plaintext-only"]') ?? [])
      .find(e => e.closest('[data-blok-id]') === h);

    if (el === undefined) {
      throw new Error(`no editable in ${blockId}`);
    }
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

const savedText = (after: { saved: unknown }): string => JSON.stringify(after.saved);
const isMac = process.platform === 'darwin';

test.describe('undo exactness, KB part 1 (Chromium)', () => {
  // Matrix exact-gesture-matrix.spec.ts already types in top, toggle, callout, column, tab.
  for (const ctx of ['table-cell', 'list-nested', 'header-toggle']) {
    test(`KB-1 type plain characters in a paragraph (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'one'), P('c2', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1');
        await page.keyboard.type(' more');
      });

      expect(savedText(after)).toContain('one more');
    });
  }

  const TOOLS: Array<{ tool: string; block: (id: string) => Saved }> = [
    { tool: 'heading', block: id => ({ id, type: 'header', data: { text: 'Head', level: 2 } }) },
    { tool: 'quote', block: id => ({ id, type: 'quote', data: { text: 'Said' } }) },
    { tool: 'list item', block: id => L(id, 'Item') },
    { tool: 'to-do', block: id => L(id, 'Task', { style: 'checklist', checked: false }) },
    { tool: 'toggle title', block: id => ({ id, type: 'toggle', data: { text: 'Fold' } }) },
    { tool: 'toggle heading', block: id => ({ id, type: 'header', data: { text: 'Fold head', level: 2, isToggleable: true } }) },
    { tool: 'code', block: id => ({ id, type: 'code', data: { code: 'let a = 1', language: 'javascript' } }) },
  ];

  for (const { tool, block } of TOOLS) {
    test(`KB-2 type into a ${tool} (top)`, async ({ page }) => {
      await mountExact(page, CONTAINERS.top([block('c1'), P('c2', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1');
        await page.keyboard.type('xyz');
      });

      expect(savedText(after)).toContain('xyz');
    });
  }

  for (const ctx of ['toggle', 'callout', 'column', 'tab', 'list-nested', 'header-toggle']) {
    for (const { tool, block } of TOOLS.filter(t => t.tool === 'heading' || t.tool === 'list item' || t.tool === 'code')) {
      test(`KB-2 type into a ${tool} (${ctx})`, async ({ page }) => {
        await mountExact(page, CONTAINERS[ctx]([block('c1'), P('c2', 'two')]));
        const { after } = await expectExactUndoE2E(page, async () => {
          await caretIn(page, 'c1');
          await page.keyboard.type('xyz');
        });

        expect(savedText(after)).toContain('xyz');
      });
    }
  }

  test('KB-3 type into a paragraph of a 2x2 table loaded from strings (table-cell)', async ({ page }) => {
    await mountExact(page, [{ id: 'tbl', type: 'table', data: { withHeadings: false, content: [['a1', 'b1'], ['a2', 'b2']] } }, P('out', 'outside')] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.getByText('b1', { exact: true }).click();
      await page.keyboard.press('End');
      await page.keyboard.type('abc');
    });

    expect(savedText(after)).toContain('b1abc');
  });

  for (const ctx of ['top', 'toggle', 'callout', 'table-cell']) {
    test(`KB-4 Backspace removes the space after a bold word (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'foo <b>bar</b> baz'), P('c2', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1', 8);
        await page.keyboard.press('Backspace');
      });

      expect(savedText(after)).toContain('baz');
      expect(savedText(after)).not.toContain('</b> baz');
    });

    test(`KB-4 Delete removes one character mid-word (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'alpha beta'), P('c2', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1', 2);
        await page.keyboard.press('Delete');
      });

      expect(savedText(after)).toContain('alha beta');
    });

    test(`KB-4 Backspace before a space leaves a boundary space (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'one two three'), P('c2', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1', 7);
        for (let i = 0; i < 3; i++) {
          await page.keyboard.press('Backspace');
        }
      });

      expect(savedText(after)).not.toContain('one two three');
    });
  }

  const WORD_BACK = isMac ? 'Alt+Backspace' : 'Control+Backspace';
  const WORD_FWD = isMac ? 'Alt+Delete' : 'Control+Delete';
  const LINE_BACK = isMac ? 'Meta+Backspace' : 'Shift+Home';

  for (const ctx of ['top', 'table-cell']) {
    test(`KB-5 word delete backward (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'alpha beta gamma'), P('c2', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1');
        await page.keyboard.press(WORD_BACK);
      });

      expect(savedText(after)).not.toContain('gamma');
    });
  }

  test('KB-5 word delete forward (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([P('c1', 'alpha beta gamma'), P('c2', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c1', 0);
      await page.keyboard.press(WORD_FWD);
    });

    expect(savedText(after)).not.toContain('alpha');
  });

  test('KB-5 line delete backward (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([P('c1', 'alpha beta gamma'), P('c2', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c1', 10);
      await page.keyboard.press(LINE_BACK);
      if (!isMac) {
        await page.keyboard.press('Backspace');
      }
    });

    expect(savedText(after)).not.toContain('alpha beta');
  });

  for (const ctx of ['top', 'toggle', 'callout', 'table-cell', 'header-toggle']) {
    test(`KB-6 Shift+Enter soft line break (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'onetwo'), P('c2', 'x')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1', 3);
        await page.keyboard.press('Shift+Enter');
      });

      expect(savedText(after)).toMatch(/<br>|\\n/);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'table-cell']) {
    test(`KB-7 type over a selected word (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'hello world'), P('c2', 'x')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1');
        await page.keyboard.press(isMac ? 'Alt+Shift+ArrowLeft' : 'Control+Shift+ArrowLeft');
        await page.keyboard.type('X');
      });

      expect(savedText(after)).toContain('hello X');
    });
  }

  test('KB-7 type over a selection that covers a bold run (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([P('c1', 'say <b>bold</b> end'), P('c2', 'x')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c1', 2);
      for (let i = 0; i < 7; i++) {
        await page.keyboard.press('Shift+ArrowRight');
      }
      await page.keyboard.type('Z');
    });

    expect(savedText(after)).toContain('saZ');
  });

  for (const ctx of ['top', 'table-cell', 'toggle']) {
    test(`KB-8 IME composition committed with a pause mid-composition (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([P('c1', 'Hello'), P('c2', 'x')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1');
        const cdp = await page.context().newCDPSession(page);

        await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
        await pause(page);
        await cdp.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
        await cdp.send('Input.insertText', { text: '日本' });
        await cdp.detach();
      });

      expect(savedText(after)).toContain('Hello日本');
    });
  }

  test('KB-9 Enter that commits an IME composition does not split the block (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([P('c1', 'ab'), P('c2', 'x')]));
    const { before, after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c1');
      const cdp = await page.context().newCDPSession(page);

      await cdp.send('Input.imeSetComposition', { text: 'か', selectionStart: 1, selectionEnd: 1 });
      // What an IME's commit Enter looks like to the page: keydown with isComposing.
      await page.evaluate(() => {
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true, bubbles: true, cancelable: true,
        }));
      });
      await cdp.send('Input.insertText', { text: '漢' });
      await cdp.detach();
    });

    expect((after.saved as unknown[]).length).toBe((before.saved as unknown[]).length);
    expect(savedText(after)).toContain('ab漢');
  });

  test('KB-25 Enter in the middle of a Tab-nested ordered list item (list-nested, Chromium run)', async ({ page }) => {
    const O = (id: string, text: string): Saved => L(id, text, { style: 'ordered' }, 'l0');

    await mountExact(page, [
      { id: 'l0', type: 'list', data: { text: 'Parent', style: 'ordered' }, content: ['l1', 'l2', 'l3'] },
      O('l1', 'A'),
      O('l2', 'BC'),
      O('l3', 'D'),
      P('out', 'outside'),
    ] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'l2', 1);
      await page.keyboard.press('Enter');
    });

    expect(savedText(after)).toContain('"text":"C"');
  });

  test('KB-28 Enter on an empty Tab-nested list item outdents it (list-nested, Chromium run)', async ({ page }) => {
    await mountExact(page, [
      { id: 'a', type: 'list', data: { text: 'A', style: 'unordered' }, content: ['b'] },
      L('b', '', { depth: 1 }, 'a'),
      P('out', 'outside'),
    ] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'b', 0);
      await page.keyboard.press('Enter');
    });

    expect((after.saved as Saved[]).find(x => x.id === 'b')?.parent).toBeUndefined();
  });
});
