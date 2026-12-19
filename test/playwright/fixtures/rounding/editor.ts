import type { Locator, Page } from '@playwright/test';
import { mountBlocks, para, selectWord, openedPopover, TABLE, tableCell } from '../menu-geometry/helpers';

type Block = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };
type Opts = {
  /** Tool name → window global (e.g. BlokSupSub) or `tools:<Export>` from /dist/tools.mjs. */
  tools?: Record<string, string>;
  /** Extra plain config keys (readOnly, pageTitle, i18n). */
  config?: Record<string, unknown>;
  /** Page-level data keys (title, icon, cover). */
  data?: Record<string, unknown>;
  assistant?: boolean;
  width?: number;
};

const ORIGIN = '';
const VIDEO_URL = `${ORIGIN}/public/samples/big-buck-bunny.mp4`;
const AUDIO_URL = `${ORIGIN}/test/playwright/fixtures/audio/sample.mp3`;
const IMAGE_URL = `${ORIGIN}/test/playwright/fixtures/image/shot.png`;

/** Mounts an editor with tools and config `mountBlocks` has no switch for. */
const mount = async (page: Page, blocks: Block[], opts: Opts = {}): Promise<void> => {
  await page.evaluate(async ({ input, o }) => {
    const win = window as unknown as Record<string, unknown> & {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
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
    const tools: Record<string, unknown> = {};
    const wanted = Object.entries(o.tools ?? {});

    if (wanted.length > 0) {
      const toolsUrl = '/dist/tools.mjs';
      const bundle = await import(toolsUrl) as Record<string, unknown>;

      for (const [name, from] of wanted) {
        tools[name] = { class: from.startsWith('tools:') ? bundle[from.slice(6)] : win[from] };
      }
    }
    const config: Record<string, unknown> = { holder, tools, ...(o.config ?? {}), data: { ...(o.data ?? {}), blocks: input } };

    if (o.assistant) {
      config.agent = { assistant: { name: 'Claude', thinking: { levels: ['low', 'medium', 'high'], default: 'low' }, model: () => new Promise(() => undefined) } };
    }
    win.blokInstance = new win.Blok(config);
    await win.blokInstance.isReady;
  }, { input: blocks, o: opts });
};

/** Opens a block's ⋮⋮ menu by hovering `target`, then one of its submenus (optionally via "More options"). */
const toolSubmenu = async (page: Page, blocks: Block[], target: (page: Page) => Locator, item: string, underMore = false): Promise<Locator> => {
  await mountBlocks(page, blocks);
  await target(page).hover();
  await page.getByTestId('settings-toggler').click();
  if (underMore) {
    await page.getByRole('menuitem', { name: 'More options', exact: true }).click();
  }
  await page.getByRole('menuitem', { name: item, exact: true }).click();

  return page.getByTestId('block-tunes-popover').locator('[data-blok-nested="true"]').last().getByTestId('popover-container');
};

const MORE_TOOLS = { supSub: 'BlokSupSub', equation: 'tools:Equation' };

const openMore = async (page: Page, tools: Record<string, string>): Promise<void> => {
  await mount(page, para('More on this word'), { tools });
  await selectWord(page, 'More on this word', 8, 12);
  await page.locator('[data-blok-testid="inline-toolbar"] [data-blok-item-name="more"]').click();
};

const playPaused = async (page: Page): Promise<Locator> => {
  const block = page.locator('[data-blok-tool="video"]');
  const figure = block.locator('[data-role="video-figure"]');

  // The player remembers played sources for the page load, so a video an earlier
  // surface played mounts as played, and a capsule then lets clicks fall through its centre button.
  if (await figure.getAttribute('data-played') !== 'true') {
    await block.locator('[data-role="center-play"]').click();
  }
  await page.locator('[data-blok-tool="video"] [data-role="video-figure"][data-played="true"]').waitFor({ state: 'attached' });
  await block.getByTestId('video-player').evaluate((el) => (el as HTMLVideoElement).pause());
  await page.mouse.move(0, 0);
  await block.getByTestId('video-player').hover({ position: { x: 20, y: 20 } });

  return block;
};

const DATABASE: Block[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 'prop-title', name: 'Title', type: 'title', position: 'a0' }],
      views: [{ id: 'view-1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['prop-title'] }],
      activeViewId: 'view-1',
    },
    content: ['row-1'],
  },
  { id: 'row-1', type: 'database-row', parent: 'db-1', data: { position: 'a0', title: 'Card one', properties: { 'prop-title': 'Card one' } } },
];

const ANNOTATED = 'We found <span data-blok-annotation="The step that limits the whole chain." data-blok-annotation-subtitle="Glossary">the bottleneck</span> near the oven.';

export const surfaces: { id: string; title: string; group: string; source: string[]; open: (page: Page) => Promise<Locator> }[] = [
  {
    id: 'inline-more',
    title: 'Inline toolbar → ⋯ More',
    group: 'Editor menus',
    source: ['src/components/modules/toolbar/inline/more-menu.ts'],
    open: async (page) => {
      await openMore(page, MORE_TOOLS);
      await page.locator('[data-blok-item-name="superscript"]').waitFor();

      return openedPopover(page);
    },
  },
  {
    id: 'block-menu-duplicate',
    title: 'Block menu → Duplicate',
    group: 'Block menus',
    source: ['src/components/modules/toolbar/blockSettings.ts'],
    // Only a block with content (a database's rows) gets the submenu. Hover the title: a row hides the block's ⋮⋮ (05eb928d12).
    open: (page) => toolSubmenu(page, DATABASE, (p) => p.locator('[data-blok-database-title]').first(), 'Duplicate'),
  },
  {
    id: 'video-alignment',
    title: 'Video block menu → Alignment',
    group: 'Block menus',
    source: ['src/tools/video/index.ts'],
    open: (page) => toolSubmenu(page, [{ type: 'video', data: { url: VIDEO_URL, alignment: 'center' } }], (p) => p.locator('[data-blok-tool="video"]'), 'Alignment', true),
  },
  {
    id: 'audio-alignment',
    title: 'Audio block menu → Alignment',
    group: 'Block menus',
    source: ['src/tools/audio/index.ts'],
    open: (page) => toolSubmenu(page, [{ type: 'audio', data: { url: AUDIO_URL, title: 'Song' } }], (p) => p.locator('[data-blok-tool="audio"]'), 'Alignment', true),
  },
  {
    id: 'table-text-size',
    title: 'Table block menu → Text size',
    group: 'Block menus',
    source: ['src/tools/table/index.ts'],
    open: (page) => toolSubmenu(page, TABLE, (p) => tableCell(p, 1, 1), 'Text size', true),
  },
  {
    id: 'code-block-language',
    title: 'Code block menu → Language',
    group: 'Block menus',
    source: ['src/tools/code/index.ts'],
    open: (page) => toolSubmenu(page, [{ type: 'code', data: { code: 'const a = 1;', language: 'javascript' } }], (p) => p.getByTestId('code-content'), 'Language'),
  },
  {
    id: 'table-grip-color',
    title: 'Table row grip → Color',
    group: 'Block menus',
    source: ['src/tools/table/table-row-col-popover.ts'],
    open: async (page) => {
      await mountBlocks(page, TABLE);
      await tableCell(page, 1, 1).click();
      await page.locator('[data-blok-table-grip-row="1"]').click();
      await page.getByRole('menuitem', { name: 'Color', exact: true }).click();

      return page.locator('[data-blok-nested="true"] [data-blok-popover-container]:visible').last();
    },
  },
  {
    id: 'video-settings-card',
    title: 'Video player → settings card',
    group: 'Floating cards and toolbars',
    source: ['src/tools/video/controls.ts'],
    open: async (page) => {
      await mount(page, [{ type: 'video', data: { url: VIDEO_URL, alignment: 'center' } }]);
      const block = await playPaused(page);

      await block.locator('[data-action="gear"]').click();

      return block.locator('[data-role="playback-menu"]');
    },
  },
  {
    id: 'video-small-sheet',
    title: 'Small video player → quick row',
    group: 'Floating cards and toolbars',
    source: ['src/tools/video/controls.ts'],
    open: async (page) => {
      await mount(page, [{ type: 'video', data: { url: VIDEO_URL, width: 45 } }]);
      const block = await playPaused(page);

      await block.getByRole('button', { name: 'Settings' }).click();

      return block.locator('[data-role="playback-menu"]');
    },
  },
  {
    id: 'emoji-colon-menu',
    title: '":" emoji menu',
    group: 'Editor menus',
    source: ['src/components/modules/blockEvents/composers/emojiTrigger.ts'],
    open: async (page) => {
      await mountBlocks(page, para(''));
      await page.locator('[data-blok-component="paragraph"] [contenteditable]').click();
      await page.keyboard.type(':fi');

      return page.getByTestId('emoji-menu');
    },
  },
  {
    id: 'callout-emoji-picker',
    title: 'Callout → emoji picker',
    group: 'Editor menus',
    source: ['src/tools/callout/emoji-picker/index.ts'],
    open: async (page) => {
      await mountBlocks(page, [{ type: 'callout', data: { emoji: '💡', color: 'default' } }] as never);
      await page.getByTestId('callout-emoji-btn').click();
      await page.locator('[data-emoji-picker-body]').waitFor();

      return page.locator('[data-blok-emoji-picker]').last();
    },
  },
  {
    id: 'page-icon-picker',
    title: 'Page title → icon picker',
    group: 'Editor menus',
    source: ['src/components/modules/pageTitle/icon-control.ts'],
    open: async (page) => {
      await mount(page, para('Body'), { config: { pageTitle: true }, data: { title: 'Plans', icon: { type: 'emoji', value: '🌿' } } });
      await page.getByTestId('page-header-icon').click();
      await page.locator('[data-emoji-picker-body]').waitFor();

      return page.locator('[data-blok-emoji-picker]').last();
    },
  },
  {
    id: 'annotation-editor',
    title: 'Hint → editor card',
    group: 'Floating cards and toolbars',
    source: ['src/components/inline-tools/inline-tool-annotation.ts'],
    open: async (page) => {
      await mount(page, para('The manager blamed the new kitchen layout.'), { tools: { annotation: 'BlokAnnotation' } });
      await selectWord(page, 'The manager blamed the new kitchen layout.', 27, 41);
      await page.locator('[data-blok-testid="inline-toolbar"] [data-blok-item-name="annotation"]').click();
      await page.getByTestId('inline-annotation-text').waitFor();

      return openedPopover(page);
    },
  },
  {
    id: 'annotation-reader',
    title: 'Hint → reader card',
    group: 'Floating cards and toolbars',
    source: ['src/components/utils/annotation-card.ts'],
    open: async (page) => {
      await mount(page, para(ANNOTATED), { tools: { annotation: 'BlokAnnotation' } });
      const box = await page.locator('[data-blok-annotation]').boundingBox();

      if (box === null) throw new Error('no hint');
      await page.mouse.move(box.x + 6, box.y + box.height / 2);
      await page.mouse.move(box.x + 14, box.y + box.height / 2);
      await page.locator('[data-blok-testid="annotation-card"][data-state="open"]').waitFor();

      // The wrapper holds the stem and the surface, so the shot shows both.
      return page.getByTestId('annotation-card');
    },
  },
  {
    id: 'equation-editor',
    title: 'Equation → editor card',
    group: 'Floating cards and toolbars',
    source: ['src/components/inline-tools/inline-tool-equation.ts'],
    open: async (page) => {
      await openMore(page, MORE_TOOLS);
      await page.locator('[data-blok-item-name="equation"]').click();
      await page.getByTestId('inline-equation-input').waitFor();

      return openedPopover(page);
    },
  },
  {
    id: 'block-toolbar-actions',
    title: 'Block "+" and ⋮⋮ buttons',
    group: 'Floating cards and toolbars',
    source: ['src/components/modules/toolbar/plus-button.ts', 'src/components/modules/toolbar/settings-toggler.ts', 'src/components/modules/toolbar/index.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Hover this block'));
      await page.getByText('Hover this block').hover();
      await page.getByTestId('settings-toggler').waitFor();

      return page.locator('[data-blok-toolbar-actions]').first();
    },
  },
  {
    id: 'toolbox-preview',
    title: 'Toolbox → preview card',
    group: 'Floating cards and toolbars',
    source: ['src/components/ui/toolbox-preview.ts'],
    open: async (page) => {
      await mountBlocks(page, para(''));
      const paragraph = page.locator('[data-blok-component="paragraph"] [contenteditable]');

      await paragraph.click();
      await paragraph.type('/');
      await page.getByTestId('toolbox-popover').locator('[data-blok-item-name="header-1"]').hover();

      return page.getByTestId('toolbox-preview');
    },
  },
  {
    id: 'link-hover-card',
    title: 'Link hover card',
    group: 'Floating cards and toolbars',
    source: ['src/components/utils/link-hover-card.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Read <a href="https://example.com">the docs</a> first'));
      await page.locator('[data-blok-tool="paragraph"] a').hover();
      await page.locator('[data-blok-testid="link-hover-card"][data-state="open"]').waitFor();

      return page.getByTestId('link-hover-card');
    },
  },
  {
    id: 'tooltip',
    title: 'Tooltip',
    group: 'Floating cards and toolbars',
    source: ['src/components/utils/tooltip.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Hover this block'));
      await page.getByText('Hover this block').hover();
      await page.getByTestId('settings-toggler').hover();
      await page.locator('[data-blok-testid="tooltip"][data-blok-shown="true"]').waitFor();

      return page.getByTestId('tooltip');
    },
  },
  {
    id: 'notifier-toast',
    title: 'Notifier toast',
    group: 'Floating cards and toolbars',
    source: ['src/components/utils/notifier/draw.ts', 'src/components/utils/notifier/index.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Body'));
      await page.evaluate(() => (window as unknown as { blokInstance: { notifier: { show(o: unknown): void } } }).blokInstance.notifier.show({ message: 'Saved to Roadmap', style: 'success', time: 60000 }));

      return page.getByTestId('notifier-container').locator('xpath=./*[starts-with(@data-blok-testid, "notification")]').first();
    },
  },
  {
    id: 'notifier-confirm',
    title: 'Confirm dialog',
    group: 'Dialogs',
    source: ['src/components/utils/notifier/draw.ts', 'src/components/utils/notifier/index.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Body'));
      await page.evaluate(() => (window as unknown as { blokInstance: { notifier: { show(o: unknown): void } } }).blokInstance.notifier.show({ message: 'Delete current block?', type: 'confirm', style: 'error', okText: 'Yes, delete', cancelText: 'No, keep' }));

      return page.getByTestId('notifier-container').locator('xpath=./*[starts-with(@data-blok-testid, "notification")]').first();
    },
  },
  {
    id: 'find-bar',
    title: 'Find bar',
    group: 'Floating cards and toolbars',
    source: ['src/components/modules/find/find-bar.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Find a word here'));
      await page.locator('[data-blok-element-content] [contenteditable="true"]').first().click();
      await page.keyboard.press('ControlOrMeta+f');
      await page.getByTestId('find-input').fill('word');

      return page.getByTestId('find-dock');
    },
  },
  {
    id: 'assistant-bar',
    title: 'Ask AI bar',
    group: 'Floating cards and toolbars',
    source: ['src/components/modules/assistant/assistant-bar.ts'],
    open: async (page) => {
      await mount(page, para('Write about the plan'), { assistant: true });
      await page.locator('[data-blok-element-content] [contenteditable="true"]').first().click();
      await page.keyboard.press('ControlOrMeta+j');
      const bar = page.getByTestId('assistant-bar');

      await bar.waitFor();
      // The send button's halo turns forever (paused at rest), so the law's wait for every animation to finish never ends.
      await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity).forEach((a) => a.cancel()));

      return bar;
    },
  },
  {
    id: 'image-corner-toolbar',
    title: 'Image → corner toolbar',
    group: 'Floating cards and toolbars',
    source: ['src/tools/image/ui.ts'],
    open: async (page) => {
      await mountBlocks(page, [{ type: 'image', data: { url: IMAGE_URL, alt: 'pic', size: 'md', alignment: 'center' } }] as never);
      const block = page.locator('[data-blok-tool="image"]');

      await block.getByRole('img').hover();
      const bar = block.locator('[data-role="image-overlay"]');

      await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-role="image-overlay"]') as Element).opacity === '1');

      return bar;
    },
  },
  {
    id: 'image-align-popover',
    title: 'Image → align popover',
    group: 'Floating cards and toolbars',
    source: ['src/tools/image/ui.ts'],
    open: async (page) => {
      await mountBlocks(page, [{ type: 'image', data: { url: IMAGE_URL, alt: 'pic', size: 'md', alignment: 'center' } }] as never);
      const block = page.locator('[data-blok-tool="image"]');

      await block.getByRole('img').hover();
      await block.locator('[data-action="align-trigger"]').click();

      return block.locator('[data-role="align-popover"]');
    },
  },
  {
    id: 'embed-hover-toolbar',
    title: 'Embed → hover toolbar',
    group: 'Floating cards and toolbars',
    source: ['src/tools/link/embed/overlay.ts'],
    open: async (page) => {
      // Never load the real site. In CI codepen.io can answer with a bot check that
      // sends `Origin-Agent-Cluster: ?1`. With that page in the frame, Chromium sends
      // the parent page no pointer events over it, so the toolbar never shows.
      await page.route('https://codepen.io/**', (route) => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><p>Stub pen</p></body>' }));
      await mountBlocks(page, [{ type: 'embed', data: { service: 'codepen', source: 'https://codepen.io/team/pen/abc123', embed: 'https://codepen.io/abc123?default-tab=result' } }] as never);
      // The frame's first document is about:blank. Hover once the stub is in.
      await page.frameLocator('[data-blok-tool="embed"] iframe').getByText('Stub pen').waitFor();
      await page.locator('[data-blok-tool="embed"] [data-role="embed-figure"]').hover();
      const bar = page.locator('[data-blok-tool="embed"] [data-role="embed-overlay"]');

      await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-role="embed-overlay"]') as Element).opacity === '1');

      return bar;
    },
  },
  {
    id: 'table-size-card',
    title: 'Full-screen table → size card',
    group: 'Floating cards and toolbars',
    source: ['src/tools/table/table-fullscreen.ts'],
    open: async (page) => {
      await mountBlocks(page, TABLE);
      await page.locator('[data-blok-tool="table"]').hover();
      await page.getByRole('button', { name: 'Open in full screen' }).click();
      await page.getByRole('dialog', { name: 'Table' }).waitFor();
      await page.getByRole('button', { name: 'Change table size' }).click();

      return page.getByRole('group', { name: 'Change table size' });
    },
  },
  {
    id: 'audio-speed-card',
    title: 'Audio player → speed card',
    group: 'Floating cards and toolbars',
    source: ['src/tools/audio/controls.ts'],
    open: async (page) => {
      await mountBlocks(page, [{ type: 'audio', data: { url: AUDIO_URL, title: 'Song', caption: 'Song' } }] as never);
      const audio = page.locator('[data-blok-tool="audio"]');

      await audio.hover();
      await audio.locator('[data-role="audio-speed"]').click({ force: true });

      return audio.getByRole('menu');
    },
  },
  {
    id: 'page-cover-controls',
    title: 'Page cover → Change and Reposition',
    group: 'Floating cards and toolbars',
    source: ['src/components/modules/pageTitle/cover-control.ts'],
    open: async (page) => {
      await mount(page, para('Body'), { config: { pageTitle: { cover: true } }, data: { title: 'Plans', cover: { type: 'image', url: IMAGE_URL } } });
      await page.getByTestId('page-cover').hover();
      await page.getByTestId('page-cover-change').waitFor();

      return page.locator('[data-blok-page-cover-controls]');
    },
  },
];
