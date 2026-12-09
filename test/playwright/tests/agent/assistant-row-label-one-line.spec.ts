import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const LOCALES_DIR = resolve(__dirname, '../../../../src/components/i18n/locales');

const LABELS = readdirSync(LOCALES_DIR)
  .filter((file) => file.endsWith('.json'))
  .map((file) => {
    const messages = JSON.parse(readFileSync(resolve(LOCALES_DIR, file), 'utf-8')) as Record<string, string>;

    return { locale: file.replace(/\.json$/, ''), label: messages['assistant.label'] };
  });

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const openToolbar = async (page: Page, locale: string): Promise<void> => {
  await page.evaluate(async ({ holder, code }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.append(container);

    const blok = new window.Blok({
      holder,
      i18n: { locale: code },
      data: { blocks: [{ id: 'p1', type: 'paragraph', data: { text: 'The quick brown fox' } }] },
      agent: { assistant: { name: 'Claude', model: async () => ({ stop_reason: 'end_turn', content: [] }) } },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, code: locale });

  await page.getByText('The quick brown fox').click();
  await page.keyboard.press(`${MOD}+a`);
};

test.describe('The toolbar row "Hand it to Blok"', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('keeps its label on one line in every locale', async ({ page }) => {
    test.setTimeout(180_000);
    expect(LABELS.length).toBeGreaterThan(60);

    const wrapped: string[] = [];

    for (const { locale, label } of LABELS) {
      await openToolbar(page, locale);

      const text = page.getByRole('menuitem', { name: label, exact: true }).locator('[data-blok-ask-ai-label]');

      await expect(text).toBeVisible();

      const lines = await text.evaluate((node) => {
        const range = document.createRange();

        range.selectNodeContents(node);

        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      });

      if (lines !== 1) {
        wrapped.push(`${locale}: ${label}`);
      }
    }

    expect(wrapped).toEqual([]);
  });
});
