import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';

type Block = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };
/** `tools:<Export>` loads from /dist/tools.mjs; `win:<Global>` reads a window global; `page` is the page tool with a fake host. */
type Tools = Record<string, string>;

const AUDIO_URL = '/test/playwright/fixtures/audio/sample.mp3';
const IMAGE_URL = '/test/playwright/fixtures/image/shot.png';
const MISSING_IMAGE_URL = '/test/playwright/fixtures/image/missing-on-purpose.png';
const PDF = join(process.cwd(), 'test/playwright/fixtures/pdf/three-pages.pdf');

/** `people`: the host's people for person mentions; functions cannot cross into the page, so the list does. */
const mount = async (page: Page, blocks: Block[], tools: Tools = {}, width = 650, people?: unknown[]): Promise<void> => {
  await page.evaluate(async ({ input, wanted, maxWidth, directory }) => {
    const win = window as unknown as Record<string, unknown> & {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      defaultBlockTools: Record<string, { class: unknown }>;
    };

    if (win.blokInstance) {
      await win.blokInstance.destroy?.();
      win.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = `max-width:${maxWidth}px;margin:200px auto 0`;
    document.body.appendChild(holder);
    const toolsUrl = '/dist/tools.mjs';
    const bundle = Object.values(wanted).some((from) => from.startsWith('tools:')) ? await import(toolsUrl) as Record<string, unknown> : {};
    const pages: Record<string, unknown> = {
      roadmap: { title: 'Roadmap', icon: { type: 'emoji', value: '🗺️' }, path: ['Workspace'] },
      secret: { access: 'none' },
    };
    const pageConfig = {
      href: (pageId: string) => `/pages/${pageId}`,
      resolve: (pageId: string) => pages[pageId] ?? null,
      open: () => undefined,
      setIcon: () => undefined,
      rename: () => undefined,
    };
    const tools: Record<string, unknown> = {};

    for (const [name, from] of Object.entries(wanted)) {
      if (from === 'page') {
        tools[name] = { class: win.defaultBlockTools.page.class, config: pageConfig };
      } else {
        tools[name] = { class: from.startsWith('tools:') ? bundle[from.slice(6)] : win[from.slice(4)] };
      }
    }
    win.blokInstance = new win.Blok({
      holder,
      tools,
      data: { blocks: input },
      ...(directory === null ? {} : { people: { list: () => directory } }),
    });
    await win.blokInstance.isReady;
  }, { input: blocks, wanted: tools, maxWidth: width, directory: people ?? null });
};

const DATABASE_TOOLS: Tools = { database: 'win:BlokDatabase', 'database-row': 'win:BlokDatabaseRow' };

const openPdfPreview = async (page: Page): Promise<Locator> => {
  await mount(page, [{ type: 'paragraph', data: { text: '' } }], { file: 'tools:File' });
  await page.locator('[data-blok-component="paragraph"] [contenteditable]').click();
  await page.keyboard.type('/file', { delay: 50 });
  await page.locator('[data-blok-item-name="file"]').click();
  await page.getByTestId('file-input').setInputFiles(PDF);
  await page.getByRole('button', { name: /three-pages\.pdf/i }).click();
  const dialog = page.getByRole('dialog');

  await dialog.getByRole('region', { name: 'Page 1', exact: true }).waitFor();

  return dialog;
};

const openDarkroom = async (page: Page): Promise<Locator> => {
  await mount(page, [{ type: 'image', data: { url: IMAGE_URL } }]);
  const image = page.locator('[data-blok-tool="image"]');

  await image.hover();
  await image.locator('[data-action="crop"]').click();
  await page.locator('[data-role="darkroom-stage"][data-settled]').waitFor();

  return page.getByRole('dialog', { name: 'Crop image' });
};

const PAGE_BLOCKS = (pageId: string): Block[] => [
  { id: 'intro', type: 'paragraph', data: { text: 'Above the page.' } },
  { id: 'link', type: 'page', data: { pageId } },
];

const TEXT_DATABASE: Block[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }, { id: 'p-notes', name: 'Notes', type: 'text', position: 'a1' }],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v1',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', title: 'Alpha', properties: { 'p-title': 'Alpha', 'p-notes': 'Ships Friday' } } },
];

export const surfaces: { id: string; title: string; group: string; source: string[]; open: (page: Page) => Promise<Locator> }[] = [
  {
    id: 'leave-banner',
    title: 'Leave banner (images with problems)',
    group: 'Dialogs',
    source: ['src/components/utils/leave-banner.ts'],
    open: async (page) => {
      await mount(page, [{ type: 'image', data: { url: MISSING_IMAGE_URL } }]);
      await page.locator('[data-blok-tool="image"] [data-role="error-state"]').waitFor();
      // Not awaited: the promise settles only when a banner button is pressed.
      await page.evaluate(() => {
        void (window as unknown as { blokInstance: { confirmLeave(): Promise<boolean> } }).blokInstance.confirmLeave();
      });

      return page.getByTestId('leave-banner');
    },
  },
  {
    id: 'audio-cover-picker',
    title: 'Audio → cover picker',
    group: 'Floating cards and toolbars',
    source: ['src/tools/audio/cover-picker.ts'],
    open: async (page) => {
      await mount(page, [{ type: 'audio', data: { url: AUDIO_URL, title: 'Song' } }]);
      const audio = page.locator('[data-blok-tool="audio"]');

      await audio.locator('[data-role="audio-cover"]').hover();
      await audio.locator('[data-role="audio-cover-change"]').click();

      return page.locator('[data-role="audio-cover-picker"]');
    },
  },
  {
    id: 'math-editor',
    title: 'Block equation → editor',
    group: 'Floating cards and toolbars',
    source: ['src/tools/math/editor.ts'],
    open: async (page) => {
      await mount(page, [{ type: 'math', data: { latex: 'a^2+b^2=c^2' } }], { math: 'win:BlokBlockEquation' });
      await page.locator('[data-blok-math-card]').click();

      return page.getByRole('dialog', { name: 'Equation (LaTeX)' });
    },
  },
  {
    id: 'database-starter-modal',
    title: 'New database → Customize template',
    group: 'Dialogs',
    source: ['src/tools/database/database-starter-modal.ts'],
    open: async (page) => {
      await mount(page, [{ id: 'p0', type: 'paragraph', data: { text: '' } }], DATABASE_TOOLS, 1100);
      await page.locator('[data-blok-id="p0"] [contenteditable]').focus();
      await page.keyboard.type('/database');
      await page.getByTestId('toolbox-popover').locator('[data-blok-item-name="database"]:visible').click();
      await page.getByTestId('database-new-database-panel').getByRole('button', { name: 'Tasks Tracker' }).click();
      await page.getByRole('dialog', { name: 'Customize Tasks Tracker' }).waitFor();

      return page.getByTestId('database-starter-modal');
    },
  },
  {
    id: 'file-preview',
    title: 'File → preview dialog',
    group: 'Dialogs',
    source: ['src/tools/file/preview-modal.ts'],
    open: openPdfPreview,
  },
  {
    id: 'file-preview-pill',
    title: 'File preview → page and zoom pill',
    group: 'Floating cards and toolbars',
    source: ['src/tools/file/preview-chrome.ts'],
    open: async (page) => {
      const dialog = await openPdfPreview(page);

      return dialog.locator('[data-role="file-preview-pill"]');
    },
  },
  {
    id: 'image-alt-popover',
    title: 'Image → alt text popover',
    group: 'Floating cards and toolbars',
    source: ['src/tools/image/alt-popover.ts'],
    open: async (page) => {
      await mount(page, [{ type: 'image', data: { url: IMAGE_URL, naturalWidth: 800, naturalHeight: 600 } }]);
      await page.locator('[data-blok-tool="image"] img').hover();
      await page.locator('[data-blok-tool="image"] [data-action="alt-edit"]').click();

      return page.locator('[data-role="image-alt-popover"]');
    },
  },
  {
    id: 'image-darkroom',
    title: 'Image editor',
    group: 'Dialogs',
    source: ['src/tools/image/darkroom/index.ts'],
    open: openDarkroom,
  },
  {
    id: 'image-darkroom-markup',
    title: 'Image editor → Markup panel',
    group: 'Floating cards and toolbars',
    source: ['src/tools/image/darkroom/markup-panel.ts'],
    open: async (page) => {
      const dialog = await openDarkroom(page);
      const section = dialog.getByRole('group', { name: 'Markup', exact: true });

      await section.getByRole('heading', { name: 'Markup', exact: true }).click();
      await section.locator('xpath=./*[last()]').waitFor();

      // The studio card holds the panel; judged alone, the panel's controls lose the card edge they sit near.
      return dialog.locator('[data-role="darkroom-studio"]');
    },
  },
  {
    id: 'image-darkroom-shortcuts',
    title: 'Image editor → keyboard shortcuts sheet',
    group: 'Dialogs',
    source: ['src/tools/image/darkroom/shortcuts.ts'],
    open: async (page) => {
      await openDarkroom(page);
      await page.keyboard.press('?');

      return page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    },
  },
  {
    id: 'page-hover-preview',
    title: 'Page block → hover preview',
    group: 'Floating cards and toolbars',
    source: ['src/tools/page/hover-preview.ts'],
    open: async (page) => {
      await mount(page, PAGE_BLOCKS('roadmap'), { page: 'page' });
      await page.getByTestId('page-title').filter({ hasText: 'Roadmap' }).waitFor();
      await page.getByTestId('page-link').hover();

      return page.getByTestId('page-hover-preview');
    },
  },
  {
    id: 'date-mention-card',
    title: 'Date chip → hover card',
    group: 'Floating cards and toolbars',
    source: ['src/components/ui/date-mention-card.ts'],
    open: async (page) => {
      await mount(page, [{ type: 'paragraph', data: { text: 'Due <time data-blok-date="2030-06-14">June 14, 2030</time>' } }]);
      await page.getByText('June 14, 2030').hover();

      return page.getByTestId('date-mention-card');
    },
  },
  {
    id: 'person-mention-card',
    title: 'Person chip → hover card',
    group: 'Floating cards and toolbars',
    source: ['src/components/ui/person-mention-card.ts'],
    open: async (page) => {
      await mount(page, [{ type: 'paragraph', data: { text: 'Ask <span data-blok-person="u-ada">@Ada Lovelace</span>' } }], {}, 650, [
        { id: 'u-ada', name: 'Ada Lovelace', role: 'Member', email: 'ada@example.com', timeZone: 'UTC' },
      ]);
      await page.getByText('@Ada Lovelace').hover();

      return page.getByTestId('person-mention-card');
    },
  },
  {
    id: 'page-block-emoji-picker',
    title: 'Page block menu → Edit icon',
    group: 'Editor menus',
    source: ['src/tools/page/index.ts'],
    open: async (page) => {
      await mount(page, PAGE_BLOCKS('roadmap'), { page: 'page' });
      await page.getByTestId('page-title').filter({ hasText: 'Roadmap' }).waitFor();
      await page.getByTestId('page-link').click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Edit icon' }).click();
      await page.locator('[data-emoji-picker-body]').waitFor();

      return page.locator('[data-blok-emoji-picker]').last();
    },
  },
  {
    id: 'page-no-access-dialog',
    title: 'Page block → no access dialog',
    group: 'Dialogs',
    source: ['src/tools/page/index.ts'],
    open: async (page) => {
      await mount(page, PAGE_BLOCKS('secret'), { page: 'page' });
      const link = page.getByTestId('page-link');

      await link.and(page.locator('[data-blok-page-state="no-access"]')).waitFor();
      await link.click();

      return page.getByRole('dialog', { name: 'You can’t open this page' });
    },
  },
  {
    id: 'db-text-cell-editor',
    title: 'Database → text cell editor',
    group: 'Database panels',
    source: ['src/tools/database/cells/text-editor.ts'],
    open: async (page) => {
      await mount(page, TEXT_DATABASE, DATABASE_TOOLS, 900);
      await page.locator('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="p-notes"]').click();
      await page.locator('[data-blok-database-cell-input="text"]').waitFor();

      return page.locator('[data-blok-popover-container]:has([data-blok-database-cell-input="text"]):visible').last();
    },
  },
];
