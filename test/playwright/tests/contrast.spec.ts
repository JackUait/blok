import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import type { Blok, BlokConfig } from '@/types';
import { TEST_PAGE_URL, ensureBlokBundleBuilt } from './helpers/ensure-build';

const HOLDER_ID = 'blok';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const createBlok = async (page: Page, contrast?: BlokConfig['contrast']): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ holder, mode }) => {
    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, ...(mode === undefined ? {} : { contrast: mode }) });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, mode: contrast });
};

const contrastAttribute = (page: Page): Promise<string | null> =>
  page.evaluate(() => document.documentElement.getAttribute('data-blok-contrast'));

const resolvedContrast = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => window.blokInstance?.contrast.getResolved());

test.describe('contrast: OS asks for more contrast', () => {
  test.use({ contrast: 'more' });

  test('auto mode resolves to high and leaves the attribute to the media query', async ({ page }) => {
    await createBlok(page);

    expect(await resolvedContrast(page)).toBe('high');
    expect(await contrastAttribute(page)).toBeNull();
  });

  test('an explicit normal mode wins over the OS', async ({ page }) => {
    await createBlok(page, 'normal');

    expect(await resolvedContrast(page)).toBe('normal');
    expect(await contrastAttribute(page)).toBe('normal');
  });
});

test.describe('contrast: OS has no contrast preference', () => {
  test.use({ contrast: 'no-preference' });

  test('auto mode resolves to normal', async ({ page }) => {
    await createBlok(page);

    expect(await resolvedContrast(page)).toBe('normal');
    expect(await contrastAttribute(page)).toBeNull();
  });

  test('an explicit high mode sets the attribute', async ({ page }) => {
    await createBlok(page, 'high');

    expect(await resolvedContrast(page)).toBe('high');
    expect(await contrastAttribute(page)).toBe('high');
  });

  test('auto mode follows the OS when it changes', async ({ page }) => {
    await createBlok(page);
    await page.emulateMedia({ contrast: 'more' });

    await expect.poll(() => resolvedContrast(page)).toBe('high');
  });

  test('set() switches modes at runtime', async ({ page }) => {
    await createBlok(page);

    await page.evaluate(() => window.blokInstance?.contrast.set('high'));
    expect(await contrastAttribute(page)).toBe('high');

    await page.evaluate(() => window.blokInstance?.contrast.set('auto'));
    expect(await contrastAttribute(page)).toBeNull();
    expect(await resolvedContrast(page)).toBe('normal');
  });
});
