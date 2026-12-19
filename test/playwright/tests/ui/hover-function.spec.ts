import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import type { Blok, BlokConfig } from '@/types';
import { TEST_PAGE_URL, ensureBlokBundleBuilt } from '../helpers/ensure-build';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

const REPLACE_KEY = process.platform === 'darwin' ? 'Meta+Alt+f' : 'Control+h';

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const createBlok = async (page: Page, theme: BlokConfig['theme'], contrast: BlokConfig['contrast']): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ mode, level }) => {
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);

    const blok = new window.Blok({
      holder: 'blok',
      theme: mode,
      contrast: level,
      data: { blocks: [{ id: 'p', type: 'paragraph', data: { text: 'alpha' } }] },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { mode: theme, level: contrast });
};

type Rgba = [number, number, number, number];

/** Reads `rgb(...)` and the `color(srgb ...)` form Chrome gives a relative color, in 0-255 channels. */
const parse = (css: string): Rgba => {
  const parts = css.replace('srgb', '').match(/[\d.]+/g)?.map(Number) ?? [];
  const scale = css.startsWith('color(') ? 255 : 1;

  return [(parts[0] ?? 0) * scale, (parts[1] ?? 0) * scale, (parts[2] ?? 0) * scale, parts[3] ?? 1];
};

/** The solid hover function: lightness moved by `step` percent, as in CSS hsl(). */
const moveLightness = ([r, g, b, a]: Rgba, step: number): Rgba => {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const hueOf = (): number => {
    if (d === 0) {
      return 0;
    }
    if (max === rn) {
      return ((gn - bn) / d) % 6;
    }

    return max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  };
  const hue = hueOf();
  const nl = Math.min(1, Math.max(0, l + step / 100));
  const c = (1 - Math.abs(2 * nl - 1)) * s;
  const x = c * (1 - Math.abs((hue % 2 + 2) % 2 - 1));
  const m = nl - c / 2;
  const sector = Math.floor(((hue % 6) + 6) % 6);
  const [r1, g1, b1] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][sector];

  return [(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255, a];
};

/** The button's background once its color transition has ended. */
const background = (page: Page): Promise<string> =>
  page.getByTestId('find-replace').evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((animation) => animation.finished));

    return getComputedStyle(el).backgroundColor;
  });

const CASES: Array<{ theme: 'light' | 'dark'; contrast: 'normal' | 'high'; step: number }> = [
  { theme: 'light', contrast: 'normal', step: -5 },
  // Dark hover on primary blue caps at +2.5 lightness so white text keeps 4.5:1 AA contrast (find.css).
  { theme: 'dark', contrast: 'normal', step: 2.5 },
  { theme: 'light', contrast: 'high', step: -15 },
  { theme: 'dark', contrast: 'high', step: 2.5 },
];

test.describe('hover function on a solid fill', () => {
  for (const { theme, contrast, step } of CASES) {
    test(`the find bar's Replace button moves ${step} lightness on hover (${theme}, ${contrast} contrast)`, async ({ page }) => {
      await createBlok(page, theme, contrast);
      await page.getByText('alpha').click();
      await page.keyboard.press(REPLACE_KEY);
      await page.getByTestId('find-input').fill('alpha');

      const button = page.getByTestId('find-replace');

      await expect(button).toBeEnabled();
      await page.mouse.move(0, 0);

      const rest = parse(await background(page));

      await button.hover();

      const expected = moveLightness(rest, step);

      await expect.poll(async () => {
        const hovered = parse(await background(page));

        return Math.max(...hovered.slice(0, 3).map((v, i) => Math.abs(v - expected[i])));
      }).toBeLessThanOrEqual(1.5);
    });
  }
});
