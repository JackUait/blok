// spec: a new nesting depth restyles the block's holder, not everything inside the block
import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { countStyled } from '../helpers/style-trace';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const WORDS = 600;

test.beforeAll(ensureBlokBundleBuilt);

const longLine = async (page: Page): Promise<Locator> => {
  await gotoTestPage(page);
  await page.evaluate(async (text) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: [{ id: 'a', type: 'paragraph', data: { text: 'Parent' } }, { id: 'b', type: 'paragraph', data: { text } }] },
    });
    await window.blokInstance.isReady;
  }, Array.from({ length: WORDS }, (_, at) => `<b>w${at}</b>`).join(' '));

  const block = page.locator('[data-blok-id="b"]');

  await block.getByText('w0', { exact: true }).click();

  return block;
};

const DEPTH_KEYS = [
  { name: 'Tab', before: ['Tab', 'Shift+Tab'], key: 'Tab', from: '0', to: '1' },
  { name: 'Shift+Tab', before: ['Tab'], key: 'Shift+Tab', from: '1', to: '0' },
  { name: 'Undo of a Tab', before: ['Tab'], key: 'ControlOrMeta+z', from: '1', to: '0' },
  { name: 'Redo of a Tab', before: ['Tab', 'ControlOrMeta+z'], key: 'ControlOrMeta+Shift+z', from: '0', to: '1' },
] as const;

for (const { name, before, key, from, to } of DEPTH_KEYS) {
  test(`${name} restyles a long line with many marks once, not again for its new depth`, async ({ page }) => {
    const block = await longLine(page);

    // The first press warms up what a key press loads.
    for (const press of before) {
      await page.keyboard.press(press);
      await expect(block).toHaveAttribute('data-blok-depth', press === 'Tab' ? '1' : '0');
    }
    await expect(block).toHaveAttribute('data-blok-depth', from);

    const styled = await countStyled(page, async () => {
      await page.keyboard.press(key);
      await expect(block).toHaveAttribute('data-blok-depth', to);
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    });

    // The move into or out of the parent styles each word and its mark once. The new depth must not do it again.
    expect(styled).toBeLessThan(WORDS * 3);
  });
}

const text = (id: string, parent?: string, content?: string[]): OutputBlockData => ({
  id, type: 'paragraph', data: { text: `Line ${id}` }, ...(parent ? { parent } : {}), ...(content ? { content } : {}),
});
const item = (id: string, parent?: string, content?: string[]): OutputBlockData => ({ ...text(id, parent, content), type: 'list', data: { text: id, style: 'ordered' } });

/** Text under text, and the same inside every kind of block that holds others. */
const NESTED: OutputBlockData[] = [
  text('a', undefined, ['a1', 'at']), text('a1', 'a', ['a2']), text('a2', 'a1'),
  { id: 'at', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['cell'] }]] }, content: ['cell'], parent: 'a' }, text('cell', 'at'),
  { id: 't', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['t1'] }, text('t1', 't', ['t2']), text('t2', 't1', ['tl']), item('tl', 't2', ['tl1']), item('tl1', 'tl'),
  { id: 'c', type: 'callout', data: {}, content: ['c1'] }, text('c1', 'c', ['c2']), text('c2', 'c1'),
  { id: 'cols', type: 'column_list', data: {}, content: ['k1', 'k2'] },
  { id: 'k1', type: 'column', data: {}, content: ['k1a'], parent: 'cols' }, text('k1a', 'k1', ['k1b']), text('k1b', 'k1a'),
  { id: 'k2', type: 'column', data: {}, content: ['k2a'], parent: 'cols' }, text('k2a', 'k2'),
  item('l', undefined, ['l1']), item('l1', 'l', ['l2']), text('l2', 'l1'),
];
const DEPTHS = ['--_blok-block-depth', '--_blok-slot-depth'];

for (const align of ['left', 'center', 'right'] as const) {
  test(`nested blocks look the same where the browser does not know @property (${align})`, async ({ page }) => {
    await gotoTestPage(page);
    await page.evaluate(async ({ blocks, contentAlign }) => {
      const toolsUrl = '/dist/tools.mjs';
      const { Paragraph, List, Toggle, Table, Callout, ColumnList, Column } = await import(toolsUrl) as Record<string, unknown>;
      const holder = document.createElement('div');

      document.body.appendChild(holder);
      window.blokInstance = new window.Blok({
        holder,
        tools: { paragraph: Paragraph, list: List, toggle: Toggle, table: Table, callout: Callout, column_list: ColumnList, column: Column } as never,
        data: { blocks },
      });
      await window.blokInstance.isReady;
      document.querySelectorAll('[data-blok-interface=blok]').forEach((editor) => editor.setAttribute('data-blok-content-align', contentAlign));
    }, { blocks: NESTED, contentAlign: align });
    await expect(page.locator('[data-blok-element]')).toHaveCount(NESTED.length);

    const inherited = await page.evaluate((names) => [...document.querySelectorAll<HTMLElement>('[data-blok-element] [data-blok-element]')]
      .filter(({ style }) => names.some((name) => style.getPropertyValue(name) === ''))
      .map(({ dataset }) => dataset.blokId), DEPTHS);

    expect(inherited).toEqual([]);

    const places = (): Promise<string[]> => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-blok-element], [data-blok-element-content]')]
      .map((element) => {
        const { x, width } = element.getBoundingClientRect();

        return `${element.closest<HTMLElement>('[data-blok-element]')?.dataset.blokId ?? ''} ${x} ${width}`;
      }));

    const inBoth = async (): Promise<string[][]> => {
      await page.emulateMedia({ media: 'print' });
      const printed = await places();

      await page.emulateMedia({ media: 'screen' });

      return [printed, await places()];
    };
    const known = await inBoth();
    const dropped = await page.evaluate((names) => {
      const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule, at) => ({ sheet, rule, at })));
      const found = rules.filter(({ rule }) => names.some((name) => rule.cssText.startsWith(`@property ${name} `))).reverse();

      found.forEach(({ sheet, at }) => sheet.deleteRule(at));

      return found.length;
    }, DEPTHS);

    expect(dropped).toBe(DEPTHS.length);
    expect(await inBoth()).toEqual(known);
  });
}
