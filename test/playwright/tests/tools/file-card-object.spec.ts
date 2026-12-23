// The object a file card shows on its far side, built from the file itself.

import type { Page } from '@playwright/test';
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { countStyled } from '../helpers/style-trace';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const FILE_BLOCK_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="file"]`;
const REMOTE = 'https://files.blok.test';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

interface FileFixture {
  url: string;
  fileName: string;
  size?: number;
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const createBlokWithFile = async (page: Page, file: FileFixture, config: Record<string, unknown> = {}): Promise<void> => {
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ holder, data, toolConfig }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');
    container.id = holder;
    document.body.appendChild(container);
    // @ts-expect-error built bundle has no TS types — runtime-only dynamic import
    const { File: FileTool } = await import('/dist/tools.mjs?_v=1') as Record<string, new (...args: unknown[]) => unknown>;
    const blok = new window.Blok({
      holder,
      tools: { file: { class: FileTool, config: toolConfig } },
      data: { blocks: [{ type: 'file', data }] },
    });
    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: file, toolConfig: config });
};

/** Serves `body` for `path` on the remote host, with CORS, and counts the requests. */
const serve = async (page: Page, path: string, body: string | Buffer, contentType: string): Promise<{ count: number }> => {
  const seen = { count: 0 };
  await page.route(`${REMOTE}${path}`, (route) => {
    seen.count += 1;

    return route.fulfill({ status: 200, headers: { 'Content-Type': contentType, 'Access-Control-Allow-Origin': '*' }, body });
  });

  return seen;
};

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test.describe('file card object', () => {
  test('is drawn on screen and skipped far off it', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'reads what Chromium skips');
    await createBlokWithFile(page, { url: `${REMOTE}/a.bin`, fileName: 'a.bin' });
    const drawn = page.locator(`${FILE_BLOCK_SELECTOR} [data-file-object][aria-hidden="true"] > *`).first();
    // Both frames: Chromium decides what to skip once per frame.
    const isDrawn = (): Promise<boolean> => drawn.evaluate((element) => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(element.checkVisibility({ contentVisibilityAuto: true }))));
    }));

    await expect.poll(isDrawn).toBe(true);
    await page.evaluate((holder) => {
      const spacer = document.createElement('div');

      spacer.style.height = '20000px';
      document.getElementById(holder)?.before(spacer);
      window.scrollTo(0, 0);
    }, HOLDER_ID);
    await expect.poll(isDrawn).toBe(false);
  });

  test('a code file shows an editor tab with the first lines the file really has', async ({ page }) => {
    await serve(page, '/main.ts', 'export const answer = 42;\nconsole.log(answer);\n', 'text/plain');
    await createBlokWithFile(page, { url: `${REMOTE}/main.ts`, fileName: 'main.ts', size: 2048 });
    const block = page.locator(FILE_BLOCK_SELECTOR);

    await expect(block.locator('[data-role="file-object"]')).toHaveAttribute('data-file-object', 'code');
    await expect(block.locator('[data-role="file-object-tab"]')).toHaveText('TSmain.ts');
    await expect(block.locator('[data-role="file-object-code"]')).toHaveText('export const answer = 42;\nconsole.log(answer);');
    await expect(block.locator('[data-role="file-object-line-numbers"]')).toHaveText('1\n2');
    // The count only: a code file never shows how much it weighs.
    await expect(block.locator('[data-role="file-size"]')).toHaveText('2 lines');
  });

  test('reads only the start of a long text file', async ({ page }) => {
    const long = Array.from({ length: 200_000 }, (_, i) => `line ${i}`).join('\n');
    await serve(page, '/big.txt', long, 'text/plain');
    await createBlokWithFile(page, { url: `${REMOTE}/big.txt`, fileName: 'big.txt' });
    const text = page.locator(FILE_BLOCK_SELECTOR).locator('[data-role="file-object-text"]');

    await expect(text).toContainText('line 0\nline 1\n');
    await expect(text).not.toContainText('line 100\n');
    // The file was not read to its end, so there is no line count to show.
    await expect(page.locator(FILE_BLOCK_SELECTOR).locator('[data-role="file-size"]')).toHaveCount(0);
  });

  test('a CSV shows its real cells with a selected cell', async ({ page }) => {
    await serve(page, '/people.csv', 'Name,Team,Total\nAda,Design,12\nGrace,Platform,7\n', 'text/csv');
    await createBlokWithFile(page, { url: `${REMOTE}/people.csv`, fileName: 'people.csv' });
    const block = page.locator(FILE_BLOCK_SELECTOR);
    const table = block.locator('[data-role="file-object-table"]');

    await expect(table.locator('[data-cell="head"]')).toHaveText(['Name', 'Team', 'Total', '']);
    await expect(table.locator('[data-cell="number"]')).toHaveText(['12', '7']);
    await expect(block.locator('[data-role="file-object-selection"]')).toBeVisible();
  });

  test('a file that cannot be read keeps the plain card', async ({ page }) => {
    const asked = { count: 0 };
    await page.route(`${REMOTE}/secret.ts`, (route) => {
      asked.count += 1;

      return route.fulfill({ status: 403, headers: { 'Access-Control-Allow-Origin': '*' }, body: 'no' });
    });
    await createBlokWithFile(page, { url: `${REMOTE}/secret.ts`, fileName: 'secret.ts', size: 2048 });
    const block = page.locator(FILE_BLOCK_SELECTOR);

    await expect.poll(() => asked.count).toBeGreaterThan(0);
    await expect(block.locator('[data-role="file-object"]')).toHaveCount(0);
    await expect(block.locator('[data-role="file-card-wrapper"]')).not.toHaveAttribute('data-file-object');
    await expect(block.locator('[data-role="file-size"]')).toHaveCount(0);
  });

  test('an archive shows a folder at once, titled by the file', async ({ page }) => {
    await page.route(`${REMOTE}/brand-assets.zip`, (route) => route.fulfill({ status: 404, body: '' }));
    await createBlokWithFile(page, { url: `${REMOTE}/brand-assets.zip`, fileName: 'brand-assets.zip' });
    const block = page.locator(FILE_BLOCK_SELECTOR);

    await expect(block.locator('[data-role="file-object"]')).toHaveAttribute('data-file-object', 'archive');
    await expect(block.locator('[data-role="file-object-title"]')).toHaveText('Brand assets');
    await expect(block.locator('[data-role="file-object-folder-sheet"]')).toHaveCount(3);
  });

  test('only an archive or an unknown file shows its size', async ({ page }) => {
    await page.route(`${REMOTE}/**`, (route) => route.fulfill({ status: 404, body: '' }));
    const size = page.locator(FILE_BLOCK_SELECTOR).locator('[data-role="file-size"]');

    await createBlokWithFile(page, { url: `${REMOTE}/a.zip`, fileName: 'a.zip', size: 2048 });
    await expect(size).toHaveText('2 KB');

    await createBlokWithFile(page, { url: `${REMOTE}/backup.bin`, fileName: 'backup.bin', size: 2048 });
    await expect(size).toHaveText('2 KB');

    await createBlokWithFile(page, { url: `${REMOTE}/notes.docx`, fileName: 'notes.docx', size: 2048 });
    await expect(page.locator(FILE_BLOCK_SELECTOR).locator('[data-role="file-name"]')).toHaveText('notes.docx');
    await expect(size).toHaveCount(0);
  });

  test('the object lifts while the pointer is over the card and settles back after', async ({ page }) => {
    await page.route(`${REMOTE}/a.zip`, (route) => route.fulfill({ status: 404, body: '' }));
    await createBlokWithFile(page, { url: `${REMOTE}/a.zip`, fileName: 'a.zip' });
    const block = page.locator(FILE_BLOCK_SELECTOR);
    const stage = block.locator('[data-role="file-object"]');
    const lift = (): Promise<number> => stage.evaluate((el) => {
      const match = /translateY\((-?[\d.]+)px\)/.exec((el.lastElementChild as HTMLElement).style.transform);

      return match === null ? Number.NaN : Number(match[1]);
    });

    await block.locator('[data-role="file-card-wrapper"]').hover();
    await expect(stage).toHaveAttribute('data-hot', '');
    await expect.poll(lift).toBe(-12);

    await page.mouse.move(0, 0);
    await expect(stage).not.toHaveAttribute('data-hot');
    await expect.poll(lift).toBe(0);
  });

  test('a lift restyles the moving sheet, not every element drawn on it', async ({ page }) => {
    const markdown = Array.from({ length: 60 }, (_, index) => `- item **${index}** with *some* \`code\``).join('\n');
    await serve(page, '/notes.md', markdown, 'text/markdown');
    await createBlokWithFile(page, { url: `${REMOTE}/notes.md`, fileName: 'notes.md' });
    const block = page.locator(FILE_BLOCK_SELECTOR);
    // The stage's last child is the moving sheet, as in the lift test above.
    const stage = block.locator('[data-role="file-object"]');
    await expect(block.locator('[data-role="file-object-markdown"] li')).toHaveCount(60);
    const drawn = await stage.evaluate((el) => el.lastElementChild?.querySelectorAll('*').length ?? 0);
    const liftOf = (): Promise<number> => stage.evaluate((el) => {
      const sheet = el.lastElementChild;

      return sheet === null ? Number.NaN : Math.round(new DOMMatrix(getComputedStyle(sheet).transform).f * 100) / 100;
    });
    // The rise a newly read object makes must end first.
    await expect.poll(liftOf).toBe(0);

    const styled = await countStyled(page, async () => {
      // Keyboard focus lifts the object with the pointer value held still: only the lift moves.
      await page.keyboard.press('Shift');
      await block.locator('[data-role="file-card"]').focus();
      await expect.poll(liftOf).toBe(-12);
    });

    expect(drawn).toBeGreaterThan(200);
    // About 40 spring frames; a restyle of the whole sheet per frame would be thousands.
    expect(styled).toBeLessThan(drawn);
  });

  test('the object stays inside the card and takes no clicks: the card still opens the preview', async ({ page }) => {
    await serve(page, '/main.ts', 'const a = 1;\n', 'text/plain');
    await createBlokWithFile(page, { url: `${REMOTE}/main.ts`, fileName: 'main.ts' });
    const block = page.locator(FILE_BLOCK_SELECTOR);
    const stage = block.locator('[data-role="file-object"]');
    await expect(stage).toBeVisible();

    const box = await stage.boundingBox();
    const card = await block.locator('[data-role="file-card-wrapper"]').boundingBox();
    expect(box).not.toBeNull();
    expect(card).not.toBeNull();
    expect(box?.height).toBeLessThanOrEqual(card?.height ?? 0);

    // A click where the object is drawn lands on the card behind it.
    const tab = await block.locator('[data-role="file-object-tab"]').boundingBox();
    await page.mouse.click((tab?.x ?? 0) + 4, (card?.y ?? 0) + (card?.height ?? 0) - 6);
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('no link card (URL, copy, edit) shows when the pointer rests on a file', async ({ page }) => {
    await page.route(`${REMOTE}/a.zip`, (route) => route.fulfill({ status: 404, body: '' }));
    await createBlokWithFile(page, { url: `${REMOTE}/a.zip`, fileName: 'a.zip' });
    const block = page.locator(FILE_BLOCK_SELECTOR);
    const linkCard = page.getByTestId('link-hover-card');

    // The card body and the download button are both links here.
    for (const target of [block.locator('[data-role="file-card"]'), block.getByRole('link', { name: 'Download' })]) {
      const box = await target.boundingBox();
      await page.mouse.move((box?.x ?? 0) + 6, (box?.y ?? 0) + 6);
      await page.mouse.move((box?.x ?? 0) + 9, (box?.y ?? 0) + 8);
      const start = Date.now();

      // The link card waits 350ms before it shows; give it more than twice that.
      await expect.poll(async () => {
        const shown = await linkCard.count();

        return shown > 0 || Date.now() - start > 900 ? shown : -1;
      }).toBe(0);
    }
  });

  test('cardPreview: false keeps the plain card and asks for nothing', async ({ page }) => {
    const seen = await serve(page, '/main.ts', 'const a = 1;\n', 'text/plain');
    await createBlokWithFile(page, { url: `${REMOTE}/main.ts`, fileName: 'main.ts' }, { cardPreview: false });
    const block = page.locator(FILE_BLOCK_SELECTOR);

    await expect(block.locator('[data-role="file-card-wrapper"]')).toBeVisible();
    await expect(block.locator('[data-role="file-object"]')).toHaveCount(0);
    expect(seen.count).toBe(0);
  });

  test.describe('spring frames restyle only what moves', () => {
    /** Waits `count` animation frames; the springs settle in well under 70. */
    const frames = (page: Page, count: number): Promise<void> => page.evaluate((total) => new Promise<void>((resolve) => {
      const step = (left: number): void => {
        if (left === 0) {
          resolve();

          return;
        }
        requestAnimationFrame(() => step(left - 1));
      };

      step(total);
    }), count);

    /** A markdown card: its sheet draws a page of a few hundred elements. */
    const createLongNote = async (page: Page): Promise<number> => {
      const lines = Array.from({ length: 60 }, (_, index) => `- item **${index}** with *some* text`).join('\n');

      await serve(page, '/notes.md', `# Notes\n\n${lines}\n`, 'text/markdown');
      await createBlokWithFile(page, { url: `${REMOTE}/notes.md`, fileName: 'notes.md' });
      const stage = page.locator(FILE_BLOCK_SELECTOR).locator('[data-role="file-object"]');

      await expect(stage).toHaveAttribute('data-file-object', 'markdown');
      // Lets the rise into the card finish.
      await frames(page, 90);

      return stage.evaluate((el) => el.querySelectorAll('*').length);
    };

    test('a download kick restyles the moving sheets, not the page drawn on them', async ({ page }) => {
      const drawn = await createLongNote(page);

      expect(drawn).toBeGreaterThan(150);

      const styled = await countStyled(page, async () => {
        await page.evaluate(() => {
          // The kick only: the browser must not start a real download.
          document.addEventListener('click', (event) => event.preventDefault(), { capture: true, once: true });
          // A pointer click would also hover the card and lift it.
          document.querySelector('[data-blok-tool="file"] [data-action="download"]')
            // eslint-disable-next-line internal-playwright/no-direct-event-dispatch
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        });
        await frames(page, 70);
      });

      // About 70 frames of springs and the arrow's drop. One frame that restyled
      // the drawn page would cost `drawn` on its own.
      expect(styled).toBeLessThan(drawn * 2);
    });

    test('hovering the card restyles the moving parts, not the page drawn on them', async ({ page }) => {
      const drawn = await createLongNote(page);

      expect(drawn).toBeGreaterThan(150);

      const wrapper = page.locator(FILE_BLOCK_SELECTOR).locator('[data-role="file-card-wrapper"]');
      const box = await wrapper.boundingBox();

      expect(box).not.toBeNull();

      const styled = await countStyled(page, async () => {
        await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) * 0.3, (box?.y ?? 0) + 10);
        await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) * 0.9, (box?.y ?? 0) + 20, { steps: 10 });
        await frames(page, 70);
      });

      expect(styled).toBeLessThan(drawn);
    });
  });
});
