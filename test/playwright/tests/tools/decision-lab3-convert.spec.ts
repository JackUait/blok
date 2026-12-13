import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * Neighbour lab 3, card 2 (user decision, 2026-12-12), in Chromium: a toggle
 * heading turned into a toggle list keeps its children inside, and it is open.
 * Turned into a plain heading, it still releases them.
 */

const HOLDER_ID = 'blok';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

type Fixture = OutputData['blocks'];

interface SavedBlock {
  id: string;
  type: string;
  parent: string | null;
  content: string[];
}

/** Ids get a per-test prefix: toggle open state outlives a test on the shared page. */
const prefixed = (prefix: string, blocks: Fixture): Fixture => blocks.map(block => ({
  ...block,
  id: `${prefix}${String(block.id)}`,
  ...(block.parent === undefined ? {} : { parent: `${prefix}${block.parent}` }),
  ...(block.content === undefined ? {} : { content: block.content.map(id => `${prefix}${id}`) }),
}));

const P = (id: string, text: string, parent?: string): Fixture[number] => ({
  id,
  type: 'paragraph',
  data: { text },
  ...(parent === undefined ? {} : { parent }),
});

const fixture = (pre: string): Fixture => prefixed(pre, [
  { id: 'h', type: 'header', data: { text: 'Section', level: 2, isToggleable: true }, content: ['k1', 'k2'] },
  P('k1', 'First kid', 'h'),
  P('k2', 'Second kid', 'h'),
  P('x', 'After'),
]);

const createBlok = async (page: Page, blocks: Fixture): Promise<void> => {
  await page.evaluate(async ({ holder, blokBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: blokBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blokBlocks: blocks });
  await openFixtureToggles(page, { blocks });
};

const save = async (page: Page, prefix: string): Promise<SavedBlock[]> =>
  await page.evaluate(async (pre) => {
    const output = await window.blokInstance?.save();
    const strip = (id: string): string => id.startsWith(pre) ? id.slice(pre.length) : id;

    return (output?.blocks ?? []).map(block => ({
      id: strip(block.id ?? ''),
      type: block.type,
      parent: block.parent === undefined ? null : strip(block.parent),
      content: (block.content ?? []).map(strip),
    }));
  }, prefix);

const holder = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

const openState = (page: Page, id: string): ReturnType<Page['locator']> =>
  holder(page, id).locator('[data-blok-toggle-open]').first();

/** Clicks the toggle's own arrow twice: a closed state is stored, as after a user's click. */
const collapseByHand = async (page: Page, id: string): Promise<void> => {
  const arrow = holder(page, id).locator('[data-blok-toggle-arrow]').first();

  await arrow.click();
  await expect(openState(page, id)).toHaveAttribute('data-blok-toggle-open', 'true');
  await arrow.click();
  await expect(openState(page, id)).toHaveAttribute('data-blok-toggle-open', 'false');
};

const turnInto = async (page: Page, id: string, target: string): Promise<void> => {
  await holder(page, id).getByRole('heading').first().click();
  await page.getByTestId('settings-toggler').click();
  await page.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
  await page.getByRole('menuitem', { name: target, exact: true }).click();
};

test.describe('decision, neighbour lab 3 card 2: Turn into on a toggle heading (Chromium)', () => {
  test.beforeAll(ensureBlokBundleBuilt);

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('Turn into Toggle list keeps the children inside the new toggle, open, and Cmd+Z brings the heading back', async ({ page }) => {
    const pre = 'l3c2a-';

    await createBlok(page, fixture(pre));
    await collapseByHand(page, `${pre}h`);
    await expect(holder(page, `${pre}k1`)).toBeHidden();

    await turnInto(page, `${pre}h`, 'Toggle list');

    await expect.poll(async () => (await save(page, pre)).find(block => block.id === 'h')?.type).toBe('toggle');
    const saved = await save(page, pre);

    expect(saved.find(block => block.id === 'h')?.content).toEqual(['k1', 'k2']);
    expect(saved.find(block => block.id === 'k1')?.parent).toBe('h');
    expect(saved.find(block => block.id === 'k2')?.parent).toBe('h');
    expect(saved.find(block => block.id === 'x')?.parent).toBeNull();
    await expect(openState(page, `${pre}h`)).toHaveAttribute('data-blok-toggle-open', 'true');
    await expect(page.getByText('First kid', { exact: true })).toBeVisible();
    await expect(page.getByText('Second kid', { exact: true })).toBeVisible();

    await page.keyboard.press('ControlOrMeta+z');

    await expect.poll(async () => (await save(page, pre)).find(block => block.id === 'h')?.type).toBe('header');
    const undone = await save(page, pre);

    expect(undone.find(block => block.id === 'h')?.content).toEqual(['k1', 'k2']);
  });

  test('Turn into Heading 2 still releases the children to the heading\'s own level', async ({ page }) => {
    const pre = 'l3c2b-';

    await createBlok(page, fixture(pre));

    await turnInto(page, `${pre}h`, 'Heading 2');

    await expect.poll(async () => (await save(page, pre)).find(block => block.id === 'k1')?.parent).toBeNull();
    const saved = await save(page, pre);

    expect(saved.map(block => block.id)).toEqual(['h', 'k1', 'k2', 'x']);
    expect(saved.find(block => block.id === 'k2')?.parent).toBeNull();
    expect(saved.find(block => block.id === 'h')?.content).toEqual([]);
  });
});
