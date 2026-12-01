// test/playwright/tests/tools/image-crop.spec.ts

import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const IMAGE_BLOCK_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="image"]`;
// Served by the fixture server: a slow third-party image left the darkroom unsettled past the 5s wait.
const SAMPLE_IMAGE_URL = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';
const SAMPLE_WIDTH = 800;
const SAMPLE_HEIGHT = 600;

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const saveBlok = async (page: Page): Promise<OutputData> => {
  const saved = await page.evaluate(() => window.blokInstance?.save());

  expect(saved, 'no blok instance').toBeTruthy();

  return saved as OutputData;
};

const seedImage = async (
  page: Page,
  crop?: { x: number; y: number; w: number; h: number }
): Promise<void> => {
  const data: OutputData = {
    blocks: [{
      type: 'image',
      data: { url: SAMPLE_IMAGE_URL, ...(crop ? { crop } : {}) },
    }],
  };
  await gotoTestPage(page);
  await page.evaluate(async ({ holder, initialData }) => {
    document.getElementById(holder)?.remove();
    const c = document.createElement('div'); c.id = holder; document.body.appendChild(c);
    const blok = new window.Blok({ holder, data: initialData });
    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialData: data });
};

const openDarkroom = async (page: Page, crop?: { x: number; y: number; w: number; h: number }) => {
  await seedImage(page, crop);
  const image = page.locator(IMAGE_BLOCK_SELECTOR);

  await image.hover();
  await image.locator('[data-action="crop"]').click();
  const dialog = page.getByRole('dialog', { name: 'Crop image' });

  await expect(dialog).toBeVisible();
  // Settled is only set once the photo has loaded and been laid out.
  // The fly-in animates the darkroom's own photo; gestures must start from rest.
  await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);

  return { dialog, stage: page.locator('[data-role="darkroom-stage"]') };
};

type FlightSpan = { added: number; removed?: number };
type Recorded = { __flights: FlightSpan[]; __veils: FlightSpan[] };

// The fly-out starts a rAF after Done and may live for one frame only, so polling can miss it.
const recordFlights = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const spans: Record<string, FlightSpan[]> = { 'darkroom-flight': [], 'darkroom-veil': [] };
    const live = new Map<Node, FlightSpan>();

    new MutationObserver((records) => {
      for (const r of records) {
        r.addedNodes.forEach((n) => {
          const list = n instanceof HTMLElement ? spans[n.dataset.role ?? ''] : undefined;

          if (!list) return;
          const span: FlightSpan = { added: performance.now() };

          list.push(span);
          live.set(n, span);
        });
        r.removedNodes.forEach((n) => {
          const span = live.get(n);

          if (span) span.removed = performance.now();
        });
      }
    }).observe(document.body, { childList: true });
    Object.assign(window, { __flights: spans['darkroom-flight'], __veils: spans['darkroom-veil'] });
  });
};

const veilsSoFar = async (page: Page): Promise<FlightSpan[]> =>
  page.evaluate(() => (window as unknown as Recorded).__veils);

const flightsAfterLanding = async (page: Page): Promise<FlightSpan[]> => {
  await expect(page.locator(`${IMAGE_BLOCK_SELECTOR} [data-role="image-crop"]`)).toBeVisible();
  // The flight starts a rAF after Done and lives until its spring settles, many frames later.
  await expect.poll(() => page.evaluate(() => (window as unknown as Recorded).__flights[0]?.removed)).toBeDefined();

  return page.evaluate(() => (window as unknown as Recorded).__flights);
};

// Outside Crop the frame takes no pointer events, so the press goes by position.
const clickPicture = async (page: Page): Promise<void> => {
  const frame = await page.locator('[data-role="darkroom-frame"]').boundingBox();

  if (!frame) throw new Error('no frame');
  await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height / 2);
};

const cropOf = async (page: Page) =>
  (await saveBlok(page)).blocks[0].data as { crop?: { x: number; y: number; w: number; h: number; shape?: string } };

test('Done on an untouched image saves no crop', async ({ page }) => {
  const { dialog } = await openDarkroom(page);

  await dialog.locator('[data-action="done"]').click();
  await expect(dialog).toHaveCount(0);
  expect((await cropOf(page)).crop).toBeUndefined();
});

test('Reset clears an existing crop', async ({ page }) => {
  const { dialog } = await openDarkroom(page, { x: 10, y: 10, w: 60, h: 60 });

  await dialog.locator('[data-action="reset"]').click();
  await dialog.locator('[data-action="done"]').click();
  expect((await cropOf(page)).crop).toBeUndefined();
});

test('Cancel keeps the existing crop', async ({ page }) => {
  const { dialog } = await openDarkroom(page, { x: 10, y: 10, w: 60, h: 60 });

  await dialog.locator('[data-action="cancel"]').click();
  expect((await cropOf(page)).crop).toStrictEqual({ x: 10, y: 10, w: 60, h: 60 });
});

test('a press on the dark surround does not cancel', async ({ page }) => {
  const { dialog } = await openDarkroom(page, { x: 10, y: 10, w: 60, h: 60 });

  const frame = await page.locator('[data-role="darkroom-frame"]').boundingBox();

  if (!frame) throw new Error('no frame');
  // Without a strip left of the frame, the click below would land on the picture.
  expect(frame.x).toBeGreaterThan(16);
  await page.mouse.click(frame.x / 2, frame.y + frame.height / 2);
  await expect(dialog).toBeVisible();
});

test('one Escape cancels', async ({ page }) => {
  const { dialog } = await openDarkroom(page, { x: 10, y: 10, w: 60, h: 60 });

  await page.locator('[data-ratio="1"]').click();
  await expect(page.locator('[data-ratio="1"]')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect((await cropOf(page)).crop).toStrictEqual({ x: 10, y: 10, w: 60, h: 60 });
});

test('wheel zoom narrows the crop', async ({ page }) => {
  const { dialog, stage } = await openDarkroom(page);
  const box = await stage.boundingBox();

  expect(box).not.toBeNull();
  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
  await page.mouse.wheel(0, -400);
  await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
  await dialog.locator('[data-action="done"]').click();
  const { crop } = await cropOf(page);

  expect(crop?.w ?? 100).toBeLessThan(100);
});

test('dragging the zoomed photo moves the crop', async ({ page }) => {
  const { dialog, stage } = await openDarkroom(page, { x: 25, y: 25, w: 50, h: 50 });
  const box = await stage.boundingBox();
  const cx = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  const cy = (box?.y ?? 0) + (box?.height ?? 0) / 2;

  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 60, cy, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
  await dialog.locator('[data-action="done"]').click();
  const { crop } = await cropOf(page);

  expect(crop?.x ?? 25).toBeGreaterThan(25);
});

test('releasing a handle springs the frame back to the centre', async ({ page }) => {
  await openDarkroom(page);
  const handle = page.locator('[data-handle="se"]');
  const hb = await handle.boundingBox();
  // The frame rests in the middle of the room the panel leaves, not of the stage.
  const rest = await page.locator('[data-role="darkroom-frame"]').boundingBox();

  if (!rest) throw new Error('no frame');
  const restCentre = rest.x + rest.width / 2;

  await page.mouse.move((hb?.x ?? 0) + 14, (hb?.y ?? 0) + 14);
  await page.mouse.down();
  await page.mouse.move((hb?.x ?? 0) - 120, (hb?.y ?? 0) - 80, { steps: 8 });
  const frameOffset = async (): Promise<number> => {
    const f = await page.locator('[data-role="darkroom-frame"]').boundingBox();

    return Math.abs(((f?.x ?? 0) + (f?.width ?? 0) / 2) - restCentre);
  };

  // Without an off-centre frame mid-drag, the spring-back check below proves nothing.
  expect(await frameOffset()).toBeGreaterThan(20);
  await page.mouse.up();
  await expect.poll(frameOffset).toBeLessThan(2);
});

test('Circle saves a crop that is square in pixels', async ({ page }) => {
  const { dialog } = await openDarkroom(page);

  await page.locator('[data-ratio="circle"]').click();
  await dialog.locator('[data-action="done"]').click();
  const { crop } = await cropOf(page);

  expect(crop?.shape).toBe('circle');
  expect(((crop?.w ?? 0) * SAMPLE_WIDTH) / ((crop?.h ?? 1) * SAMPLE_HEIGHT)).toBeCloseTo(1, 1);
});

test('Cmd+Z inside the darkroom undoes the crop edit, not the document', async ({ page }) => {
  await seedImage(page);
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  const paragraph = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"] [contenteditable]`);

  // A typed edit gives document undo something to revert.
  await page.evaluate(() => window.blokInstance?.blocks.insert('paragraph', { text: '' }));
  await paragraph.click();
  await page.keyboard.type('kept');
  await expect(paragraph).toHaveText('kept');

  const image = page.locator(IMAGE_BLOCK_SELECTOR);

  await image.hover();
  await image.locator('[data-action="crop"]').click();
  const dialog = page.getByRole('dialog', { name: 'Crop image' });

  await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
  await page.locator('[data-ratio="1"]').click();
  await expect(page.locator('[data-ratio="1"]')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press(`${mod}+z`);
  await expect(page.locator('[data-ratio="free"]')).toHaveAttribute('aria-checked', 'true');
  await expect(dialog).toBeVisible();
  await expect(page.locator(IMAGE_BLOCK_SELECTOR)).toHaveCount(1);
  await expect(paragraph).toHaveText('kept');
});

test('the photo flies back into the block after Done', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const { dialog } = await openDarkroom(page, { x: 10, y: 10, w: 60, h: 60 });

  await recordFlights(page);
  await dialog.locator('[data-action="done"]').click();
  const flights = await flightsAfterLanding(page);

  expect(flights).toHaveLength(1);
  expect(flights[0].removed).toBeDefined();
  await expect.poll(async () => (await veilsSoFar(page))[0]?.removed).toBeDefined();
  const veils = await veilsSoFar(page);

  // The dark surround fades with the flight instead of dropping in one frame.
  expect(veils).toHaveLength(1);
  expect((veils[0].removed ?? 0) - veils[0].added).toBeGreaterThan(17);
});

test('reduced motion applies with no flight', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { dialog } = await openDarkroom(page, { x: 10, y: 10, w: 60, h: 60 });

  await recordFlights(page);
  await dialog.locator('[data-action="done"]').click();
  const flights = await flightsAfterLanding(page);

  // A reduced-motion spring settles in the frame it starts, so any shell lives under one frame.
  for (const f of flights) {
    expect(f.removed).toBeDefined();
    expect((f.removed ?? Infinity) - f.added).toBeLessThan(17);
  }
  expect(await veilsSoFar(page)).toHaveLength(0);
  expect((await cropOf(page)).crop).toStrictEqual({ x: 10, y: 10, w: 60, h: 60 });
});

type EditedData = {
  crop?: { x: number; y: number; w: number; h: number };
  rotation?: number;
  flipX?: boolean;
  straighten?: number;
  filter?: string;
};

const editsOf = async (page: Page): Promise<EditedData> => (await saveBlok(page)).blocks[0].data;

test('rotate, flip and straighten save the turn and the block renders it', async ({ page }) => {
  const { dialog } = await openDarkroom(page);

  await dialog.getByRole('button', { name: 'Rotate left' }).click();
  await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Flip' }).click();
  await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
  const dial = dialog.getByRole('slider', { name: 'Straighten' });

  await dial.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(dial).toHaveAttribute('aria-valuenow', '5');
  await dialog.locator('[data-action="done"]').click();
  await expect(dialog).toHaveCount(0);
  const data = await editsOf(page);

  // Rotate left makes 270; the mirror then negates the turn to 90.
  expect(data.rotation).toBe(90);
  expect(data.flipX).toBe(true);
  expect(data.straighten).toBe(5);
  // A straightened photo always saves a crop, shrunk inside the turned content.
  expect(data.crop).toBeDefined();
  expect(data.crop?.w ?? 100).toBeLessThan(100);
  await expect(page.locator(`${IMAGE_BLOCK_SELECTOR} [data-role="image-plane"] img`))
    .toHaveAttribute('style', /rotate\(95deg\) scaleX\(-1\)/);
});

test('a filter preset saves and the block image carries the filter', async ({ page }) => {
  const { dialog } = await openDarkroom(page);

  await dialog.getByRole('tab', { name: 'B&W' }).click();
  await dialog.getByRole('radio', { name: 'Mono', exact: true }).click();
  await expect(dialog.getByRole('radio', { name: 'Mono', exact: true })).toHaveAttribute('aria-checked', 'true');
  await dialog.locator('[data-action="done"]').click();
  await expect(dialog).toHaveCount(0);

  expect((await editsOf(page)).filter).toBe('mono');
  await expect(page.locator(`${IMAGE_BLOCK_SELECTOR} [data-role="image-figure"] img`)).toHaveCSS('filter', 'grayscale(1)');
});

test('Cmd+Z inside the darkroom undoes a rotate', async ({ page }) => {
  // Not square in pixels, so the turn shows in the size announcement.
  const crop = { x: 10, y: 20, w: 30, h: 20 };
  const w = (crop.w / 100) * SAMPLE_WIDTH;
  const h = (crop.h / 100) * SAMPLE_HEIGHT;
  const { dialog } = await openDarkroom(page, crop);
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

  await dialog.getByRole('button', { name: 'Rotate left' }).click();
  await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
  // The screen-reader size announcement follows the turned crop.
  await expect(page.locator('[data-role="darkroom-live"]')).toHaveText(`${h} × ${w} px`);
  await page.keyboard.press(`${mod}+z`);
  await expect(page.locator('[data-role="darkroom-live"]')).toHaveText(`${w} × ${h} px`);
  await dialog.locator('[data-action="done"]').click();
  await expect(dialog).toHaveCount(0);
  const data = await editsOf(page);

  expect(data.rotation).toBeUndefined();
  expect(data.crop).toStrictEqual(crop);
});

test('Reset crop clears the crop and turn but keeps the look', async ({ page }) => {
  const { dialog } = await openDarkroom(page, { x: 10, y: 20, w: 30, h: 40 });
  const resetCrop = dialog.getByRole('button', { name: 'Reset crop' });

  await dialog.getByRole('button', { name: 'Rotate left' }).click();
  await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
  await dialog.getByRole('tab', { name: 'B&W' }).click();
  await dialog.getByRole('radio', { name: 'Mono', exact: true }).click();
  await expect(dialog.getByRole('radio', { name: 'Mono', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(resetCrop).toBeVisible();
  await resetCrop.click();
  await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
  // Hidden by visibility, so it keeps its box but leaves the accessibility tree.
  await expect(resetCrop).toBeHidden();
  await dialog.locator('[data-action="done"]').click();
  await expect(dialog).toHaveCount(0);
  const data = await editsOf(page);

  expect(data.crop).toBeUndefined();
  expect(data.rotation).toBeUndefined();
  expect(data.filter).toBe('mono');
});

test('switching modes never grows the frame outline into a screen-wide flash', async ({ page }) => {
  const { dialog } = await openDarkroom(page);
  const corner = page.locator('[data-handle="nw"]');

  // Samples every frame: a transition between unequal shadow lists only shows mid-flight.
  await page.evaluate(() => {
    const frame = document.querySelector('[data-role="darkroom-frame"]');
    const spreads: number[] = [];
    const tick = (): void => {
      if (frame) {
        const first = getComputedStyle(frame).boxShadow.split(/,(?![^(]*\))/)[0] ?? '';
        const px = [...first.matchAll(/(-?[\d.]+)px/g)].map((m) => Number(m[1]));

        spreads.push(px[3] ?? 0);
      }
      requestAnimationFrame(tick);
    };

    requestAnimationFrame(tick);
    Object.assign(window, { __spreads: spreads });
  });
  const spreads = (): Promise<number[]> => page.evaluate(() => (window as unknown as { __spreads: number[] }).__spreads);

  await dialog.getByRole('heading', { name: 'Light' }).click();
  // Without a real mode change, the samples below show nothing.
  await expect(corner).toBeHidden();
  await expect.poll(async () => (await spreads()).length).toBeGreaterThan(30);
  const before = (await spreads()).length;

  await clickPicture(page);
  await expect(corner).toBeVisible();
  await expect.poll(async () => (await spreads()).length).toBeGreaterThan(before + 30);

  expect(Math.max(...await spreads())).toBeLessThanOrEqual(1.5);
});

test('the panel never covers the frame, and the frame keeps its place across modes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { dialog } = await openDarkroom(page);
  const frame = page.locator('[data-role="darkroom-frame"]');
  const frameBox = await frame.boundingBox();
  // The side handle hangs past the frame edge; it is what the panel would cover first.
  const handleBox = await page.locator('[data-handle="e"]').boundingBox();
  const panelBox = await page.locator('[data-role="darkroom-studio"]').boundingBox();

  expect(frameBox && handleBox && panelBox).toBeTruthy();
  if (!frameBox || !handleBox || !panelBox) return;
  expect(handleBox.x + handleBox.width).toBeLessThanOrEqual(panelBox.x);

  await dialog.getByRole('heading', { name: 'Light' }).click();
  await expect(page.locator('[data-handle="e"]')).toBeHidden();
  await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
  expect(await frame.boundingBox()).toStrictEqual(frameBox);
});

test('a changed light slider shows Reset adjustments, where a click reaches it', async ({ page }) => {
  const { dialog } = await openDarkroom(page);
  const brightness = dialog.getByRole('slider', { name: 'Brightness' });
  const reset = dialog.getByRole('button', { name: 'Reset adjustments' });

  await expect(reset).toBeHidden();
  await brightness.focus();
  await page.keyboard.press('ArrowRight');
  await expect(brightness).toHaveAttribute('aria-valuenow', '1');
  await expect(reset).toBeVisible();
  const onTop = await reset.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);

    return hit !== null && el.contains(hit);
  });

  expect(onTop).toBe(true);
  await reset.click();
  await expect(reset).toBeHidden();
  await expect(brightness).toHaveAttribute('aria-valuenow', '0');
});

test('a click on the dial number takes a typed value; Escape there keeps the darkroom open', async ({ page }) => {
  const { dialog } = await openDarkroom(page);
  const slider = dialog.getByRole('slider', { name: 'Straighten' });

  const number = dialog.locator('[data-section="crop"] [data-role="dial-value"]');

  await number.click();
  const field = dialog.getByRole('textbox', { name: 'Straighten' });

  await expect(field).toBeFocused();
  await field.fill('12');
  await field.press('Enter');
  await expect(slider).toHaveAttribute('aria-valuenow', '12');
  await expect(dialog).toBeVisible();

  await number.click();
  await field.fill('30');
  await field.press('Escape');
  await expect(field).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(slider).toHaveAttribute('aria-valuenow', '12');

  await dialog.locator('[data-action="done"]').click();
  await expect(dialog).toHaveCount(0);
  expect((await editsOf(page)).straighten).toBe(12);
});

test.describe('studio panel', () => {
  type Rect = { x: number; y: number; width: number; height: number };

  const rectOf = async (page: Page, selector: string): Promise<Rect> => {
    const box = await page.locator(selector).boundingBox();

    if (!box) throw new Error(`no box for ${selector}`);

    return box;
  };
  const frameRect = (page: Page): Promise<Rect> => rectOf(page, '[data-role="darkroom-frame"]');
  const photoFilter = (page: Page): Promise<string> =>
    page.locator('[data-role="darkroom-photo"]').evaluate((img) => getComputedStyle(img).filter);
  const adjustOf = async (page: Page): Promise<{ brightness?: number } | undefined> =>
    ((await saveBlok(page)).blocks[0].data as { adjust?: { brightness?: number } }).adjust;

  test('Crop, Light, Markup and Looks show at once, with no mode tabs', async ({ page }) => {
    const { dialog } = await openDarkroom(page);

    for (const name of ['Crop', 'Light', 'Markup', 'Looks']) {
      await expect(dialog.getByRole('heading', { name, exact: true }), name).toBeVisible();
    }
    await expect(dialog.getByRole('tablist', { name: 'Edit modes' })).toHaveCount(0);
  });

  test('a press in Light hides the crop handles and a click on the picture brings them back', async ({ page }) => {
    const { dialog } = await openDarkroom(page);
    const corner = page.locator('[data-handle="nw"]');

    await expect(corner).toBeVisible();
    await dialog.getByRole('heading', { name: 'Light' }).click();
    await expect(corner).toBeHidden();
    await clickPicture(page);
    await expect(corner).toBeVisible();
  });

  test('dragging Brightness to the right end brightens the photo, and Done saves 100', async ({ page }) => {
    const { dialog } = await openDarkroom(page);
    const before = await photoFilter(page);
    const track = await rectOf(page, '[data-tool="brightness"] [data-role="dial-track"]');
    const y = track.y + track.height / 2;

    await page.mouse.move(track.x + track.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width, y, { steps: 6 });
    await page.mouse.up();
    await expect(dialog.getByRole('slider', { name: 'Brightness' })).toHaveAttribute('aria-valuenow', '100');
    const after = await photoFilter(page);

    expect(after).not.toBe(before);
    expect(after).toContain('brightness');
    await dialog.locator('[data-action="done"]').click();
    await expect(dialog).toHaveCount(0);
    expect((await adjustOf(page))?.brightness).toBe(100);
  });

  test('hovering a look previews it on the photo, and moving away restores it; nothing is saved', async ({ page }) => {
    const { dialog } = await openDarkroom(page);
    const before = await photoFilter(page);

    await dialog.getByRole('tab', { name: 'B&W' }).click();
    // The click left the pointer on the tab, off every look.
    expect(await photoFilter(page)).toBe(before);
    await page.locator('[data-preset="noir"]').hover();
    await expect.poll(() => photoFilter(page)).toContain('grayscale');
    await dialog.getByRole('heading', { name: 'Looks' }).hover();
    await expect.poll(() => photoFilter(page)).toBe(before);
    await expect(page.locator('[data-preset="none"]')).toHaveAttribute('aria-checked', 'true');
    await dialog.locator('[data-action="done"]').click();
    await expect(dialog).toHaveCount(0);
    expect((await editsOf(page)).filter).toBeUndefined();
  });

  test('compare: the line settles in the middle and follows a press on the picture', async ({ page }) => {
    const { dialog } = await openDarkroom(page);
    const compare = dialog.locator('[data-action="compare"]');
    const line = page.locator('[data-role="compare-line"]');
    const lineCentre = async (): Promise<number> => {
      const box = await line.boundingBox();

      return box ? box.x + box.width / 2 : Number.NaN;
    };

    await expect(compare).toBeHidden();
    await dialog.getByRole('tab', { name: 'B&W' }).click();
    await page.locator('[data-preset="noir"]').click();
    await expect(page.locator('[data-preset="noir"]')).toHaveAttribute('aria-checked', 'true');
    await expect(compare).toBeVisible();
    await compare.click();
    await expect(compare).toHaveAttribute('aria-pressed', 'true');
    await expect(line).toBeVisible();
    const frame = await frameRect(page);

    await expect.poll(async () => Math.abs(await lineCentre() - (frame.x + frame.width / 2))).toBeLessThan(2);
    const tags = page.locator('[data-role="compare-tags"]');

    await expect(tags.getByText('Original', { exact: true })).toBeVisible();
    await expect(tags.getByText('Edited', { exact: true })).toBeVisible();
    await expect(tags.locator('[data-off]')).toHaveCount(0);

    const quarter = frame.x + frame.width * 0.25;

    await page.mouse.move(quarter, frame.y + frame.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await expect.poll(async () => Math.abs(await lineCentre() - quarter)).toBeLessThan(2);
    // The press moved the line; it did not bring the crop frame back.
    await expect(line).toBeVisible();
  });

  test('the Free tile draws the shape of the crop', async ({ page }) => {
    await openDarkroom(page);
    const drawing = page.locator('[data-role="shape-free"]');
    await expect(drawing).toHaveAttribute('d', /\S/);
    const before = await drawing.getAttribute('d');

    await page.getByRole('radio', { name: '16:9' }).click();
    await expect(page.getByRole('radio', { name: '16:9' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-role="darkroom-stage"][data-settled]')).toHaveCount(1);
    await expect(drawing).not.toHaveAttribute('d', before ?? '');
  });

  test('the panel is 320px wide, 12px from the corner; headings are 28px; the frame keeps 36px clear', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openDarkroom(page);
    const TOLERANCE = 0.5;
    const panel = await rectOf(page, '[data-role="darkroom-studio"]');

    expect(Math.abs(panel.width - 320)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(1280 - (panel.x + panel.width) - 12)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(panel.y - 12)).toBeLessThanOrEqual(TOLERANCE);

    const heads = await page.locator('[data-role="studio-body"] [data-section]').evaluateAll((sections) =>
      sections.map((s) => s.querySelector('h3')?.parentElement?.getBoundingClientRect().height ?? -1));

    expect(heads).toHaveLength(4);
    for (const h of heads) expect(Math.abs(h - 28)).toBeLessThanOrEqual(TOLERANCE);

    const frame = await frameRect(page);
    const GAP = 36;

    expect(panel.x - (frame.x + frame.width)).toBeGreaterThanOrEqual(GAP - TOLERANCE);
    expect(frame.y).toBeGreaterThanOrEqual(GAP - TOLERANCE);
    expect(frame.x).toBeGreaterThanOrEqual(GAP - TOLERANCE);
    expect(720 - (frame.y + frame.height)).toBeGreaterThanOrEqual(GAP - TOLERANCE);
  });
});
