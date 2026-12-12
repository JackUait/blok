import type { Locator, Page } from '@playwright/test';

import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, pause } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "UI-75 equation from a selection, new formula, Done (column)",
  "UI-75 equation from a selection, new formula, Done (table-cell)",
  "UI-75 equation from a selection, new formula, Done (top)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Undo exactness in Chromium, area UI part 3 (UI-61..UI-90): marker, link,
 * equation and annotation cards, inline Turn into, a legacy inline tool and
 * find-and-replace.
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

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
  column: kids => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x2'] },
    P('x2', 'right', 'col2'),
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

type Extra = 'equation' | 'annotation' | 'legacy' | 'page-search' | 'page-ref';

/**
 * mountExact with tools built in the page (classes and functions cannot cross
 * page.evaluate as config). Same holder, instance and toggle handling.
 */
const mount = async (page: Page, blocks: Saved[], extras: Extra[] = []): Promise<void> => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ list, kinds }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    window.localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    // Non-literal specifiers: tsc must not resolve the built bundles.
    const toolsUrl = '/dist/tools.mjs?_v=1';
    const coreUrl = '/dist/blok.mjs?_v=1';
    const bundle = await import(toolsUrl) as Record<string, unknown>;
    const core = await import(coreUrl) as { wrapLegacyInlineTool: (c: unknown) => unknown };
    const w = window as unknown as { defaultBlockTools: Record<string, { class: unknown }>; BlokAnnotation: unknown };
    const pages = [{ pageId: 'roadmap', title: 'Roadmap' }, { pageId: 'notes', title: 'Meeting notes' }];
    const tools: Record<string, unknown> = {};

    if (kinds.includes('equation')) {
      tools.equation = { class: bundle.Equation };
    }
    if (kinds.includes('annotation')) {
      tools.annotation = { class: w.BlokAnnotation };
    }
    if (kinds.includes('legacy')) {
      /** An Editor.js-style inline tool: render() gives a button, surround() wraps the range. */
      class Highlight {
        public static isInline = true;
        public static title = 'Legacyhl';

        public render(): HTMLElement {
          const button = document.createElement('button');

          button.innerHTML = '<svg width="20" height="20"></svg>';

          return button;
        }

        public surround(range: Range): void {
          const mark = document.createElement('mark');

          mark.appendChild(range.extractContents());
          range.insertNode(mark);
        }

        public checkState(): boolean {
          return false;
        }
      }
      tools.legacyhl = { class: core.wrapLegacyInlineTool(Highlight) };
    }
    if (kinds.includes('page-search') || kinds.includes('page-ref')) {
      tools.page = {
        class: w.defaultBlockTools.page.class,
        config: {
          href: (pageId: string) => `https://workspace.test/pages/${pageId}`,
          pageIdFromHref: (href: string) => /^https:\/\/workspace\.test\/pages\/([^/?#]+)$/.exec(href)?.[1] ?? null,
          search: (query: string) => Promise.resolve(pages.filter(p => p.title.toLowerCase().includes(query.toLowerCase()))),
          resolve: (pageId: string) => {
            const hit = pages.find(p => p.pageId === pageId);

            return hit === undefined ? null : { title: hit.title };
          },
          open: () => undefined,
        },
      };
    }
    const blok = new window.Blok({ holder: 'blok', tools, data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { list: blocks, kinds: extras });
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

const isMac = process.platform === 'darwin';
const MOD = isMac ? 'Meta' : 'Control';
// Find's replace shortcut (find-in-page.spec.ts REPLACE_KEY); Cmd+Shift+H is the marker's.
const REPLACE_KEY = isMac ? 'Meta+Alt+f' : 'Control+h';
const TOOLBAR = '[data-blok-testid=inline-toolbar]';

/** Block `id`'s own editable, not a nested block's. */
const editableOf = (page: Page, id: string): Locator =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

/** Clicks block `id`'s own editable and puts a collapsed caret at the end. */
const caretEnd = async (page: Page, id: string): Promise<void> => {
  await editableOf(page, id).click();
  await page.evaluate((blockId) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(h?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
      .find(e => e.closest('[data-blok-id]') === h);

    if (el === undefined) {
      throw new Error(`no editable in ${blockId}`);
    }
    const range = document.createRange();

    range.selectNodeContents(el);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, id);
  await pause(page, 100);
};

/** Selects the first `needle` inside block `id`; the needle must sit in one text node. */
const selectText = async (page: Page, id: string, needle: string): Promise<void> => {
  await page.evaluate(({ blockId, text }) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(h?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])
      .find(e => e.closest('[data-blok-id]') === h);

    if (el === undefined) {
      throw new Error(`no editable in ${blockId}`);
    }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);

    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      const index = (n as Text).data.indexOf(text);

      if (index !== -1) {
        const range = document.createRange();

        range.setStart(n, index);
        range.setEnd(n, index + text.length);
        el.focus();
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));

        return;
      }
    }
    throw new Error(`text not found: ${text}`);
  }, { blockId: id, text: needle });
  await pause(page, 150);
};

const toolbarItem = (page: Page, name: string): Locator => page.locator(`${TOOLBAR} [data-blok-item-name="${name}"]`);
const linkInput = (page: Page): Locator => page.getByTestId('inline-tool-input');

const json = (after: { model: unknown }): string => JSON.stringify(after.model);
const savedOf = (after: { model: unknown }): Saved[] => (after.model as { blocks: Saved[] }).blocks;

/** Types at the end of `id` so an open typing step sits right under the gesture. */
const typeFirst = async (page: Page, id: string, text = ' ok'): Promise<void> => {
  await caretEnd(page, id);
  await page.keyboard.type(text);
};

const hoverLinkEdit = async (page: Page, name: string): Promise<void> => {
  await page.locator('[data-blok-id="x"]').getByRole('link', { name }).hover();
  await page.getByTestId('link-hover-card').getByTestId('link-hover-card-edit')
    .click();
};

/** Every equation chip shows KaTeX output, not its source. */
const chipsRendered = (page: Page): Promise<boolean> => page.evaluate(() => {
  const chips = Array.from(document.querySelectorAll('#blok span[data-latex]'));

  return chips.length > 0 && chips.every(chip => chip.querySelector('.katex') !== null);
});

const clickChip = async (page: Page): Promise<void> => {
  const box = await page.evaluate(() => {
    const rect = document.querySelector('#blok span[data-latex]')?.getBoundingClientRect();

    return rect === undefined ? null : { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });

  if (box === null) {
    throw new Error('no chip');
  }
  await page.mouse.click(box.x, box.y);
};

const HINT = '<span data-blok-annotation="Old note" data-blok-annotation-subtitle="Glossary">the bottleneck</span>';

const openReplace = async (page: Page, id: string, find: string, replacement: string, matches: string | RegExp): Promise<void> => {
  await caretEnd(page, id);
  await page.keyboard.press(REPLACE_KEY);
  await page.getByTestId('find-input').fill(find);
  await expect(page.getByTestId('find-counter')).toHaveText(matches);
  await page.getByTestId('find-replace-input').fill(replacement);
};

/** Escape hands focus back to the page; Cmd+Z inside the bar's field is the field's own undo. */
const closeFind = async (page: Page): Promise<void> => {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('find-bar')).toBeHidden();
};


const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const TUNES_POPOVER = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';

/** Opens block `id`'s menu: hovers points of its content box until the menu opens for that block. */
const openTunes = async (page: Page, id: string): Promise<void> => {
  const box = await page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`).first().boundingBox();

  if (box === null) {
    throw new Error(`no box for ${id}`);
  }
  for (const [fx, fy] of [[0.5, 0.5], [0.1, 0.1], [0.5, 0.05], [0.9, 0.5]]) {
    await page.mouse.move(box.x + box.width * fx, box.y + Math.min(box.height * fy, box.height - 2));
    if (!(await page.locator(HANDLE).isVisible())) {
      continue;
    }
    await page.locator(HANDLE).click();
    await expect(page.locator(TUNES_POPOVER)).toBeVisible();
    if (await page.locator(`[data-blok-id="${id}"][data-blok-selected="true"]`).count() > 0) {
      return;
    }
    await page.keyboard.press('Escape');
    await pause(page, 200);
  }
  throw new Error(`could not open the block menu for ${id}`);
};

const turnIntoText = async (page: Page, id: string): Promise<void> => {
  await openTunes(page, id);
  await page.locator(`${TUNES_POPOVER} [data-blok-testid="popover-item"][data-blok-item-name="convert-to"]`).click();
  await page.locator('[data-blok-nested="true"] [data-blok-item-name="paragraph"]').click();
};

const LI = (id: string, text: string, depth: number, parent?: string, content?: string[]): Saved => ({
  id,
  type: 'list',
  data: { text, style: 'unordered', ...(depth > 0 ? { depth } : {}) },
  ...(parent === undefined ? {} : { parent }),
  ...(content === undefined ? {} : { content }),
});

test.describe('undo exactness, UI part 3 (Chromium)', () => {
  test('UI-61 two colours picked in one open marker picker (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello world'), P('z', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'world');
      await toolbarItem(page, 'marker').click();
      await page.getByTestId('marker-swatch-color-red').click();
      await pause(page);
      await page.getByTestId('marker-swatch-background-color-yellow').click();
      await pause(page);
      await page.keyboard.press('Escape');
    }, { steps: 2 });

    expect(json(after)).toContain('red');
    expect(json(after)).toContain('yellow');
  });

  test('UI-62 marker Default swatch removes a colour (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([
      P('x', 'Hello <mark style="color: var(--blok-color-red-text); background-color: transparent;">world</mark>'),
      P('z', 'two'),
    ]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'world');
      await toolbarItem(page, 'marker').click();
      await page.getByTestId('marker-swatch-color-default').click();
      await page.keyboard.press('Escape');
    });

    expect(json(after)).not.toContain('red');
  });

  for (const ctx of ['top', 'column']) {
    test(`UI-63 Cmd+Shift+H applies the last marker colour (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await page.keyboard.press(`${MOD}+Shift+h`);
      });

      expect(json(after)).toContain('<mark');
    });
  }

  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    test(`UI-64 Cmd+K, type URL, Enter right after typing (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]));
      await typeFirst(page, 'x');
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await page.keyboard.press(`${MOD}+k`);
        const input = page.locator('[data-blok-link-tool-input-opened="true"]');

        await input.fill('https://example.com');
        await input.press('Enter');
      }, { freshLoad: false });

      expect(json(after)).toContain('href=\\"https://example.com');
    });
  }

  test('UI-65 toolbar Link button, then a recent link row (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello world'), P('z', 'two')]));
    // mount clears storage; checked: true asks no unfurl lookup.
    await page.evaluate(() => window.localStorage.setItem('blok-recent-links', JSON.stringify([
      { url: 'https://recent.example.com/', title: 'Recent page', checked: true },
    ])));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'world');
      await toolbarItem(page, 'link').click();
      const row = page.locator('[data-link-recent-row]').first();

      await expect(row).toBeVisible();
      await row.click();
    });

    expect(json(after)).toContain('recent.example.com');
  });

  test('UI-66 link to a heading on this page (top)', async ({ page }) => {
    await mount(page, [
      { id: 'h', type: 'header', data: { text: 'Intro', level: 2 } },
      P('x', 'Hello world'),
      P('z', 'two'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'world');
      await page.keyboard.press(`${MOD}+k`);
      await linkInput(page).fill('#Intro');
      const row = page.locator('[data-link-heading-row]').first();

      await expect(row).toBeVisible();
      await row.click();
    });

    expect(json(after)).toContain('#h');
  });

  test('UI-67 link to a page from the page search (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello world'), P('z', 'two')]), ['page-search']);
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'world');
      await page.keyboard.press(`${MOD}+k`);
      await linkInput(page).fill('Road');
      const row = page.locator('[data-link-page-row]').filter({ hasText: 'Roadmap' });

      await expect(row).toBeVisible();
      await row.click();
    });

    expect(json(after)).toContain('roadmap');
  });

  for (const ctx of ['top', 'table-cell']) {
    test(`UI-68 Cmd+K on a link changes its URL (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello <a href="https://old.example.com">world</a> end'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await page.keyboard.press(`${MOD}+k`);
        await linkInput(page).fill('https://new.example.com');
        await linkInput(page).press('Enter');
      });

      expect(json(after)).toContain('new.example.com');
      expect(json(after)).not.toContain('old.example.com');
    });
  }

  test('UI-69 one submit changes a link URL and its title (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello <a href="https://old.example.com"><b>wor</b>ld</a> end'), P('z', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'ld');
      await page.keyboard.press(`${MOD}+k`);
      await page.getByTestId('inline-tool-title-input').fill('globe');
      await linkInput(page).fill('https://new.example.com');
      await linkInput(page).press('Enter');
    });

    expect(json(after)).toContain('globe');
    expect(json(after)).toContain('new.example.com');
  });

  test('UI-70 Cmd+K on a page reference sets a web URL (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'See <a data-blok-page-id="roadmap">Page</a> end'), P('z', 'two')]), ['page-ref']);
    await expect(page.locator('[data-blok-page-id="roadmap"]')).toContainText('Roadmap');
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(() => {
        const anchor = document.querySelector('#blok [data-blok-page-id="roadmap"]');
        const editable = anchor?.closest<HTMLElement>('[contenteditable="true"]');

        if (anchor === null || editable === null || editable === undefined) {
          throw new Error('no page reference');
        }
        const range = document.createRange();

        range.selectNodeContents(anchor);
        editable.focus();
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
      });
      await pause(page, 150);
      await page.keyboard.press(`${MOD}+k`);
      await linkInput(page).fill('https://web.example.com');
      await linkInput(page).press('Enter');
    });

    expect(json(after)).toContain('web.example.com');
  });

  for (const ctx of ['top', 'table-cell']) {
    test(`UI-71 Remove link button in the link card (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello <a href="https://example.com">world</a> end'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await page.keyboard.press(`${MOD}+k`);
        await page.getByTestId('inline-tool-remove-link').click();
      });

      expect(json(after)).not.toContain('example.com');
    });
  }

  test('UI-72 emptying the URL field and Enter removes the link (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello <a href="https://example.com">world</a> end'), P('z', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'world');
      await page.keyboard.press(`${MOD}+k`);
      await linkInput(page).fill('');
      await linkInput(page).press('Enter');
    });

    expect(json(after)).not.toContain('example.com');
  });

  for (const ctx of ['top', 'column']) {
    test(`UI-73 link hover card Edit changes the URL (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello <a href="https://old.example.com">world</a> end'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await hoverLinkEdit(page, 'world');
        await linkInput(page).fill('https://new.example.com');
        await linkInput(page).press('Enter');
      });

      expect(json(after)).toContain('new.example.com');
    });
  }

  test('UI-74 link hover card Edit then Remove link (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello <a href="https://example.com">world</a> end'), P('z', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await hoverLinkEdit(page, 'world');
      await page.getByTestId('inline-tool-remove-link').click();
    });

    expect(json(after)).not.toContain('example.com');
  });

  for (const ctx of ['top', 'column', 'table-cell']) {
    test(`UI-75 equation from a selection, new formula, Done (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello x^2 end'), P('z', 'two')]), ['equation']);
      await typeFirst(page, 'x');
      // Diagnosis only: closes the typing step first.
      if (process.env.UI3_PAUSE === '1') {
        await pause(page);
      }
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'x^2');
        await page.keyboard.press(`${MOD}+Shift+e`);
        await page.getByTestId('inline-equation-input').fill('x^3');
        await page.getByTestId('inline-equation-done').click();
        await expect.poll(() => chipsRendered(page)).toBe(true);
      }, { freshLoad: false, steps: Number(process.env.UI3_STEPS ?? 1) });

      expect(json(after)).toContain('data-latex=\\"x^3\\"');
    });
  }

  test('UI-76 equation menu on a selection, then Escape keeps the chip (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello x^2 end'), P('z', 'two')]), ['equation']);
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'x^2');
      await page.keyboard.press(`${MOD}+Shift+e`);
      await expect(page.getByTestId('inline-equation-input')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect.poll(() => chipsRendered(page)).toBe(true);
    });

    expect(json(after)).toMatch(/data-latex/);
  });

  for (const ctx of ['top', 'column']) {
    test(`UI-77 equation at a collapsed caret (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello'), P('z', 'two')]), ['equation']);
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretEnd(page, 'x');
        await page.keyboard.press(`${MOD}+Shift+e`);
        await page.getByTestId('inline-equation-input').fill('a+b');
        await page.getByTestId('inline-equation-input').press('Enter');
        await expect.poll(() => chipsRendered(page)).toBe(true);
      });

      expect(json(after)).toContain('data-latex=\\"a+b\\"');
    });
  }

  for (const ctx of ['top', 'table-cell']) {
    test(`UI-78 edit an equation chip (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'mass: <span data-latex="E=mc^2">E=mc^2</span> end'), P('z', 'two')]), ['equation']);
      await expect.poll(() => chipsRendered(page)).toBe(true);
      const { after } = await expectExactUndoE2E(page, async () => {
        await clickChip(page);
        await page.getByTestId('inline-equation-input').fill('E=mc^3');
        await page.getByTestId('inline-equation-input').press('Enter');
        await expect.poll(() => chipsRendered(page)).toBe(true);
      });

      expect(json(after)).toContain('E=mc^3');
    });
  }

  for (const ctx of ['top', 'column']) {
    test(`UI-79 annotation on a selection, Done (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]), ['annotation']);
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await toolbarItem(page, 'annotation').click();
        await expect(page.getByTestId('inline-annotation-text')).toBeFocused();
        await page.keyboard.type('A note');
        await page.getByTestId('inline-annotation-done').click();
      });

      expect(json(after)).toContain('A note');
    });
  }

  test('UI-80 annotation saved by Escape (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello world'), P('z', 'two')]), ['annotation']);
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'world');
      await toolbarItem(page, 'annotation').click();
      await expect(page.getByTestId('inline-annotation-text')).toBeFocused();
      await page.keyboard.type('A note');
      await page.keyboard.press('Escape');
    });

    expect(json(after)).toContain('A note');
  });

  test('UI-81 annotation text and subtitle edited (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', `We found ${HINT} here.`), P('z', 'two')]), ['annotation']);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-id="x"] [data-blok-annotation]').click();
      await expect(page.getByTestId('inline-annotation-text')).toBeVisible();
      await page.getByTestId('inline-annotation-text').fill('New note');
      await page.getByTestId('inline-annotation-subtitle').fill('Sources');
      await page.getByTestId('inline-annotation-done').click();
    });

    expect(json(after)).toContain('New note');
    expect(json(after)).toContain('Sources');
  });

  test('UI-82 annotation removed with the trash button (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', `We found ${HINT} here.`), P('z', 'two')]), ['annotation']);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-id="x"] [data-blok-annotation]').click();
      await page.getByTestId('inline-annotation-remove').click();
    });

    expect(json(after)).not.toContain('Old note');
  });

  test('UI-82 annotation removed by emptying its text (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', `We found ${HINT} here.`), P('z', 'two')]), ['annotation']);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.locator('[data-blok-id="x"] [data-blok-annotation]').click();
      await page.getByTestId('inline-annotation-text').fill('');
      await page.getByTestId('inline-annotation-done').click();
    });

    expect(json(after)).not.toContain('Old note');
  });

  for (const ctx of ['top', 'toggle', 'column', 'callout']) {
    test(`UI-83 inline toolbar Turn into heading (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'Hello world'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await toolbarItem(page, 'convert-to').click();
        await page.locator('[data-blok-nested="true"] [data-blok-item-name="header-1"]').click();
      });

      expect(savedOf(after).find(b => b.id === 'x')?.type ?? savedOf(after).map(b => b.type).join()).toMatch(/header/);
    });
  }

  for (const [target, type] of [['bulleted-list', 'list'], ['quote', 'quote']]) {
    test(`UI-83 inline toolbar Turn into ${target} (top)`, async ({ page }) => {
      await mount(page, CONTAINERS.top([P('x', 'Hello world'), P('z', 'two')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await selectText(page, 'x', 'world');
        await toolbarItem(page, 'convert-to').click();
        await page.locator(`[data-blok-nested="true"] [data-blok-item-name="${target}"]`).click();
      });

      expect(savedOf(after).map(b => b.type)).toContain(type);
    });
  }

  test('UI-84 legacy inline tool surround() (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'Hello world'), P('z', 'two')]), ['legacy']);
    const { after } = await expectExactUndoE2E(page, async () => {
      await selectText(page, 'x', 'world');
      await toolbarItem(page, 'legacyhl').click();
    });

    expect(json(after)).toContain('<mark');
  });

  for (const ctx of ['top', 'toggle', 'column', 'table-cell', 'callout']) {
    test(`UI-85 find bar Replace one match right after typing (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'foo here'), P('z', 'two')]));
      await typeFirst(page, 'x');
      const { after } = await expectExactUndoE2E(page, async () => {
        await openReplace(page, 'x', 'foo', 'bar', '1 of 1');
        await page.getByTestId('find-replace-input').press('Enter');
        await expect(page.getByTestId('find-counter')).toHaveText('Not found');
        await closeFind(page);
      }, { freshLoad: false });

      expect(json(after)).toContain('bar here');
    });
  }

  for (const ctx of ['top', 'toggle', 'column', 'table-cell']) {
    test(`UI-86 find bar Replace all across blocks (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'foo one'), P('y', 'two foo'), P('z', 'foo three foo')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        // The caret sits after the first match, so the counter may start on the second.
        await openReplace(page, 'x', 'foo', 'bar', /of 4$/);
        await page.getByTestId('find-replace-input').press('ControlOrMeta+Enter');
        await expect(page.getByTestId('find-counter')).toHaveText('Not found');
        await closeFind(page);
      });

      expect(json(after)).not.toContain('foo');
    });
  }

  for (const ctx of ['top', 'column']) {
    test(`UI-87 find bar Replace inside a code block (${ctx})`, async ({ page }) => {
      await mount(page, CONTAINERS[ctx]([P('x', 'start'), { id: 'cb', type: 'code', data: { code: 'alpha beta', language: 'plaintext' } }]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await openReplace(page, 'x', 'alpha', 'gamma', '1 of 1');
        await page.getByTestId('find-replace-input').press('Enter');
        await expect(page.getByTestId('find-counter')).toHaveText('Not found');
        await closeFind(page);
      });

      expect(json(after)).toContain('gamma beta');
    });
  }

  test('UI-88 find bar Replace a match spanning two marks (top)', async ({ page }) => {
    await mount(page, CONTAINERS.top([P('x', 'a <b>bo</b><i>ld</i> move'), P('z', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await openReplace(page, 'z', 'bold', 'brave', '1 of 1');
      await page.getByTestId('find-replace-input').press('Enter');
      await expect(page.getByTestId('find-counter')).toHaveText('Not found');
      await closeFind(page);
    });

    expect(json(after)).toContain('brave');
  });
  // Chromium repro of the jsdom tests in test/unit/undo-audit/exact-ui-3.test.ts.
  const UI89: Record<string, Saved[]> = {
    top: [LI('x', 'Parent item', 0, undefined, ['x2']), LI('x2', 'Nested item', 1, 'x'), P('out', 'outside')],
    'list-nested': [
      LI('box', 'Outer item', 0, undefined, ['x']),
      LI('x', 'Parent item', 1, 'box', ['x2']),
      LI('x2', 'Nested item', 2, 'x'),
      P('out', 'outside'),
    ],
  };

  for (const ctx of Object.keys(UI89)) {
    test(`UI-89 block menu Turn into Text on a list item with a nested follower (${ctx})`, async ({ page }) => {
      await mount(page, UI89[ctx]);
      // Diagnosis only: hides the keyboard-navigation highlight to see what else differs.
      if (process.env.UI3_STRIP_NAV === '1') {
        await page.evaluate(() => new MutationObserver(records => records.forEach(r => (r.target as HTMLElement).removeAttribute('data-blok-navigation-focused')))
          .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-blok-navigation-focused'] }));
      }
      const { after } = await expectExactUndoE2E(page, () => turnIntoText(page, 'x'));

      expect(savedOf(after).find(b => b.id === 'x')?.type).toBe('paragraph');
    });
  }

  const KIDS = (parent: string): Saved[] => [P('k1', 'kid one', parent), P('k2', 'kid two', parent)];
  const UI90: Record<string, Saved[]> = {
    top: [{ id: 'x', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['k1', 'k2'] }, ...KIDS('x'), P('out', 'outside')],
    'header-toggle': [
      { id: 'x', type: 'header', data: { text: 'Section', level: 2, isToggleable: true, isOpen: true }, content: ['k1', 'k2'] },
      ...KIDS('x'),
      P('out', 'outside'),
    ],
    column: [
      { id: 'row', type: 'column_list', data: {}, content: ['col', 'col2'] },
      { id: 'col', type: 'column', data: {}, parent: 'row', content: ['x'] },
      { id: 'x', type: 'toggle', data: { text: 'Toggle', isOpen: true }, parent: 'col', content: ['k1', 'k2'] },
      ...KIDS('x'),
      { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['r'] },
      P('r', 'right', 'col2'),
      P('out', 'outside'),
    ],
  };

  for (const ctx of Object.keys(UI90)) {
    test(`UI-90 block menu Turn into Text on a toggle with children (${ctx})`, async ({ page }) => {
      await mount(page, UI90[ctx]);
      const { after } = await expectExactUndoE2E(page, () => turnIntoText(page, 'x'));

      expect(savedOf(after).find(b => b.id === 'x')?.type).toBe('paragraph');
    });
  }
});
