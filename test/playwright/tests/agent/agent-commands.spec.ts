import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';

import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

const mount = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (list) => {
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.setAttribute('data-blok-testid', 'blok');
    document.body.appendChild(holder);
    const blok = new window.Blok({ holder: 'blok', data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, blocks);
};

test.describe('agent commands', () => {
  test('one undo removes an agent batch', async ({ page }) => {
    await mount(page, [{ id: 'p', type: 'paragraph', data: { text: 'Hello world' } }]);

    const result = await page.evaluate(async () => {
      const blok = window.blokInstance;

      if (blok === undefined) {
        throw new Error('The editor did not mount.');
      }

      const turn = blok.agent.begin({ agent: { id: 'agent-e2e', name: 'Agent' } });
      const out = await turn.execute({ commands: [
        { name: 'block.insert', args: { type: 'toggle', data: { text: 'Details' }, children: [{ type: 'paragraph', data: { text: 'inside' } }] } },
        { name: 'text.format', args: { id: 'p', range: { find: 'world' }, set: { bold: true } } },
      ] });

      turn.end();

      return out;
    });

    expect(result).toMatchObject({ ok: true });
    await expect(page.getByTestId('blok').getByText('Details')).toBeVisible();

    const isMac = await page.evaluate(() => navigator.userAgent.toLowerCase().includes('mac'));

    await page.getByTestId('blok').getByText('Hello').click();
    await page.keyboard.press(`${isMac ? 'Meta' : 'Control'}+z`);

    await expect(page.getByTestId('blok').getByText('Details')).toHaveCount(0);
    await expect.poll(() => page.evaluate(async () => (await window.blokInstance?.save())?.blocks[0]?.data.text))
      .toEqual([{ text: 'Hello world' }]);
  });

  test('a person who types in a table while an agent adds a column keeps the text, the caret and an undo step of their own', async ({ page }) => {
    const ids = Array.from({ length: 40 }, (_, row) => [`r${row}c0`, `r${row}c1`]);

    await mount(page, [
      { id: 'tbl', type: 'table', content: ids.flat(), data: { withHeadings: false, content: ids.map(row => row.map(id => ({ blocks: [id] }))) } },
      ...ids.flat().map(id => ({ id, type: 'paragraph', data: { text: id }, parent: 'tbl' })),
    ]);
    const cells = page.getByTestId('blok').getByRole('cell');
    const line = page.getByText('r2c1', { exact: true });

    await line.click();
    await page.keyboard.press('End');
    await page.evaluate(() => {
      // The keys below are on their way when this starts.
      setTimeout(() => {
        const turn = window.blokInstance?.agent.begin({ agent: { id: 'agent-e2e', name: 'Agent' } });

        void turn?.execute({ commands: [{ name: 'table.insertColumns', args: { id: 'tbl', at: 1 } }] }).then(() => turn.end());
      }, 60);
    });
    await page.keyboard.type(' typed on', { delay: 15 });

    await expect(cells).toHaveCount(120);
    await expect(cells.nth(8)).toHaveText('r2c1 typed on');
    await page.keyboard.type('!');
    await expect(cells.nth(8)).toHaveText('r2c1 typed on!');

    const mod = await page.evaluate(() => navigator.userAgent.toLowerCase().includes('mac')) ? 'Meta' : 'Control';

    // The person's last step goes first, and the agent's column stays.
    await page.keyboard.press(`${mod}+z`);
    await expect(cells.nth(8)).not.toHaveText('r2c1 typed on!');
    await expect(cells).toHaveCount(120);
  });
});
