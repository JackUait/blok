import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Undo exactness in Chromium for grid pastes no other file covered:
 * TABLE-52 (the grid grows), TABLE-58 (the caret paragraph splits) and
 * TABLE-60 (page references wait for the async page check before landing).
 * Pastes use the real keys; `plant` puts the flavours on the real clipboard.
 */

// One worker: a real paste reads the browser clipboard, so two tests at once could read each other's.
test.describe.configure({ mode: 'default', timeout: 60_000 });

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

/** A table whose cell (r,c) holds paragraph `c{r}{c}` with text `T{r}{c}`, unless `texts` names it. */
const tableBlocks = (rows: number, cols: number, texts: Record<string, string> = {}): Saved[] => {
  const kids: Saved[] = [];
  const content = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (__, c) => {
    const id = `c${r}${c}`;

    kids.push(P(id, texts[id] ?? `T${r}${c}`, 'tbl'));

    return { blocks: [id], id: `ck${c}`, rowId: `cr${r}` };
  }));

  return [
    { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: kids.map(k => k.id ?? '') },
    ...kids,
  ];
};

const top = (inner: Saved[], before = 'before'): Saved[] => [P('before', before), ...inner, P('out', 'outside')];

const mount = async (page: Page, blocks: Saved[]): Promise<void> => {
  await mountExact(page, blocks);
  // A real paste lazy-loads the paste pipeline; load it now so the first paste is not slower than the rest.
  await page.evaluate(async () => {
    await (window.blokInstance as unknown as { module: { paste: { load: () => Promise<void> } } }).module.paste.load();
  });
};

/** The caret `offset` characters into block `id`'s own editable, or at its end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first().click();
  await page.evaluate(({ blockId, at }) => {
    const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(holder?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? []).find(e => e.closest('[data-blok-id]') === holder);
    const text = el?.firstChild;

    if (el === undefined || text === null || text === undefined) {
      throw new Error(`no text in ${blockId}`);
    }
    el.focus();
    window.getSelection()?.collapse(text, at ?? (text.textContent ?? '').length);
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

/** The table's grid size as rows x cols, read from saved data. */
const gridSize = (snap: { saved: unknown }): string => {
  const table = (snap.saved as Saved[]).find(b => b.id === 'tbl');
  const content = (table?.data.content ?? []) as unknown[][];

  return `${content.length}x${(content[0] ?? []).length}`;
};

/** The ids in cell (r,c), from saved data. */
const cellIds = (snap: { saved: unknown }, r: number, c: number): string[] => {
  const table = (snap.saved as Saved[]).find(b => b.id === 'tbl');

  return ((table?.data.content as Array<Array<{ blocks: string[] }>> | undefined)?.[r]?.[c]?.blocks) ?? [];
};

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

/**
 * Remounts the same document with a page tool whose `resolve` grants every
 * page, the first time after LATE_MS, so the cells land after a real wait.
 */
const LATE_MS = 1500;
const grantPagesLate = async (page: Page): Promise<void> => {
  await page.evaluate(async (late) => {
    const current = window.blokInstance;

    if (current === undefined) {
      throw new Error('no editor');
    }
    const { blocks } = await current.save();

    await current.destroy?.();
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    const w = window as unknown as { defaultBlockTools: Record<string, { class: unknown }> };
    const known = new Set<string>();
    const blok = new window.Blok({
      holder: 'blok',
      tools: {
        page: {
          class: w.defaultBlockTools.page.class,
          config: {
            // Only the first answer per page waits, like a host with a cache:
            // a re-render after undo or redo then shows the title at once.
            resolve: (pageId: string) => {
              const info = { title: `Page ${pageId}` };

              if (known.has(pageId)) {
                return info;
              }

              return new Promise(resolve => {
                window.setTimeout(() => {
                  known.add(pageId);
                  resolve(info);
                }, late);
              });
            },
          },
        },
      } as never,
      data: { blocks },
    });

    window.blokInstance = blok;
    await blok.isReady;
    await (blok as unknown as { module: { paste: { load: () => Promise<void> } } }).module.paste.load();
  }, LATE_MS);
  await pause(page);
};

const para = (text: string): { tool: string; data: { text: string } } => ({ tool: 'paragraph', data: { text } });

test.describe('GAPS part 5: grid paste (e2e)', () => {
  test('TABLE-52 paste a 3x3 html table at (1,1) of a 2x2 grows the grid (top)', async ({ page }) => {
    await mount(page, top(tableBlocks(2, 2)));
    await plant(page, {
      'text/html': '<table><tr><td>A1</td><td>B1</td><td>C1</td></tr><tr><td>A2</td><td>B2</td><td>C2</td></tr><tr><td>A3</td><td>B3</td><td>C3</td></tr></table>',
      'text/plain': 'A1\tB1\tC1\nA2\tB2\tC2\nA3\tB3\tC3',
    });
    const { before, after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c11');
      await realPaste(page);
      await until(page, has('C3'));
    });

    expect(gridSize(before)).toBe('2x2');
    expect(gridSize(after)).toBe('4x4');
  });

  test('TABLE-58 paste a paragraph, list, paragraph cell run mid-paragraph splits it (top)', async ({ page }) => {
    await mount(page, top(tableBlocks(2, 2, { c11: 'hello' })));
    await plant(page, cellClip([[{
      blocks: [para('First'), { tool: 'list', data: { text: 'mid', style: 'unordered', depth: 0 } }, para('Second')],
    }]], 'First\nmid\nSecond'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c11', 2);
      await realPaste(page);
      await until(page, has('Secondllo'));
    });

    expect(json(after)).toContain('heFirst');
    expect(cellIds(after, 1, 1)).toHaveLength(3);
  });

  test('TABLE-58 paste a Blok copy of three paragraphs mid-paragraph splits it (top)', async ({ page }) => {
    await mount(page, top(tableBlocks(2, 2, { c11: 'hello' })));
    const blocks = ['First', 'Middle', 'Second'].map((text, i) => ({ id: `p${i}`, tool: 'paragraph', data: { text }, parentId: null, contentIds: [], tunes: {} }));

    await plant(page, {
      'application/x-blok': JSON.stringify(blocks),
      'text/html': '<p>First</p><p>Middle</p><p>Second</p>',
      'text/plain': 'First\n\nMiddle\n\nSecond',
    });
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c11', 2);
      await realPaste(page);
      await until(page, has('Secondllo'));
    });

    expect(json(after)).toContain('heFirst');
    expect(cellIds(after, 1, 1)).toHaveLength(3);
    expect(cellIds(after, 0, 0)).toEqual(['c00']);
  });

  test('TABLE-60 paste cells with an unknown page reference: it lands as text after the page check (top)', async ({ page }) => {
    await mount(page, top(tableBlocks(2, 2)));
    await plant(page, cellClip([[
      { blocks: [para('see <a data-blok-page-id="ghost">Ghost</a>')] },
      { blocks: [para('right')] },
    ]], 'see Ghost\tright'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c00');
      await realPaste(page);
      await until(page, has('"right"'));
    });

    expect(json(after)).not.toContain('ghost');
  });

  test('TABLE-60 paste cells with a page reference already in the document keeps it (top)', async ({ page }) => {
    await mount(page, top(tableBlocks(2, 2), 'about <a data-blok-page-id="p1">Page</a>'));
    await plant(page, cellClip([[
      { blocks: [para('see <a data-blok-page-id="p1">Page</a>')] },
      { blocks: [para('right')] },
    ]], 'see Page\tright'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c00');
      await realPaste(page);
      await until(page, has('"right"'));
    });

    // With its quotes: a random block id can contain p1.
    expect(JSON.stringify((after.saved as Saved[]).find(b => b.id !== 'before' && JSON.stringify(b).includes('"p1"')))).toContain('see ');
  });

  test('TABLE-60 paste cells with a page reference the host grants after a delay (top)', async ({ page }) => {
    await mount(page, top(tableBlocks(2, 2)));
    await grantPagesLate(page);
    await plant(page, cellClip([[
      { blocks: [para('see <a data-blok-page-id="late">Page</a>')] },
      { blocks: [para('right')] },
    ]], 'see Page\tright'));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c00');
      await realPaste(page);
      // Nothing lands until the host answers.
      await pause(page, 300);
      expect(has('"right"')(await savedBlocks(page))).toBe(false);
      await until(page, has('"right"'), 8000);
    });

    expect(json(after)).toContain('"late"');
  });
});
