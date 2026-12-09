import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(ensureBlokBundleBuilt);

const LONG_LINE = '// a deliberately long comment that keeps going well past the width of a narrow editor so it wraps';

const createBlok = async (page: Page, blocks: OutputData['blocks'], width = 360): Promise<void> => {
  await page.evaluate(async ({ holder, blokBlocks, holderWidth }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.style.width = `${holderWidth}px`;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: blokBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blokBlocks: blocks, holderWidth: width });
};

/** Top of each logical line's first glyph, read from the rendered text. */
const lineTops = async (page: Page): Promise<number[]> => page.evaluate(() => {
  const code = document.querySelector<HTMLElement>('[data-blok-testid="code-content"]');

  if (!code) {
    throw new Error('no code element');
  }

  const text = code.textContent ?? '';
  const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];

  while (walker.nextNode()) {
    nodes.push(walker.currentNode as Text);
  }

  const locate = (offset: number): [Text, number] => {
    let consumed = 0;

    for (const node of nodes) {
      if (consumed + node.length > offset) {
        return [node, offset - consumed];
      }
      consumed += node.length;
    }

    throw new Error('offset past end');
  };

  const starts = text.split('\n').reduce<number[]>((acc, line, index, lines) => [...acc, index === 0 ? 0 : acc[index - 1] + lines[index - 1].length + 1], []);

  return starts.map((start) => {
    const [node, offset] = locate(start);
    const range = document.createRange();

    range.setStart(node, offset);
    range.setEnd(node, offset + 1);

    return range.getBoundingClientRect().top;
  });
});

const gutterTops = async (page: Page): Promise<number[]> => page
  .getByTestId('code-gutter')
  .locator('[data-line-index]')
  .evaluateAll((lines) => lines.map((line) => line.getBoundingClientRect().top));

test.describe('code block chrome', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('keeps every line number level with its line when a line wraps', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: `const a = 1;\n${LONG_LINE}\nconst b = 2;\nconst c = 3;`, language: 'javascript' } }]);

    const text = await lineTops(page);
    const gutter = await gutterTops(page);

    // The wrap must really happen, or this test proves nothing.
    expect(text[2] - text[1]).toBeGreaterThan((text[1] - text[0]) * 1.5);
    expect(gutter).toHaveLength(text.length);
    gutter.forEach((top, index) => {
      expect(Math.abs(top - text[index]), `line ${index + 1}`).toBeLessThanOrEqual(4);
    });
  });

  test('re-aligns the gutter when the editor width changes', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: `${LONG_LINE}\nconst b = 2;`, language: 'javascript' } }], 1000);

    await page.evaluate((holder) => {
      const container = document.getElementById(holder);

      if (container) {
        container.style.width = '360px';
      }
    }, HOLDER_ID);

    await expect.poll(async () => {
      const [text, gutter] = [await lineTops(page), await gutterTops(page)];

      return Math.abs(gutter[1] - text[1]);
    }).toBeLessThanOrEqual(4);
  });

  test('draws the active-line band over the whole wrapped line holding the caret', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: `const a = 1;\n${LONG_LINE}\nconst b = 2;`, language: 'javascript' } }]);

    const band = page.getByTestId('code-active-line');

    await expect(band).toBeHidden();

    await page.getByTestId('code-content').click();
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.press('ArrowDown');

    await expect(band).toBeVisible();

    await expect.poll(async () => {
      const text = await lineTops(page);
      const box = await band.boundingBox();

      if (box === null) return Infinity;

      return Math.max(
        Math.abs(box.y - text[1]),
        Math.abs(box.y + box.height - text[2])
      );
    }).toBeLessThanOrEqual(4);
    await expect(page.getByTestId('code-gutter').locator('[data-active="true"]')).toHaveText('2');

    await page.getByTestId('code-gutter').locator('[data-line-index="2"]').click();
    await expect(page.getByTestId('code-gutter').locator('[data-active="true"]')).toHaveText('3');

    await page.getByTestId('code-content').evaluate((element) => element.blur());
    await expect(band).toBeHidden();
  });

  test('ArrowDown moves from a wrapped code line to the next logical line', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: `const a = 1;\n${LONG_LINE}\nconst b = 2;`, language: 'javascript' } }]);

    const code = page.getByTestId('code-content');

    await page.getByTestId('code-gutter').locator('[data-line-index="1"]').click();
    await page.keyboard.press('ArrowDown');

    await expect.poll(() => code.evaluate((element) => {
      const selection = element.ownerDocument.getSelection();

      if (element.ownerDocument.activeElement !== element || !selection?.isCollapsed || !selection.rangeCount || !selection.anchorNode || !element.contains(selection.anchorNode)) {
        return null;
      }

      const before = element.ownerDocument.createRange();

      before.selectNodeContents(element);
      before.setEnd(selection.anchorNode, selection.anchorOffset);

      return before.toString().split('\n').length;
    })).toBe(3);

    const text = await lineTops(page);

    expect(text[2] - text[1]).toBeGreaterThan((text[1] - text[0]) * 1.5);
  });

  test('keeps the header controls and filename slot shown while the language picker is open', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: 'x', language: 'latex' } }], 600);

    await page.getByTestId('code-language-btn').click();
    await expect(page.getByTestId('code-language-btn')).toHaveAttribute('aria-expanded', 'true');

    // The picker lives on <body>: with the pointer and focus out of the block, only its open state can reveal them.
    await page.mouse.move(1, 1);
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-blok-tool="code"]') ?? null)).toBeNull();

    await expect.poll(() => page.getByTestId('code-controls').evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
    await expect(page.getByTestId('code-filename-slot')).toBeVisible();
  });

  test('leaves no empty strip under the code of a block without a preview', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: 'const a = 1;', language: 'javascript' } }], 600);

    const gap = await page.getByTestId('code-content').evaluate((code) => {
      const wrapper = code.closest('[data-blok-tool="code"]');

      return (wrapper?.getBoundingClientRect().bottom ?? 0) - code.getBoundingClientRect().bottom;
    });

    // Only the 1px border sits below the code area.
    expect(gap).toBeLessThanOrEqual(2);
  });

  test('saves a filename typed into the header and returns the caret to the code', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: 'x', language: 'javascript' } }], 600);

    await page.getByTestId('code-content').hover();
    await page.getByRole('button', { name: 'File name' }).click();
    await page.keyboard.type('src/app.js');
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('code-content')).toBeFocused();
    await expect(page.getByTestId('code-filename')).toHaveText('src/app.js');

    const saved = await page.evaluate(async () => window.blokInstance?.save());

    expect(saved?.blocks[0].data).toMatchObject({ filename: 'src/app.js', code: 'x' });
  });

  test('keeps every header control inside a narrow block', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: 'graph TD\n  A-->B', language: 'mermaid', filename: 'flow.mmd' } }], 300);

    const copy = page.getByTestId('code-copy-btn');
    const wrapper = page.locator('[data-blok-tool="code"]');

    // Mermaid opens on its preview, so the code area is hidden; hover the card.
    await wrapper.hover();
    await expect(copy).toBeVisible();

    const [copyBox, wrapperBox] = [await copy.boundingBox(), await wrapper.boundingBox()];

    expect((copyBox?.x ?? 0) + (copyBox?.width ?? 0)).toBeLessThanOrEqual((wrapperBox?.x ?? 0) + (wrapperBox?.width ?? 0));
  });

  test('shows the Copy button as an icon only, even when the block has room', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: 'x', language: 'javascript' } }], 640);

    await page.getByTestId('code-content').hover();

    const copy = page.getByRole('button', { name: 'Copy code' });

    await expect(copy).toBeVisible();
    await expect(copy).toHaveText('');
  });
  test('sits the tab on the card: its open bottom covers the card border at the start corner', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: 'x', language: 'javascript', filename: 'a.js' } }], 600);

    const tab = await page.getByTestId('code-tab').boundingBox();
    const card = await page.getByTestId('code-card').boundingBox();

    if (!tab || !card) {
      throw new Error('tab or card not rendered');
    }

    expect(Math.round((tab.y + tab.height - card.y) * 10) / 10).toBe(1);
    expect(Math.abs(tab.x - card.x)).toBeLessThan(0.5);

    const onBorder = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-blok-testid="code-tab"]') !== null, { x: tab.x + tab.width / 2, y: card.y + 0.5 });

    expect(onBorder).toBe(true);
    await expect(page.getByTestId('code-card')).toHaveCSS('border-top-left-radius', '0px');
  });

  test('an empty filename takes no room in the tab until the block is hovered', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: 'x', language: 'javascript' } }], 600);
    await page.mouse.move(0, 0);

    const slot = page.getByTestId('code-filename-slot');
    const restWidth = (await page.getByTestId('code-tab').boundingBox())?.width ?? 0;

    await expect(slot).toBeHidden();

    await page.getByTestId('code-card').hover();
    await expect(slot).toBeVisible();

    const hoverWidth = (await page.getByTestId('code-tab').boundingBox())?.width ?? 0;

    expect(hoverWidth).toBeGreaterThan(restWidth);
  });

  test('the breadcrumb names the block around the caret and hides at the top level', async ({ page }) => {
    await createBlok(page, [{ type: 'code', data: { code: 'function fib(n) {\n  return n;\n}\nfib(1);', language: 'javascript' } }], 600);

    const crumb = page.getByTestId('code-breadcrumb');

    await page.getByTestId('code-content').click({ position: { x: 4, y: 4 } });
    await expect(crumb).toHaveText('fib()');

    await page.keyboard.press('ArrowDown');
    await expect(crumb).toHaveText('fib()');

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(crumb).toBeHidden();
  });

  for (const filename of ['', 'src/app.js']) {
    test(`clicking the filename ${filename === '' ? 'placeholder' : 'label'} edits it in place, with no jump`, async ({ page }) => {
      await createBlok(page, [{ type: 'code', data: { code: 'x', language: 'javascript', ...(filename ? { filename } : {}) } }], 600);

      await page.getByTestId('code-card').hover();

      const label = page.getByTestId('code-filename');
      const look = (selector: string): Promise<{ x: number; width: number; height: number; font: string }> =>
        page.locator(selector).evaluate((el) => {
          const box = el.getBoundingClientRect();
          const style = getComputedStyle(el);

          return { x: box.x, width: box.width, height: box.height, font: style.fontFamily };
        });

      await label.hover();

      const atRest = await look('[data-blok-testid="code-filename"]');

      await label.click();

      const input = page.getByTestId('code-filename-input');

      await expect(input).toBeFocused();

      const editing = await look('[data-blok-testid="code-filename-input"]');

      expect(editing.font).toBe(atRest.font);
      expect(Math.abs(editing.x - atRest.x)).toBeLessThan(1);
      expect(Math.abs(editing.height - atRest.height)).toBeLessThan(1);
      expect(Math.abs(editing.width - atRest.width)).toBeLessThan(2);
    });
  }
});
