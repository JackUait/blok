/**
 * Editor states the rounding law opens to reach corner rules no plain surface shows:
 * inline marks, slash search, block chrome states, toasts, the full-screen table, find,
 * Ask AI replies and the toolbox preview drawings.
 */
import type { Locator, Page } from '@playwright/test';

type Block = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };
type Surface = { id: string; title: string; group: string; source: string[]; open: (page: Page) => Promise<Locator> };
type Boot = {
  /** Tool name → `win:<Global>`, `tools:<Export>` from /dist/tools.mjs, `page` (page tool with image icons) or `styles` (a tool drawn from `api.styles`). */
  tools?: Record<string, string>;
  /** Config for a tool named in `tools`. */
  toolConfig?: Record<string, Record<string, unknown>>;
  config?: Record<string, unknown>;
  data?: Record<string, unknown>;
  /** Ask AI with a scripted model: answers in order; `hold` makes the first call wait for `window.__roundRelease`. */
  assistant?: { script: unknown[]; hold?: boolean; stream?: unknown[] };
};

const IMAGE_URL = '/test/playwright/fixtures/image/shot.png';

const boot = async (page: Page, blocks: Block[], opts: Boot = {}): Promise<void> => {
  await page.evaluate(async ({ input, o, image }) => {
    type Api = { styles: Record<string, string> };
    const win = window as unknown as Record<string, unknown> & {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
      defaultBlockTools: Record<string, { class: unknown }>;
      __roundRelease?: () => void;
    };

    if (win.blokInstance) {
      await win.blokInstance.destroy?.();
      win.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:650px;margin:200px auto 0';
    document.body.appendChild(holder);
    const wanted = Object.entries(o.tools ?? {});
    const toolsUrl = '/dist/tools.mjs';
    const bundle = wanted.some(([, from]) => from.startsWith('tools:')) ? await import(toolsUrl) as Record<string, unknown> : {};
    const pages = [
      { pageId: 'roadmap', title: 'Roadmap', status: 'draft', icon: { type: 'image', url: image } },
      { pageId: 'notes', title: 'Road notes', icon: { type: 'image', url: image } },
    ];

    /** A plugin's block drawn only from the classes `api.styles` hands out. */
    class StylesTool {
      private readonly api: Api;

      constructor({ api }: { api: Api }) {
        this.api = api;
      }

      public static get toolbox(): { title: string; icon: string } {
        return { title: 'Styles', icon: '' };
      }

      public render(): HTMLElement {
        const s = this.api.styles;
        const root = document.createElement('div');
        const input = document.createElement('input');
        const loader = document.createElement('div');

        root.className = s.block;
        root.style.cssText = 'display:flex;gap:8px;align-items:center';
        input.className = s.input;
        input.placeholder = 'Paste a link';
        loader.className = s.loader;
        loader.style.cssText = 'width:40px;height:40px';
        root.append(input, loader);
        // An inline tool button fills its toolbar's height, so it gets a toolbar-high host.
        const bar = document.createElement('span');

        bar.style.cssText = 'display:inline-flex;height:28px';
        for (const [name, label] of [['button', 'Upload'], ['settingsButton', '⋯'], ['inlineToolButton', 'B']]) {
          const button = document.createElement('button');

          button.type = 'button';
          button.className = s[name];
          button.textContent = label;
          (name === 'inlineToolButton' ? bar : root).append(button);
        }
        root.append(bar);

        return root;
      }

      public save(): Record<string, never> {
        return {};
      }
    }
    const tools: Record<string, unknown> = {};

    for (const [name, from] of wanted) {
      if (from === 'page') {
        tools[name] = {
          class: win.defaultBlockTools.page.class,
          config: {
            search: (query: string) => Promise.resolve(pages.filter((p) => p.title.toLowerCase().includes(query.toLowerCase()))),
            resolve: (pageId: string) => pages.find((p) => p.pageId === pageId) ?? null,
            href: (pageId: string) => `/pages/${pageId}`,
          },
        };
      } else if (from === 'styles') {
        tools[name] = { class: StylesTool };
      } else {
        tools[name] = { class: from.startsWith('tools:') ? bundle[from.slice(6)] : win[from.slice(4)], config: o.toolConfig?.[name] ?? {} };
      }
    }
    const config: Record<string, unknown> = { holder, tools, ...(o.config ?? {}), data: { ...(o.data ?? {}), blocks: input } };
    const ai = o.assistant;

    if (ai !== undefined) {
      const script = [...ai.script];
      let calls = 0;

      config.agent = {
        assistant: {
          name: 'Claude',
          model: async (request: { signal: AbortSignal; onStream?: (event: unknown) => void }) => {
            calls += 1;
            if (calls === 1) {
              (ai.stream ?? []).forEach((event) => request.onStream?.(event));
              if (ai.hold === true) {
                await new Promise<void>((resolve) => {
                  win.__roundRelease = resolve;
                  request.signal.addEventListener('abort', () => resolve());
                });
              }
            }

            return script.shift() ?? new Promise(() => undefined);
          },
        },
      };
    }
    win.blokInstance = new win.Blok(config);
    await win.blokInstance.isReady;
  }, { input: blocks, o: opts, image: IMAGE_URL });
};

/** The content wrapper of the block with this id: what a Block state returns. */
const content = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"]`).locator('[data-blok-element-content]').first();

/** Infinite animations (a spinner, a shimmer) never finish, so the law's wait for every animation would never end. */
const stopEndless = (page: Page): Promise<void> => page.evaluate(() => {
  document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity).forEach((a) => a.cancel());
});

const show = (page: Page, options: Record<string, unknown>): Promise<void> => page.evaluate((o) => {
  (window as unknown as { blokInstance: { notifier: { show(x: unknown): void } } }).blokInstance.notifier.show({ ...o, actions: (o.actions as { label: string; primary?: boolean; busyOnClick?: boolean }[] | undefined)?.map((a) => ({ ...a, onClick: () => undefined })) });
}, options);

const toastCard = (page: Page): Locator => page.getByTestId('notifier-container').locator('[data-blok-toast][data-state="open"]').first();

const typeSlash = async (page: Page, text: string, typed: string): Promise<void> => {
  await boot(page, [{ id: 'p1', type: 'paragraph', data: { text } }]);
  const editable = content(page, 'p1').locator('[contenteditable="true"]');

  await editable.click();
  await page.keyboard.press('End');
  await page.keyboard.type(typed);
  await content(page, 'p1').locator('[data-blok-slash-search]').waitFor();
};

/** Hovers a toolbox row and returns the preview card with its drawing. */
const previewOf = (item: string, preview: string): Surface => ({
  id: `toolbox-preview-${item}`,
  title: `Toolbox → preview of ${item}`,
  group: 'Floating cards and toolbars',
  source: ['src/components/ui/toolbox-preview.ts'],
  open: async (page) => {
    await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: '' } }]);
    await content(page, 'p1').locator('[contenteditable="true"]').click();
    await page.keyboard.type('/');
    await page.getByTestId('toolbox-popover').locator(`[data-blok-item-name="${item}"]`).hover();
    const card = page.getByTestId('toolbox-preview');

    await card.locator(`[data-blok-preview="${preview}"]`).waitFor();
    await stopEndless(page);

    return card;
  },
});

const FILL = 'background-color: var(--blok-yellow-fill-soft-overlay)';
const MARKS = `A <mark style="${FILL}">lone</mark> fill, <mark style="${FILL}">two</mark><mark style="background-color: var(--blok-blue-fill-soft-overlay)">fills</mark> that touch, <code>inline code</code> and <span data-blok-annotation="The step that limits the chain.">a hint</span>.`;

const insertCall = (text: string): unknown => ({
  stop_reason: 'tool_use',
  content: [{ type: 'tool_use', id: `use-${text}`, name: 'blok_execute', input: { commands: [{ name: 'block.insert', args: { type: 'paragraph', data: { text }, position: 'end' } }] } }],
});
const REPLY = 'Run this first:\n\n```\nyarn build\n```\n\nThen run `yarn test`.\n\n> [!NOTE]\n> It takes a minute.';

const askAi = async (page: Page, assistant: NonNullable<Boot['assistant']>): Promise<Locator> => {
  await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: 'Write about the plan' } }], { assistant });
  await content(page, 'p1').locator('[contenteditable="true"]').click();
  await page.keyboard.press('ControlOrMeta+j');
  const bar = page.getByTestId('assistant-bar');

  await bar.getByRole('textbox').fill('Add a closing line');
  await page.keyboard.press('Enter');

  return bar;
};

export const surfaces: Surface[] = [
  {
    id: 'paragraph-inline-marks',
    title: 'Paragraph with fills, touching fills, inline code and a hint',
    group: 'Block states',
    source: ['src/styles/preflight.css', 'src/components/utils/mark-joins.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: MARKS } }], { tools: { annotation: 'win:BlokAnnotation' } });
      await content(page, 'p1').locator('[data-blok-mark-joined]').first().waitFor({ state: 'attached' });

      return content(page, 'p1');
    },
  },
  {
    id: 'paragraph-equation-editing',
    title: 'Equation chip being edited',
    group: 'Block states',
    source: ['src/components/inline-tools/inline-tool-equation.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: 'Area is <span data-latex="\\pi r^2">\\pi r^2</span> here' } }], { tools: { equation: 'tools:Equation' } });
      await content(page, 'p1').locator('[data-latex]').click();
      await content(page, 'p1').locator('[data-latex][data-blok-equation-editing]').waitFor({ state: 'attached' });

      return content(page, 'p1');
    },
  },
  {
    id: 'slash-search-empty',
    title: '"/" in an empty paragraph: the search pill',
    group: 'Block states',
    source: ['src/components/ui/toolbox.ts'],
    open: async (page) => {
      await typeSlash(page, '', '/');

      return content(page, 'p1');
    },
  },
  {
    id: 'slash-search-query',
    title: '"/he" after text: the inline query pill',
    group: 'Block states',
    source: ['src/components/ui/toolbox.ts'],
    open: async (page) => {
      await typeSlash(page, 'Plan', ' /he');
      await content(page, 'p1').locator('[data-blok-slash-search]').waitFor();

      return content(page, 'p1');
    },
  },
  {
    id: 'checklist-items',
    title: 'Checklist items, done and not',
    group: 'Block states',
    source: ['src/tools/list/dom-builder.ts'],
    open: async (page) => {
      await boot(page, [
        { id: 'c1', type: 'list', data: { text: 'Pack the bags', style: 'checklist', checked: true, depth: 0 } },
        { id: 'c2', type: 'list', data: { text: 'Book the train', style: 'checklist', checked: false, depth: 0 } },
      ]);

      return content(page, 'c1');
    },
  },
  {
    id: 'code-preview-modes',
    title: 'Mermaid code block with its view-mode switch',
    group: 'Block states',
    source: ['src/tools/code/dom-builder.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'k1', type: 'code', data: { code: 'graph TD; A-->B', language: 'mermaid' } }]);
      await content(page, 'k1').getByTestId('code-view-mode').waitFor();

      return content(page, 'k1');
    },
  },
  {
    id: 'tabs-empty-tab',
    title: 'Tabs block on an empty tab',
    group: 'Block states',
    source: ['src/tools/tab/index.ts'],
    open: async (page) => {
      await boot(page, [
        { id: 'tb', type: 'tabs', data: {}, content: ['t1'] },
        { id: 't1', type: 'tab', data: { title: 'Notes' }, parent: 'tb' },
      ]);
      await content(page, 'tb').locator('[data-blok-tab-empty]').waitFor();

      return content(page, 'tb');
    },
  },
  {
    id: 'table-cell-two-selected',
    title: 'Two selected blocks in one table cell',
    group: 'Block states',
    source: ['src/tools/table/index.ts'],
    open: async (page) => {
      // One cell only: a lone selected block elsewhere would carry the full selection tint, which this law does not judge.
      await boot(page, [{ id: 'tbl', type: 'table', data: { withHeadings: false, content: [['One']] } }]);
      const cell = page.locator('[data-blok-table-cell-row="0"][data-blok-table-cell-col="0"]');

      await cell.getByText('One').click();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Two');
      // Text, then the line, then every block in the table.
      for (let press = 0; press < 3; press++) {
        await page.keyboard.press('ControlOrMeta+a');
      }
      await cell.locator('[data-blok-selected="true"]').nth(1).waitFor();

      return content(page, 'tbl');
    },
  },
  {
    id: 'table-fullscreen-grid',
    title: 'Full-screen table, size picked on the grid',
    group: 'Dialogs',
    source: ['src/tools/table/table-fullscreen.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'tbl', type: 'table', data: { withHeadings: true, content: [['Name', 'Status'], ['Login', 'Done']] } }]);
      await page.locator('[data-blok-tool="table"]').hover();
      await page.getByRole('button', { name: 'Open in full screen' }).click();
      await page.getByRole('dialog', { name: 'Table' }).waitFor();
      await page.getByRole('button', { name: 'Change table size' }).click();
      await page.getByRole('button', { name: 'Pick on grid' }).click();
      await page.locator('[data-blok-table-fullscreen-size-grid]:not([hidden])').waitFor();

      return page.getByRole('dialog', { name: 'Table' });
    },
  },
  {
    id: 'emoji-picker-no-results',
    title: 'Emoji picker searched to nothing',
    group: 'Editor menus',
    source: ['src/tools/callout/emoji-picker/index.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'co', type: 'callout', data: { emoji: '💡', color: 'default' } }]);
      await page.getByTestId('callout-emoji-btn').click();
      const picker = page.locator('[data-blok-emoji-picker]').last();

      await picker.getByRole('searchbox').fill('qqzzxxvv');
      await picker.locator('[data-emoji-picker-empty]').waitFor();

      return picker;
    },
  },
  {
    id: 'page-header-actions',
    title: 'Page title hovered with no icon or cover',
    group: 'Floating cards and toolbars',
    source: ['src/components/modules/pageTitle/index.ts', 'src/components/modules/pageTitle/icon-control.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: 'Body' } }], { config: { pageTitle: { cover: true } }, data: { title: 'Plans' } });
      const add = page.locator('[data-blok-page-add-icon]');

      await page.getByText('Plans').hover();
      await add.waitFor();

      return add.locator('xpath=..');
    },
  },
  {
    id: 'page-image-icons',
    title: 'Link picker listing pages with image icons and a draft',
    group: 'Floating cards and toolbars',
    source: ['src/components/inline-tools/inline-tool-link.ts', 'src/tools/page/constants.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: 'Link this word' } }], { tools: { page: 'page' } });
      await page.getByText('Link this word', { exact: true }).evaluate((element) => {
        const range = document.createRange();

        range.setStart(element.firstChild as Node, 5);
        range.setEnd(element.firstChild as Node, 9);
        (element as HTMLElement).focus();
        document.getSelection()?.removeAllRanges();
        document.getSelection()?.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
      });
      await page.getByTestId('inline-toolbar').locator('[data-blok-item-name="link"]').click();
      await page.getByTestId('inline-tool-input').fill('Road');
      await page.locator('[data-link-page-icon] img').first().waitFor();

      return page.locator('[data-blok-popover-container]:has([data-link-page-icon])').last();
    },
  },
  {
    id: 'page-block-image-icon',
    title: 'Page block whose icon is an image',
    group: 'Block states',
    source: ['src/shared/tool-classes/page.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'pg', type: 'page', data: { pageId: 'roadmap' } }], { tools: { page: 'page' } });
      await page.waitForFunction(() => document.querySelector('[data-blok-id="pg"] img') !== null);

      return content(page, 'pg');
    },
  },
  {
    id: 'at-menu-draft',
    title: '"@" page picker listing a draft page',
    group: 'Editor menus',
    source: ['src/tools/page/page-picker.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: '' } }], { tools: { page: 'page' } });
      await content(page, 'p1').locator('[contenteditable="true"]').click();
      await page.keyboard.type('@Road');
      await page.getByTestId('page-picker-option').first().waitFor();

      return page.locator('[data-blok-popover-container]:has([data-blok-testid="page-picker-option"])').last();
    },
  },
  {
    id: 'loading-skeleton',
    title: 'Editor loading skeleton',
    group: 'Block states',
    source: ['src/components/utils/loading-skeleton.ts'],
    open: async (page) => {
      await page.evaluate(async () => {
        const win = window as unknown as Record<string, unknown> & {
          Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => Promise<void> | void };
          blokInstance?: { isReady: Promise<void>; destroy?: () => Promise<void> | void };
        };

        await win.blokInstance?.destroy?.();
        win.blokInstance = undefined;
        document.getElementById('blok')?.remove();
        const holder = document.createElement('div');

        holder.id = 'blok';
        holder.style.cssText = 'max-width:650px;margin:200px auto 0';
        document.body.appendChild(holder);
        // The load never answers, so the skeleton stays.
        win.blokInstance = new win.Blok({ holder, loader: { delay: 0 }, persistence: { load: () => new Promise(() => undefined), save: async () => undefined } });
      });
      const skeleton = page.getByTestId('loading-skeleton');

      await skeleton.waitFor();
      await stopEndless(page);

      return skeleton;
    },
  },
  {
    id: 'color-picker-recents',
    title: 'Block color picker with recently used colors',
    group: 'Editor menus',
    source: ['src/components/shared/color-picker.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: 'Paint this block' } }]);
      // gotoTestPage clears localStorage, so the recents never reach the next test.
      await page.evaluate(() => localStorage.setItem('blok-recent-colors', JSON.stringify([{ name: 'red', field: 'bg' }, { name: 'blue', field: 'text' }])));
      await page.getByText('Paint this block').hover();
      await page.getByTestId('settings-toggler').click();
      await page.getByRole('menuitem', { name: 'Color', exact: true }).click();
      const recent = page.locator('[data-blok-testid$="-section-recent"]').first();

      await recent.waitFor();

      return page.locator('[data-blok-popover-container]:has([data-blok-testid$="-section-recent"])').last();
    },
  },
  {
    id: 'plugin-api-styles',
    title: 'A plugin block drawn with api.styles',
    group: 'Block states',
    source: ['src/components/modules/api/styles.ts'],
    open: async (page) => {
      await boot(page, [{ id: 's1', type: 'styles', data: {} }], { tools: { styles: 'styles' } });
      await stopEndless(page);

      return content(page, 's1');
    },
  },
  {
    id: 'toast-deck',
    title: 'Three stacked toasts with the close-all bar',
    group: 'Floating cards and toolbars',
    source: ['src/components/utils/notifier/index.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: 'Body' } }]);
      for (const name of ['one', 'two', 'three']) {
        await show(page, { message: `Image ${name} failed`, style: 'error', actions: [{ label: 'Retry', primary: true }] });
      }
      const deck = page.getByTestId('notifier-container');

      await deck.locator('[data-blok-toast-clear]').waitFor({ state: 'attached' });
      await toastCard(page).hover();

      return deck;
    },
  },
  {
    id: 'toast-card-busy',
    title: 'Toast card with thumbnails and a busy action',
    group: 'Floating cards and toolbars',
    source: ['src/components/utils/notifier/draw.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: 'Body' } }]);
      await show(page, { message: '2 images failed', detail: 'Check your connection', style: 'error', thumbnails: [null, null], actions: [{ label: 'Retry', primary: true, busyOnClick: true }, { label: 'Show' }] });
      await toastCard(page).getByRole('button', { name: 'Retry' }).click();
      await toastCard(page).getByTestId('notification-spinner').waitFor();
      await stopEndless(page);

      return toastCard(page);
    },
  },
  {
    id: 'toast-compact',
    title: 'Compact one-line toast',
    group: 'Floating cards and toolbars',
    source: ['src/components/utils/notifier/draw.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: 'Body' } }]);
      await show(page, { message: 'Moved to Roadmap', compact: true, time: 60000, actions: [{ label: 'Undo' }] });
      await toastCard(page).hover();

      return toastCard(page);
    },
  },
  {
    id: 'toast-resolved',
    title: 'Toast card after Retry worked',
    group: 'Floating cards and toolbars',
    source: ['src/components/utils/notifier/draw.ts', 'src/components/modules/mediaFailures.ts'],
    open: async (page) => {
      const served = { ok: false };
      const photo = 'test/playwright/fixtures/image/photo.jpg';

      await page.route('**/round-dead.jpg', (route) => (served.ok ? route.fulfill({ path: photo }) : route.fulfill({ status: 404, body: '' })));
      const filler = Array.from({ length: 40 }, (_, i) => ({ id: `f${i}`, type: 'paragraph', data: { text: `Paragraph ${i}` } }));

      await boot(page, [...filler, { id: 'img1', type: 'image', data: { url: '/round-dead.jpg' } }], { tools: { image: 'win:BlokImage' }, toolConfig: { image: { reloadAttempts: 0 } } });
      const card = page.getByTestId('notification-error');

      await card.getByRole('button', { name: 'Retry' }).waitFor();
      served.ok = true;
      // The resolved card closes itself 1600ms after it resolves. A paused clock holds it;
      // the shared page gives the next test a fresh context once a clock is faked.
      await page.clock.install();
      await page.clock.pauseAt(new Date(Date.now() + 60000));
      await card.getByRole('button', { name: 'Retry' }).click();
      await page.locator('[data-blok-toast="card"][data-resolved="true"]').waitFor();
      await page.unroute('**/round-dead.jpg');

      return page.locator('[data-blok-toast="card"][data-resolved="true"]');
    },
  },
  {
    id: 'find-options-on',
    title: 'Find bar with an option turned on',
    group: 'Floating cards and toolbars',
    source: ['src/components/modules/find/find-bar.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: 'Find a Word here and a word there' } }]);
      await content(page, 'p1').locator('[contenteditable="true"]').click();
      await page.keyboard.press('ControlOrMeta+f');
      await page.getByTestId('find-input').fill('word');
      await page.getByTestId('find-options').click();
      await page.getByRole('menuitemcheckbox').first().click();
      await page.keyboard.press('Escape');
      await page.getByTestId('find-options-count').waitFor();

      return page.getByTestId('find-dock');
    },
  },
  {
    id: 'assistant-running',
    title: 'Ask AI while it answers: Stop and the placeholder lines',
    group: 'Floating cards and toolbars',
    source: ['src/components/modules/assistant/assistant-bar.ts'],
    open: async (page) => {
      const commands = [{ name: 'block.insert', args: { type: 'paragraph', data: { text: 'Landed first' }, position: 'end' } }];
      const bar = await askAi(page, {
        script: [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] }],
        hold: true,
        stream: [
          { type: 'tool_start', index: 0, id: 'c1', name: 'blok_execute' },
          { type: 'tool_input', index: 0, json: JSON.stringify({ commands }) },
          { type: 'tool_start', index: 1, id: 'c2', name: 'blok_execute' },
          { type: 'tool_end', index: 0 },
        ],
      });

      await bar.getByRole('button', { name: 'Stop' }).waitFor();
      await bar.locator('[data-blok-ai-slot]').first().waitFor();
      await stopEndless(page);

      return bar;
    },
  },
  {
    id: 'assistant-reply',
    title: 'Ask AI reply with inline code, a code block and a note',
    group: 'Floating cards and toolbars',
    source: ['src/components/modules/assistant/assistant-bar.ts', 'src/markdown/markdownToHtml.ts'],
    open: async (page) => {
      const bar = await askAi(page, { script: [{ stop_reason: 'end_turn', content: [{ type: 'text', text: REPLY }] }] });

      await bar.locator('[data-blok-assistant-reply] pre').waitFor();
      await stopEndless(page);

      return bar;
    },
  },
  {
    id: 'assistant-edited',
    title: 'Ask AI after it wrote into the page: Discard and Keep',
    group: 'Floating cards and toolbars',
    source: ['src/components/modules/assistant/assistant-bar.ts'],
    open: async (page) => {
      const bar = await askAi(page, { script: [insertCall('Written by Claude'), { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Added a line.' }] }] });

      await bar.getByRole('button', { name: 'Keep' }).waitFor();
      await stopEndless(page);

      return bar;
    },
  },
  {
    id: 'block-flash',
    title: 'Block a jump flashed without selecting it',
    group: 'Block states',
    source: ['src/components/utils/flash-block.ts'],
    open: async (page) => {
      await boot(page, [{ id: 'p1', type: 'paragraph', data: { text: 'First line' } }, { id: 'p2', type: 'paragraph', data: { text: 'Second line' } }]);
      // The flash leaves after 950ms; a paused clock holds it.
      await page.clock.install();
      await page.clock.pauseAt(new Date(Date.now() + 60000));
      await page.evaluate(() => (window as unknown as { blokInstance: { blocks: { scrollToBlock(id: string, o: unknown): void } } }).blokInstance.blocks.scrollToBlock('p2', { select: false }));
      const target = page.locator('[data-blok-id="p2"]');

      await target.locator('[data-blok-element-content]').first().and(page.locator('[data-blok-flash]')).waitFor({ state: 'attached' });

      return target;
    },
  },
  {
    id: 'toggle-drop-into-child',
    title: 'Dragging a block over a toggle\'s child: the drop line',
    group: 'Block states',
    source: ['src/components/modules/drag/DragController.ts'],
    open: async (page) => {
      await boot(page, [
        { id: 'tg', type: 'toggle', data: { text: 'Open toggle' }, content: ['c1', 'c2'] },
        { id: 'c1', type: 'paragraph', data: { text: 'Child one' }, parent: 'tg' },
        { id: 'c2', type: 'paragraph', data: { text: 'Child two' }, parent: 'tg' },
        { id: 'p1', type: 'paragraph', data: { text: 'Drag me' } },
      ]);
      // Open state is per viewer, not in the data.
      await page.locator('[data-blok-id="tg"] [data-blok-toggle-arrow]').click();
      await page.locator('[data-blok-id="c1"]').waitFor();
      await page.getByText('Drag me').hover();
      const handle = page.getByTestId('settings-toggler');

      await handle.waitFor();
      const from = await handle.boundingBox();
      const to = await page.locator('[data-blok-id="c1"]').boundingBox();

      if (from === null || to === null) throw new Error('no layout');
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + 20, to.y + to.height - 2, { steps: 12 });
      await page.locator('[data-drop-indicator]').waitFor({ state: 'attached' });

      return content(page, 'tg');
    },
  },
  {
    id: 'toggle-spring-loaded',
    title: 'Closed toggle springing open under a drag',
    group: 'Block states',
    source: ['src/components/modules/drag/utils/ToggleSpringLoader.ts'],
    open: async (page) => {
      await boot(page, [
        { id: 'tg', type: 'toggle', data: { text: 'Closed toggle' } },
        { id: 'p1', type: 'paragraph', data: { text: 'Drag me' } },
      ]);
      // A paused clock holds the spring-open state still.
      await page.clock.install();
      await page.clock.pauseAt(new Date(Date.now() + 60000));
      await page.getByText('Drag me').hover();
      const handle = page.getByTestId('settings-toggler');

      await handle.waitFor();
      const from = await handle.boundingBox();
      const to = await page.getByText('Closed toggle').boundingBox();

      if (from === null || to === null) throw new Error('no layout');
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
      await page.locator('[data-blok-spring-loading]').waitFor({ state: 'attached' });
      await page.clock.runFor(600);
      // Under the drop-into fill the toggle opens with no flash (6343ad7874).
      await page.locator('[data-blok-id="tg"] [data-blok-toggle-arrow][aria-expanded="true"]').first().waitFor({ state: 'attached' });

      return content(page, 'tg');
    },
  },
  previewOf('toggle-header-1', 'toggle-header-1'),
  previewOf('check-list', 'check-list'),
  previewOf('callout', 'callout'),
  previewOf('page', 'page'),
  previewOf('table', 'table'),
  previewOf('code', 'code'),
  previewOf('column_list-2', 'columns-2'),
  previewOf('tabs', 'tabs'),
  previewOf('spacer', 'spacer'),
  previewOf('board', 'board'),
];
