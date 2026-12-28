import type { Locator, Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const FIXTURE_URL = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';
const IMAGE = { url: FIXTURE_URL, naturalWidth: 800, naturalHeight: 600 };

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

// Tests share one page, and Chromium reuses an image already loaded at a URL without asking
// the route. So each test gets its own path, or it can get the last test's picture.
let pictureCount = 0;
let sameUrl = '';
let crossUrl = '';

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
  pictureCount += 1;
  // The test page is on localhost:4444, so 127.0.0.1:4444 is another origin.
  sameUrl = `http://localhost:4444/tone-fixture/${pictureCount}/picture.png`;
  crossUrl = `http://127.0.0.1:4444/tone-fixture/${pictureCount}/picture.png`;
});

const createBlok = async (page: Page, data: OutputData): Promise<void> => {
  await page.evaluate(async ({ holder, initialData }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');
    container.id = holder;
    document.body.appendChild(container);
    const blok = new window.Blok({ holder, data: initialData });
    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialData: data });
};

// Room above the image: the toolbar must stay inside the picture even when they would fit above it.
const ROOM_ABOVE = [
  { type: 'paragraph', data: { text: 'One' } },
  { type: 'paragraph', data: { text: 'Two' } },
  { type: 'paragraph', data: { text: 'Three' } },
];

const imageBlock = (page: Page): Locator => page.locator('[data-blok-id="img"]');
const figure = (page: Page): Locator => imageBlock(page).locator('[data-role="image-figure"]');

// The alt tag and toolbar stay hidden while the image bytes load; hover only once it has painted.
const hoverLoadedFigure = async (page: Page): Promise<void> => {
  await expect(figure(page)).not.toHaveAttribute('data-loading');
  await figure(page).hover();
};

const box = async (locator: Locator, label: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const b = await locator.boundingBox();

  expect(b, `${label} bounding box missing`).not.toBeNull();

  return b as { x: number; y: number; width: number; height: number };
};

type Fill = { top: string; bottom: string };

// Draws an 800x600 PNG in the page: top half one colour, bottom half another.
const pngBytes = async (page: Page, fill: Fill): Promise<Buffer> => {
  const base64 = await page.evaluate(({ top, bottom }) => {
    const c = document.createElement('canvas');

    c.width = 800;
    c.height = 600;
    const ctx = c.getContext('2d');

    if (!ctx) throw new Error('no 2d context');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, 800, 300);
    ctx.fillStyle = bottom;
    ctx.fillRect(0, 300, 800, 300);

    return c.toDataURL('image/png').split(',')[1];
  }, fill);

  return Buffer.from(base64, 'base64');
};

const servePicture = async (page: Page, url: string, fill: Fill, cors: boolean): Promise<void> => {
  const body = await pngBytes(page, fill);

  await page.route(url, (route) => route.fulfill({
    status: 200,
    contentType: 'image/png',
    body,
    headers: cors ? { 'Access-Control-Allow-Origin': '*' } : {},
  }));
};

const NO_CORS = 'http://127.0.0.1:4444/test/playwright/fixtures/image/shot.png';
const DARK: Fill = { top: '#111111', bottom: '#111111' };
const LIGHT: Fill = { top: '#fafafa', bottom: '#fafafa' };
const SKY: Fill = { top: '#fafafa', bottom: '#111111' };

const picture = (url: string, extra: Record<string, unknown> = {}): OutputData['blocks'][number] =>
  ({ id: 'img', type: 'image', data: { url, naturalWidth: 800, naturalHeight: 600, ...extra } });

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('hover shows the toolbar in the top corner of the image even with room above; selecting draws no ring', async ({ page }) => {
  await createBlok(page, { blocks: [...ROOM_ABOVE, { id: 'img', type: 'image', data: IMAGE }] });
  await hoverLoadedFigure(page);

  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toBeVisible();
  const bar = await box(imageBlock(page).locator('[data-role="image-overlay"]'), 'toolbar');
  const fig = await box(figure(page), 'figure');

  expect(bar.y - fig.y).toBeCloseTo(8, 0);
  expect(fig.x + fig.width - (bar.x + bar.width)).toBeCloseTo(8, 0);

  // An empty caption is hidden, as in Notion: the caption button opens it and puts the caret in it.
  await imageBlock(page).locator('[data-action="caption-toggle"]').click();
  await expect(imageBlock(page).getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Escape');

  await expect(imageBlock(page)).toHaveAttribute('data-blok-selected', 'true');
  await expect(imageBlock(page).locator('[data-role="image-selection-ring"]')).toHaveCount(0);
});

test('the toolbar shows more buttons as the image gets wider', async ({ page }) => {
  const shown = async (width: number): Promise<string[]> => {
    await createBlok(page, { blocks: [...ROOM_ABOVE, { id: 'img', type: 'image', data: { ...IMAGE, width } }] });
    await hoverLoadedFigure(page);
    await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveCSS('opacity', '1');

    return imageBlock(page).locator('[data-role="image-overlay"] button').evaluateAll((buttons) => buttons
      .filter((b) => b.getClientRects().length > 0)
      .map((b) => b.getAttribute('data-action') ?? ''));
  };
  const widthOf = async (): Promise<number> => (await box(figure(page), 'figure')).width;

  const small = await shown(45);

  expect(await widthOf()).toBeLessThan(360);
  expect(small).toEqual(['crop', 'replace', 'more']);

  const middle = await shown(70);
  const middleWidth = await widthOf();

  expect(middleWidth).toBeGreaterThanOrEqual(360);
  expect(middleWidth).toBeLessThan(520);
  expect(middle).toEqual(['crop', 'replace', 'fullscreen', 'download', 'more']);

  const wide = await shown(100);

  expect(await widthOf()).toBeGreaterThanOrEqual(520);
  expect(wide).toEqual(['align-trigger', 'caption-toggle', 'crop', 'replace', 'fullscreen', 'download', 'more']);
});

test('buttons hold still while the toolbar fades in', async ({ page }) => {
  await createBlok(page, { blocks: [...ROOM_ABOVE, { id: 'img', type: 'image', data: IMAGE }] });
  await expect(figure(page)).not.toHaveAttribute('data-loading');
  // Measured against the figure: hovering may scroll the page.
  const offset = async (label: string): Promise<{ x: number; y: number }> => {
    const b = await box(imageBlock(page).locator('[data-action="crop"]'), label);
    const f = await box(figure(page), 'figure');

    return { x: b.x - f.x, y: b.y - f.y };
  };
  const before = await offset('crop at rest');

  await figure(page).hover();
  const early = await offset('crop early');

  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveCSS('opacity', '1');
  const after = await offset('crop shown');

  expect(early.x).toBeCloseTo(before.x, 1);
  expect(early.y).toBeCloseTo(before.y, 1);
  expect(after.x).toBeCloseTo(before.x, 1);
  expect(after.y).toBeCloseTo(before.y, 1);
});

test('an image in a table cell keeps its toolbar and handles inside the cell, where they can be clicked', async ({ page }) => {
  await createBlok(page, { blocks: [
    ...ROOM_ABOVE,
    { id: 'tbl', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['img'] }], [{ blocks: ['p1'] }]] }, content: ['img', 'p1'] },
    { id: 'img', type: 'image', parent: 'tbl', data: IMAGE },
    { id: 'p1', type: 'paragraph', parent: 'tbl', data: { text: 'Latte' } },
  ] });
  await hoverLoadedFigure(page);

  const more = await box(imageBlock(page).locator('[data-action="more"]'), 'more button');
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-action]')?.getAttribute('data-action'), { x: more.x + more.width / 2, y: more.y + more.height / 2 });

  expect(hit).toBe('more');

  const handle = await box(imageBlock(page).locator('[data-role="resize-handle"][data-edge="right"]'), 'right handle');
  const handleHit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-role'), { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 });

  expect(handleHit).toBe('resize-handle');
});

test('an image as the first block puts its toolbar inside', async ({ page }) => {
  await createBlok(page, { blocks: [{ id: 'img', type: 'image', data: IMAGE }] });
  await hoverLoadedFigure(page);

  const bar = await box(imageBlock(page).locator('[data-role="image-overlay"]'), 'toolbar');
  const fig = await box(figure(page), 'figure');

  expect(bar.y).toBeGreaterThanOrEqual(fig.y);
});

test('dragging a handle shows only the two handles, snaps to Notion\'s 48px steps and saves it', async ({ page }) => {
  await createBlok(page, { blocks: [...ROOM_ABOVE, { id: 'img', type: 'image', data: { ...IMAGE, width: 60, alignment: 'left' } }] });
  await hoverLoadedFigure(page);
  const handle = imageBlock(page).locator('[data-role="resize-handle"][data-edge="right"]');
  const h = await box(handle, 'right handle');
  const container = await box(imageBlock(page).locator('[data-blok-tool="image"]'), 'image root');
  const y = h.y + h.height / 2;

  await page.mouse.move(h.x + h.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(container.x + container.width * 0.51, y, { steps: 8 });

  await expect(imageBlock(page).locator('[data-blok-tool="image"]')).toHaveAttribute('data-resizing', 'true');
  await expect(imageBlock(page).locator('[data-role="image-resize-readout"], [data-role="image-snap-guides"], [data-role="image-selection-ring"]')).toHaveCount(0);
  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveCSS('opacity', '0');
  await expect(imageBlock(page).locator('[data-action="alt-edit"]')).toHaveCSS('opacity', '0');
  await expect(handle).toHaveCSS('opacity', '1');
  await expect(imageBlock(page).locator('[data-role="resize-handle"][data-edge="left"]')).toHaveCSS('opacity', '1');

  await page.mouse.up();
  const saved = await page.evaluate(async (): Promise<number | undefined> => {
    const out = await window.blokInstance?.save();
    const width = out?.blocks.find((b) => b.id === 'img')?.data?.width;

    return typeof width === 'number' ? width : undefined;
  });

  // Notion snaps the block box (picture + 16px) to 48px steps of the content box.
  const content = await imageBlock(page).locator('[data-blok-tool="image"]').evaluate((el) => {
    const style = getComputedStyle(el);

    return el.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
  const block = ((saved ?? 0) / 100) * content + 16;

  expect(Math.abs(block - Math.round(block / 48) * 48)).toBeLessThan(0.5);
});

test('dragging a handle past the column makes the picture page wide, cropped 320 tall with a bottom handle', async ({ page }) => {
  await createBlok(page, { blocks: [...ROOM_ABOVE, { id: 'img', type: 'image', data: IMAGE }] });
  await hoverLoadedFigure(page);
  const column = await box(imageBlock(page).locator('[data-blok-tool="image"]'), 'image root');
  const editor = await box(page.locator('[data-blok-redactor]'), 'editor');
  const handle = await box(imageBlock(page).locator('[data-role="resize-handle"][data-edge="right"]'), 'right handle');
  const y = handle.y + handle.height / 2;

  await page.mouse.move(handle.x + handle.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(editor.x + editor.width - 4, y, { steps: 8 });
  await page.mouse.up();

  const wide = await box(figure(page), 'figure');
  const picture = await box(figure(page).locator('[data-blok-block-context-menu]').first(), 'picture');

  expect(wide.width).toBeGreaterThan(column.width);
  // Notion keeps the picture 8px in from the page's edges.
  expect(wide.x).toBeCloseTo(editor.x + 8, 0);
  expect(wide.x + wide.width).toBeCloseTo(editor.x + editor.width - 8, 0);
  expect(picture.height).toBeCloseTo(320, 0);
  await expect(figure(page).locator('[data-blok-block-context-menu]').first()).toHaveCSS('border-radius', '0px');
  await expect(figure(page).locator('[data-role="resize-handle"][data-edge="bottom"]')).toHaveCSS('cursor', 'row-resize');

  const saved = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.find((b) => b.id === 'img')?.data);

  expect(saved).toMatchObject({ fullWidth: true });
});

test('alt: hint on hover, no hint while editing, Enter saves', async ({ page }) => {
  await createBlok(page, { blocks: [...ROOM_ABOVE, { id: 'img', type: 'image', data: IMAGE }] });
  await hoverLoadedFigure(page);
  const pill = imageBlock(page).locator('[data-action="alt-edit"]');

  await pill.hover();
  await expect(page.getByText('What is alt text?')).toBeVisible();

  const tagBox = await box(pill, 'alt tag');

  await pill.click();
  const field = page.getByRole('textbox', { name: 'Alt text' });

  await expect(field).toBeFocused();
  // The field takes the tag's place: same left edge, same bottom edge, tag hidden.
  const card = await box(page.locator('[data-role="image-alt-popover"]'), 'alt field');

  expect(card.x).toBeCloseTo(tagBox.x, 0);
  expect(card.y + card.height).toBeCloseTo(tagBox.y + tagBox.height, 0);
  expect(card.width).toBeCloseTo(300, 0);
  await expect(pill).toHaveCSS('opacity', '0');
  await expect(page.getByText('What is alt text?')).toBeHidden();
  await pill.dispatchEvent('mouseenter');
  // Outlast the hint's hover delay inside the page before checking it never appeared.
  await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 500); }));
  await expect(page.getByText('What is alt text?')).toBeHidden();

  await field.fill('Pink yarn mascot');
  await page.keyboard.press('Enter');

  const updated = imageBlock(page).locator('[data-action="alt-edit"]');

  await expect(updated).toHaveAttribute('data-state', 'set');
  await expect(updated).toHaveText('Alt');
});

test('the alt tag says only "Alt", so it covers as little of the picture as it can', async ({ page }) => {
  await createBlok(page, { blocks: [...ROOM_ABOVE, { id: 'img', type: 'image', data: { ...IMAGE, alt: 'Blok logotype' } }] });
  await hoverLoadedFigure(page);
  const tag = imageBlock(page).locator('[data-action="alt-edit"]');

  await expect(tag).toHaveText('Alt');
  expect((await box(tag, 'alt tag')).width).toBeLessThan(40);
});

test('the alt tag stays when the caption is hidden', async ({ page }) => {
  await createBlok(page, { blocks: [...ROOM_ABOVE, { id: 'img', type: 'image', data: { ...IMAGE, captionVisible: false } }] });
  await hoverLoadedFigure(page);

  await expect(imageBlock(page).locator('[data-action="alt-edit"]')).toBeVisible();
});

test('reduced motion shows the toolbar with no fade', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await createBlok(page, { blocks: [...ROOM_ABOVE, { id: 'img', type: 'image', data: IMAGE }] });
  await hoverLoadedFigure(page);

  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveCSS('transition-duration', '0s');
  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveCSS('opacity', '1');
});

test('a dark picture gets graphite chrome and light handles, before any hover', async ({ page }) => {
  await servePicture(page, sameUrl, DARK, false);
  await createBlok(page, { blocks: [...ROOM_ABOVE, picture(sameUrl, { alt: 'Night' })] });

  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveAttribute('data-tone', 'graphite');
  await expect(imageBlock(page).locator('[data-action="alt-edit"]')).toHaveAttribute('data-tone', 'graphite');
  await expect(imageBlock(page).locator('[data-role="resize-handle"][data-edge="left"]')).toHaveAttribute('data-tone', 'graphite');
  await hoverLoadedFigure(page);
  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveCSS('background-color', 'rgb(37, 37, 37)');
  // The pill is Notion's on any picture: dark fill, light rim.
  const pill = await imageBlock(page).locator('[data-role="resize-handle"][data-edge="right"]').evaluate((el) => {
    const after = getComputedStyle(el, '::after');

    return [after.backgroundColor, after.borderTopColor];
  });

  expect(pill).toEqual(['rgba(15, 15, 15, 0.6)', 'rgb(240, 239, 237)']);
});

test('a bright picture gets paper chrome', async ({ page }) => {
  await servePicture(page, sameUrl, LIGHT, false);
  await createBlok(page, { blocks: [...ROOM_ABOVE, picture(sameUrl)] });

  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveAttribute('data-tone', 'paper');
  await hoverLoadedFigure(page);
  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

test('sky over ground: the toolbar is paper and the alt tag graphite', async ({ page }) => {
  await servePicture(page, sameUrl, SKY, false);
  await createBlok(page, { blocks: [...ROOM_ABOVE, picture(sameUrl, { alt: 'Dusk' })] });

  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveAttribute('data-tone', 'paper');
  await expect(imageBlock(page).locator('[data-action="alt-edit"]')).toHaveAttribute('data-tone', 'graphite');
});

test('a cross-origin picture whose host sends CORS is still read', async ({ page }) => {
  await servePicture(page, crossUrl, DARK, true);
  await createBlok(page, { blocks: [...ROOM_ABOVE, picture(crossUrl)] });

  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveAttribute('data-tone', 'graphite');
  await expect(imageBlock(page).locator('[data-blok-block-context-menu]')).not.toHaveAttribute('crossorigin');
});

test('a cross-origin picture without CORS still shows, and its chrome follows the editor theme', async ({ page }) => {
  // Served by the real test server, which sends no CORS header. A routed response can't stand in:
  // Playwright's route.fulfill adds access-control-allow-origin to cross-origin requests itself.
  await createBlok(page, { blocks: [...ROOM_ABOVE, picture(NO_CORS)] });
  await hoverLoadedFigure(page);

  // The visible img still loads: only the hidden CORS copy is refused.
  await expect.poll(() => imageBlock(page).locator('[data-blok-block-context-menu]').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(800);
  // Give the failed CORS copy time to settle, then check nothing was stamped.
  await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 300); }));
  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).not.toHaveAttribute('data-tone');
  await expect(imageBlock(page).locator('[data-role="image-overlay"]')).not.toHaveAttribute('data-blok-theme-scope');
  const themeSurface = await page.evaluate(() => getComputedStyle(document.querySelector('[data-blok-interface]') ?? document.body).getPropertyValue('--blok-popover-fill').trim());
  const surface = await imageBlock(page).locator('[data-role="image-overlay"]').evaluate((el) => getComputedStyle(el).getPropertyValue('--blok-popover-fill').trim());

  expect(surface).toBe(themeSurface);
});

// A fully transparent PNG: every pixel shows the page behind the picture.
const serveClearPicture = async (page: Page): Promise<void> => {
  const base64 = await page.evaluate(() => {
    const c = document.createElement('canvas');

    c.width = 800;
    c.height = 600;

    return c.toDataURL('image/png').split(',')[1];
  });
  const body = Buffer.from(base64, 'base64');

  await page.route(sameUrl, (route) => route.fulfill({ status: 200, contentType: 'image/png', body }));
};

const DARK_PAGES: Array<{ name: string; html: string; body: string }> = [
  { name: 'an oklch background', html: '', body: 'background: oklch(0.205 0 0)' },
  { name: 'a faint white card over near-black', html: 'background: #0c0c0c', body: 'background: rgba(255, 255, 255, 0.04)' },
  { name: 'color-scheme: dark and no background at all', html: 'color-scheme: dark', body: 'background: transparent' },
];

for (const dark of DARK_PAGES) {
  test(`a transparent picture on a dark page (${dark.name}) gets graphite chrome`, async ({ page }) => {
    await serveClearPicture(page);
    await page.evaluate((s) => {
      document.documentElement.setAttribute('style', s.html);
      document.body.setAttribute('style', s.body);
    }, dark);
    try {
      await createBlok(page, { blocks: [...ROOM_ABOVE, picture(sameUrl, { alt: 'Logo' })] });

      await expect(imageBlock(page).locator('[data-role="image-overlay"]')).toHaveAttribute('data-tone', 'graphite');
      await expect(imageBlock(page).locator('[data-action="alt-edit"]')).toHaveAttribute('data-tone', 'graphite');
    } finally {
      await page.evaluate(() => {
        document.documentElement.removeAttribute('style');
        document.body.removeAttribute('style');
      });
    }
  });
}


test.describe('a tiny picture, as Notion', () => {
  test('shows no alt tag and no side grips on a picture at the 10% floor', async ({ page }) => {
    await createBlok(page, { blocks: [...ROOM_ABOVE, { id: 'img', type: 'image', data: { ...IMAGE, width: 10 } }] });
    await hoverLoadedFigure(page);

    const pictureWidth = (await box(figure(page), 'figure')).width;

    expect(pictureWidth).toBeLessThan(80);
    await expect(imageBlock(page).locator('[data-action="alt-edit"]')).toBeHidden();
    await expect(imageBlock(page).locator('[data-role="resize-handle"][data-edge="left"]')).toBeHidden();
    await expect(imageBlock(page).locator('[data-role="resize-handle"][data-edge="right"]')).toBeHidden();
    await expect(imageBlock(page).locator('[data-action="more"]')).toBeHidden();
  });

  test('keeps the alt tag and the side grips on a picture the tag fits on', async ({ page }) => {
    await createBlok(page, { blocks: [...ROOM_ABOVE, { id: 'img', type: 'image', data: { ...IMAGE, width: 30 } }] });
    await hoverLoadedFigure(page);

    const tag = imageBlock(page).locator('[data-action="alt-edit"]');

    await expect(tag).toHaveCSS('opacity', '1');
    await expect(imageBlock(page).locator('[data-role="resize-handle"][data-edge="right"]')).toHaveCSS('opacity', '1');
    await expect(imageBlock(page).locator('[data-action="more"]')).toBeVisible();

    const fig = await box(figure(page), 'figure');
    const tagBox = await box(tag, 'alt tag');

    expect(tagBox.x + tagBox.width).toBeLessThanOrEqual(fig.x + fig.width);
  });
});
