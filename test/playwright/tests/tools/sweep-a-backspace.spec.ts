import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { historyKeys } from '../helpers/history-keys';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { blocksAsHtml } from '../helpers/saved-as-html';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * Backspace rows jsdom cannot judge: where an END caret lands, and that an
 * empty line below an image selects it with no caret left in its caption.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

type Block = OutputBlockData;

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/** Ids get a per-test prefix: toggle open state outlives a test on the shared page. */
const prefixed = (prefix: string, blocks: Block[]): Block[] => blocks.map((block) => ({
  ...block,
  id: `${prefix}${String(block.id)}`,
  ...(block.parent === undefined ? {} : { parent: `${prefix}${block.parent}` }),
  ...(block.content === undefined ? {} : { content: block.content.map(id => `${prefix}${id}`) }),
}));

const createBlok = async (page: Page, blocks: Block[]): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks });
  await openFixtureToggles(page, { blocks });
};

const savedBlocks = async (page: Page, prefix: string): Promise<string[]> => {
  const strip = (id: string | undefined): string => (id ?? 'root').replace(prefix, '');

  return blocksAsHtml(await page.evaluate(async () => (await window.blokInstance?.save())?.blocks ?? []))
    .map(block => {
      const text: unknown = block.data.text ?? block.data.title;

      return `${strip(block.id)}:${block.type}:${typeof text === 'string' ? text : ''}:${strip(block.parent)}`;
    });
};

const caretAtStart = async (page: Page, id: string): Promise<void> => {
  const input = page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

  await input.click();
  await input.evaluate((element) => {
    const range = document.createRange();

    range.selectNodeContents(element);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  });
};

interface Row {
  name: string;
  blocks: Block[];
  at: string;
  after: string[];
  /** Block whose text the typed `x` lands in, and that text. */
  caret: [string, string];
}

const p = (id: string, text: string, parent?: string): Block => ({
  id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }),
});

const ROWS: Row[] = [
  {
    name: 'A-pw-control: an empty line after a line goes, the caret at the end of that line',
    blocks: [p('a', 'above'), p('x', '')],
    at: 'x',
    after: ['a:paragraph:above:root'],
    caret: ['a', 'abovex'],
  },
  {
    name: 'A-pw-heading-collapsed-empty-line: an empty line after a collapsed toggle heading goes, the caret at the end of its title',
    blocks: [
      { id: 'h', type: 'header', data: { text: 'Head', level: 2, isToggleable: true }, content: ['k'] },
      p('k', 'kid', 'h'),
      p('x', ''),
    ],
    at: 'x',
    after: ['h:header:Head:root', 'k:paragraph:kid:h'],
    caret: ['h', 'Headx'],
  },
  {
    name: 'A-pw-callout-after-tabs-empty: an empty callout line after tabs goes, the caret at the end of the open tab\'s last line',
    blocks: [
      { id: 'co', type: 'callout', data: { emoji: '' }, content: ['tb', 'x'] },
      { id: 'tb', type: 'tabs', data: {}, parent: 'co', content: ['t1', 't2'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['a'] },
      p('a', 'alpha', 't1'),
      { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['b'] },
      p('b', 'beta', 't2'),
      p('x', '', 'co'),
    ],
    at: 'x',
    after: ['co:callout::root', 'tb:tabs::co', 't1:tab:Alpha:tb', 'a:paragraph:alpha:t1', 't2:tab:Beta:tb', 'b:paragraph:beta:t2'],
    caret: ['a', 'alphax'],
  },
  {
    name: 'A-pw-sole-empty-in-column: the sole empty line of a column removes it, the caret at the end of the line left in the other column',
    blocks: [
      { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
      { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['a'] },
      p('a', 'left', 'c1'),
      { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['b'] },
      p('b', '', 'c2'),
    ],
    at: 'b',
    after: ['a:paragraph:left:root'],
    caret: ['a', 'leftx'],
  },
];

test.describe('sweep A: Backspace rows that need a real browser', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  ROWS.forEach((row, index) => {
    const prefix = `sa${index}-`;

    test(row.name, async ({ page }) => {
      const blocks = prefixed(prefix, row.blocks);

      await createBlok(page, blocks);
      const before = await savedBlocks(page, prefix);

      await caretAtStart(page, `${prefix}${row.at}`);
      await page.keyboard.press('Backspace');
      await expect.poll(() => savedBlocks(page, prefix)).toEqual(row.after);

      await page.keyboard.type('x');
      const [id, text] = row.caret;

      await expect.poll(async () => (await savedBlocks(page, prefix)).filter(entry => entry.startsWith(`${id}:`) && entry.split(':')[2] === text)).toHaveLength(1);

      await createBlok(page, blocks);
      await caretAtStart(page, `${prefix}${row.at}`);
      await page.keyboard.press('Backspace');
      await expect.poll(() => savedBlocks(page, prefix)).toEqual(row.after);
      const { undo } = await historyKeys(page);

      await page.keyboard.press(undo);
      await expect.poll(() => savedBlocks(page, prefix)).toEqual(before);
    });
  });

  const imageCases: Array<[string, Block[]]> = [
    ['at the root', [p('a', 'above'), { id: 'z', type: 'image', data: { url: PNG, caption: '' } }, p('x', '')]],
    ['at the end of a callout', [
      { id: 'co', type: 'callout', data: { emoji: '' }, content: ['k', 'z'] },
      p('k', 'kid', 'co'),
      { id: 'z', type: 'image', data: { url: PNG, caption: '' }, parent: 'co' },
      p('x', ''),
    ]],
  ];

  imageCases.forEach(([where, raw], index) => {
    test(`A-pw-empty-after-image ${where}: the line goes and the image is selected, no caret in its caption`, async ({ page }) => {
      const prefix = `si${index}-`;

      await createBlok(page, prefixed(prefix, raw));
      await caretAtStart(page, `${prefix}x`);
      await page.keyboard.press('Backspace');
      await expect(page.locator(`[data-blok-id="${prefix}x"]`)).toHaveCount(0);
      await expect(page.locator(`[data-blok-id="${prefix}z"]`)).toHaveAttribute('data-blok-selected', 'true');
      await expect(page.locator(`[data-blok-id="${prefix}z"] :focus`)).toHaveCount(0);
    });
  });
});
