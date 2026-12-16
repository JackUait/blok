// test/playwright/tests/tools/audio.spec.ts

import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const SETTINGS_BUTTON_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-testid="settings-toggler"]`;

const HOLDER_ID = 'blok';
const AUDIO_BLOCK_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="audio"]`;
const FIXTURE_PATH = join(process.cwd(), 'test/playwright/fixtures/audio/sample.mp3');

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

const createBlok = async (page: Page): Promise<void> => {
  await resetBlok(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(
    async ({ holder }) => {
      const blok = new window.Blok({ holder });
      window.blokInstance = blok;
      await blok.isReady;
    },
    { holder: HOLDER_ID }
  );
};

/** Insert an audio block via the slash menu. */
const insertAudioBlock = async (page: Page): Promise<void> => {
  const defaultParagraph = page.locator(
    `${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"] [contenteditable]`
  );
  await defaultParagraph.click();
  await page.keyboard.type('/audio', { delay: 50 });
  const menuItem = page.locator('[data-blok-item-name="audio"]');
  await expect(menuItem).toBeVisible();
  await menuItem.click();
  await expect(page.locator(AUDIO_BLOCK_SELECTOR)).toBeVisible();
};

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

// ---------------------------------------------------------------------------
// 1. Insert — empty state
// ---------------------------------------------------------------------------
test('inserts an audio block via the slash menu and shows the empty state', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);
  await expect(audioBlock).toBeVisible();

  // Empty state exposes the file input for upload.
  await expect(audioBlock.getByTestId('file-input')).toBeAttached();
});

// ---------------------------------------------------------------------------
// 2. Upload — media + controls appear
// ---------------------------------------------------------------------------
test('uploads an audio file and renders the player with controls', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);

  // Upload the fixture MP3 via the hidden file input.
  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);

  // The <audio> element and controls bar must appear.
  // The <audio> element is typically hidden via CSS (no visual chrome) — use toBeAttached.
  await expect(audioBlock.locator('[data-role="audio-media"]')).toBeAttached();
  await expect(audioBlock.locator('[data-role="audio-controls"]')).toBeVisible();

  // Verify the audio src is a blob URL (created by URL.createObjectURL fallback).
  await expect(audioBlock.locator('[data-role="audio-media"]')).toHaveAttribute('src', /^blob:/);
});

// ---------------------------------------------------------------------------
// 3. Play — button toggles to pause affordance
// ---------------------------------------------------------------------------
test('clicking the play button flips it to a pause affordance', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);
  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);

  const controls = audioBlock.locator('[data-role="audio-controls"]');
  await expect(controls).toBeVisible();

  const playBtn = audioBlock.locator('[data-role="audio-play"]');
  await expect(playBtn).toBeVisible();

  // Before play: aria-label is "Play".
  await expect(playBtn).toHaveAttribute('aria-label', 'Play');

  // Wait for media metadata to load so that play() is more likely to succeed.
  await expect.poll(
    () => page.evaluate(() => {
      const audio = document.querySelector<HTMLAudioElement>('[data-role="audio-media"]');
      return audio ? audio.readyState : 0;
    }),
    { timeout: 10_000 }
  ).toBeGreaterThanOrEqual(1); // HAVE_METADATA

  // Click the play button — this is a real trusted user gesture so headless
  // Chromium permits media.play(). The controls wire up an 'onPlay' listener
  // on the media element that calls setPlaying(true), which synchronously:
  //   • sets figure[data-playing]="true"
  //   • sets playToggle[aria-label]="Pause"
  await playBtn.click();

  // Assert the UI flipped via web-first auto-waiting (no fixed sleeps).
  await expect(playBtn).toHaveAttribute('aria-label', 'Pause');
  await expect(audioBlock.locator('[data-role="audio-figure"]')).toHaveAttribute('data-playing', 'true');
});

// ---------------------------------------------------------------------------
// 4. Seek — clicking the waveform canvas advances currentTime and the readout
// ---------------------------------------------------------------------------
test('seeking via the waveform canvas advances the time readout', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);
  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);

  const controls = audioBlock.locator('[data-role="audio-controls"]');
  await expect(controls).toBeVisible();

  const timeEl = audioBlock.locator('[data-role="audio-time"]');
  await expect(timeEl).toBeVisible();

  // The waveform canvas seek handler (pointerdown) only sets currentTime when
  // media.duration is finite. Wait for loadedmetadata so duration is available.
  await expect.poll(
    () => page.evaluate(() => {
      const audio = document.querySelector<HTMLAudioElement>('[data-role="audio-media"]');
      return audio ? audio.duration : 0;
    }),
    { timeout: 10_000 }
  ).toBeGreaterThan(0);

  // Locate the waveform canvas and get its bounding box.
  const canvas = audioBlock.locator('[data-role="audio-waveform-canvas"]');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Canvas bounding box not available');

  // Click near the horizontal center of the canvas (~50% position).
  // This dispatches a real pointerdown event that the waveform handler uses to
  // compute: currentTime = ratio * duration  →  ~4s for an 8s fixture.
  await canvas.click({ position: { x: Math.round(box.width / 2), y: Math.round(box.height / 2) } });

  // Assert currentTime advanced beyond 0.
  await expect.poll(
    () => page.evaluate(() => {
      const audio = document.querySelector<HTMLAudioElement>('[data-role="audio-media"]');
      return audio ? audio.currentTime : 0;
    }),
    { timeout: 5_000 }
  ).toBeGreaterThan(0);

  // Assert the time readout no longer shows "0:00" — it should display something
  // like "00:03" or "00:04" (center of an 8s track).
  await expect(timeEl).not.toContainText('0:00 / 0:00');
});

// ---------------------------------------------------------------------------
// 5. Regression — the volume slider and time readout must NOT inherit the
//    generic 30×30 pill-button styling. The control bar's button rule was once
//    written as `.blok-audio-controls [data-role]`, which also matched the
//    volume <input data-role="audio-volume"> and the time <span data-role=
//    "audio-time"> — rendering the volume as a fat 30px pill toggle and
//    squashing the time text into a 30px grid box. Scoping the rule to
//    `button[data-role]` is what keeps these slim/natural.
// ---------------------------------------------------------------------------
test('volume slider and time readout do not inherit pill-button sizing', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);
  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);

  await expect(audioBlock.locator('[data-role="audio-controls"]')).toBeVisible();

  const metrics = await audioBlock.evaluate((root) => {
    const read = (selector: string): { height: number; width: number; display: string } => {
      const el = root.querySelector(selector);
      if (!el) throw new Error(`missing ${selector}`);
      const cs = getComputedStyle(el);
      return { height: parseFloat(cs.height), width: parseFloat(cs.width), display: cs.display };
    };
    return {
      volume: read('[data-role="audio-volume"]'),
      time: read('[data-role="audio-time"]'),
    };
  });

  // The volume slider is a slim track, not a 30px circular pill.
  expect(metrics.volume.height).toBeLessThan(12);
  expect(metrics.volume.display).not.toBe('grid');

  // The time readout is a free-flowing text span wide enough for "MM:SS / MM:SS",
  // not a 30px square button box.
  expect(metrics.time.display).not.toBe('grid');
  expect(metrics.time.width).toBeGreaterThan(40);
});

// ---------------------------------------------------------------------------
// 6. Cover — set from URL
// ---------------------------------------------------------------------------
test('user can set a cover image from a URL', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);

  // Upload sample audio so the player renders (cover area appears once rendered).
  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);
  await expect(audioBlock.locator('[data-role="audio-controls"]')).toBeVisible();

  // Hover the cover area to reveal the change-cover overlay button.
  const cover = audioBlock.locator('[data-role="audio-cover"]');
  await cover.hover();

  // Click the change-cover button.
  const changeBtn = audioBlock.locator('[data-role="audio-cover-change"]');
  await expect(changeBtn).toBeVisible();
  await changeBtn.click();

  // The picker dialog is promoted to the CSS top layer (appended to document.body)
  // — locate it at the page level, NOT scoped inside the audio block selector.
  const picker = page.locator('[data-role="audio-cover-picker"]');
  await expect(picker).toBeVisible();

  // "From a link" swaps the buttons for the link field. It must be visible:
  // a 2px-wide picker would make it unreachable.
  await picker.getByRole('button', { name: 'From a link' }).click();
  await expect(picker.getByRole('textbox')).toBeVisible();

  // Fill the URL and submit with real interactions.
  await picker.getByRole('textbox').fill('https://example.com/cover.jpg');
  await picker.getByRole('button', { name: 'Add' }).click();

  // The cover img must appear with the submitted src.
  const coverImg = page.locator(`${AUDIO_BLOCK_SELECTOR} [data-role="audio-cover"] img`);
  await expect(coverImg).toBeAttached();
  await expect(coverImg).toHaveAttribute('src', 'https://example.com/cover.jpg');
});

test('cover picker paints the solid popover surface (no white canvas)', async ({ page }) => {
  await createBlok(page);

  // Force dark theme on the document root so the body-level top-layer picker
  // resolves dark tokens — the exact condition under which it used to render the
  // UA white [popover] canvas behind its translucent card.
  await page.evaluate(() => document.documentElement.setAttribute('data-blok-theme', 'dark'));

  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);
  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);
  await expect(audioBlock.locator('[data-role="audio-controls"]')).toBeVisible();

  const cover = audioBlock.locator('[data-role="audio-cover"]');
  await cover.hover();
  const changeBtn = audioBlock.locator('[data-role="audio-cover-change"]');
  await expect(changeBtn).toBeVisible();
  await changeBtn.click();

  const picker = page.locator('[data-role="audio-cover-picker"]');
  await expect(picker).toBeVisible();

  // The picker must paint the solid dark popover surface, so the dark theme's
  // translucent card layers over dark, never the UA white [popover] canvas the
  // top-layer reset leaves unset.
  const surfaces = await picker.evaluate((pick) => {
    const probe = document.createElement('div');

    probe.style.backgroundColor = 'var(--blok-popover-fill)';
    pick.appendChild(probe);
    const token = getComputedStyle(probe).backgroundColor;

    probe.remove();

    return { picker: getComputedStyle(pick).backgroundColor, token };
  });
  expect(surfaces.picker).toBe(surfaces.token);
  // Guard the specific regression: a white [popover] canvas behind the card.
  expect(surfaces.picker).not.toBe('rgb(255, 255, 255)');
});

test('cover picker subtree uses border-box, though it lives outside the editor', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);
  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);
  await expect(audioBlock.locator('[data-role="audio-controls"]')).toBeVisible();

  await audioBlock.locator('[data-role="audio-cover"]').hover();
  await audioBlock.locator('[data-role="audio-cover-change"]').click();

  const picker = page.locator('[data-role="audio-cover-picker"]');
  await expect(picker).toBeVisible();

  // The picker is appended to document.body, outside blok's scoped border-box
  // reset. Content-box would add the padding on top of the well's set size.
  const boxes = await picker.evaluate((root) => ({
    dialog: getComputedStyle(root).boxSizing,
    surface: getComputedStyle(root.querySelector('[data-role="ink-well-surface"]') ?? root).boxSizing,
    link: getComputedStyle(root.querySelector('input[type="url"]') ?? root).boxSizing,
  }));
  expect(boxes).toEqual({ dialog: 'border-box', surface: 'border-box', link: 'border-box' });
});

test('the ink well takes a picture: it opens onto it, then the cover lands on the player', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);
  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);
  await expect(audioBlock.locator('[data-role="audio-controls"]')).toBeVisible();

  await audioBlock.locator('[data-role="audio-cover"]').hover();
  await audioBlock.locator('[data-role="audio-cover-change"]').click();

  const picker = page.locator('[data-role="audio-cover-picker"]');
  const well = picker.locator('[data-role="ink-well"]');
  const coverImg = audioBlock.locator('[data-role="audio-cover"] img');

  // One surface: the well, Choose file and From a link, with no tabs.
  await expect(well).toBeVisible();
  await expect(picker.getByRole('button', { name: 'Choose file' })).toBeVisible();
  await expect(picker.getByRole('button', { name: 'From a link' })).toBeVisible();
  await expect(picker.getByRole('tab')).toHaveCount(0);

  // Layout size, not the painted box: the picker is still scaling in.
  expect(await well.evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetHeight])).toEqual([148, 148]);

  // The drop is drawn: the middle of the well is ink, its corner is paper.
  const pixel = (x: number, y: number): Promise<number[]> => well.locator('[data-role="ink-well-canvas"]').evaluate((canvas: HTMLCanvasElement, at) => {
    const scale = canvas.width / canvas.clientWidth;

    return Array.from(canvas.getContext('2d')?.getImageData(Math.round(at.x * scale), Math.round(at.y * scale), 1, 1).data ?? []);
  }, { x, y });

  await expect.poll(async () => (await pixel(74, 74))[3]).toBe(255);
  expect((await pixel(6, 6))[3]).toBe(0);

  await picker.getByTestId('file-input').setInputFiles(join(process.cwd(), 'test/playwright/fixtures/image/photo.jpg'));

  // The well fills corner to corner, with ink and then with the picture.
  await expect.poll(async () => (await pixel(6, 6))[3]).toBe(255);
  // Still open while it shows the picture; the cover is not swapped under it.
  await expect(picker).toBeVisible();

  await expect(coverImg).toBeAttached();
  await expect(picker).toHaveCount(0);
});

test('the ink well picker widens so both buttons stay on one line', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);
  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);
  await expect(audioBlock.locator('[data-role="audio-controls"]')).toBeVisible();

  await audioBlock.locator('[data-role="audio-cover"]').hover();
  await audioBlock.locator('[data-role="audio-cover-change"]').click();

  const picker = page.locator('[data-role="audio-cover-picker"]');
  const choose = picker.getByRole('button', { name: 'Choose file' });
  const fromLink = picker.locator('[data-action="from-link"]');
  const tops = async (): Promise<number[]> => [
    await choose.evaluate((el: HTMLElement) => el.offsetTop),
    await fromLink.evaluate((el: HTMLElement) => el.offsetTop),
  ];
  const width = (): Promise<number> => picker.evaluate((el: HTMLElement) => el.offsetWidth);
  const setLinkLabel = (text: string): Promise<void> => fromLink.evaluate((el, value) => {
    const label = el.querySelector('span:last-child');

    if (label) label.textContent = value;
  }, text);

  await expect(choose).toBeVisible();
  // How wide the English buttons are depends on the system font, so only the floor is fixed here.
  expect(await width()).toBeGreaterThanOrEqual(440);
  expect(new Set(await tops()).size).toBe(1);

  // Short labels: the picker keeps its 440px floor.
  await setLinkLabel('Link');
  expect(await width()).toBe(440);

  // A language with long labels: the picker grows, the buttons do not wrap or clip.
  await setLinkLabel('From a link somewhere on the internet');

  expect(await width()).toBeGreaterThan(440);
  expect(new Set(await tops()).size).toBe(1);
  const fits = await picker.evaluate((root) => {
    const box = root.getBoundingClientRect();
    const button = root.querySelector('[data-action="from-link"]')?.getBoundingClientRect();

    return button !== undefined && button.right <= box.right;
  });
  expect(fits).toBe(true);
  // The sentence wraps inside the picker; it never sets the width.
  expect(await picker.evaluate((root) => root.scrollWidth <= root.clientWidth)).toBe(true);
});

test('cover picker animates in when opened', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);
  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);
  await expect(audioBlock.locator('[data-role="audio-controls"]')).toBeVisible();

  const cover = audioBlock.locator('[data-role="audio-cover"]');
  await cover.hover();
  const changeBtn = audioBlock.locator('[data-role="audio-cover-change"]');
  await expect(changeBtn).toBeVisible();
  await changeBtn.click();

  const picker = page.locator('[data-role="audio-cover-picker"]');
  await expect(picker).toBeVisible();

  // The entrance keyframes are a declared CSS property, so they persist in the
  // computed style after the animation settles — the assertion is deterministic.
  const animName = await picker.evaluate((el) => getComputedStyle(el).animationName);
  expect(animName).toBe('blok-audio-cover-picker-in');
});

// ---------------------------------------------------------------------------
// 7. Cover — remove via block settings restores the ink drop
// ---------------------------------------------------------------------------
test('user can remove a cover and the ink drop returns', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);

  // Upload sample audio so the player renders.
  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);
  await expect(audioBlock.locator('[data-role="audio-controls"]')).toBeVisible();

  // Set a cover via URL (reuse the same flow as the test above).
  const cover = audioBlock.locator('[data-role="audio-cover"]');
  await cover.hover();
  const changeBtn = audioBlock.locator('[data-role="audio-cover-change"]');
  await expect(changeBtn).toBeVisible();
  await changeBtn.click();

  const picker2 = page.locator('[data-role="audio-cover-picker"]');
  await expect(picker2).toBeVisible();
  await picker2.getByRole('button', { name: 'From a link' }).click();
  await picker2.getByRole('textbox').fill('https://example.com/cover.jpg');
  await picker2.getByRole('button', { name: 'Add' }).click();

  // Confirm cover img is set before removing it.
  const coverImg = page.locator(`${AUDIO_BLOCK_SELECTOR} [data-role="audio-cover"] img`);
  await expect(coverImg).toBeAttached();

  // Open block settings — hover the block first so the settings toggler appears.
  await audioBlock.hover();
  const settingsBtn = page.locator(SETTINGS_BUTTON_SELECTOR);
  await expect(settingsBtn).toBeVisible();
  await settingsBtn.click();
  // Blok's own audio rows sit under More options (selection lab RULES M7).
  await page.locator('[data-blok-item-name="more-options"]').click();

  // Click the "Remove cover" settings item.
  const removeItem = page.locator('[data-blok-item-name="audio-cover-remove"]');
  await expect(removeItem).toBeVisible();
  await removeItem.click();

  // The img must be gone and the ink drop must return.
  await expect(page.locator(`${AUDIO_BLOCK_SELECTOR} [data-role="audio-cover"] img`)).toHaveCount(0);
  await expect(page.locator(`${AUDIO_BLOCK_SELECTOR} [data-role="audio-cover-ink"]`)).toBeVisible();
});

test('the Compact setting hides the ridgeline and brings it back', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);
  const ridgeline = audioBlock.locator('[data-role="audio-waveform-canvas"]');
  const compactItem = page.locator('[data-blok-item-name="audio-compact"]');
  const openSettings = async (): Promise<void> => {
    await audioBlock.hover();
    await page.locator(SETTINGS_BUTTON_SELECTOR).click();
    await page.locator('[data-blok-item-name="more-options"]').click();
    await expect(compactItem).toBeVisible();
  };

  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);
  await expect(ridgeline).toBeVisible();

  await openSettings();
  await compactItem.click();

  await expect(ridgeline).toHaveCount(0);
  await expect(audioBlock).toHaveAttribute('data-compact', 'on');
  await expect(audioBlock.locator('[data-role="audio-seek"]')).toBeVisible();
  await expect.poll(async () => {
    const saved = await page.evaluate(async () => window.blokInstance?.save());

    return saved?.blocks.find((block) => block.type === 'audio')?.data.compact;
  }).toBe(true);

  await openSettings();
  await compactItem.click();

  await expect(ridgeline).toBeVisible();
  await expect(audioBlock).toHaveAttribute('data-compact', 'off');
});

test('the compact player is one row: cover, play, title, then a wire that seeks', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);
  const compactItem = page.locator('[data-blok-item-name="audio-compact"]');
  const part = (role: string): Locator => audioBlock.locator(`[data-role="${role}"]`);
  const middleOf = async (role: string): Promise<{ x: number; y: number }> => {
    const box = await part(role).boundingBox();

    if (!box) throw new Error(`${role} has no box`);

    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);
  await expect(part('audio-waveform-canvas')).toBeVisible();
  await audioBlock.hover();
  await page.locator(SETTINGS_BUTTON_SELECTOR).click();
  await page.locator('[data-blok-item-name="more-options"]').click();
  await compactItem.click();

  await expect(part('audio-wire')).toBeVisible();

  const [cover, play, title, wire, time] = await Promise.all(
    ['audio-cover', 'audio-play', 'audio-title', 'audio-wire', 'audio-time'].map(middleOf)
  );

  expect(cover.x).toBeLessThan(play.x);
  expect(play.x).toBeLessThan(title.x);
  expect(title.x).toBeLessThan(wire.x);
  expect(wire.x).toBeLessThan(time.x);
  // One row: the cover, the button, the wire and the time share a centre line.
  expect(Math.abs(cover.y - play.y)).toBeLessThan(1);
  expect(Math.abs(wire.y - play.y)).toBeLessThan(1);
  expect(Math.abs(time.y - play.y)).toBeLessThan(1);

  await expect.poll(() => part('audio-media').evaluate((el: HTMLAudioElement) => el.duration > 0)).toBe(true);
  await page.mouse.click(wire.x, wire.y);

  await expect.poll(() => part('audio-media').evaluate((el: HTMLAudioElement) => el.currentTime / el.duration))
    .toBeCloseTo(0.5, 1);
});

// ---------------------------------------------------------------------------
// Title and author save as plain text, so the inline toolbar stays away.
// ---------------------------------------------------------------------------
test('selecting the title or author opens no inline toolbar', async ({ page }) => {
  await createBlok(page);
  await insertAudioBlock(page);

  const audioBlock = page.locator(AUDIO_BLOCK_SELECTOR);

  await audioBlock.getByTestId('file-input').setInputFiles(FIXTURE_PATH);

  const fields = [audioBlock.locator('[data-role="audio-title"]'), audioBlock.locator('[data-role="audio-artist"]')];

  for (const field of fields) {
    await field.click();
    await page.keyboard.type('Episode 12');
    await field.selectText();
    await page.keyboard.press('ControlOrMeta+b');

    await expect(page.getByTestId('inline-toolbar')).toBeHidden();
    // No <b>/<strong> wrapper: the markup is the bare text.
    expect(await field.innerHTML()).toBe('Episode 12');
  }
});
