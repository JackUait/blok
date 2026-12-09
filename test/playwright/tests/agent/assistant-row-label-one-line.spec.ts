import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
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

const labelIn = (page: Page, label: string): Locator =>
  page.getByRole('menuitem', { name: label, exact: true }).locator('[data-blok-ask-ai-label]');

const lineCount = (text: Locator): Promise<number> => text.evaluate((node) => {
  const range = document.createRange();

  range.selectNodeContents(node);

  return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
});

const openToolbar = async (page: Page, locale: string, messages?: Record<string, string>): Promise<void> => {
  await page.evaluate(async ({ holder, code, dictionary }) => {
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
      i18n: { locale: code, messages: dictionary },
      data: { blocks: [{ id: 'p1', type: 'paragraph', data: { text: 'The quick brown fox' } }] },
      agent: { assistant: { name: 'Claude', model: async () => ({ stop_reason: 'end_turn', content: [] }) } },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, code: locale, dictionary: messages });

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

      const text = labelIn(page, label);

      await expect(text).toBeVisible();

      const lines = await lineCount(text);

      if (lines !== 1) {
        wrapped.push(`${locale}: ${label}`);
      }
    }

    expect(wrapped).toEqual([]);
  });

  test('a label too long for the row stays on one line and ends in an ellipsis', async ({ page }) => {
    const label = 'Hand the whole selected passage over to Blok right now';

    await openToolbar(page, 'en', { 'assistant.label': label });

    const text = labelIn(page, label);

    await expect(text).toBeVisible();
    expect(await lineCount(text)).toBe(1);
    expect(await text.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
    await expect(text).toHaveCSS('text-overflow', 'ellipsis');
  });

  test('no locale cuts its label with the fonts it was sized for', async ({ page }) => {
    // Labels were sized to 96px with macOS fonts. Linux falls back to wider DejaVu Sans.
    // eslint-disable-next-line playwright/no-skipped-test -- labels were sized with macOS fonts
    test.skip(process.platform !== 'darwin', 'labels were sized with macOS fonts');
    test.setTimeout(180_000);

    const cut: string[] = [];

    for (const { locale, label } of LABELS) {
      await openToolbar(page, locale);

      const text = labelIn(page, label);

      await expect(text).toBeVisible();

      if (await text.evaluate((node) => node.scrollWidth > node.clientWidth)) {
        cut.push(`${locale}: ${label}`);
      }
    }

    expect(cut).toEqual([]);
  });
});
