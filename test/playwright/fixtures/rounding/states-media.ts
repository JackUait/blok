/**
 * Media states the corner rules judge: error, loading, uploading, compact, theater and preview states of the
 * image, video, audio, file, embed, bookmark and page-header parts, plus the media toolbox preview drawings.
 */
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';

type Block = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };
/** How a tool's uploader answers, built inside the page (a function cannot cross `page.evaluate`). */
type Upload = 'hang' | 'reject' | 'reject-then-hang' | 'sample-video';
type Opts = {
  /** Extra plain config keys (readOnly, pageTitle, linkPaste). */
  config?: Record<string, unknown>;
  /** Page-level data keys (title, icon, cover). */
  data?: Record<string, unknown>;
  /** Plain config per tool, merged over its default. */
  toolConfig?: Record<string, Record<string, unknown>>;
  uploads?: Record<string, Upload>;
  /** Video conversion that never ends: the block stays on "Converting 0%". */
  convertHang?: boolean;
  width?: number;
};

const ROOT = process.cwd();
const VIDEO_URL = '/public/samples/big-buck-bunny.mp4';
const AUDIO_URL = '/test/playwright/fixtures/audio/sample.mp3';
const IMAGE_URL = '/test/playwright/fixtures/image/shot.png';
const IMAGE_FILE = join(ROOT, 'test/playwright/fixtures/image/shot.png');
const AUDIO_FILE = join(ROOT, 'test/playwright/fixtures/audio/sample.mp3');
const VIDEO_FILE = join(ROOT, 'public/samples/big-buck-bunny.mp4');

/**
 * Pause the faked clock one tick ahead. The clock keeps running during the
 * round trip, so "now + 1" can be past when it lands; a later target would
 * play a running spring out.
 * @param page - page with an installed clock
 * @param triesLeft - fresh readings to try
 */
const pauseOneTickAhead = async (page: Page, triesLeft = 20): Promise<void> => {
  try {
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1));
  } catch (error) {
    if (triesLeft === 0 || !String(error).includes('Cannot fast-forward to the past')) {
      throw error;
    }

    await pauseOneTickAhead(page, triesLeft - 1);
  }
};
const TEXT_FILE = join(ROOT, 'public/samples/release-notes.txt');
const MEDIA_HOST = 'https://media.test/**';
const FILES_HOST = 'https://files.blok.test/**';
const WIDGET = 'https://dashboard.example.com/widget/42';
const MARKDOWN = [
  '# Release notes',
  '',
  'Run `yarn build` first.',
  '',
  '```js',
  'const answer = 42;',
  '```',
  '',
  '## Pictures',
  '',
  `![shot](${IMAGE_URL})`,
  '',
  '## Notes',
  '',
  ...Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of the notes.`),
].join('\n');

const mount = async (page: Page, blocks: Block[], opts: Opts = {}): Promise<void> => {
  await page.evaluate(async ({ input, o }) => {
    const win = window as unknown as Record<string, unknown> & {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      defaultBlockTools: Record<string, { class: unknown; config?: Record<string, unknown> }>;
    };

    if (win.blokInstance) {
      await win.blokInstance.destroy?.();
      win.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = `max-width:${o.width ?? 650}px;margin:200px auto 0`;
    document.body.appendChild(holder);
    const never = (): Promise<never> => new Promise(() => undefined);
    let sent = 0;
    const uploaders: Record<string, (file: unknown, options?: { onProgress?: (pct: number) => void }) => Promise<unknown>> = {
      hang: (_file, options) => {
        options?.onProgress?.(60);

        return never();
      },
      reject: () => Promise.reject(new Error('offline')),
      'sample-video': () => Promise.resolve({ url: `${location.origin}/public/samples/big-buck-bunny.mp4` }),
      'reject-then-hang': () => {
        sent += 1;

        return sent === 1 ? Promise.reject(new Error('offline')) : never();
      },
    };
    const tools: Record<string, unknown> = {};
    const names = new Set([...Object.keys(o.toolConfig ?? {}), ...Object.keys(o.uploads ?? {})]);

    for (const name of names) {
      const base = win.defaultBlockTools[name];
      const upload = o.uploads?.[name];

      tools[name] = {
        ...base,
        config: { ...(base.config ?? {}), ...(o.toolConfig?.[name] ?? {}), ...(upload === undefined ? {} : { uploader: { uploadByFile: uploaders[upload] } }) },
      };
    }
    const config: Record<string, unknown> = { holder, tools, ...(o.config ?? {}), data: { ...(o.data ?? {}), blocks: input } };

    if (o.convertHang === true) {
      config.media = { formats: { video: ['mp4'] }, convert: never };
    }
    win.blokInstance = new win.Blok(config);
    await win.blokInstance.isReady;
  }, { input: blocks, o: opts });
};

/**
 * Stops every endless or very long animation (spinners, sheens, the empty state's drawing, an upload's trickle),
 * which the law's settle step would otherwise wait on. A cancelled animation's `finished` rejects, which settle accepts.
 */
const still = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      const end = Number(animation.effect?.getComputedTiming().endTime ?? 0);

      if (!Number.isFinite(end) || end > 5000) {
        animation.cancel();
      }
    }
  });
};

/** The content wrapper of the first block of `tool`: a block state's root. */
const content = (page: Page, tool: string): Locator => page
  .locator(`[data-blok-tool="${tool}"]`)
  .first()
  .locator('xpath=ancestor::*[@data-blok-element-content][1]');

const block = (page: Page, tool: string): Locator => page.locator(`[data-blok-tool="${tool}"]`).first();

/** Mounts one block, lets `drive` put it in a state, and returns its content wrapper. */
const blockState = (blocks: Block[], tool: string, drive: (page: Page) => Promise<unknown>, opts: Opts = {}) => async (page: Page): Promise<Locator> => {
  await mount(page, blocks, opts);
  await drive(page);
  await still(page);

  return content(page, tool);
};

const upload = (page: Page, tool: string, file: string): Promise<void> => block(page, tool).getByTestId('file-input').setInputFiles(file);

/** Plays the video once, pauses it and rests the pointer on it, so its controls show. */
const showControls = async (page: Page): Promise<Locator> => {
  const video = block(page, 'video');

  await video.locator('[data-role="center-play"]').click();
  await video.locator('[data-role="video-figure"][data-played="true"]').waitFor({ state: 'attached' });
  await video.getByTestId('video-player').evaluate((el) => (el as HTMLVideoElement).pause());
  await page.mouse.move(0, 0);
  await video.getByTestId('video-player').hover({ position: { x: 20, y: 20 } });
  await page.waitForFunction(() => {
    const wrap = document.querySelector('[data-blok-tool="video"] [data-role="seek-wrap"]');

    return wrap !== null && getComputedStyle(wrap).opacity === '1';
  });

  return video;
};

const openDarkroom = async (page: Page, data: Record<string, unknown> = {}): Promise<Locator> => {
  await mount(page, [{ type: 'image', data: { url: IMAGE_URL, ...data } }]);
  const image = block(page, 'image');

  await image.hover();
  await image.locator('[data-action="crop"]').click();
  await page.locator('[data-role="darkroom-stage"][data-settled]').waitFor();

  return page.getByRole('dialog', { name: 'Crop image' });
};

const openMarkup = async (page: Page, markup: unknown[] = []): Promise<Locator> => {
  const dialog = await openDarkroom(page, markup.length > 0 ? { markup } : {});

  await dialog.getByRole('heading', { name: 'Markup', exact: true }).click();
  await page.waitForFunction(() => /Draw with the selected tool/.test(document.querySelector('[data-role="darkroom-stage"]')?.getAttribute('aria-label') ?? ''));

  return dialog;
};

/** A point inside the darkroom's picture, as fractions of its frame. */
const inFrame = async (page: Page, x: number, y: number): Promise<[number, number]> => {
  const box = await page.locator('[data-role="darkroom-frame"]').boundingBox();

  if (box === null) {
    throw new Error('no darkroom frame');
  }

  return [box.x + box.width * x, box.y + box.height * y];
};

/** A file block mounted from saved data, with its card object drawn. */
const fileCard = (id: string, title: string, fileName: string, url: string, kind: string) => ({
  id,
  title,
  group: 'Block states',
  source: ['src/tools/file/card/card-objects.ts'],
  open: async (page: Page): Promise<Locator> => {
    await page.route(FILES_HOST, (route) => route.fulfill({ status: 200, headers: { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' }, body: fileName.endsWith('.md') ? MARKDOWN : 'id,name\n1,Ada\n2,Grace\n3,Linus\n' }));
    await mount(page, [{ type: 'file', data: { url, fileName, size: 2048 } }]);
    await block(page, 'file').locator(`[data-role="file-object"][data-file-object="${kind}"]`).waitFor();
    await still(page);

    return content(page, 'file');
  },
});

/** The file preview dialog for a file block mounted from saved data. */
const openPreview = async (page: Page, fileName: string, url: string): Promise<Locator> => {
  await page.route(FILES_HOST, (route) => route.fulfill({ status: 200, headers: { 'Content-Type': 'text/markdown', 'Access-Control-Allow-Origin': '*' }, body: MARKDOWN }));
  await mount(page, [{ type: 'file', data: { url, fileName, size: 4096 } }]);
  await page.getByRole('button', { name: new RegExp(fileName.replace('.', '\\.'), 'i') }).click();
  const dialog = page.getByRole('dialog');

  await dialog.waitFor();

  return dialog;
};

/** The toolbox hover preview drawing of one media tool. */
const toolboxPreview = (tool: string) => ({
  id: `toolbox-preview-${tool}`,
  title: `Toolbox → ${tool} preview card`,
  group: 'Floating cards and toolbars',
  source: ['src/components/ui/toolbox-preview.ts'],
  open: async (page: Page): Promise<Locator> => {
    await mount(page, [{ type: 'paragraph', data: { text: '' } }]);
    const paragraph = page.locator('[data-blok-component="paragraph"] [contenteditable]');

    await paragraph.click();
    await page.keyboard.type('/');
    const item = page.getByTestId('toolbox-popover').locator(`[data-blok-item-name="${tool}"]`);

    await item.scrollIntoViewIfNeeded();
    await item.hover();
    const card = page.getByTestId('toolbox-preview');

    await card.locator(`[data-blok-preview="${tool}"]`).waitFor();
    await still(page);

    return card;
  },
});

const PAGE_HEADER = (page: Page): Locator => page.locator('[data-blok-page-header]').first();

const openCoverPicker = async (page: Page): Promise<Locator> => {
  await mount(page, [{ type: 'paragraph', data: { text: 'Body' } }], { config: { pageTitle: { cover: true } }, data: { title: 'Plans', cover: { type: 'gallery', id: 'blue' } } });
  await page.getByTestId('page-cover').hover();
  await page.getByTestId('page-cover-change').click();
  const picker = page.getByTestId('page-cover-picker');

  await picker.waitFor();

  return picker;
};

export const surfaces: { id: string; title: string; group: string; source: string[]; open: (page: Page) => Promise<Locator> }[] = [
  // Image
  {
    id: 'image-broken',
    title: 'Image → broken source',
    group: 'Block states',
    source: ['src/tools/image/error-state.ts'],
    open: blockState([{ type: 'image', data: { url: '/test/playwright/fixtures/image/missing-on-purpose.png' } }], 'image', (page) => page.locator('[data-blok-tool="image"] [data-role="error-state"]').waitFor()),
  },
  {
    id: 'image-uploading',
    title: 'Image → uploading',
    group: 'Block states',
    source: ['src/tools/image/uploading-state.ts'],
    open: blockState([{ type: 'image', data: {} }], 'image', async (page) => {
      await upload(page, 'image', IMAGE_FILE);
      await page.locator('[data-blok-tool="image"] [data-role="uploading"]').waitFor();
    }, { uploads: { image: 'hang' } }),
  },
  {
    id: 'image-upload-failed',
    title: 'Image → upload failed',
    group: 'Block states',
    source: ['src/tools/image/error-state.ts'],
    open: blockState([{ type: 'image', data: {} }], 'image', async (page) => {
      await upload(page, 'image', IMAGE_FILE);
      await page.locator('[data-blok-tool="image"] [data-role="error-state"][data-variant="upload"]').waitFor();
    }, { uploads: { image: 'reject' } }),
  },
  {
    id: 'image-resend-failed',
    title: 'Image → upload failed twice',
    group: 'Block states',
    source: ['src/tools/image/error-state.ts'],
    open: blockState([{ type: 'image', data: {} }], 'image', async (page) => {
      await upload(page, 'image', IMAGE_FILE);
      const image = block(page, 'image');

      await image.getByRole('button', { name: 'Retry' }).click();
      await image.locator('[data-role="error-state"][data-resent="true"]').waitFor();
    }, { uploads: { image: 'reject' } }),
  },
  {
    id: 'image-resending',
    title: 'Image → sending the upload again',
    group: 'Block states',
    source: ['src/tools/image/error-state.ts'],
    open: blockState([{ type: 'image', data: {} }], 'image', async (page) => {
      await upload(page, 'image', IMAGE_FILE);
      const image = block(page, 'image');

      await image.getByRole('button', { name: 'Retry' }).click();
      await image.locator('[data-role="error-state"] [role="progressbar"]').waitFor();
    }, { uploads: { image: 'reject-then-hang' } }),
  },
  {
    id: 'image-reloading',
    title: 'Image → reloading a picture that failed',
    group: 'Block states',
    source: ['src/tools/image/index.ts'],
    open: async (page) => {
      let hits = 0;

      await page.route(MEDIA_HOST, (route) => {
        hits += 1;

        // The first load fails; the reload never answers, so the figure stays loading.
        return hits === 1 ? route.abort() : new Promise<void>(() => undefined);
      });

      return blockState([{ type: 'image', data: { url: 'https://media.test/a.png' } }], 'image', (p) => p.locator('[data-blok-tool="image"] [data-role="image-figure"][data-loading="true"]').waitFor())(page);
    },
  },
  {
    id: 'image-developing',
    title: 'Image → picture developing after a retry',
    group: 'Block states',
    source: ['src/tools/image/index.ts'],
    open: async (page) => {
      const served = { ok: false };

      await page.route(MEDIA_HOST, (route) => (served.ok ? route.fulfill({ status: 200, path: IMAGE_FILE }) : route.fulfill({ status: 404, body: '' })));
      // Not a.png: image-reloading runs first on the same page and leaves a.png's reload hanging,
      // and an <img> with that URL joins the hanging load instead of fetching, so it never errors.
      await mount(page, [{ type: 'image', data: { url: 'https://media.test/developing.png' } }], { toolConfig: { image: { reloadAttempts: 0 } } });
      const image = block(page, 'image');

      await image.locator('[data-role="error-state"]').waitFor();
      served.ok = true;
      await image.getByRole('button', { name: 'Retry' }).click();
      const figure = image.locator('[data-role="image-figure"][data-developing="true"]');

      await figure.waitFor();
      // The state ends on the develop animation's animationend; cancelling it holds the state for the law.
      await figure.evaluate((el) => el.getAnimations({ subtree: true }).forEach((animation) => animation.cancel()));
      await still(page);

      return content(page, 'image');
    },
  },
  {
    id: 'image-crop',
    title: 'Image → cropped',
    group: 'Block states',
    source: ['src/tools/image/ui.ts'],
    open: blockState([{ type: 'image', data: { url: IMAGE_URL, crop: { x: 10, y: 10, w: 60, h: 60 } } }], 'image', (page) => page.locator('[data-blok-tool="image"] [data-role="image-crop"] img').waitFor()),
  },
  {
    id: 'image-crop-circle',
    title: 'Image → cropped to a circle',
    group: 'Block states',
    source: ['src/tools/image/ui.ts'],
    open: blockState([{ type: 'image', data: { url: IMAGE_URL, crop: { x: 20, y: 0, w: 60, h: 80, shape: 'circle' } } }], 'image', (page) => page.locator('[data-blok-tool="image"] [data-role="image-crop"][data-shape="circle"] img').waitFor()),
  },
  {
    id: 'image-square-corners',
    title: 'Image → rounded corners off',
    group: 'Block states',
    source: ['src/tools/image/ui.ts'],
    open: blockState([{ type: 'image', data: { url: IMAGE_URL, rounded: false, crop: { x: 10, y: 10, w: 60, h: 60 } } }], 'image', (page) => page.locator('[data-blok-tool="image"][data-rounded="off"] [data-role="image-crop"] img').waitFor()),
  },
  {
    id: 'image-lightbox',
    title: 'Image → lightbox with two pictures',
    group: 'Dialogs',
    source: ['src/tools/image/ui.ts'],
    open: async (page) => {
      await mount(page, [
        { type: 'image', data: { url: IMAGE_URL, alt: 'first', crop: { x: 20, y: 0, w: 60, h: 80, shape: 'circle' } } },
        { type: 'image', data: { url: IMAGE_URL, alt: 'second' } },
      ]);
      await page.getByAltText('first').first().click();
      const dialog = page.getByRole('dialog');

      await dialog.locator('[data-role="lightbox-nav"]').waitFor();
      await still(page);

      return dialog;
    },
  },
  // Image editor
  {
    id: 'image-darkroom-compare',
    title: 'Image editor → compare with the original',
    group: 'Dialogs',
    source: ['src/tools/image/darkroom/compare.ts', 'src/tools/image/darkroom/dial.ts'],
    open: async (page) => {
      const dialog = await openDarkroom(page);

      await dialog.getByRole('tab', { name: 'B&W' }).click();
      await page.locator('[data-preset="noir"]').click();
      await dialog.locator('[data-action="compare"]').click();
      await page.locator('[data-role="compare-line"]').waitFor();
      await still(page);

      return dialog;
    },
  },
  {
    id: 'image-darkroom-straighten',
    title: 'Image editor → straighten dial moved',
    group: 'Dialogs',
    source: ['src/tools/image/darkroom/dial.ts'],
    open: async (page) => {
      const dialog = await openDarkroom(page);

      await dialog.getByRole('slider', { name: 'Straighten' }).focus();
      await page.keyboard.press('Shift+ArrowRight');
      await still(page);

      return dialog;
    },
  },
  {
    id: 'image-darkroom-shapes',
    title: 'Image editor → Markup → Shapes sheet',
    group: 'Floating cards and toolbars',
    source: ['src/tools/image/darkroom/markup-panel.ts'],
    open: async (page) => {
      const dialog = await openMarkup(page);

      await dialog.getByRole('radio', { name: 'Shapes' }).click();
      const sheet = page.getByTestId('markup-shapes');

      await sheet.getByTestId('markup-shape-magnifier').waitFor();
      await still(page);

      return sheet;
    },
  },
  {
    id: 'image-darkroom-text',
    title: 'Image editor → Markup → typing a text label',
    group: 'Dialogs',
    source: ['src/tools/image/darkroom/markup-panel.ts', 'src/tools/image/darkroom/markup-editor.ts'],
    open: async (page) => {
      const dialog = await openMarkup(page);

      await dialog.getByRole('radio', { name: 'Text' }).click();
      await page.mouse.click(...await inFrame(page, 0.5, 0.5));
      await page.getByRole('textbox', { name: 'Text label' }).waitFor();
      await dialog.getByTestId('markup-text-style-background').waitFor();
      await still(page);

      return dialog;
    },
  },
  {
    id: 'image-darkroom-selected-mark',
    title: 'Image editor → Markup → a selected mark',
    group: 'Dialogs',
    source: ['src/tools/image/darkroom/markup-editor.ts'],
    open: async (page) => {
      const dialog = await openMarkup(page, [{ id: 'r1', type: 'rect', color: '#0a84ff', x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.5, size: 0.012 }]);

      await dialog.getByRole('radio', { name: 'Select' }).click();
      await page.mouse.click(...await inFrame(page, 0.1, 0.35));
      await page.locator('[data-role="markup-selection"] [data-markup-handle]').first().waitFor();
      await still(page);

      return dialog;
    },
  },
  {
    id: 'image-darkroom-flight',
    title: 'Image editor → Done, the picture flying back',
    group: 'Floating cards and toolbars',
    source: ['src/tools/image/darkroom/motion.ts'],
    open: async (page) => {
      const dialog = await openDarkroom(page, { crop: { x: 10, y: 10, w: 60, h: 60 } });

      // The flight lives until its spring settles; a paused clock holds it mid-air.
      await page.clock.install();
      await dialog.getByRole('button', { name: 'Done' }).click();
      const flight = page.locator('[data-role="darkroom-flight"]');

      await flight.waitFor();
      await pauseOneTickAhead(page);
      await still(page);

      return flight;
    },
  },
  // Video
  {
    id: 'video-broken',
    title: 'Video → broken source',
    group: 'Block states',
    source: ['src/tools/video/ui.ts'],
    open: blockState([{ type: 'video', data: { url: '/public/samples/missing-on-purpose.mp4' } }], 'video', (page) => page.locator('[data-blok-tool="video"] [data-role="video-error"]').waitFor()),
  },
  {
    id: 'video-link-typed',
    title: 'Video → empty, a link typed in',
    group: 'Block states',
    source: ['src/components/utils/media-empty-state.ts'],
    open: blockState([{ type: 'video', data: {} }], 'video', async (page) => {
      const video = block(page, 'video');

      await video.locator('[data-action="from-link"]').click();
      await video.getByRole('textbox').fill('https://example.com/clip.mp4');
      await video.locator('[data-action="submit-url"]').waitFor();
      await page.waitForFunction(() => (document.querySelector('[data-blok-tool="video"] [data-action="submit-url"]')?.getBoundingClientRect().width ?? 0) > 20);
    }),
  },
  {
    id: 'video-seek-hover',
    title: 'Video → pointer on the seek bar',
    group: 'Block states',
    source: ['src/tools/video/controls.ts'],
    open: blockState([{ type: 'video', data: { url: VIDEO_URL } }], 'video', async (page) => {
      const video = await showControls(page);

      await video.locator('[data-role="seek"]').hover();
      await video.locator('[data-role="seek-tooltip"][aria-hidden="false"]').waitFor();
      await video.locator('[data-role="seek-thumb"][data-ready="true"]').waitFor();
    }),
  },
  {
    id: 'video-volume',
    title: 'Video → volume slider open',
    group: 'Block states',
    source: ['src/tools/video/controls.ts'],
    open: blockState([{ type: 'video', data: { url: VIDEO_URL } }], 'video', async (page) => {
      const video = await showControls(page);

      await video.locator('[data-action="mute-toggle"]').hover();
      await page.waitForFunction(() => (document.querySelector('[data-blok-tool="video"] [data-role="volume"]')?.getBoundingClientRect().width ?? 0) > 40);
    }),
  },
  {
    id: 'video-theater',
    title: 'Video → theater mode',
    group: 'Block states',
    source: ['src/tools/video/controls.ts'],
    open: blockState([{ type: 'video', data: { url: VIDEO_URL } }], 'video', async (page) => {
      const video = await showControls(page);

      await video.locator('[data-action="theater"]').click();
      await video.locator('[data-role="video-figure"][data-theater="true"]').waitFor();
    }),
  },
  {
    id: 'video-fullscreen',
    title: 'Video → full screen',
    group: 'Block states',
    source: ['src/tools/video/controls.ts'],
    // Headless Chromium has no real full screen; video.spec.ts sets the attribute the fullscreenchange handler sets.
    open: blockState([{ type: 'video', data: { url: VIDEO_URL } }], 'video', async (page) => {
      const figure = block(page, 'video').locator('[data-role="video-figure"]');

      await page.locator('[data-blok-tool="video"][data-state="rendered"]').waitFor();
      await figure.evaluate((el) => el.setAttribute('data-fullscreen', 'true'));
    }),
  },
  {
    id: 'video-stats',
    title: 'Video → statistics overlay',
    group: 'Block states',
    source: ['src/tools/video/controls.ts'],
    open: blockState([{ type: 'video', data: { url: VIDEO_URL } }], 'video', async (page) => {
      const video = block(page, 'video');

      await page.locator('[data-blok-tool="video"][data-state="rendered"]').waitFor();
      await video.hover();
      await page.getByTestId('settings-toggler').click();
      await page.locator('[data-blok-item-name="video-statistics"]').click();
      await video.locator('[data-role="video-stats"]').waitFor();
      await page.mouse.move(0, 0);
    }),
  },
  {
    id: 'video-converting',
    title: 'Video → converting after an upload',
    group: 'Block states',
    source: ['src/tools/video/index.ts'],
    open: blockState([{ type: 'video', data: {} }], 'video', async (page) => {
      await upload(page, 'video', VIDEO_FILE);
      await page.getByTestId('video-converting').waitFor();
    }, { convertHang: true, uploads: { video: 'sample-video' } }),
  },
  // Audio
  {
    id: 'audio-volume',
    title: 'Audio → volume slider open',
    group: 'Block states',
    source: ['src/tools/audio/controls.ts'],
    open: blockState([{ type: 'audio', data: { url: AUDIO_URL, title: 'Song' } }], 'audio', async (page) => {
      await block(page, 'audio').locator('[data-role="audio-mute"]').hover();
      await page.waitForFunction(() => (document.querySelector('[data-blok-tool="audio"] [data-role="audio-volume"]')?.getBoundingClientRect().width ?? 0) > 40);
    }),
  },
  {
    id: 'audio-upload-failed',
    title: 'Audio → upload failed',
    group: 'Block states',
    source: ['src/tools/audio/ui.ts'],
    open: blockState([{ type: 'audio', data: {} }], 'audio', async (page) => {
      await upload(page, 'audio', AUDIO_FILE);
      await block(page, 'audio').locator('[data-role="audio-error"]').waitFor();
    }, { uploads: { audio: 'reject' } }),
  },
  {
    id: 'audio-compact',
    title: 'Audio → compact player',
    group: 'Block states',
    source: ['src/tools/audio/index.ts'],
    open: blockState([{ type: 'audio', data: { url: AUDIO_URL, title: 'Song', compact: true } }], 'audio', (page) => page.locator('[data-blok-tool="audio"][data-compact="on"] [data-role="audio-seek"]').waitFor()),
  },
  // Embed
  {
    id: 'embed-empty',
    title: 'Embed → empty, a link typed in',
    group: 'Block states',
    source: ['src/tools/link/embed/index.ts', 'src/tools/link/embed/empty-window.ts'],
    open: blockState([{ type: 'embed', data: {} }], 'embed', async (page) => {
      await page.getByRole('textbox', { name: 'Paste a link to embed…' }).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      await page.locator('[data-role="embed-window"][data-kind="video"] [data-role="embed-brand"]').waitFor();
    }),
  },
  {
    id: 'embed-empty-read-only',
    title: 'Embed → empty in a read-only editor',
    group: 'Block states',
    source: ['src/tools/link/embed/index.ts'],
    open: blockState([{ type: 'embed', data: {} }], 'embed', async (page) => {
      await page.evaluate(() => (window as unknown as { blokInstance: { readOnly: { toggle(state: boolean): Promise<boolean> } } }).blokInstance.readOnly.toggle(true));
      await page.getByRole('textbox', { name: 'Paste a link to embed…' }).waitFor({ state: 'detached' });
    }),
  },
  {
    id: 'embed-link-card',
    title: 'Embed → link card, pointer on it',
    group: 'Block states',
    source: ['src/tools/link/embed/index.ts'],
    open: blockState([{ type: 'embed', data: { service: '', source: WIDGET, embed: WIDGET, kind: 'iframe', width: 580, height: 320 } }], 'embed', async (page) => {
      const card = page.getByTestId('embed-link-card');

      await card.hover();
      await card.locator('[data-role="embed-link-card-actions"]').waitFor();
    }),
  },
  {
    id: 'embed-load-gate',
    title: 'Embed → click to load',
    group: 'Block states',
    source: ['src/tools/link/embed/index.ts'],
    open: blockState([{ type: 'embed', data: { service: '', source: 'https://example.com/page', embed: 'https://example.com/page' } }], 'embed', (page) => page.locator('[data-role="embed-load-gate"]').waitFor(), { config: { linkPaste: { allowGenericEmbed: true } } }),
  },
  {
    id: 'embed-align-popover',
    title: 'Embed toolbar → Alignment',
    group: 'Floating cards and toolbars',
    source: ['src/tools/link/embed/overlay.ts'],
    open: async (page) => {
      await page.route('https://dashboard.example.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }));
      await mount(page, [{ type: 'embed', data: { service: '', source: WIDGET, embed: WIDGET, kind: 'iframe', width: 580, height: 320 } }], { config: { linkPaste: { allowedEmbedOrigins: ['dashboard.example.com'], genericEmbedClickToLoad: false } } });
      await page.getByTestId('embed-frame').hover();
      await block(page, 'embed').getByRole('button', { name: 'Alignment', exact: true }).click();
      const popover = page.locator('[data-blok-tool="embed"] [data-role="align-popover"]');

      await popover.waitFor();

      return popover;
    },
  },
  // Bookmark
  {
    id: 'bookmark-loading',
    title: 'Bookmark → fetching the link',
    group: 'Block states',
    source: ['src/tools/link/bookmark/index.ts'],
    open: async (page) => {
      await page.route('**/__unfurl*', () => undefined);

      return blockState([{ id: 'bm', type: 'bookmark', data: { url: '' } }], 'bookmark', async (p) => {
        const field = p.locator('[data-blok-id="bm"]').getByRole('textbox');

        await field.fill('example.com/article');
        await field.press('Enter');
        await p.getByTestId('bookmark-loading').waitFor();
      })(page);
    },
  },
  {
    id: 'bookmark-empty-read-only',
    title: 'Bookmark → empty in a read-only editor',
    group: 'Block states',
    source: ['src/tools/link/bookmark/index.ts'],
    open: blockState([{ type: 'bookmark', data: { url: '' } }], 'bookmark', async (page) => {
      await page.evaluate(() => (window as unknown as { blokInstance: { readOnly: { toggle(state: boolean): Promise<boolean> } } }).blokInstance.readOnly.toggle(true));
      await block(page, 'bookmark').getByRole('textbox').waitFor({ state: 'detached' });
    }),
  },
  // Page header
  {
    id: 'page-header-image-icon',
    title: 'Page header → picture icon',
    group: 'Block states',
    source: ['src/components/modules/pageTitle/icon-control.ts'],
    open: async (page) => {
      await mount(page, [{ type: 'paragraph', data: { text: 'Body' } }], { config: { pageTitle: { cover: true } }, data: { title: 'Plans', icon: { type: 'image', url: new URL(IMAGE_URL, page.url()).href } } });
      await page.waitForFunction(() => (document.querySelector('[data-blok-testid="page-header-icon"] img')?.getBoundingClientRect().width ?? 0) > 0);

      return PAGE_HEADER(page);
    },
  },
  {
    id: 'page-cover-reposition',
    title: 'Page cover → repositioning',
    group: 'Block states',
    source: ['src/components/modules/pageTitle/cover-control.ts'],
    open: async (page) => {
      await mount(page, [{ type: 'paragraph', data: { text: 'Body' } }], { config: { pageTitle: { cover: true } }, data: { title: 'Plans', cover: { type: 'image', url: IMAGE_URL } } });
      await page.getByTestId('page-cover').hover();
      await page.getByTestId('page-cover-reposition').click();
      await page.locator('[data-blok-page-cover-hint]').waitFor();

      return PAGE_HEADER(page);
    },
  },
  {
    id: 'page-cover-picker',
    title: 'Page cover → Change → Gallery',
    group: 'Floating cards and toolbars',
    source: ['src/components/modules/pageTitle/cover-control.ts'],
    open: openCoverPicker,
  },
  {
    id: 'page-cover-picker-link',
    title: 'Page cover → Change → Link',
    group: 'Floating cards and toolbars',
    source: ['src/components/modules/pageTitle/cover-control.ts'],
    open: async (page) => {
      const picker = await openCoverPicker(page);

      await picker.getByTestId('page-cover-tab-link').click();
      await picker.getByTestId('page-cover-link-submit').waitFor();

      return picker;
    },
  },
  // File cards
  fileCard('file-card-pdf', 'File → PDF card', 'three-pages.pdf', '/test/playwright/fixtures/pdf/three-pages.pdf', 'pdf'),
  fileCard('file-card-markdown', 'File → Markdown card', 'readme.md', 'https://files.blok.test/readme.md', 'markdown'),
  fileCard('file-card-docx', 'File → Word card', 'sample.docx', '/test/playwright/fixtures/office/sample.docx', 'document'),
  fileCard('file-card-sheet', 'File → spreadsheet card', 'people.csv', 'https://files.blok.test/people.csv', 'spreadsheet'),
  fileCard('file-card-slides', 'File → slides card', 'sample.pptx', '/test/playwright/fixtures/office/sample.pptx', 'presentation'),
  fileCard('file-card-code', 'File → code card', 'main.ts', '/public/samples/main.ts', 'code'),
  fileCard('file-card-image', 'File → picture card', 'shot.png', IMAGE_URL, 'image'),
  fileCard('file-card-video', 'File → video card', 'clip.webm', '/test/playwright/fixtures/video/clip.webm', 'video'),
  fileCard('file-card-audio', 'File → audio card', 'sample.mp3', AUDIO_URL, 'audio'),
  fileCard('file-card-archive', 'File → archive card', 'brand-assets.zip', 'https://files.blok.test/brand-assets.zip', 'archive'),
  fileCard('file-card-generic', 'File → unknown kind card', 'data.bin', 'https://files.blok.test/data.bin', 'generic'),
  {
    id: 'file-upload-failed',
    title: 'File → upload failed',
    group: 'Block states',
    source: ['src/tools/file/index.ts'],
    open: blockState([{ type: 'file', data: { url: '' } }], 'file', async (page) => {
      await upload(page, 'file', TEXT_FILE);
      await block(page, 'file').locator('[data-role="file-error"]').waitFor();
    }, { uploads: { file: 'reject' } }),
  },
  // File preview
  {
    id: 'file-preview-code',
    title: 'File preview → code',
    group: 'Dialogs',
    source: ['src/tools/file/code-view.ts'],
    open: async (page) => {
      const dialog = await openPreview(page, 'main.ts', '/public/samples/main.ts');

      await dialog.locator('[data-role="file-preview-minimap-bars"]').waitFor();
      await still(page);

      return dialog;
    },
  },
  {
    id: 'file-preview-markdown',
    title: 'File preview → Markdown',
    group: 'Dialogs',
    source: ['src/tools/file/preview-modal.ts', 'src/tools/file/md-outline.ts'],
    open: async (page) => {
      const dialog = await openPreview(page, 'readme.md', 'https://files.blok.test/readme.md');

      await dialog.locator('[data-role="file-preview-md-render"] img').waitFor();
      await dialog.locator('[data-role="file-preview-outline"]').waitFor();
      await still(page);

      return dialog;
    },
  },
  {
    id: 'file-preview-markdown-outline',
    title: 'File preview → Markdown outline open',
    group: 'Dialogs',
    source: ['src/tools/file/md-outline.ts'],
    open: async (page) => {
      const dialog = await openPreview(page, 'readme.md', 'https://files.blok.test/readme.md');
      const outline = dialog.locator('[data-role="file-preview-outline"]');

      await outline.hover();
      await dialog.locator('[data-role="file-preview-outline"][data-open]').waitFor();
      await still(page);

      return dialog;
    },
  },
  {
    id: 'file-preview-markdown-source',
    title: 'File preview → Markdown source',
    group: 'Dialogs',
    source: ['src/tools/file/preview-modal.ts'],
    open: async (page) => {
      const dialog = await openPreview(page, 'readme.md', 'https://files.blok.test/readme.md');

      await dialog.locator('[data-action="preview-raw"]').click();
      await dialog.locator('[data-role="file-preview-md-raw"]').waitFor();
      await still(page);

      return dialog;
    },
  },
  {
    id: 'file-preview-docx',
    title: 'File preview → Word',
    group: 'Dialogs',
    source: ['src/tools/file/office-preview.ts'],
    open: async (page) => {
      const dialog = await openPreview(page, 'sample.docx', '/test/playwright/fixtures/office/sample.docx');

      await dialog.locator('[data-role="file-preview-docx"] section').first().waitFor();
      await still(page);

      return dialog;
    },
  },
  {
    id: 'file-preview-slides',
    title: 'File preview → slides',
    group: 'Dialogs',
    source: ['src/tools/file/deck-stage.ts'],
    open: async (page) => {
      const dialog = await openPreview(page, 'sample.pptx', '/test/playwright/fixtures/office/sample.pptx');

      await dialog.locator('[data-role="file-preview-thumb"]').first().waitFor();
      await dialog.locator('[data-role="file-preview-stage-frame"]').waitFor();
      await still(page);

      return dialog;
    },
  },
  {
    id: 'file-preview-pdf-thumbs',
    title: 'File preview → PDF page thumbnails',
    group: 'Dialogs',
    source: ['src/tools/file/pdf/pdf-thumbs.ts'],
    open: async (page) => {
      const dialog = await openPreview(page, 'three-pages.pdf', '/test/playwright/fixtures/pdf/three-pages.pdf');

      await dialog.getByRole('region', { name: 'Page 1', exact: true }).waitFor();
      await dialog.getByRole('button', { name: 'Page thumbnails' }).click();
      await dialog.getByRole('group', { name: 'Page thumbnails' }).getByRole('button', { name: /^Page \d$/ }).first().waitFor();
      await still(page);

      return dialog;
    },
  },
  // Toolbox preview drawings
  toolboxPreview('image'),
  toolboxPreview('video'),
  toolboxPreview('file'),
  toolboxPreview('bookmark'),
  toolboxPreview('embed'),
];
