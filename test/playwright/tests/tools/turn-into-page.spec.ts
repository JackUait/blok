import type { Page } from '@playwright/test';
import type { OutputData } from '@/types';
import { historyKeys } from '../helpers/history-keys';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt, HOLDER_ID, resetBlok, saveBlok } from './columns-blocks/_helpers';

interface HostCalls {
  created: { title?: string; document?: OutputData }[];
  renamed: string[][];
  discarded: string[];
  answer: () => void;
}

declare global {
  interface Window {
    defaultBlockTools: Record<string, { class: unknown }>;
    turnIntoPageHost?: HostCalls;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

/** The host answers `create` only when the test says so. */
const createEditor = async (page: Page): Promise<void> => {
  await resetBlok(page);
  await page.evaluate(async ({ holder }) => {
    const calls: HostCalls = { created: [], renamed: [], discarded: [], answer: () => undefined };
    const config = {
      turnIntoPage: true,
      create: (init: HostCalls['created'][number]) => new Promise((resolve) => {
        calls.created.push(init);
        calls.answer = () => resolve({ pageId: 'made' });
      }),
      rename: (pageId: string, title: string) => {
        calls.renamed.push([pageId, title]);
      },
      discard: (pageId: string) => {
        calls.discarded.push(pageId);
      },
      resolve: () => ({ title: calls.renamed.at(-1)?.[1] ?? calls.created[0]?.title ?? '' }),
    };
    const blok = new window.Blok({
      holder,
      data: {
        blocks: [
          { id: 'before', type: 'paragraph', data: { text: 'Before' } },
          { id: 'plan', type: 'toggle', data: { text: 'Plan' }, content: ['inside'] },
          { id: 'inside', type: 'paragraph', parent: 'plan', data: { text: 'Inside' } },
        ],
      },
      tools: { page: { class: window.defaultBlockTools.page.class, config } },
    });

    window.turnIntoPageHost = calls;
    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID });
};

const typesOf = async (page: Page): Promise<string[]> => (await saveBlok(page)).blocks.map((block) => block.type);

test('a block becomes a page while its text is still being typed, and one undo brings it back', async ({ page }) => {
  await gotoTestPage(page);
  await createEditor(page);
  const title = page.getByText('Plan', { exact: true });

  await title.click();
  await page.getByTestId('settings-toggler').click();
  await page.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.turnIntoPageHost?.created.length)).toBe(1);

  // The host has not answered yet: the block is still there and can be typed in.
  await title.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' for May');
  await expect(page.getByText('Plan for May', { exact: true })).toBeVisible();
  await page.evaluate(() => window.turnIntoPageHost?.answer());

  await expect.poll(() => typesOf(page)).toStrictEqual(['paragraph', 'page']);
  await expect(page.getByTestId('page-link')).toHaveText('Plan for May');
  const host = await page.evaluate(() => {
    const { created, renamed, discarded } = window.turnIntoPageHost ?? { created: [], renamed: [], discarded: [] };

    return { title: created[0]?.title, content: created[0]?.document?.blocks.map((block) => block.id), renamed, discarded };
  });

  expect(host).toStrictEqual({ title: 'Plan', content: ['inside'], renamed: [['made', 'Plan for May']], discarded: [] });

  await page.keyboard.press((await historyKeys(page)).undo);

  await expect.poll(() => typesOf(page)).toStrictEqual(['paragraph', 'toggle', 'paragraph']);
  await expect(page.getByText('Plan for May', { exact: true })).toBeVisible();
  await expect.poll(async () => (await saveBlok(page)).blocks.map((block) => [block.id, block.parent])).toStrictEqual([
    ['before', undefined], ['plan', undefined], ['inside', 'plan'],
  ]);
});

test('an answer in the task of a key press leaves the typed words their own undo step', async ({ page }) => {
  await gotoTestPage(page);
  await createEditor(page);
  const title = page.getByText('Plan', { exact: true });

  await title.click();
  await page.getByTestId('settings-toggler').click();
  await page.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.turnIntoPageHost?.created.length)).toBe(1);

  await title.click();
  await page.keyboard.press('End');
  await page.evaluate(() => {
    const answerAtLastLetter = (event: Event): void => {
      if ((event as InputEvent).data === 'y') {
        document.removeEventListener('input', answerAtLastLetter);
        window.turnIntoPageHost?.answer();
      }
    };

    document.addEventListener('input', answerAtLastLetter);
  });
  await page.keyboard.type(' for May');
  await expect(page.getByTestId('page-link')).toHaveText('Plan for May');

  await page.keyboard.press((await historyKeys(page)).undo);

  await expect(page.getByText('Plan for May', { exact: true })).toBeVisible();
  await expect.poll(() => typesOf(page)).toStrictEqual(['paragraph', 'toggle', 'paragraph']);
});
