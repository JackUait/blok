import type { Locator, Page } from '@playwright/test';
import { test as isolatedTest } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, snapshotExact } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set([
  "CONT-72 Add tab button adds a tab (Chromium) [callout]",
  "CONT-72 Add tab button adds a tab (Chromium) [column]",
  "CONT-72 Add tab button adds a tab (Chromium) [toggle]",
  "CONT-72 Add tab button adds a tab (Chromium) [top]",
  "CONT-74 blocks.update sets a tab icon (Chromium) [column]",
  "CONT-74 blocks.update sets a tab icon (Chromium) [top]",
  "CONT-75 blocks.update with an empty icon removes a tab icon (Chromium) [top]",
  "CONT-83 a rogue paragraph child of tabs is evicted on load without an undo step (Chromium) [top]",
  "CONT-84 /3 columns seeds three columns [callout]",
  "CONT-84 /3 columns seeds three columns [tab]",
  "CONT-84 /3 columns seeds three columns [toggle]",
  "CONT-95 drag the only block of a column below the list [column]",
  "CONT-97 a rogue paragraph child of a column_list is evicted on load without an undo step (Chromium) [top]",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * Area CONT, part 3 (Chromium half): tabs and columns gestures that need real
 * layout or pointers, and the Chromium repros of the jsdom reds.
 */

type Block = Record<string, unknown> & { id: string; parent?: string };
type Saved = Array<{ id: string; type: string; parent?: string; content?: string[]; data: Record<string, unknown> }>;

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const OUT = P('out', 'outside');

/** Puts `blocks` (roots get the parent) inside the container `ctx`, with a root block `out` after. */
const place = (ctx: string, blocks: Block[]): Block[] => {
  const rootIds = blocks.filter(bl => bl.parent === undefined).map(bl => bl.id);
  const inBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'box' } : bl));

  switch (ctx) {
    case 'top':
      return [...blocks, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: rootIds }, ...inBox, OUT];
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
        { id: 'tset', type: 'tabs', data: {}, content: ['box', 'tz'] },
        { id: 'box', type: 'tab', data: { title: 'Outer A' }, parent: 'tset', content: rootIds },
        ...inBox,
        { id: 'tz', type: 'tab', data: { title: 'Outer B' }, parent: 'tset', content: ['y'] },
        P('y', 'other tab', 'tz'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

const TABS = (icon?: string): Block[] => [
  { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha', ...(icon === undefined ? {} : { icon }) }, parent: 'tb', content: ['a1'] },
  P('a1', 'alpha body', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['b1'] },
  P('b1', 'beta body', 't2'),
];

/** Two columns, `k1` (with l1) and `k2` (with r1). */
const COLS: Block[] = [
  { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
  { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['l1'] },
  P('l1', 'left', 'k1'),
  { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
  P('r1', 'right', 'k2'),
];

const saved = (snap: { saved: unknown }): Saved => snap.saved as Saved;
const byId = (snap: { saved: unknown }, id: string): Saved[number] | undefined => saved(snap).find(bl => bl.id === id);

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';
const toolboxItem = (name: string): string =>
  `[data-blok-testid="toolbox-popover"] [data-blok-testid="popover-item"][data-blok-item-name="${name}"]:not([data-blok-hidden])`;

const editable = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

const boxOf = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await locator.boundingBox();

  if (box === null) {
    throw new Error('no box');
  }

  return box;
};

const tabsOf = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"]`);
const pill = (page: Page, tabsId: string, name: string): Locator => tabsOf(page, tabsId).getByRole('tab', { name, exact: true });

/** Hover a block's centre and return the drag handle the toolbar shows for it. */
const grabHandle = async (page: Page, id: string): Promise<Locator> => {
  const box = await boxOf(page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`).first());

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const handle = page.locator(HANDLE);

  await expect(handle).toBeVisible();

  return handle;
};

/** Pointer drag from the handle to a point in the target block's content box. */
const dragTo = async (page: Page, handle: Locator, targetId: string, xFrac: number, yFrac: number): Promise<void> => {
  const src = await boxOf(handle);
  const tgt = await boxOf(page.locator(`[data-blok-id="${targetId}"] [data-blok-element-content]`).first());

  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
  await page.mouse.down();
  await page.mouse.move(tgt.x + tgt.width * xFrac, tgt.y + tgt.height * yFrac, { steps: 18 });
  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true',
    { timeout: 2000 }
  );
  await page.mouse.up();
  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true',
    { timeout: 2000 }
  );
};

const dragBy = async (page: Page, locator: Locator, dx: number, dy: number): Promise<void> => {
  const box = await boxOf(locator);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
};

/** Types "/", picks a toolbox row by name in the empty paragraph `id`. */
const slashInsert = async (page: Page, id: string, query: string, name: string): Promise<void> => {
  await editable(page, id).click();
  await page.keyboard.type(`/${query}`);
  await expect(page.getByTestId('toolbox-popover')).toHaveAttribute('data-blok-popover-opened', 'true');
  await page.locator(toolboxItem(name)).click();
};

test.describe('undo exactness: CONT part 3 (e2e)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    test(`CONT-71 /tabs in an empty paragraph seeds three tabs [${ctx}]`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('e', '')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await slashInsert(page, 'e', 'tabs', 'tabs');
        await expect(page.getByRole('tab', { name: 'Tab 3', exact: true })).toBeVisible();
      });

      expect(saved(after).filter(bl => bl.type === 'tab' && byId(after, bl.parent ?? '')?.type === 'tabs' && bl.parent !== 'tset')).toHaveLength(3);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    test(`CONT-72 Add tab button adds a tab (Chromium) [${ctx}]`, async ({ page }) => {
      await mountExact(page, place(ctx, TABS()));
      const { after } = await expectExactUndoE2E(page, async () => {
        await tabsOf(page, 'tb').getByRole('button', { name: 'Add tab' }).click();
        // Enter with the default title commits no rename.
        await page.keyboard.press('Enter');
      });

      expect(saved(after).filter(bl => bl.type === 'tab' && bl.parent === 'tb')).toHaveLength(3);
    });
  }

  for (const ctx of ['top', 'column']) {
    test(`CONT-74 blocks.update sets a tab icon (Chromium) [${ctx}]`, async ({ page }) => {
      await mountExact(page, place(ctx, TABS()));
      const { after } = await expectExactUndoE2E(page, async () => {
        await page.evaluate(async () => {
          await window.blokInstance?.blocks.update('t1', { icon: '🔥' });
        });
      }, { via: 'api' });

      expect(byId(after, 't1')?.data.icon).toBe('🔥');
    });
  }

  test('CONT-75 blocks.update with an empty icon removes a tab icon (Chromium) [top]', async ({ page }) => {
    await mountExact(page, place('top', TABS('🔥')));
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        await window.blokInstance?.blocks.update('t1', { icon: '' });
      });
    }, { via: 'api' });

    expect(byId(after, 't1')?.data.icon).toBeUndefined();
  });

  test('CONT-79 drag the Beta pill left of Alpha reorders the tabs [top]', async ({ page }) => {
    await mountExact(page, place('top', TABS()));
    const { after } = await expectExactUndoE2E(page, async () => {
      const alpha = await boxOf(pill(page, 'tb', 'Alpha'));
      const beta = await boxOf(pill(page, 'tb', 'Beta'));
      const y = beta.y + beta.height / 2;

      // Stay on the strip's axis: 28px across it lifts the tabs instead.
      await page.mouse.move(beta.x + beta.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(alpha.x + 4, y, { steps: 10 });
      await page.mouse.up();
      await expect(tabsOf(page, 'tb').getByRole('tab')).toHaveText(['Beta', 'Alpha']);
    });

    expect(byId(after, 'tb')?.content).toEqual(['t2', 't1']);
  });

  test('CONT-81 lift the strip onto the side tray docks the tabs [top]', async ({ page }) => {
    await mountExact(page, place('top', TABS()));
    const { after } = await expectExactUndoE2E(page, async () => {
      const strip = await boxOf(tabsOf(page, 'tb').getByRole('tablist'));
      const tabs = await boxOf(page.getByTestId('tabs'));
      const alpha = await boxOf(pill(page, 'tb', 'Alpha'));

      await page.mouse.move(alpha.x + alpha.width / 2, alpha.y + alpha.height / 2);
      await page.mouse.down();
      await page.mouse.move(alpha.x + alpha.width / 2 + 4, strip.y + strip.height + 20, { steps: 6 });
      await page.mouse.move(tabs.x + 80, tabs.y + 60, { steps: 6 });
      await page.mouse.up();
      await expect(tabsOf(page, 'tb').getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
    });

    expect(byId(after, 'tb')?.data).toEqual({ layout: 'side' });
  });

  test('CONT-83 a rogue paragraph child of tabs is evicted on load without an undo step (Chromium) [top]', async ({ page }) => {
    await mountExact(page, [
      { id: 'tb', type: 'tabs', data: {}, content: ['t1', 'rogue'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['a1'] },
      P('a1', 'alpha body', 't1'),
      P('rogue', 'stray', 'tb'),
      OUT,
    ]);
    const loaded = await snapshotExact(page);

    expect(byId(loaded, 'rogue')?.parent).toBeUndefined();
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'the load-time eviction left an undo step').toBe(false);
  });

  for (const ctx of ['top', 'toggle', 'callout', 'tab']) {
    test(`CONT-84 /3 columns seeds three columns [${ctx}]`, async ({ page }) => {
      await mountExact(page, place(ctx, [P('e', '')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await slashInsert(page, 'e', '', 'column_list-3');
        await expect(page.locator('[data-blok-column]')).toHaveCount(3);
      });

      expect(saved(after).filter(bl => bl.type === 'column')).toHaveLength(3);
    });
  }

  test('CONT-88 side drop of the only block of a column beside a root block [column]', async ({ page }) => {
    await mountExact(page, place('column', [P('c1', 'first')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await dragTo(page, await grabHandle(page, 'x'), 'out', 0.99, 0.5);
      await expect.poll(async () => page.evaluate(async () =>
        (await window.blokInstance?.save())?.blocks.find(b => b.id === 'x')?.parent ?? null)).not.toBe('col2');
    });

    expect(byId(after, 'col2')).toBeUndefined();
  });

  for (const ctx of ['top', 'toggle', 'callout', 'tab']) {
    test(`CONT-90 drag the resizer between columns [${ctx}]`, async ({ page }) => {
      await mountExact(page, place(ctx, COLS));
      const { after } = await expectExactUndoE2E(page, async () => {
        await dragBy(page, page.getByTestId('column-resizer').first(), 100, 0);
      });

      expect(byId(after, 'k1')?.data.widthRatio).toBeDefined();
    });
  }

  for (const ctx of ['top', 'tab']) {
    for (const key of ['ArrowRight', 'End']) {
      test(`CONT-91 ${key} on the focused separator resizes [${ctx}]`, async ({ page }) => {
        await mountExact(page, place(ctx, COLS));
        const { after } = await expectExactUndoE2E(page, async () => {
          await page.getByTestId('column-resizer').first().focus();
          await page.keyboard.press(key);
        });

        expect(byId(after, 'k1')?.data.widthRatio).toBeDefined();
      });
    }
  }

  test('CONT-95 drag the only block of a column below the list [column]', async ({ page }) => {
    await mountExact(page, place('column', [P('c1', 'first')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await dragTo(page, await grabHandle(page, 'x'), 'out', 0.5, 0.1);
    });

    expect(byId(after, 'x')?.parent).toBeUndefined();
  });

  test('CONT-97 a rogue paragraph child of a column_list is evicted on load without an undo step (Chromium) [top]', async ({ page }) => {
    await mountExact(page, [
      { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2', 'rogue'] },
      { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['l1'] },
      P('l1', 'left', 'k1'),
      { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
      P('r1', 'right', 'k2'),
      P('rogue', 'stray', 'cl'),
      OUT,
    ]);
    const loaded = await snapshotExact(page);

    expect(byId(loaded, 'rogue')?.parent).toBeUndefined();
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'the load-time eviction left an undo step').toBe(false);
  });

});

const IMPORT_MAP = JSON.stringify({
  imports: {
    vue: '/test/playwright/fixtures/vendor/vue.mjs',
    '@bloklabs/core': '/dist/blok.mjs?_v=1',
    '@bloklabs/core/adapters': '/dist/adapters.mjs?_v=1',
    '@bloklabs/core/view': '/dist/view.mjs?_v=1',
    '@bloklabs/core/locales': '/dist/locales.mjs?_v=1',
  },
});

// A Vue container whose BlockChildren stamps each child's index. The stamp is
// data-blok-*, so the exactness snapshot records it.
const VUE_APP = `
import { createApp, h } from 'vue';
import { BlokEditor, createVueBlock } from '/packages/vue/dist/index.mjs?_v=1';

const { Paragraph } = await import('/dist/tools.mjs?_v=1');
const VBox = createVueBlock({
  type: 'vbox',
  propSchema: {},
  setup: ({ BlockChildren }) => () => h('div', [
    h(BlockChildren, { childAttributes: (child, index) => ({ 'data-blok-step': String(index) }) }),
  ]),
});
const App = {
  setup() {
    const data = { blocks: [
      { id: 'vb', type: 'vbox', data: {}, content: ['k1', 'k2', 'k3'] },
      { id: 'k1', type: 'paragraph', data: { text: 'one' }, parent: 'vb' },
      { id: 'k2', type: 'paragraph', data: { text: 'two' }, parent: 'vb' },
      { id: 'k3', type: 'paragraph', data: { text: 'three' }, parent: 'vb' },
      { id: 'out', type: 'paragraph', data: { text: 'outside' } },
    ] };
    return () => h(BlokEditor, {
      id: 'blok',
      tools: { paragraph: { class: Paragraph }, vbox: { class: VBox } },
      data,
      onReady: (ed) => { window.blokInstance = ed; window.__c3ready = true; },
    });
  },
};
createApp(App).mount('#root');
`;

isolatedTest.describe('undo exactness: CONT part 3 (adapter)', () => {
  isolatedTest.describe.configure({ timeout: 45_000 });

  isolatedTest.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  isolatedTest('CONT-100 Vue childAttributes stamps follow a child moved by moveTo, and its undo [top]', async ({ page }) => {
    const url = 'http://localhost:4444/test/playwright/fixtures/__cont3-vue.html';

    await page.route(`${url}*`, route => route.fulfill({
      contentType: 'text/html',
      body: `<!DOCTYPE html><html><head><meta charset="utf-8"><script type="importmap">${IMPORT_MAP}</script></head><body><div id="root"></div><script type="module">${VUE_APP}</script></body></html>`,
    }));
    await page.goto(url);
    await page.waitForFunction(() => (window as unknown as { __c3ready?: boolean }).__c3ready === true);
    await pause(page);
    // Guards: the snapshot sees the holders, and the stamps are there to compare.
    await expect(page.locator('[data-blok-id="k1"]')).toHaveCount(1);
    await expect(page.locator('[data-blok-id="k3"]')).toHaveAttribute('data-blok-step', '2');

    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(() => {
        window.blokInstance?.blocks.moveTo('k3', { parentId: 'vb', position: 'start' });
      });
    }, { via: 'api' });

    expect(byId(after, 'vb')?.content).toEqual(['k3', 'k1', 'k2']);
  });
});
