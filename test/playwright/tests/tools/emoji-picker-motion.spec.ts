import type { Locator, Page } from '@playwright/test';

import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const finishAnimations = async (picker: Locator): Promise<void> => {
  await picker.evaluate((root) => {
    // On a phone the sheet around the picker moves, not the picker.
    const sheet = root.closest('[data-blok-popover-container]');

    [...root.getAnimations({ subtree: true }), ...(sheet?.getAnimations() ?? [])].forEach((animation) => animation.finish());
  });
};

const expectNoMotion = async (picker: Locator): Promise<void> => {
  expect(await picker.evaluate((root) => ({
    animations: root.getAnimations({ subtree: true }).length,
    movingStyles: [root, ...root.querySelectorAll('*')].filter((element) => {
      const style = getComputedStyle(element);

      return (style.animationName !== 'none' && style.animationDuration.split(',').some((duration) => parseFloat(duration) > 0))
        || style.transitionDuration.split(',').some((duration) => parseFloat(duration) > 0);
    }).length,
  }))).toEqual({ animations: 0, movingStyles: 0 });
};

const openPicker = async (page: Page, mode: 'callout' | 'colon' = 'callout'): Promise<Locator> => {
  await page.evaluate(async (kind) => {
    await window.blokInstance?.destroy?.();
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({
      holder: 'blok',
      data: { blocks: [kind === 'callout'
        ? { type: 'callout', data: { emoji: '💡', color: 'default' } }
        : { type: 'paragraph', data: { text: '' } }] },
    });
    await window.blokInstance.isReady;
  }, mode);

  if (mode === 'callout') {
    await page.getByTestId('callout-emoji-btn').click();
  } else {
    const paragraph = page.locator('[data-blok-component="paragraph"]');

    await paragraph.click();
    await paragraph.pressSequentially(':a');
  }

  const picker = mode === 'callout'
    ? page.getByRole('dialog', { name: 'Edit icon' })
    : page.getByTestId('emoji-menu');

  await expect(picker).toBeVisible();
  await expect(picker.locator('[data-emoji-native]').first()).toBeVisible();
  if (await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    await expectNoMotion(picker);
  } else {
    await finishAnimations(picker);
  }

  return picker;
};

const scrollTo = async (item: Locator, edge: 'center' | 'top' | 'bottom'): Promise<void> => {
  await item.evaluate(async (element, position) => {
    const body = element.closest<HTMLElement>('[data-emoji-picker-body]');

    if (body === null) {
      throw new Error('Missing emoji scroll container');
    }

    const rect = element.getBoundingClientRect();
    const viewport = body.getBoundingClientRect();
    const offset = { center: viewport.height / 2, top: 6, bottom: viewport.height - 6 }[position];

    body.scrollTop += rect.top + rect.height / 2 - viewport.top - offset;
    // The scroll handler updates the category nav on the next frame.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, edge);
};

const selectToneAndPause = async (tone: Locator) => tone.evaluate(async (button) => {
  const root = button.closest('[data-blok-emoji-picker]');
  const body = root?.querySelector<HTMLElement>('[data-emoji-picker-body]');
  const wave = root?.querySelector<HTMLElement>('[data-emoji-native="👋"]');

  if (root == null || body == null || wave == null || !(button instanceof HTMLButtonElement)) {
    throw new Error('Missing tone selection controls');
  }

  const beforeRect = wave.getBoundingClientRect();
  const before = { rect: { x: beforeRect.x, y: beforeRect.y, width: beforeRect.width, height: beforeRect.height }, scroll: body.scrollTop };
  const viewport = body.getBoundingClientRect();
  const initialGlyphs = new Map([...body.querySelectorAll('[data-emoji-native]')].map((emoji) => {
    const rect = emoji.getBoundingClientRect();

    return [emoji, {
      text: emoji.textContent,
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      inViewport: rect.bottom > viewport.top && rect.top < viewport.bottom,
    }];
  }));

  // The grid takes the tone when the dial's circle lands; capture its swaps as they start.
  const waveText = wave.textContent;
  const started = performance.now();

  button.click();
  do {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  } while (wave.textContent === waveText && performance.now() - started < 1500);
  const animations = root.getAnimations({ subtree: true }).filter((animation) => animation.playState !== 'finished');

  animations.forEach((animation) => animation.pause());
  const motion = animations.flatMap((animation) => {
    const effect = animation.effect;

    if (!(effect instanceof KeyframeEffect) || !(effect.target instanceof Element)) {
      return [];
    }

    const currentAnimation = animation;
    const target = effect.target;
    const timing = effect.getComputedTiming();
    const duration = Number(timing.duration);

    if (!Number.isFinite(duration) || duration <= 0) {
      return [];
    }

    const emoji = target.closest('[data-emoji-native]');
    const initialGlyph = emoji === null ? undefined : initialGlyphs.get(emoji);
    let stableTarget = true;
    const sample = (progress: number): string => {
      currentAnimation.currentTime = (timing.delay ?? 0) + duration * progress;
      const style = getComputedStyle(target);
      const rect = emoji?.getBoundingClientRect();

      stableTarget &&= body.scrollTop === before.scroll && (rect === undefined || (initialGlyph !== undefined
        && rect.x === initialGlyph.rect.x && rect.y === initialGlyph.rect.y
        && rect.width === initialGlyph.rect.width && rect.height === initialGlyph.rect.height));

      return [style.transform, style.translate, style.scale, style.rotate, style.opacity].join('|');
    };
    const changed = new Set([0, 0.2, 0.5, 0.8, 1].map(sample)).size > 1;

    currentAnimation.currentTime = (timing.delay ?? 0) + duration * 0.5;

    return [{
      changed,
      stableTarget,
      native: target.closest('[data-emoji-native]')?.getAttribute('data-emoji-native') ?? null,
      toneControl: target.closest('[data-emoji-picker-skin-tone], [data-emoji-picker-skin-toggle]') !== null,
      inViewport: initialGlyph?.inViewport ?? false,
      textChanged: initialGlyph !== undefined && initialGlyph.text !== emoji?.textContent,
    }];
  });

  const afterRect = wave.getBoundingClientRect();

  return {
    motion,
    before,
    after: { rect: { x: afterRect.x, y: afterRect.y, width: afterRect.width, height: afterRect.height }, scroll: body.scrollTop },
    sameButton: root.querySelector('[data-emoji-native="👋"]') === wave,
  };
});

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' });
  await gotoTestPage(page);
});

test('animates tone selection and visible glyph swaps without moving or replacing click targets', async ({ page }) => {
  const picker = await openPicker(page);
  const wave = picker.locator('[data-emoji-native="👋"]');

  await scrollTo(wave, 'center');
  await expect(wave).toBeInViewport();
  await picker.locator('[data-emoji-picker-skin-toggle]').click();
  const tray = picker.locator('[data-emoji-picker-skin-tone]');

  await expect(tray).toBeVisible();
  await finishAnimations(picker);
  const result = await selectToneAndPause(tray.getByRole('button', { name: 'Skin tone 4', exact: true }));

  expect.soft(result.motion.some((motion) => motion.toneControl && motion.changed)).toBe(true);
  expect.soft(result.motion.some((motion) => motion.native === '👋' && motion.changed)).toBe(true);
  expect(result.motion.filter((motion) => motion.native !== null && (!motion.inViewport || !motion.textChanged))).toEqual([]);
  expect(result.motion.every((motion) => motion.stableTarget)).toBe(true);
  expect(result.sameButton).toBe(true);
  expect(result.before.scroll).toBeGreaterThan(0);
  expect(result.after).toEqual(result.before);

  await finishAnimations(tray);
  await expect(wave.locator('[data-emoji-glyph]')).toHaveText('👋🏽');
  await expect(picker.locator('[data-emoji-native="👉"] [data-emoji-glyph]')).toHaveText('👉🏽');
  await expect(picker.locator('[data-emoji-native="😀"] [data-emoji-glyph]')).toHaveText('😀');
  await expect(picker.locator('[data-emoji-picker-skin-toggle]')).toHaveAttribute('data-emoji-skin-current', '3');
  await expect(tray).toBeHidden();
  await wave.click();
  await expect(page.getByTestId('callout-emoji-btn')).toHaveText('👋🏽');
  await expect(picker).toBeHidden();
});

test('a new tone styles the page a few times, not once per emoji', async ({ page, browserName }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- the count comes from Chromium's debugger
  test.skip(browserName !== 'chromium', 'Only Chromium counts its style passes');
  await page.setViewportSize({ width: 320, height: 640 });
  const picker = await openPicker(page);
  const toggle = picker.locator('[data-emoji-picker-skin-toggle]');

  await toggle.click();
  const tone = picker.locator('[data-emoji-picker-skin-tone]').getByRole('button', { name: 'Skin tone 4', exact: true });

  await expect(tone).toBeVisible();
  const session = await page.context().newCDPSession(page);
  const stylePasses = async (): Promise<number> => {
    const { metrics } = await session.send('Performance.getMetrics');

    return metrics.find(({ name }) => name === 'RecalcStyleCount')?.value ?? NaN;
  };

  await session.send('Performance.enable');
  // Reads in the page itself: polling from outside would add passes of its own.
  await toggle.evaluate((element) => {
    const swapped = new Promise<number>((done) => {
      new MutationObserver((_, observer) => {
        observer.disconnect();
        done(document.querySelectorAll('[data-emoji-skin-glyph]').length);
      }).observe(element, { attributes: true, attributeFilter: ['data-emoji-skin-current'] });
    });

    Object.assign(window, { swapped });
  });
  const before = await stylePasses();

  await tone.click();
  const glyphs = await page.evaluate(() => (window as unknown as { swapped: Promise<number> }).swapped);
  const passes = await stylePasses() - before;

  await session.detach();
  expect(glyphs).toBeGreaterThan(250);
  // About 45 frames of the dial before the circle lands; one pass per emoji adds 150 or more.
  expect(passes).toBeLessThan(120);
  await expect(picker.locator('[data-emoji-native="👋"] [data-emoji-glyph]')).toHaveText('👋🏽');
});

for (const redraw of [false, true]) {
  test(`a second tone picked while the first still pops ends on the second${redraw ? ', also in a grid drawn again' : ''}`, async ({ page }) => {
    const picker = await openPicker(page);
    const wave = picker.locator('[data-emoji-native="👋"]');
    const toggle = picker.locator('[data-emoji-picker-skin-toggle]');
    const pick = async (tone: string): Promise<void> => {
      await toggle.click();
      await picker.locator('[data-emoji-picker-skin-tone]').getByRole('button', { name: tone, exact: true }).click();
    };

    await scrollTo(wave, 'center');
    // A pop is over before a second tone can land, so this one hardly moves.
    await wave.evaluate((button) => {
      new MutationObserver((_, observer) => {
        const pops = button.querySelector('[data-emoji-skin-glyph]')?.getAnimations() ?? [];

        observer.disconnect();
        pops.forEach((pop) => pop.updatePlaybackRate(0.001));
        Object.assign(window, { pops });
      }).observe(button, { subtree: true, childList: true, characterData: true });
    });
    await pick('Skin tone 4');
    await expect(wave).toHaveText('👋🏽');
    const states = (): Promise<string[]> => page.evaluate(() => (window as unknown as { pops: Animation[] }).pops.map(({ playState }) => playState));

    await expect.poll(states).toEqual(['running']);
    if (redraw) {
      const search = picker.getByRole('searchbox');
      const grin = picker.locator('[data-emoji-native="😀"]').first();

      await search.fill('wave');
      await grin.waitFor({ state: 'detached' });
      await search.fill('');
      await grin.waitFor({ state: 'attached' });
    }
    await pick('Skin tone 2');
    await expect(toggle).toHaveAttribute('data-emoji-skin-current', '1');
    await expect(wave).toHaveText('👋🏻');
    // Nothing of the first pop is left on the glyph that shows.
    await expect.poll(() => wave.locator('[data-emoji-skin-glyph]').evaluate((glyph) => ({
      moving: glyph.getAnimations().length,
      opacity: getComputedStyle(glyph).opacity,
    }))).toEqual({ moving: 0, opacity: '1' });
  });
}

test('keeps the skin-tone dial inside the picker at 320px in dark mode', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const picker = await openPicker(page);

  await expect(picker).toHaveAttribute('data-theme', 'dark');
  await picker.locator('[data-emoji-picker-skin-toggle]').click();
  const tray = picker.locator('[data-emoji-picker-skin-tone]');

  await expect(tray).toBeVisible();
  await finishAnimations(picker);
  // Each tone is clipped to its dial segment, and visibility checks count only the segment, so check the boxes.
  const viewport = page.viewportSize();
  const pickerBox = await picker.boundingBox();
  const tones = await tray.getByRole('button').all();

  expect(tones.length).toBeGreaterThan(1);
  for (const tone of tones) {
    const toneBox = await tone.boundingBox();

    expect(toneBox).not.toBeNull();
    expect(pickerBox).not.toBeNull();
    if (toneBox === null || pickerBox === null || viewport === null) {
      continue;
    }
    expect(toneBox.x).toBeGreaterThanOrEqual(Math.max(0, pickerBox.x) - 1);
    expect(toneBox.x + toneBox.width).toBeLessThanOrEqual(Math.min(viewport.width, pickerBox.x + pickerBox.width) + 1);
    expect(toneBox.y + toneBox.height).toBeLessThanOrEqual(viewport.height);
  }
});

test('the colon menu has no tone control at 320px in dark mode and uses the tone picked in the full picker', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const full = await openPicker(page);

  await full.locator('[data-emoji-picker-skin-toggle]').click();
  await full.locator('[data-emoji-picker-skin-tone]').getByRole('button', { name: 'Skin tone 4', exact: true }).click();
  await expect(full.locator('[data-emoji-picker-skin-toggle]')).toHaveAttribute('data-emoji-skin-current', '3');

  const picker = await openPicker(page, 'colon');

  await expect(picker.locator('[data-emoji-picker-skin-toggle], [data-emoji-picker-skin-tone]')).toHaveCount(0);
  await expect(picker).toHaveAttribute('data-theme', 'dark');
  await expect(picker.getByRole('searchbox')).toBeHidden();
  await expect(picker.getByRole('button', { name: 'Pick a random emoji', exact: true })).toBeHidden();
  await expect(picker.getByRole('button', { name: 'Remove icon', exact: true })).toBeHidden();
  await expect(picker.locator('[data-emoji-section="callout"], [data-emoji-nav="callout"]')).toHaveCount(0);
  const layout = await picker.evaluate((root) => {
    const body = root.querySelector('[data-emoji-picker-body]');

    if (body === null) {
      throw new Error('Missing colon picker layout');
    }

    const pickerRect = root.getBoundingClientRect();

    return {
      topGap: body.getBoundingClientRect().top - pickerRect.top,
      inside: pickerRect.left >= 0 && pickerRect.right <= innerWidth,
    };
  });

  expect(layout.inside).toBe(true);
  expect(layout.topGap).toBeLessThanOrEqual(12);
  const wave = picker.locator('[data-emoji-native="👋"]');

  expect(await picker.locator('[data-emoji-picker-body]').evaluate((body) => body.scrollHeight > body.clientHeight)).toBe(true);
  await expect(wave).toHaveCount(1);
  await scrollTo(wave, 'center');
  await wave.click();
  await expect(page.locator('[data-blok-component="paragraph"]')).toHaveText('👋🏽');
  await expect(picker).toBeHidden();
});

test('keeps decorative Callout empty results and the clear action usable at 320px in dark mode', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const picker = await openPicker(page);
  const search = picker.getByRole('searchbox');

  await finishAnimations(picker);
  const initial = await picker.boundingBox();

  await search.fill('zzzznoemojimatcheszzzz');
  const empty = picker.locator('[data-emoji-picker-empty]');
  const clear = empty.getByRole('button', { name: 'Clear search', exact: true });

  await expect(picker).toHaveAttribute('data-theme', 'dark');
  await expect(empty.getByText('No emojis found', { exact: true })).toBeVisible();
  await expect(empty.locator('[aria-hidden="true"]').first()).toBeVisible();
  await expect(clear).toBeInViewport({ ratio: 1 });
  await finishAnimations(picker);
  const geometry = await clear.evaluate((button) => {
    const rect = button.getBoundingClientRect();

    return { width: rect.width, height: rect.height, hit: button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) };
  });

  expect(geometry.width).toBeGreaterThanOrEqual(24);
  expect(geometry.height).toBeGreaterThanOrEqual(24);
  expect(geometry.hit).toBe(true);
  expect(await picker.boundingBox()).toEqual(initial);
  await clear.click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(empty).toHaveCount(0);
  await picker.locator('[data-emoji-native="💡"]').click();
  await expect(picker).toBeHidden();
  await expect(page.getByTestId('callout-emoji-btn')).toHaveText('💡');
});

test('sets the empty-state hint on the picker width rather than a narrow column', async ({ page }) => {
  const picker = await openPicker(page);

  await picker.getByRole('searchbox').fill('zzzznoemojimatcheszzzz');
  const hint = picker.locator('[data-emoji-picker-hint]');

  await expect(hint).toBeVisible();
  const layout = await hint.evaluate((element) => {
    const empty = element.closest<HTMLElement>('[data-emoji-picker-empty]');

    if (!(element instanceof HTMLElement) || empty === null) {
      throw new Error('Missing empty-state hint');
    }

    const style = getComputedStyle(element);
    const padding = getComputedStyle(empty);
    const available = empty.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight);

    return {
      lines: Math.round(element.offsetHeight / parseFloat(style.lineHeight)),
      unconstrained: style.maxWidth === 'none' || parseFloat(style.maxWidth) >= available,
    };
  });

  expect(layout).toEqual({ lines: 1, unconstrained: true });
});

test('reduced motion changes tone and clears empty results without running decorative animations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const picker = await openPicker(page);
  const wave = picker.locator('[data-emoji-native="👋"]');
  await scrollTo(wave, 'center');
  await picker.locator('[data-emoji-picker-skin-toggle]').click();
  await expectNoMotion(picker.locator('[data-emoji-picker-skin-tone]'));
  const result = await selectToneAndPause(picker.locator('[data-emoji-picker-skin-tone]').getByRole('button', { name: 'Skin tone 4', exact: true }));

  expect(result.motion).toEqual([]);
  expect(result.sameButton).toBe(true);
  expect(result.after).toEqual(result.before);
  await expect(wave.locator('[data-emoji-glyph]')).toHaveText('👋🏽');
  const search = picker.getByRole('searchbox');

  await search.fill('zzzznoemojimatcheszzzz');
  const empty = picker.locator('[data-emoji-picker-empty]');

  await expect(empty).toBeVisible();
  await expectNoMotion(empty);
  await empty.getByRole('button', { name: 'Clear search', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await picker.locator('[data-emoji-native="👉"]').click();
  await expect(page.getByTestId('callout-emoji-btn')).toHaveText('👉🏽');
});
