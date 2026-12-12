import type { Page } from '@playwright/test';

import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "CLIP-26 CSV toast converts the pasted lines to a database (callout)",
  "CLIP-26 CSV toast converts the pasted lines to a database (top)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Undo exactness in Chromium, area CLIP part 1: plain text, HTML, Markdown,
 * grid, CSV and Blok clipboard pastes (CLIP-1..CLIP-27). Paste runs through a
 * real ClipboardEvent carrying a DataTransfer, dispatched on the block's own
 * editable, so Blok's paste handler does the whole write.
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const L = (id: string, text: string, extra: Record<string, unknown> = {}): Saved =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...extra } });
const H = (id: string, text: string): Saved => ({ id, type: 'header', data: { text, level: 2 } });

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

const savedJson = (page: Page): Promise<string> => page.evaluate(async () =>
  JSON.stringify((await window.blokInstance?.save())?.blocks ?? []));

/**
 * Puts the caret in block `id` and pastes `clip` there as a real ClipboardEvent,
 * then waits until the saved document holds `landed` (paste lands async).
 */
const pasteInto = async (
  page: Page,
  id: string,
  clip: Record<string, string>,
  landed: string,
  offset?: number
): Promise<void> => {
  await caretIn(page, id, offset);
  await page.evaluate(({ blockId, data }) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(h?.querySelectorAll<HTMLElement>('[contenteditable="true"], [contenteditable="plaintext-only"]') ?? [])
      .find(e => e.closest('[data-blok-id]') === h);
    const dt = new DataTransfer();

    for (const [type, value] of Object.entries(data)) {
      dt.setData(type, value);
    }
    el?.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
  }, { blockId: id, data: clip });
  await expect.poll(() => savedJson(page), { timeout: 8000 }).toContain(landed);
};

const savedText = (after: { saved: unknown }): string => JSON.stringify(after.saved);

/**
 * Mounts like mountExact, with a page tool whose host answers `resolve` after
 * `window.resolveDelay` ms. A slow answer while pasting is the scenario; after
 * it, the delay drops to 0 so a re-rendered mention's label settles inside the
 * harness's 300ms wait after undo or redo.
 */
const mountWithSlowPages = async (page: Page, blocks: Saved[]): Promise<void> => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (list) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    window.localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    (window as unknown as { resolveDelay: number }).resolveDelay = 1000;
    const tools = (window as unknown as { defaultBlockTools: Record<string, { class: unknown }> }).defaultBlockTools;
    const blok = new window.Blok({
      holder: 'blok',
      data: { blocks: list },
      tools: {
        page: {
          class: tools.page.class,
          config: {
            href: (pageId: string) => `${location.origin}/editor/page/${pageId}`,
            pageIdFromHref: (href: string) => /\/editor\/page\/([^/?#]+)/.exec(new URL(href, location.href).pathname)?.[1] ?? null,
            resolve: (pageId: string) => new Promise(r => {
              window.setTimeout(() => r(pageId === 'p1' ? { title: 'Plans' } : null), (window as unknown as { resolveDelay: number }).resolveDelay);
            }),
            open: () => undefined,
          },
        },
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, blocks);
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

const fastHost = (page: Page): Promise<void> => page.evaluate(() => {
  (window as unknown as { resolveDelay: number }).resolveDelay = 0;
});

const mount = (page: Page, ctx: string, kids: Saved[]): Promise<void> =>
  mountExact(page, CONTAINERS[ctx](kids));

test.describe('undo exactness, CLIP part 1 (Chromium)', () => {
  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell', 'tab', 'list-nested']) {
    test(`CLIP-1 single-line plain text inline into a non-empty paragraph (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', 'one'), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': 'PASTED' }, 'onePASTED'));

      expect(savedText(after)).toContain('onePASTED');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    test(`CLIP-2 multi-line plain text into an empty paragraph (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', ''), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': 'A1\nB1\nC1' }, 'C1'));

      expect(savedText(after)).toContain('B1');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab', 'list-nested']) {
    test(`CLIP-3 multi-line plain text splits a paragraph at the caret (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', 'Hello world'), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': 'X1\nX2' }, 'X2', 5));

      expect(savedText(after)).toContain('X1');
    });
  }

  for (const ctx of ['top', 'toggle']) {
    test(`CLIP-4 newline-led multi-line text after a non-empty block (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', 'abc'), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': '\nX1\nX2' }, 'X2'));

      expect(savedText(after)).toContain('X1');
    });
  }

  for (const ctx of ['top', 'list-nested', 'toggle', 'callout']) {
    test(`CLIP-5 multi-line text into a checklist item continues the list (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [L('c1', 'one', { style: 'checklist', checked: false }), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': 'a1\nb1' }, 'b1'));

      expect(savedText(after)).toContain('a1');
    });
  }

  for (const ctx of ['top', 'list-nested']) {
    test(`CLIP-6 multi-line text replaces an empty list item (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [L('c1', ''), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': 'a1\nb1' }, 'b1'));

      expect(savedText(after)).toContain('a1');
    });
  }

  for (const ctx of ['top', 'callout']) {
    test(`CLIP-7 text with a --- line makes a divider (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', ''), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': 'a1\n\n---\n\nb1' }, 'b1'));

      expect(savedText(after)).toContain('"divider"');
    });
  }

  // A callout has no title of its own to paste into.
  for (const ctx of ['toggle', 'header-toggle']) {
    test(`CLIP-8 multi-line text pasted in a container title goes into its children (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', 'one')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'box', { 'text/plain': 'a1\nb1' }, 'b1'));

      expect(savedText(after)).toContain('a1');
    });
  }

  test('CLIP-9 multi-line plain text in a table cell paragraph (table-cell)', async ({ page }) => {
    await mount(page, 'table-cell', [P('c1', 'A1')]);
    const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': 'a1\nb1' }, 'b1'));

    expect(savedText(after)).toContain('a1');
  });

  for (const ctx of ['top', 'callout']) {
    test(`CLIP-10 Cmd+Shift+V pastes raw plain text (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', 'one'), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1');
        await page.keyboard.down('Shift');
        try {
          await page.evaluate(() => {
            const h = document.querySelector('[data-blok-id="c1"]');
            const el = h?.querySelector<HTMLElement>('[contenteditable="true"]');
            const dt = new DataTransfer();

            dt.setData('text/html', '<h1>xq</h1>');
            dt.setData('text/plain', '# xq');
            el?.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
          });
          await expect.poll(() => savedJson(page), { timeout: 8000 }).toContain('# xq');
        } finally {
          await page.keyboard.up('Shift');
        }
      });

      expect(savedText(after)).not.toContain('"header"');
    });
  }

  test('CLIP-11 literal html flavour pastes as literal text (top)', async ({ page }) => {
    await mount(page, 'top', [P('c1', ''), P('c2', 'two')]);
    const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
      'text/html': '<span># not a heading</span>',
      'text/plain': '# not a heading',
    }, '# not a heading'));

    expect(savedText(after)).not.toContain('"header"');
  });

  const RICH = '<h2>Tq1</h2><p>pa1</p><ul><li>lx1<ul><li>ly1</li></ul></li></ul><blockquote>qq1</blockquote>';

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    test(`CLIP-12 rich html block run into an empty paragraph (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', ''), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
        'text/html': RICH,
        'text/plain': 'Tq1\npa1\nlx1\nly1\nqq1',
      }, 'qq1'));

      expect(savedText(after)).toContain('ly1');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    test(`CLIP-13 html block run mid-paragraph splits it (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', 'HelloWorld'), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
        'text/html': '<p>First</p><p>Second</p>',
        'text/plain': 'First\nSecond',
      }, 'Second', 5));

      expect(savedText(after)).toContain('First');
    });
  }

  for (const ctx of ['top', 'header-toggle', 'callout']) {
    test(`CLIP-14 same-tool html pastes inline into a header (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [H('c1', 'Head'), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
        'text/html': '<h2>more <b>bold</b></h2>',
        'text/plain': 'more bold',
      }, 'bold'));

      expect(savedText(after)).toContain('more');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    test(`CLIP-15 other-tool html after a non-empty block (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', 'one'), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
        'text/html': '<blockquote>qq1</blockquote>',
        'text/plain': 'qq1',
      }, 'qq1'));

      expect(savedText(after)).toContain('"quote"');
    });

    test(`CLIP-15 other-tool html replaces an empty paragraph (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', ''), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
        'text/html': '<blockquote>qq1</blockquote>',
        'text/plain': 'qq1',
      }, 'qq1'));

      expect(savedText(after)).toContain('"quote"');
    });
  }

  test('CLIP-16 html with a header pasted in a table cell lands after the table (table-cell)', async ({ page }) => {
    await mount(page, 'table-cell', [P('c1', 'A1')]);
    const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
      'text/html': '<h2>Hh1</h2><p>xx1</p>',
      'text/plain': 'Hh1\nxx1',
    }, 'xx1'));

    expect(savedText(after)).toContain('"header"');
  });

  test('CLIP-17 html with a known page link waits for the host, then pastes (top)', async ({ page }) => {
    await mountWithSlowPages(page, [P('c1', ''), P('c2', 'two'), P('out', 'outside')]);
    const href = await page.evaluate(() => `${location.origin}/editor/page/p1`);
    const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
      'text/html': `<p><a href="${href}">Plans</a></p><p>xx1</p>`,
      'text/plain': 'Plans\nxx1',
    }, 'xx1').then(() => fastHost(page)));

    expect(savedText(after)).toContain('"page":{"id":"p1"}');
  });

  const GDOCS = [
    '<b id="docs-internal-guid-test" style="font-weight:normal;">',
    '<div dir="ltr" align="left">',
    '<table><tbody><tr>',
    '<td><p dir="ltr"><span>Left cell</span></p></td>',
    '<td><p dir="ltr"><span>Right one</span></p><p dir="ltr"><span>Right two</span></p></td>',
    '</tr></tbody></table>',
    '</div>',
    '<ul><li dir="ltr"><p dir="ltr"><span>Li one</span></p></li><li dir="ltr"><p dir="ltr"><span>Li two</span></p></li></ul>',
    '</b>',
  ].join('');

  for (const ctx of ['top', 'callout']) {
    test(`CLIP-18 Google Docs layout table + list (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', ''), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
        'text/html': GDOCS,
        'text/plain': 'Left cell\tRight one\nLi one\nLi two',
      }, 'Li two'));

      expect(savedText(after)).toContain('Right two');
    });
  }

  test('CLIP-19 multi-line markdown at the root (top)', async ({ page }) => {
    await mount(page, 'top', [P('c1', ''), P('c2', 'two')]);
    const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
      'text/plain': '# Tt1\n\n- a1\n  - b1\n\n```js\nxx1\n```',
    }, 'xx1'));

    expect(savedText(after)).toContain('"code"');
  });

  for (const ctx of ['toggle', 'callout', 'column', 'tab', 'header-toggle']) {
    test(`CLIP-20 markdown in a container child is reparented into it (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', 'c'), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': '- a1\n- b1' }, 'b1'));

      expect(savedText(after)).toContain('a1');
    });
  }

  test('CLIP-21 markdown list into a table cell (table-cell)', async ({ page }) => {
    await mount(page, 'table-cell', [P('c1', 'A1')]);
    const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': '- a1\n- b1' }, 'b1'));

    expect(savedText(after)).toContain('a1');
  });

  test('CLIP-22 markdown heading in a table cell goes after the table (table-cell)', async ({ page }) => {
    await mount(page, 'table-cell', [P('c1', 'A1')]);
    const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': '# Head1\n\npara1' }, 'para1'));

    expect(savedText(after)).toContain('Head1');
  });

  for (const ctx of ['top', 'toggle', 'table-cell']) {
    test(`CLIP-23 single-line inline markdown merges at the caret (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', 'abc'), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
        'text/plain': '**bold1** and [l](https://x.io)',
      }, 'bold1'));

      expect(savedText(after)).toContain('x.io');
    });
  }

  test('CLIP-24 markdown with a page link waits for the host title (top)', async ({ page }) => {
    await mountWithSlowPages(page, [P('c1', ''), P('c2', 'two'), P('out', 'outside')]);
    const href = await page.evaluate(() => `${location.origin}/editor/page/p1`);
    const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
      'text/plain': `- [Plans](${href})\n- bb1`,
    }, 'bb1').then(() => fastHost(page)));

    expect(savedText(after)).toContain('"page":{"id":"p1"}');
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    test(`CLIP-25 tab-separated grid becomes a table (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', ''), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', { 'text/plain': 'a1\tb1\nc1\td1' }, 'd1'));

      expect(savedText(after)).toContain('"table"');
    });
  }

  const CSV = 'name,age\nA,1\nB,2';
  const convertToDatabase = async (page: Page): Promise<void> => {
    await page.getByRole('button', { name: 'Convert to database' }).click();
    await expect.poll(() => savedJson(page), { timeout: 8000 }).toContain('"database"');
  };

  for (const ctx of ['top', 'callout']) {
    test(`CLIP-26 CSV toast converts the pasted lines to a database (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', ''), P('c2', 'two')]);
      await pasteInto(page, 'c1', { 'text/plain': CSV }, 'B,2');
      await pause(page);
      // The paste is its own step below the convert, so the convert alone is checked here.
      const { after } = await expectExactUndoE2E(page, () => convertToDatabase(page), { freshLoad: false, via: 'api' });

      expect(savedText(after)).toContain('"database-row"');
    });
  }

  const BLOK_CLIP = JSON.stringify([
    { id: 's1', tool: 'paragraph', data: { text: 'pp1' } },
    { id: 's2', tool: 'paragraph', data: { text: 'pp2' } },
  ]);

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    test(`CLIP-27 Blok clipboard paragraphs into an empty paragraph (${ctx})`, async ({ page }) => {
      await mount(page, ctx, [P('c1', ''), P('c2', 'two')]);
      const { after } = await expectExactUndoE2E(page, () => pasteInto(page, 'c1', {
        'application/x-blok': BLOK_CLIP,
        'text/plain': 'pp1\n\npp2',
      }, 'pp2'));

      expect(savedText(after)).toContain('pp1');
    });
  }
});
