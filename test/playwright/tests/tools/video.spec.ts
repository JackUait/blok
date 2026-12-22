// test/playwright/tests/tools/video.spec.ts

import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { menuWidth } from '../../../../src/components/utils/popover/menu-width';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const VIDEO_BLOCK_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="video"]`;
// A real, decodable H.264 clip (640×360) served by the Playwright webServer,
// which runs `npx serve .` from the repo root. It MUST decode: any `error`
// event on the <video> routes the block to the terminal ERROR state, which
// tears the player out of the DOM (src/tools/video/index.ts renderState).
// A dead/remote URL made these tests race the ~250 ms network failure.
// The origin is derived from the test page so a webServer port change carries
// over, and the `.mp4` suffix satisfies URL_PATTERN (video/constants.ts).
const SAMPLE_VIDEO_FILE = 'public/samples/big-buck-bunny.mp4';
const SAMPLE_VIDEO_URL = new URL(`/${SAMPLE_VIDEO_FILE}`, TEST_PAGE_URL).href;
const SAMPLE_VIDEO_PATH = join(process.cwd(), SAMPLE_VIDEO_FILE);
// The player remembers played sources for the whole page load (controls.ts
// playedSources), and this spec shares one page. A test that needs a
// never-played video gets a source no earlier test played.
let unplayedCount = 0;
const unplayedVideoUrl = (): string => `${SAMPLE_VIDEO_URL}?unplayed=${++unplayedCount}`;

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const resetBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');
    container.id = holder;
    document.body.appendChild(container);
  }, { holder: HOLDER_ID });
};

const createBlok = async (page: Page, data?: OutputData): Promise<void> => {
  await resetBlok(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(
    async ({ holder, initialData }) => {
      const blok = new window.Blok({ holder, ...(initialData ? { data: initialData } : {}) });
      window.blokInstance = blok;
      await blok.isReady;
    },
    { holder: HOLDER_ID, initialData: data ?? null }
  );
};

const insertVideoBlock = async (page: Page): Promise<void> => {
  const defaultParagraph = page.locator(
    `${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"] [contenteditable]`
  );
  await defaultParagraph.click();
  await page.keyboard.type('/video', { delay: 50 });
  const menuItem = page.locator('[data-blok-item-name="video"]');
  await expect(menuItem).toBeVisible();
  await menuItem.click();
  await expect(page.locator(VIDEO_BLOCK_SELECTOR)).toBeVisible();
};

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test('inserts a video via the slash menu and embeds a URL', async ({ page }) => {
  await createBlok(page);
  await insertVideoBlock(page);

  const videoBlock = page.locator(VIDEO_BLOCK_SELECTOR);
  await videoBlock.locator('[data-action="from-link"]').click();
  await videoBlock.getByPlaceholder('Paste a video link…').fill(SAMPLE_VIDEO_URL);
  await videoBlock.locator('[data-action="submit-url"]').click();

  await expect(videoBlock).toHaveAttribute('data-state', 'rendered');
  const player = videoBlock.getByTestId('video-player');
  await expect(player).toBeVisible();
  await expect(player).toHaveAttribute('src', SAMPLE_VIDEO_URL);
  // Native chrome is replaced by a custom Airbnb-style control surface.
  await expect(player).not.toHaveAttribute('controls', /.*/);
  const controls = videoBlock.locator('[data-role="video-controls"]');
  await expect(controls).toBeAttached();
  await expect(controls.locator('[data-action="play-toggle"]').first()).toBeAttached();
  await expect(controls.locator('[data-role="seek"]')).toBeAttached();
  await expect(controls.locator('[data-action="fullscreen"]')).toBeAttached();
});

test('uploads a video file via the picker and renders a player', async ({ page }) => {
  await createBlok(page);
  await insertVideoBlock(page);

  const videoBlock = page.locator(VIDEO_BLOCK_SELECTOR);
  await videoBlock.getByTestId('file-input').setInputFiles(SAMPLE_VIDEO_PATH);

  await expect(videoBlock).toHaveAttribute('data-state', 'rendered');
  const player = videoBlock.getByTestId('video-player');
  await expect(player).toBeVisible();
  await expect(player).toHaveAttribute('src', /^blob:/);
});

test('fullscreen hides editor chrome and keeps only playback controls', async ({ page }) => {
  await createBlok(page, {
    blocks: [{ type: 'video', data: { url: SAMPLE_VIDEO_URL, caption: 'My clip', alignment: 'center' } }],
  });

  const videoBlock = page.locator(VIDEO_BLOCK_SELECTOR);
  await expect(videoBlock).toHaveAttribute('data-state', 'rendered');

  const figure = videoBlock.locator('[data-role="video-figure"]');
  const display = (locator: ReturnType<Page['locator']>): Promise<string> =>
    locator.evaluate((el) => getComputedStyle(el).display);

  // Editor chrome is visible (in the DOM, not display:none) before fullscreen.
  await expect(display(videoBlock.locator('[data-role="video-caption-row"]'))).resolves.not.toBe('none');

  // Enter fullscreen by flipping the flag the controls toggle (matches
  // controls.ts onFullscreenChange) — avoids the headless requestFullscreen gate.
  await figure.evaluate((el) => el.setAttribute('data-fullscreen', 'true'));

  // Caption + resize handles drop out of the fullscreen view.
  await expect(display(videoBlock.locator('[data-role="video-caption-row"]'))).resolves.toBe('none');
  await expect(display(videoBlock.locator('[data-role="resize-handle"]').first())).resolves.toBe('none');

  // Playback controls survive — that is the whole point of fullscreen.
  await expect(display(videoBlock.locator('[data-role="video-controls"]'))).resolves.not.toBe('none');
  await expect(videoBlock.locator('[data-action="fullscreen"]')).toBeAttached();

  // The figure centers its player both axes so it fits any screen aspect
  // (object-fit:contain — the <video> UA default — then letterboxes the frame).
  const layout = await figure.evaluate((el) => {
    const s = getComputedStyle(el);
    return { display: s.display, alignItems: s.alignItems, justifyContent: s.justifyContent };
  });
  expect(layout).toEqual({ display: 'flex', alignItems: 'center', justifyContent: 'center' });
  await expect(
    videoBlock.getByTestId('video-player').evaluate((el) => getComputedStyle(el).objectFit)
  ).resolves.toBe('contain');
});

test('hovering a never-played video shows only the play button, not the control bar', async ({ page }) => {
  await createBlok(page, {
    blocks: [{ type: 'video', data: { url: unplayedVideoUrl() } }],
  });

  const videoBlock = page.locator(VIDEO_BLOCK_SELECTOR);
  await expect(videoBlock).toHaveAttribute('data-state', 'rendered');

  const player = videoBlock.getByTestId('video-player');
  const bar = videoBlock.locator('[data-role="video-controls"] [data-action="play-toggle"]').locator('xpath=..');
  const centerPlay = videoBlock.locator('[data-role="center-play"]');
  const barOpacity = (): Promise<string> => bar.evaluate((el) => getComputedStyle(el).opacity);

  await player.hover({ position: { x: 40, y: 40 } });
  await expect(centerPlay).toBeVisible();
  await expect.poll(barOpacity).toBe('0');

  await centerPlay.click();
  await expect(videoBlock.locator('[data-role="video-figure"]')).toHaveAttribute('data-played', 'true');

  // While it plays, hover brings the bar up.
  await page.mouse.move(0, 0);
  await player.hover({ position: { x: 40, y: 40 } });
  await expect.poll(barOpacity).toBe('1');

  // Paused, the bar goes down again and stays down under the pointer: only the play button shows.
  await player.evaluate((el) => (el as HTMLVideoElement).pause());
  await expect.poll(barOpacity).toBe('0');
  await page.mouse.move(0, 0);
  await player.hover({ position: { x: 40, y: 40 } });
  await expect(centerPlay).toBeVisible();
  await expect.poll(barOpacity).toBe('0');
});

test('a paused video always shows a play button at rest, so it never looks like a picture', async ({ page }) => {
  await createBlok(page, { blocks: [ { type: 'video', data: { url: unplayedVideoUrl() } } ] });

  const block = page.locator(VIDEO_BLOCK_SELECTOR);
  const player = block.getByTestId('video-player');
  const centerPlay = block.locator('[data-role="center-play"]');
  const opacity = (): Promise<string> => centerPlay.evaluate((element) => getComputedStyle(element).opacity);

  // Never played, pointer elsewhere. The whole picture takes the hand cursor.
  await page.mouse.move(0, 0);
  await expect(centerPlay).toBeVisible();
  await expect(player).toHaveCSS('cursor', 'pointer');

  // A 56px disc cut from the bar's card: page fill, ink glyph, no glass.
  await expect(centerPlay).toHaveCSS('width', '56px');
  await expect(centerPlay).toHaveCSS('height', '56px');
  await expect(centerPlay).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(centerPlay).toHaveCSS('color', 'rgb(56, 56, 54)');
  await expect(centerPlay).toHaveCSS('backdrop-filter', 'none');

  // Played into, then paused part-way, pointer elsewhere: the button is back.
  await centerPlay.click();
  await expect(centerPlay).toBeHidden();
  // While it plays, the cursor over the picture is plain.
  await expect(player).not.toHaveCSS('cursor', 'pointer');
  await player.evaluate(async (element) => {
    const video = element as HTMLVideoElement;

    video.pause();
    video.currentTime = 3;
    await new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }));
  });
  await page.mouse.move(0, 0);
  await expect(centerPlay).toBeVisible();
  await expect.poll(opacity).toBe('1');
  await expect(player).toHaveCSS('cursor', 'pointer');

  // Hovering a paused video keeps the button: nothing else comes up to take its place.
  await player.hover({ position: { x: 40, y: 40 } });
  await expect(centerPlay).toBeVisible();
  expect(await opacity()).toBe('1');
  expect(await centerPlay.evaluate((element) => element.classList.contains('is-leaving'))).toBe(false);
});

/** Opens the settings card of a full-size player that has played once. */
const openSettingsCard = async (page: Page) => {
  await createBlok(page, { blocks: [ { type: 'video', data: { url: SAMPLE_VIDEO_URL } } ] });

  const block = page.locator(VIDEO_BLOCK_SELECTOR);
  const media = block.getByTestId('video-player');
  const rate = (): Promise<number> => media.evaluate((element) => (element as HTMLVideoElement).playbackRate);

  // The bar, gear included, comes up on hover only while the video plays.
  await media.evaluate(async (element) => {
    const video = element as HTMLVideoElement;

    video.muted = true;
    await video.play();
  });
  await block.hover();
  await block.locator('[data-action="gear"]').click();
  // An open card holds the bar up, so the rest runs on a still picture.
  await media.evaluate((element) => (element as HTMLVideoElement).pause());

  const menu = block.locator('[data-role="playback-menu"]');
  const gear = block.locator('[data-action="gear"]');
  const bar = gear.locator('xpath=ancestor::*[*[@data-action="play-toggle"]][1]');
  const head = menu.locator('[data-role="speed-head"]');
  const loop = menu.getByRole('switch', { name: 'Loop', exact: true });
  const wire = menu.locator('[data-role="peg-wire"]');
  // The card only: the player also holds animations that never end.
  const settle = async (): Promise<void> => {
    await menu.evaluate(async (element) => {
      await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)));
    });
  };
  const box = async (locator: typeof menu): Promise<{ x: number; y: number; width: number; height: number }> => {
    const found = await locator.boundingBox();

    if (!found) throw new Error('a part of the player has no box');

    return found;
  };
  const centre = async (locator: typeof menu): Promise<number> => {
    const found = await box(locator);

    return found.x + found.width / 2;
  };


  return { block, media, rate, menu, gear, bar, head, loop, wire, settle, box, centre };
};

test('the settings card is one Blok menu card on the bar\'s edge, laid out on two lines', async ({ page }) => {
  const { block, media, menu, gear, bar, head, loop, wire, settle, box, centre } = await openSettingsCard(page);

  // One card: the heading, the wire, the scale, a line, Loop. No way in to a second screen.
  await expect(menu.locator('[data-role="menu-card"]')).toBeVisible();
  await expect(menu.locator('[data-action="open-speed"]')).toHaveCount(0);
  await expect(menu.locator('[data-action="menu-back"]')).toHaveCount(0);
  await expect(head).toContainText('Playback speed');
  await expect(head.locator('[data-role="speed-value"]')).toHaveText('1×');

  // A Blok menu card: 10px corners, 10px air, 28px rows with 6px corners, 14px regular text.
  await expect(menu).toHaveCSS('border-radius', '10px');
  await expect(menu).toHaveCSS('padding', '10px');
  await expect(menu).toHaveCSS('font-size', '14px');
  await expect(menu).toHaveCSS('font-weight', '400');
  await expect(menu).toHaveCSS('backdrop-filter', 'none');
  await expect(loop).toHaveCSS('border-radius', '6px');
  await expect(loop).toHaveCSS('min-height', '28px');

  // The bar: 8px from the frame, a 36px bar with the large 10 corner, 28px buttons nested 4px in at 6, no glass.
  await settle();
  const frame = await box(media);

  // The bar springs up: wait until it has landed.
  await expect.poll(async () => frame.y + frame.height - ((await box(bar)).y + (await box(bar)).height)).toBeCloseTo(8, 0);
  const barBox = await box(bar);

  expect(barBox.x - frame.x).toBeCloseTo(8, 0);
  expect(frame.x + frame.width - (barBox.x + barBox.width)).toBeCloseTo(8, 0);
  expect(frame.y + frame.height - (barBox.y + barBox.height)).toBeCloseTo(8, 0);
  await expect(bar).toHaveCSS('border-radius', '10px');
  await expect(bar).toHaveCSS('backdrop-filter', 'none');
  await expect(gear).toHaveCSS('width', '28px');
  await expect(gear).toHaveCSS('border-radius', '6px');
  await expect(block.locator('[data-action="play-toggle"]')).toHaveCSS('width', '28px');
  await expect(block.locator('[data-action="play-toggle"]')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  // The frame itself is flat, with an image block's corners.
  await expect(media).toHaveCSS('border-radius', '10px');

  // The progress line stops 4px before the gear: its own 2px, and the bar's 2px gap.
  const seekBox = await box(block.locator('[data-role="seek-wrap"]'));
  const gearBox = await box(gear);

  expect(gearBox.x - (seekBox.x + seekBox.width)).toBeCloseTo(4, 0);

  // The card ends on the bar's right edge and sits 8px above it.
  const cardBox = await box(menu);

  expect(cardBox.width).toBeCloseTo(264, 0);
  expect(cardBox.x + cardBox.width).toBeCloseTo(barBox.x + barBox.width, 0);
  expect(barBox.y - (cardBox.y + cardBox.height)).toBeCloseTo(8, 0);

  // The wire is tucked under the label, and the value ends where the switch ends.
  const labelBox = await box(head.getByText('Playback speed', { exact: true }));
  const wireBox = await box(wire);
  const valueBox = await box(head.locator('[data-role="speed-value"]'));
  const switchBox = await box(loop.locator('[aria-hidden="true"]').last());

  expect(wireBox.x).toBeCloseTo(labelBox.x, 0);
  expect(valueBox.x + valueBox.width).toBeCloseTo(switchBox.x + switchBox.width, 0);
  expect(wireBox.x + wireBox.width).toBeCloseTo(switchBox.x + switchBox.width, 0);
  // The icons are true 20px drawings.
  const drawingHeight = await head.locator('[aria-hidden="true"]').first()
    .evaluate((icon) => icon.firstElementChild?.getBoundingClientRect().height ?? 0);

  expect(drawingHeight).toBeCloseTo(20, 0);

  const pegs = wire.locator('[data-role="peg"]');
  const bead = wire.locator('[data-role="peg-bead"]');
  const presets = menu.locator('[data-role="speed-presets"]').getByRole('button');

  // Five pegs. The wire ends at the first and last: each sits a bead's half-width (7px) in, with no tail past it.
  await expect(pegs).toHaveCount(5);
  expect(await centre(pegs.nth(0)) - wireBox.x).toBeCloseTo(7, 0);
  expect(wireBox.x + wireBox.width - await centre(pegs.nth(4))).toBeCloseTo(7, 0);
  await expect(wire.locator('[data-end]')).toHaveCount(0);
  await expect(presets).toHaveText(['0.25×', '0.5×', '1×', '1.5×', '2×']);
  for (const index of [0, 1, 2, 3, 4]) {
    expect(await centre(presets.nth(index))).toBeCloseTo(await centre(pegs.nth(index)), 0);
  }
  expect(await centre(bead)).toBeCloseTo(await centre(pegs.nth(2)), 0);

  // A longer translated label keeps to one line: the card widens, the row stays one row tall.
  const cardWidth = (): Promise<number> => menu.evaluate((element) => (element as HTMLElement).offsetWidth);
  const rowHeight = (): Promise<number> => head.evaluate((element) => (element as HTMLElement).offsetHeight);
  const oneRow = await rowHeight();

  await head.evaluate((element) => {
    const [label] = [...element.querySelectorAll('span')].filter((span) => span.children.length === 0);

    label.textContent = 'Скорость воспроизведения в этом проигрывателе';
  });
  expect(await rowHeight()).toBe(oneRow);
  expect(await cardWidth()).toBeGreaterThan(264);

  // The wider card keeps one width at every speed: the value reserves room for the widest.
  const wide = await cardWidth();

  for (const speed of ['0.25×', '2×', '1.5×', '1×']) {
    await menu.getByRole('button', { name: speed, exact: true }).click();
    await expect(head.locator('[data-role="speed-value"]')).toHaveText(speed);
    expect(await cardWidth()).toBe(wide);
  }
  await head.evaluate((element) => {
    const [label] = [...element.querySelectorAll('span')].filter((span) => span.children.length === 0);

    label.textContent = 'Playback speed';
  });
});

test('the settings card: the bead jumps from peg to peg, numbers set a speed, and Loop is the shared switch', async ({ page }) => {
  const { rate, menu, head, loop, wire, settle, box, centre } = await openSettingsCard(page);
  const pegs = wire.locator('[data-role="peg"]');
  const bead = wire.locator('[data-role="peg-bead"]');

  await settle();

  // A drag: the bead is never between two pegs, and the speed changes before the release.
  const line = await box(wire);
  const xAt = (share: number): number => line.x + 7 + share * (line.width - 14);
  const y = line.y + line.height / 2;

  await page.mouse.move(xAt(0.5), y);
  await page.mouse.down();
  await page.mouse.move(xAt(0.6), y, { steps: 4 });
  expect(await rate()).toBe(1);
  expect(await centre(bead)).toBeCloseTo(await centre(pegs.nth(2)), 0);
  await page.mouse.move(xAt(0.7), y, { steps: 4 });
  await expect.poll(rate).toBe(1.5);
  expect(await centre(bead)).toBeCloseTo(await centre(pegs.nth(3)), 0);
  await expect(head.locator('[data-role="speed-value"]')).toHaveText('1.5×');
  await page.mouse.move(xAt(1.3), y, { steps: 4 });
  await expect.poll(rate).toBe(2);
  await page.mouse.up();
  // It jumps: nothing on the wire is animated.
  await expect(bead).toHaveCSS('transition-duration', '0s');

  // A number under the wire sets that speed, and never looks selected.
  await menu.getByRole('button', { name: '0.5×', exact: true }).click();
  await expect.poll(rate).toBe(0.5);
  expect(await centre(bead)).toBeCloseTo(await centre(pegs.nth(1)), 0);
  await expect(menu.locator('[data-role="speed-presets"] [aria-pressed]')).toHaveCount(0);

  // The keyboard moves one peg at a time.
  await menu.getByRole('slider', { name: 'Playback speed', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(rate).toBe(1);

  // Loop is the shared switch: blue when on.
  const wasOn = (await loop.getAttribute('aria-checked')) === 'true';

  if (!wasOn) await loop.click();
  await expect(loop).toHaveAttribute('aria-checked', 'true');
  await expect(loop.locator('[aria-hidden="true"]').last()).toHaveCSS('background-color', 'rgb(35, 131, 226)');

  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('persists video data across save and reload', async ({ page }) => {
  await createBlok(page, {
    blocks: [{ type: 'video', data: { url: SAMPLE_VIDEO_URL, caption: 'My clip', alignment: 'center' } }],
  });

  const videoBlock = page.locator(VIDEO_BLOCK_SELECTOR);
  await expect(videoBlock).toHaveAttribute('data-state', 'rendered');
  await expect(videoBlock.getByTestId('video-player')).toHaveAttribute('src', SAMPLE_VIDEO_URL);

  const saved = await page.evaluate(async () => {
    const out = await window.blokInstance?.save?.();
    return out?.blocks?.[0];
  });
  expect(saved?.type).toBe('video');
  expect((saved?.data as { url?: string })?.url).toBe(SAMPLE_VIDEO_URL);
  expect((saved?.data as { caption?: string })?.caption).toBe('My clip');
});

test.describe('a narrow player (capsule)', () => {
  const figureOf = (page: Page) => page.locator(`${VIDEO_BLOCK_SELECTOR} [data-role="video-figure"]`);

  const playThenPause = async (page: Page): Promise<void> => {
    const block = page.locator(VIDEO_BLOCK_SELECTOR);

    await block.locator('[data-role="center-play"]').click();
    await expect(figureOf(page)).toHaveAttribute('data-played', 'true');
    await block.getByTestId('video-player').evaluate((el) => (el as HTMLVideoElement).pause());
  };

  test('keeps every control it shows inside the frame', async ({ page }) => {
    await createBlok(page, { blocks: [{ type: 'video', data: { url: unplayedVideoUrl(), width: 30 } }] });
    const block = page.locator(VIDEO_BLOCK_SELECTOR);

    await expect(block).toHaveAttribute('data-state', 'rendered');
    await expect(figureOf(page)).toHaveAttribute('data-capsule', '');
    await playThenPause(page);
    await page.mouse.move(0, 0);
    await block.getByTestId('video-player').hover({ position: { x: 20, y: 20 } });

    const capsule = block.locator('[data-role="seek-wrap"]');

    await expect.poll(() => capsule.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');

    const outside = await block.evaluate((root) => {
      const frame = root.querySelector('[data-role="video-media"]')?.getBoundingClientRect();

      if (!frame) return ['no frame'];
      const parts = [...root.querySelectorAll<HTMLElement>('[data-role="video-controls"] button, [data-role="seek-wrap"]')];

      return parts
        .filter((el) => el.closest('[data-role="playback-menu"]') === null && el.getClientRects().length > 0)
        .filter((el) => {
          const box = el.getBoundingClientRect();

          return box.left < frame.left || box.right > frame.right || box.top < frame.top || box.bottom > frame.bottom;
        })
        .map((el) => el.getAttribute('data-action') ?? el.getAttribute('data-role') ?? el.tagName);
    });

    expect(outside).toEqual([]);
    // The centre button steps aside for the capsule.
    await expect.poll(() => block.locator('[data-role="center-play"]').evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
  });

  test('never lays a resize handle over a control, at any width', async ({ page }) => {
    await createBlok(page, { blocks: [{ type: 'video', data: { url: unplayedVideoUrl(), width: 100, caption: 'A caption', captionVisible: true } }] });
    const block = page.locator(VIDEO_BLOCK_SELECTOR);

    await expect(block).toHaveAttribute('data-state', 'rendered');
    await playThenPause(page);

    const overlaps = await block.evaluate(async (root) => {
      const figure = root.querySelector<HTMLElement>('[data-role="video-figure"]');
      const bar = root.querySelector<HTMLElement>('[data-role="seek-wrap"]')?.parentElement;

      if (!figure || !bar) return ['no player'];
      // Every control up, as on hover, and each handle as large as its own hover makes it.
      const shown = document.createElement('style');

      bar.style.setProperty('opacity', '1', 'important');
      bar.style.setProperty('--blok-video-bar-on', '1', 'important');
      bar.style.setProperty('transform', 'none', 'important');
      shown.textContent = '[data-role="video-controls"] *{transition:none !important;animation:none !important}'
        + '[data-role="resize-handle"]{transition:none !important;opacity:1 !important;transform:translateY(-50%) scale(1.15) !important}';
      document.head.append(shown);
      const found: string[] = [];
      const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

      for (const width of [640, 520, 420, 400, 399, 340, 300, 261, 259, 222, 200, 181, 179, 150]) {
        figure.style.width = `${width}px`;
        await frame();
        const handles = [...root.querySelectorAll<HTMLElement>('[data-role="resize-handle"]')].map((el) => el.getBoundingClientRect());
        const parts = [bar, ...bar.querySelectorAll<HTMLElement>('button, [data-role="seek-wrap"]')]
          .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');

        const hit = parts.filter((part) => {
          const box = part.getBoundingClientRect();

          return box.width > 0 && box.height > 0 && handles.some((handle) => (
            handle.right > box.left && handle.left < box.right && handle.bottom > box.top && handle.top < box.bottom
          ));
        });

        found.push(...hit.map((part) => `${width}px: ${part.getAttribute('data-action') ?? part.getAttribute('data-role') ?? 'bar'}`));
      }
      shown.remove();

      return found;
    });

    expect(overlaps).toEqual([]);
  });

  test('seeks to where the capsule is pressed, and swells while held', async ({ page }) => {
    await createBlok(page, { blocks: [{ type: 'video', data: { url: unplayedVideoUrl(), width: 30 } }] });
    const block = page.locator(VIDEO_BLOCK_SELECTOR);
    const player = block.getByTestId('video-player');

    await expect(block).toHaveAttribute('data-state', 'rendered');
    await playThenPause(page);
    await page.mouse.move(0, 0);
    await player.hover({ position: { x: 20, y: 20 } });

    const capsule = block.locator('[data-role="seek-wrap"]');

    await expect.poll(() => capsule.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    await expect.poll(async () => (await capsule.boundingBox())?.height).toBe(36);

    const box = await capsule.boundingBox();

    if (!box) throw new Error('capsule has no box');
    const duration = await player.evaluate((el) => (el as HTMLVideoElement).duration);

    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
    await page.mouse.down();
    await expect.poll(() => player.evaluate((el) => (el as HTMLVideoElement).currentTime / (el as HTMLVideoElement).duration)).toBeGreaterThan(0.42);
    expect(await player.evaluate((el) => (el as HTMLVideoElement).currentTime)).toBeLessThan(duration * 0.58);
    await expect.poll(async () => (await capsule.boundingBox())?.height).toBe(44);
    await page.mouse.up();
    await expect.poll(async () => (await capsule.boundingBox())?.height).toBe(36);
  });

  test('a wide player keeps the full bar', async ({ page }) => {
    await createBlok(page, { blocks: [{ type: 'video', data: { url: SAMPLE_VIDEO_URL } }] });
    const block = page.locator(VIDEO_BLOCK_SELECTOR);

    await expect(block).toHaveAttribute('data-state', 'rendered');
    await expect(figureOf(page)).toHaveAttribute('data-tier', 'full');
    await expect(figureOf(page)).not.toHaveAttribute('data-capsule', /.*/);

    const bar = block.locator('[data-role="video-controls"] [data-action="play-toggle"]').locator('xpath=..');

    await expect(bar).toHaveCSS('display', 'flex');
    await expect(block.locator('[data-action="theater"]')).toHaveCSS('display', 'grid');
    // The folded-in view rows belong to the sheet: a wide player's card does not hold them.
    await expect(block.locator('[data-action="menu-theater"]')).toHaveCount(0);
  });

  const insideFrame = async (page: Page, role: string): Promise<boolean> => page.locator(VIDEO_BLOCK_SELECTOR).evaluate((root, wanted) => {
    const frame = root.querySelector('[data-role="video-media"]')?.getBoundingClientRect();
    const box = root.querySelector(`[data-role="${wanted}"]`)?.getBoundingClientRect();

    if (!frame || !box || box.width === 0) return false;

    return box.left >= frame.left - 0.5 && box.right <= frame.right + 0.5 && box.top >= frame.top - 0.5 && box.bottom <= frame.bottom + 0.5;
  }, role);

  const showControls = async (page: Page): Promise<void> => {
    const block = page.locator(VIDEO_BLOCK_SELECTOR);

    await expect(block).toHaveAttribute('data-state', 'rendered');
    await playThenPause(page);
    await page.mouse.move(0, 0);
    await block.getByTestId('video-player').hover({ position: { x: 20, y: 20 } });
    await expect.poll(() => block.locator('[data-role="seek-wrap"]').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  };

  test('opens the quick row where the capsule is, and keeps the corner card', async ({ page }) => {
    await createBlok(page, { blocks: [{ type: 'video', data: { url: unplayedVideoUrl(), width: 45 } }] });
    const block = page.locator(VIDEO_BLOCK_SELECTOR);
    const player = block.getByTestId('video-player');
    const capsule = block.locator('[data-role="seek-wrap"]');
    const gear = block.getByRole('button', { name: 'Settings' });
    const fullscreen = block.getByRole('button', { name: 'Full screen' });
    const mute = block.getByRole('button', { name: /^(Mute|Unmute)$/ });
    const opacityOf = (locator: typeof capsule): Promise<string> => locator.evaluate((el) => getComputedStyle(el).opacity);
    const box = async (locator: typeof capsule): Promise<{ x: number; y: number; width: number; height: number }> => {
      const found = await locator.boundingBox();

      if (!found) throw new Error('a part of the player has no box');

      return found;
    };
    // Opacity reaches 1 at 180ms, but the parts still ride a 420ms spring that overshoots.
    // Wait out every finite animation in the block; the player also holds endless ones.
    const settle = (): Promise<void> => block.evaluate(async (element) => {
      const finite = element.getAnimations({ subtree: true })
        .filter((animation) => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime)));

      await Promise.all(finite.map((animation) => animation.finished.catch(() => undefined)));
    });

    await showControls(page);
    await expect(figureOf(page)).toHaveAttribute('data-capsule', '');

    // The capsule is cut from the card: 10px corners, page fill, no glass.
    await expect(capsule).toHaveCSS('border-radius', '10px');
    await expect(capsule).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(capsule).toHaveCSS('backdrop-filter', 'none');

    // The corner is one card: three 28px buttons, 2px apart, 4px inside a card 8px from the frame.
    await expect(gear).toHaveCSS('width', '28px');
    await expect(gear).toHaveCSS('border-radius', '6px');
    await expect(gear).toHaveCSS('backdrop-filter', 'none');
    await expect.poll(async () => (await box(capsule)).height).toBeCloseTo(36, 0);
    await settle();

    const frame = await box(block.locator('[data-role="video-media"]'));
    const fsBox = await box(fullscreen);
    const muteBox = await box(mute);
    const gearBox = await box(gear);

    expect(frame.x + frame.width - (fsBox.x + fsBox.width)).toBeCloseTo(12, 0);
    expect(fsBox.y - frame.y).toBeCloseTo(12, 0);
    expect(fsBox.x - (muteBox.x + muteBox.width)).toBeCloseTo(2, 0);
    expect(muteBox.x - (gearBox.x + gearBox.width)).toBeCloseTo(2, 0);

    const capsuleBox = await box(capsule);

    await gear.click();

    const row = block.locator('[data-role="playback-menu"]');
    const tiles = block.locator('[data-role="menu-tiles"]');

    // No sheet over the picture: the row takes the capsule's place, exactly.
    await expect(tiles).toBeVisible();
    await settle();

    const rowBox = await box(row);

    expect(rowBox.x).toBeCloseTo(capsuleBox.x, 0);
    expect(rowBox.y).toBeCloseTo(capsuleBox.y, 0);
    expect(rowBox.width).toBeCloseTo(capsuleBox.width, 0);
    expect(rowBox.height).toBeCloseTo(36, 0);
    expect(await insideFrame(page, 'playback-menu')).toBe(true);
    await expect(block.locator('[data-action="open-speed"]')).toHaveCount(0);

    // The capsule steps out; the corner card stays up.
    await expect.poll(() => opacityOf(capsule)).toBe('0');
    expect(await opacityOf(gear)).toBe('1');
    expect(await opacityOf(fullscreen)).toBe('1');

    // One line of 28px tiles. Sound is not one of them here: the corner has the mute button.
    const speed = tiles.getByRole('button', { name: 'Playback speed', exact: true });
    const loop = tiles.getByRole('switch', { name: 'Loop', exact: true });

    await expect(speed).toHaveText('1×');
    await expect(speed).toHaveCSS('height', '28px');
    await expect(tiles.getByRole('switch', { name: /^(Mute|Unmute)$/ })).toBeHidden();
    await expect(tiles.getByRole('button', { name: 'Theater mode', exact: true })).toBeVisible();
    expect((await box(speed)).y).toBeCloseTo((await box(loop)).y, 0);

    // A press on the speed tile steps one speed up, and the row stays.
    await speed.click();
    expect(await player.evaluate((el) => (el as HTMLVideoElement).playbackRate)).toBe(1.5);
    await expect(speed).toHaveText('1.5×');
    await expect(tiles).toBeVisible();

    // Loop on: the same ink as the tile beside it, on a faint neutral fill. Never a colour.
    if ((await loop.getAttribute('aria-checked')) !== 'true') await loop.click();
    await expect(loop).toHaveAttribute('aria-checked', 'true');
    await page.mouse.move(0, 0);
    await player.hover({ position: { x: 20, y: 20 } });
    expect(await loop.evaluate((el) => getComputedStyle(el).color)).toBe(await speed.evaluate((el) => getComputedStyle(el).color));

    const [red, green, blue, alpha] = await loop.evaluate((el) => (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) ?? []).map(Number));

    expect(alpha).toBeLessThan(0.2);
    expect(Math.abs(red - blue)).toBeLessThan(20);
    expect(Math.abs(green - blue)).toBeLessThan(20);

    await tiles.getByRole('button', { name: 'Close' }).click();
    await expect(tiles).toBeHidden();
    await expect.poll(() => opacityOf(capsule)).toBe('1');
  });

  // A hidden capsule hangs below the frame. If the frame can scroll, focus (or any
  // scrollIntoView) scrolls it to show the capsule, and the picture stays shifted up.
  test('keeps the picture in place when a hidden capsule control takes focus', async ({ page }) => {
    await createBlok(page, { blocks: [{ type: 'video', data: { url: unplayedVideoUrl(), width: 45 } }] });
    const block = page.locator(VIDEO_BLOCK_SELECTOR);

    await expect(block).toHaveAttribute('data-state', 'rendered');
    await expect(figureOf(page)).toHaveAttribute('data-capsule', '');
    await playThenPause(page);
    await page.mouse.move(0, 0);
    await expect.poll(() => block.locator('[data-role="seek-wrap"]').evaluate((el) => getComputedStyle(el).opacity)).toBe('0');

    await block.getByRole('slider', { name: 'Seek' }).focus();

    const offset = await block.evaluate((root) => {
      const frame = root.querySelector('[data-role="video-media"]')?.getBoundingClientRect();
      const video = root.querySelector('video')?.getBoundingClientRect();

      return frame && video ? video.top - frame.top : null;
    });

    expect(offset).toBe(0);
    await expect(block.getByRole('slider', { name: 'Seek' })).toBeFocused();
  });

  test('keeps the three dots on the smallest player and carries sound in the tiles', async ({ page }) => {
    await createBlok(page, { blocks: [{ type: 'video', data: { url: unplayedVideoUrl(), width: 20 } }] });
    const block = page.locator(VIDEO_BLOCK_SELECTOR);
    const player = block.getByTestId('video-player');

    await showControls(page);
    await expect(figureOf(page)).toHaveAttribute('data-tier', 'tiny');
    await expect(block.locator('[data-action="mute-toggle"]')).toBeHidden();
    await block.getByRole('button', { name: 'Settings' }).click();

    const tiles = block.locator('[data-role="menu-tiles"]');

    await expect(tiles).toBeVisible();
    await expect(block.locator('[data-action="open-speed"]')).toHaveCount(0);
    expect(await insideFrame(page, 'menu-tiles')).toBe(true);

    const muted = await player.evaluate((el) => (el as HTMLVideoElement).muted);

    await tiles.getByRole('switch', { name: /Mute|Unmute/ }).click();
    expect(await player.evaluate((el) => (el as HTMLVideoElement).muted)).toBe(!muted);

    await tiles.getByRole('button', { name: 'Close' }).click();
    await expect(tiles).toBeHidden();
  });

  test('pops the play button on a short player, where the centre flash has no room', async ({ page }) => {
    await createBlok(page, { blocks: [{ type: 'video', data: { url: unplayedVideoUrl(), width: 20 } }] });
    const block = page.locator(VIDEO_BLOCK_SELECTOR);

    await showControls(page);
    await expect(figureOf(page)).toHaveAttribute('data-flash', 'pop');
    await block.getByTestId('video-player').click({ position: { x: 20, y: 20 } });

    await expect(block.locator('[data-role="play-burst"]')).toBeHidden();
    await expect(block.locator('[data-action="play-toggle"]')).toHaveClass(/is-pop/);
    await expect(block.locator('[data-action="play-toggle"]')).not.toHaveClass(/is-pop/);
  });

  test('a wide player has no centre flash, and keeps the floating card', async ({ page }) => {
    await createBlok(page, { blocks: [{ type: 'video', data: { url: unplayedVideoUrl() } }] });
    const block = page.locator(VIDEO_BLOCK_SELECTOR);

    await expect(block).toHaveAttribute('data-state', 'rendered');
    await playThenPause(page);
    await page.mouse.move(0, 0);
    await block.getByTestId('video-player').hover({ position: { x: 20, y: 20 } });
    await expect(figureOf(page)).not.toHaveAttribute('data-flash', /.*/);

    // Starting playback: the centre button leaves, and no second disc flashes in its place.
    await block.getByTestId('video-player').click({ position: { x: 20, y: 20 } });
    await expect(block.locator('[data-role="play-burst"]')).not.toHaveClass(/is-active/);
    await expect(block.locator('[data-role="center-play"]')).toBeHidden();

    // The bar is up while it plays.
    await block.getByRole('button', { name: 'Settings' }).click();
    await expect(block.locator('[data-role="playback-menu"]')).toBeVisible();
    await expect(block.locator('[data-role="menu-sheet"]')).toBeHidden();
    await expect(block.locator('[data-role="menu-tiles"]')).toBeHidden();
  });
});

// r12-notion item 4: Notion eases each width step over 0.2s while a side handle is held. A change made by the
// gesture's first pointermove jumps in one frame; the release drops the transition.
const resizeEaseCheck = async (page: Page, figure: Locator): Promise<void> => {
  await figure.hover();
  const handle = figure.locator('[data-role="resize-handle"][data-edge="right"]').first();
  const box = await handle.boundingBox();

  if (!box) {
    throw new Error('no handle box');
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const widthNextFrame = (): Promise<number> => figure.evaluate((el) => new Promise<number>((resolve) => {
    requestAnimationFrame(() => resolve(el.getBoundingClientRect().width));
  }));
  const settled = (): Promise<number> => figure.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));

    return el.getBoundingClientRect().width;
  });
  const transition = (): Promise<string> => figure.evaluate((el) => `${getComputedStyle(el).transitionProperty} ${getComputedStyle(el).transitionDuration} ${getComputedStyle(el).transitionTimingFunction}`);
  const start = await figure.evaluate((el) => el.getBoundingClientRect().width);

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y);
  const firstFrame = await widthNextFrame();
  const first = await settled();

  expect(first).toBeLessThan(start - 1);
  expect(Math.abs(firstFrame - first)).toBeLessThan(0.5);

  await page.mouse.move(x - 100, y);
  const nextFrame = await widthNextFrame();

  expect(await transition()).toBe('width 0.2s ease');
  const second = await settled();

  expect(second).toBeLessThan(first - 1);
  expect(nextFrame).toBeGreaterThan(second + 1);
  await page.mouse.up();
  expect(await transition()).toBe('all 0s ease');
};

test('a side resize of a video jumps on its first move and eases each later step over 0.2s, as Notion', async ({ page }) => {
  await createBlok(page, { blocks: [{ type: 'video', data: { url: SAMPLE_VIDEO_URL } }] });
  const block = page.locator(VIDEO_BLOCK_SELECTOR);

  await expect(block).toHaveAttribute('data-state', 'rendered');
  await block.getByTestId('video-player').hover({ position: { x: 20, y: 20 } });
  await resizeEaseCheck(page, block.locator('[data-role="video-figure"]'));
});

test.describe('resizing a video down', () => {
  const dragToSmallest = async (page: Page): Promise<{ width: number; height: number }> => {
    const block = page.locator(VIDEO_BLOCK_SELECTOR);
    const frame = block.locator('[data-role="video-media"]');

    await expect(block).toHaveAttribute('data-state', 'rendered');
    await block.getByTestId('video-player').hover({ position: { x: 20, y: 20 } });

    const handle = block.locator('[data-role="resize-handle"][data-edge="right"]');
    const box = await handle.boundingBox();

    if (!box) throw new Error('handle has no box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(0, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    // Each width step eases over 0.2s, as Notion; the last one may still run after the release.
    await block.locator('[data-role="video-figure"]').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));

    const size = await frame.boundingBox();

    if (!size) throw new Error('frame has no box');

    return { width: size.width, height: size.height };
  };

  test('a 16:9 video stops at Notion\'s 80px width floor (~45px tall)', async ({ page }) => {
    await createBlok(page, { blocks: [{ type: 'video', data: { url: SAMPLE_VIDEO_URL } }] });

    const { width, height } = await dragToSmallest(page);

    // Notion's video floor is an 80px player (96px block box); 16:9 at 80px is ~45px tall.
    expect(width).toBeGreaterThan(76);
    expect(width).toBeLessThan(90);
    expect(height).toBeGreaterThan(42);
    expect(height).toBeLessThan(52);
  });

  test('a portrait video stops at Notion\'s 80px width floor', async ({ page }) => {
    // 90x160. The block takes its shape from the file itself, so the sample will not do.
    const portraitUrl = new URL('/portrait-fixture.webm', TEST_PAGE_URL).href;

    await page.route(portraitUrl, (route) => route.fulfill({
      path: join(process.cwd(), 'test/playwright/fixtures/video/portrait.webm'),
      contentType: 'video/webm',
    }));
    await createBlok(page, { blocks: [{ type: 'video', data: { url: portraitUrl, aspectRatio: '9 / 16' } }] });
    await page.locator(VIDEO_BLOCK_SELECTOR).getByTestId('video-player').evaluate((el) => new Promise<void>((resolve) => {
      const video = el as HTMLVideoElement;

      video.preload = 'metadata';
      if (video.readyState >= 1) resolve();
      else video.addEventListener('loadedmetadata', () => resolve(), { once: true });
      video.load();
    }));

    const { width, height } = await dragToSmallest(page);

    expect(width).toBeGreaterThan(76);
    expect(width).toBeLessThan(90);
    expect(height).toBeGreaterThan(135);
  });
});

test.describe('read-only right-click menu', () => {
  const openReadOnly = async (page: Page): Promise<void> => {
    await resetBlok(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await page.evaluate(async ({ holder, url }) => {
      const blok = new window.Blok({ holder, readOnly: true, data: { blocks: [{ type: 'video', data: { url } }] } });

      window.blokInstance = blok;
      await blok.isReady;
    }, { holder: HOLDER_ID, url: SAMPLE_VIDEO_URL });
    const player = page.getByTestId('video-player');

    await expect(player).toBeVisible();
    // The picture's box settles once the clip's size is known.
    await expect.poll(() => player.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(1);
  };
  // offsetWidth/offsetHeight ignore the open animation's scale.
  const size = (card: Locator): Promise<{ width: number; height: number }> => card.evaluate((el: HTMLElement) => ({ width: el.offsetWidth, height: el.offsetHeight }));

  test('opens where the pointer is, at its menu width table width, and spills past a short picture instead of clipping', async ({ page }) => {
    await openReadOnly(page);
    const video = page.getByTestId('video-player');

    await video.click({ button: 'right', position: { x: 40, y: 30 } });
    const card = page.getByRole('menu');

    await expect(card).toBeVisible();
    const v = await video.boundingBox();
    const c = await card.boundingBox();

    expect(v).not.toBeNull();
    expect(c).not.toBeNull();
    if (v === null || c === null) return;
    // The card grows from its corner under the pointer, so that corner holds still while it opens.
    expect(Math.abs(c.x - v.x - 40)).toBeLessThanOrEqual(1);
    expect(Math.abs(c.y - v.y - 30)).toBeLessThanOrEqual(1);
    expect((await size(card)).width).toBe(menuWidth('video-context-menu'));
  });

  test('flips to the pointer\'s left and above it near the picture\'s far corner', async ({ page }) => {
    await openReadOnly(page);
    const video = page.getByTestId('video-player');
    const v = await video.boundingBox();

    expect(v).not.toBeNull();
    if (v === null) return;
    const x = v.width - 20;
    const y = v.height - 20;

    await video.click({ button: 'right', position: { x, y } });
    const card = page.getByRole('menu');

    await expect(card).toBeVisible();
    const c = await card.boundingBox();

    expect(c).not.toBeNull();
    if (c === null) return;
    expect(Math.abs(c.x + c.width - v.x - x)).toBeLessThanOrEqual(1);
    expect(Math.abs(c.y + c.height - v.y - y)).toBeLessThanOrEqual(1);
  });

  test('statistics open in the same card, which grows to fit them and shrinks back', async ({ page }) => {
    await openReadOnly(page);
    await page.getByTestId('video-player').click({ button: 'right', position: { x: 40, y: 30 } });
    const card = page.getByRole('menu');
    await expect(card).toBeVisible();
    const before = (await size(card)).height;

    await card.getByRole('menuitem', { name: 'Playback statistics' }).click();
    await expect(card.getByRole('group', { name: 'Playback statistics' })).toBeVisible();
    await expect(card.getByText('640 × 360')).toBeVisible();
    await expect.poll(async () => (await size(card)).height).toBeGreaterThan(before + 40);

    await card.getByRole('menuitem', { name: 'Back' }).click();
    await expect.poll(async () => (await size(card)).height).toBe(before);
    await expect(card.getByRole('menuitem', { name: 'Copy link at 0:00' })).toBeVisible();
  });

  test('copying says Copied, then the card closes', async ({ page }) => {
    await openReadOnly(page);
    await page.evaluate(() => {
      const copied: string[] = [];

      (window as unknown as { copied: string[] }).copied = copied;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text: string) => { copied.push(text);

        return Promise.resolve();
      } } });
    });
    await page.getByTestId('video-player').click({ button: 'right', position: { x: 40, y: 30 } });
    const card = page.getByRole('menu');

    await card.getByRole('menuitem', { name: 'Copy link', exact: true }).click();
    await expect(card.getByText('Copied')).toBeVisible();
    await expect(card).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { copied: string[] }).copied)).toEqual([SAMPLE_VIDEO_URL]);
  });
});
