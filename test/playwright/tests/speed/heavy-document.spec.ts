/**
 * Speed law: an action on one block costs the same in a long document, and an
 * action on every block costs no more per block than in a short one.
 *
 * It counts how often Blok's code runs, not milliseconds, so a busy machine
 * cannot fail it. On a failure, look for a walk over every block or a DOM write
 * to every block. See .claude/rules/speed.md.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';
import { MODIFIER_KEY } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { countWork } from '../helpers/work-count';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const SHORT = 400;
const LONG = 1200;
/** Code runs a one-block action may add for each further block: a few plain loops. */
const PER_BLOCK = 15;
/** The same for a change of the tree: the first one also reads the document's order once. */
const PER_BLOCK_TREE = 40;
/** The document triples. Four allows for lists that sort; a square would be nine. */
const WHOLE = 4;

const TARGET = 'b11';

const documentOf = (size: number): OutputBlockData[] => Array.from({ length: Math.ceil(size / 12) }, (_, group) => {
  const id = (at: number): string => `b${group * 10 + at}`;
  const text = `Line <b>bold</b> <a href="https://example.com/">link</a> ${group}`;

  return [
    { id: id(0), type: 'header', data: { text: `Part ${group}`, level: 2 } },
    ...[1, 2, 3, 4].map((at) => ({ id: id(at), type: 'paragraph', data: { text } })),
    { id: id(5), type: 'list', data: { text, style: 'ordered' } },
    { id: id(6), type: 'list', data: { text, style: 'unordered' } },
    { id: id(7), type: 'quote', data: { text } },
    { id: id(8), type: 'toggle', data: { text, isOpen: true }, content: [`${id(8)}c1`, `${id(8)}c2`] },
    { id: `${id(8)}c1`, type: 'paragraph', data: { text }, parent: id(8) },
    { id: `${id(8)}c2`, type: 'paragraph', data: { text }, parent: id(8) },
    { id: id(9), type: 'paragraph', data: { text } },
  ];
}).flat();

const settle = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 300)));
}));

const open = async (page: Page, size: number): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (blocks) => {
    const load = new Function('url', 'return import(url)') as (url: string) => Promise<Record<string, unknown>>;
    const { Paragraph, Header, List, Quote, Toggle } = await load('/dist/tools.mjs');
    const holder = document.createElement('div');

    holder.id = 'speed';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({
      holder,
      tools: { paragraph: Paragraph, header: Header, list: List, quote: Quote, toggle: Toggle } as never,
      data: { blocks },
    });
    await window.blokInstance.isReady;
  }, documentOf(size));
  await settle(page);
};

const caretIn = async (page: Page, id: string): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"]`).getByText('Line').first().click();
};

const press = async (page: Page, ...keys: string[]): Promise<void> => {
  for (const key of keys) {
    await page.keyboard.press(key);
  }
};

const selectAll = async (page: Page): Promise<void> => {
  await caretIn(page, TARGET);
  await press(page, `${MODIFIER_KEY}+a`, `${MODIFIER_KEY}+a`, `${MODIFIER_KEY}+a`);
};

interface Scenario {
  name: string;
  before: (page: Page) => Promise<void>;
  act: (page: Page) => Promise<void>;
  perBlock?: number;
}

const inTarget = (page: Page): Promise<void> => caretIn(page, TARGET);
const inSelection = async (page: Page): Promise<void> => {
  await caretIn(page, TARGET);
  await press(page, 'Escape', 'Shift+ArrowDown');
};
const nothing = (): Promise<void> => Promise.resolve();

const ONE_BLOCK: Scenario[] = [
  { name: 'typing a letter', before: inTarget, act: (page) => press(page, 'a') },
  { name: 'Enter', before: inTarget, act: (page) => press(page, 'Enter') },
  { name: 'Tab', before: (page) => caretIn(page, 'b12'), act: (page) => press(page, 'Tab'), perBlock: PER_BLOCK_TREE },
  { name: 'moving the caret down', before: inTarget, act: (page) => press(page, 'ArrowDown') },
  { name: 'clicking another block', before: inTarget, act: (page) => caretIn(page, 'b13') },
  { name: 'selecting the block', before: inTarget, act: (page) => press(page, 'Escape') },
  { name: 'extending the selection', before: inSelection, act: (page) => press(page, 'Shift+ArrowDown'), perBlock: PER_BLOCK_TREE },
  { name: 'deleting the selection', before: inSelection, act: (page) => press(page, 'Backspace'), perBlock: PER_BLOCK_TREE },
  { name: 'duplicating the block', before: inTarget, act: (page) => press(page, `${MODIFIER_KEY}+d`) },
  { name: 'moving the block down', before: inTarget, act: (page) => press(page, `${MODIFIER_KEY}+Shift+ArrowDown`), perBlock: PER_BLOCK_TREE },
  { name: 'turning it into a heading', before: inTarget, act: (page) => press(page, `${MODIFIER_KEY}+Alt+1`) },
  { name: 'opening the block menu', before: inTarget, act: (page) => press(page, `${MODIFIER_KEY}+/`) },
  {
    name: 'folding a toggle',
    before: nothing,
    act: (page) => page.locator('[data-blok-id="b8"]').getByRole('button').first().click(),
  },
  {
    name: 'undo of a letter',
    before: async (page) => {
      await caretIn(page, TARGET);
      await press(page, 'a');
    },
    act: (page) => press(page, `${MODIFIER_KEY}+z`),
  },
];

const EVERY_BLOCK: Scenario[] = [
  { name: 'selecting everything', before: inTarget, act: selectAll },
  { name: 'indenting everything', before: selectAll, act: (page) => press(page, 'Tab') },
  { name: 'duplicating everything', before: selectAll, act: (page) => press(page, `${MODIFIER_KEY}+d`) },
  { name: 'deleting everything', before: selectAll, act: (page) => press(page, 'Backspace') },
  {
    name: 'undo of deleting everything',
    before: async (page) => {
      await selectAll(page);
      await press(page, 'Backspace');
    },
    act: (page) => press(page, `${MODIFIER_KEY}+z`),
  },
  {
    name: 'saving',
    before: nothing,
    act: (page) => page.evaluate(async () => {
      await window.blokInstance?.save();
    }),
  },
];

const workAt = async (page: Page, size: number, { before, act }: Scenario): Promise<number> => {
  await open(page, size);
  await before(page);
  await settle(page);

  return countWork(page, async () => {
    await act(page);
    await settle(page);
  });
};

test.describe('a heavy document stays fast', () => {
  test.describe.configure({ timeout: 90_000 });

  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const scenario of ONE_BLOCK) {
    test(`${scenario.name} costs the same in a long document`, async ({ page }) => {
      const short = await workAt(page, SHORT, scenario);
      const long = await workAt(page, LONG, scenario);

      expect(short).toBeGreaterThan(0);
      expect((long - short) / (LONG - SHORT)).toBeLessThan(scenario.perBlock ?? PER_BLOCK);
    });
  }

  for (const scenario of EVERY_BLOCK) {
    test(`${scenario.name} grows no faster than the document`, async ({ page }) => {
      const short = await workAt(page, SHORT, scenario);
      const long = await workAt(page, LONG, scenario);

      expect(short).toBeGreaterThan(0);
      expect(long / short).toBeLessThan(WHOLE);
    });
  }
});
