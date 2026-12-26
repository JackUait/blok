import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PageTool } from '../../../../src/tools/page';
import type { PageConfig, PageData } from '../../../../src/tools/page/types';
import { renderPagePreview } from '../../../../src/tools/page/preview';
import { previewLines } from '../../../../src/tools/page/hover-preview';
import { sanitizeBlocks } from '../../../../src/components/utils/sanitizer';
import { convertBlockDataToString } from '../../../../src/components/utils/blocks';
import type { API, BlockOrigin, BlockToolConstructorOptions } from '../../../../types';
import { log } from '../../../../src/components/utils/logger';
import { IconPage20, IconPageEmpty20, IconTable20 } from '../../../../src/components/icons';
import type * as Logger from '../../../../src/components/utils/logger';

vi.mock('../../../../src/components/utils/logger', async (importOriginal) => ({
  ...await importOriginal<typeof Logger>(),
  log: vi.fn(),
}));

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const createMockAPI = (): API =>
  ({
    i18n: { t: (key: string) => key, has: () => true },
  }) as unknown as API;

interface Setup {
  data?: Partial<PageData>;
  config?: PageConfig;
  readOnly?: boolean;
  origin?: BlockOrigin;
  replaySource?: 'history' | 'remote';
  dispatchChange?: ReturnType<typeof vi.fn>;
}

const createOptions = ({
  data = { pageId: 'p1' },
  config = {},
  readOnly = false,
  origin = 'load',
  replaySource,
  dispatchChange = vi.fn(),
}: Setup = {}): BlockToolConstructorOptions<PageData, PageConfig> => ({
  api: createMockAPI(),
  block: { dispatchChange } as never,
  config,
  readOnly,
  data: data as PageData,
  origin,
  ...(replaySource !== undefined && { replaySource }),
});

const anchorOf = (root: HTMLElement): HTMLAnchorElement => {
  const anchor = root.querySelector('a');

  if (anchor === null) {
    throw new Error('no anchor');
  }

  return anchor;
};

const titleOf = (root: HTMLElement): HTMLElement => {
  const title = root.querySelector<HTMLElement>('[data-blok-testid="page-title"]');

  if (title === null) {
    throw new Error('no title');
  }

  return title;
};

const click = (target: HTMLElement, init: MouseEventInit = {}): MouseEvent => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });

  target.dispatchEvent(event);

  return event;
};

const renderResolved = async (tool: PageTool): Promise<HTMLElement> => {
  const root = tool.render();

  tool.rendered();
  await flush();

  return root;
};

describe('Page tool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('render', () => {
    // A block dropped on an open page moves into it (USER 2026-12-21); core reads the page from the root.
    it('names its page for a drop into it while the page opens', async () => {
      const root = await renderResolved(new PageTool(createOptions({ config: { resolve: () => ({ title: 'Roadmap' }) } })));

      expect(root.getAttribute('data-blok-drop-page')).toBe('p1');
    });

    it('names no page for a drop when the page is missing', async () => {
      const root = await renderResolved(new PageTool(createOptions({ config: { resolve: () => null } })));

      expect(root.hasAttribute('data-blok-drop-page')).toBe(false);
    });

    it('renders a mutation-free page root with a link after resolution', async () => {
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Stale roadmap' } },
        config: { resolve: () => ({ title: 'Roadmap' }), href: (id) => `/pages/${id}` },
      }));
      const root = await renderResolved(tool);

      expect(root.getAttribute('data-blok-tool')).toBe('page');
      expect(root.getAttribute('data-blok-mutation-free')).toBe('true');
      expect(anchorOf(root).getAttribute('href')).toBe('/pages/p1');
      expect(titleOf(root).textContent).toBe('Roadmap');
    });

    // Notion's row icon picks pageEmpty for a page with no content, page (with two lines) otherwise.
    it('draws the bare sheet for an empty page and the lined sheet otherwise', async () => {
      const parts = (markup: string): string | null => {
        const holder = document.createElement('div');

        holder.innerHTML = markup;

        return holder.querySelector('svg')?.innerHTML.trim() ?? null;
      };
      const glyphOf = async (empty: boolean | undefined): Promise<Element | null> => {
        const tool = new PageTool(createOptions({ config: { resolve: () => ({ title: 'Roadmap', ...(empty === undefined ? {} : { empty }) }) } }));
        const root = await renderResolved(tool);

        return root.querySelector('a svg');
      };

      expect((await glyphOf(true))?.innerHTML.trim()).toBe(parts(IconPageEmpty20));
      expect((await glyphOf(false))?.innerHTML.trim()).toBe(parts(IconPage20));
      expect((await glyphOf(undefined))?.innerHTML.trim()).toBe(parts(IconPage20));
    });

    // The icon README's one exception (USER, 2026-12-16): like Notion's fitToViewBox, the page
    // sheet fills its svg box, so the drawing is framed on the sheet's own ink box.
    it('frames the row\'s page sheet on its ink, as Notion fits its page icon', async () => {
      const tool = new PageTool(createOptions({ config: { resolve: () => ({ title: 'Roadmap' }) } }));
      const svg = (await renderResolved(tool)).querySelector('a svg');

      expect(svg?.getAttribute('viewBox')).toBe('3.875 2.375 12.25 15.25');
      expect(svg?.hasAttribute('data-blok-page-sheet')).toBe(true);
      expect(svg?.hasAttribute('width')).toBe(false);
      expect(svg?.hasAttribute('height')).toBe(false);
    });

    // Notion marks only a link to page with the arrow; a sub-page's own row has none.
    it('draws no link arrow on a sub-page row', async () => {
      const tool = new PageTool(createOptions({ config: { resolve: () => ({ title: 'Roadmap' }) } }));
      const root = await renderResolved(tool);

      expect(root.querySelector('[data-blok-testid="page-link-arrow"]')).toBeNull();
    });

    it('shows an authorized title as text, never as markup', async () => {
      const evil = '<img src=x onerror=alert(1)>';
      const tool = new PageTool(createOptions({ config: { resolve: () => ({ title: evil }) } }));
      const root = await renderResolved(tool);

      expect(titleOf(root).textContent).toBe(evil);
      expect(root.querySelector('img')).toBeNull();
    });

    it('drops a javascript: href from the host', async () => {
      const tool = new PageTool(createOptions({ config: { resolve: () => ({}), href: () => 'javascript:alert(1)' } }));
      const root = await renderResolved(tool);

      expect(anchorOf(root).hasAttribute('href')).toBe(false);
    });

    it('renders no href when the host gives no href()', async () => {
      const root = await renderResolved(new PageTool(createOptions({ config: { resolve: () => ({}) } })));

      expect(anchorOf(root).hasAttribute('href')).toBe(false);
    });

    it('keeps resolved metadata without a URL when the host href throws', async () => {
      const tool = new PageTool(createOptions({
        config: {
          resolve: () => ({ title: 'Roadmap' }),
          href: () => { throw new Error('URL unavailable'); },
        },
      }));
      const root = await renderResolved(tool);

      expect(titleOf(root).textContent).toBe('Roadmap');
      expect(anchorOf(root).hasAttribute('href')).toBe(false);
    });

    it('removes a stale URL when the host href later throws', async () => {
      let failHref = false;
      const tool = new PageTool(createOptions({
        config: {
          resolve: () => ({ title: 'Roadmap' }),
          href: () => {
            if (failHref) {
              throw new Error('URL unavailable');
            }

            return '/pages/p1';
          },
        },
      }));
      const root = await renderResolved(tool);

      expect(anchorOf(root).getAttribute('href')).toBe('/pages/p1');
      failHref = true;
      expect(() => tool.setData({ pageId: 'p1' })).not.toThrow();
      expect(anchorOf(root).hasAttribute('href')).toBe(false);
    });

    it('shows a localized placeholder for an authorized page without a title', async () => {
      const root = await renderResolved(new PageTool(createOptions({ config: { resolve: () => ({}) } })));

      expect(titleOf(root).textContent).toBe('tools.page.untitled');
      expect(anchorOf(root).getAttribute('data-blok-page-state')).toBe('untitled');
    });

    it('treats a whitespace-only authorized title as untitled', async () => {
      const root = await renderResolved(new PageTool(createOptions({ config: { resolve: () => ({ title: '   ' }) } })));

      expect(titleOf(root).textContent).toBe('tools.page.untitled');
    });

    it('shows an authorized emoji icon as text', async () => {
      const root = await renderResolved(new PageTool(createOptions({
        config: { resolve: () => ({ title: 'A', icon: { type: 'emoji', value: '🗺' } }) },
      })));
      const icon = root.querySelector('[data-blok-testid="page-icon"]');

      expect(icon?.textContent).toBe('🗺');
      expect(icon?.querySelector('svg')).toBeNull();
    });

    it('shows an authorized image icon from a safe url', async () => {
      const root = await renderResolved(new PageTool(createOptions({
        config: { resolve: () => ({ icon: { type: 'image', url: 'https://cdn.test/i.png' } }) },
      })));
      const img = root.querySelector('[data-blok-testid="page-icon"] img');

      expect(img?.getAttribute('src')).toBe('https://cdn.test/i.png');
      expect(img?.getAttribute('loading')).toBe('lazy');
      expect(img?.getAttribute('alt')).toBe('');
    });

    it('falls back to the page glyph when an authorized image icon url is unsafe', async () => {
      const root = await renderResolved(new PageTool(createOptions({
        config: { resolve: () => ({ icon: { type: 'image', url: 'javascript:alert(1)' } }) },
      })));
      const icon = root.querySelector('[data-blok-testid="page-icon"]');

      expect(icon?.querySelector('img')).toBeNull();
      expect(icon?.querySelector('svg')).not.toBeNull();
    });

    it('falls back to the page glyph when the saved icon is malformed', () => {
      const root = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { icon: { type: 'emoji' } as never } },
      })).render();

      expect(root.querySelector('[data-blok-testid="page-icon"] svg')).not.toBeNull();
    });

    it('leaves the keyboard to Blok, so undo and Escape still work after a click', () => {
      const root = new PageTool(createOptions()).render();

      expect(anchorOf(root).hasAttribute('data-blok-keyboard-owner')).toBe(false);
    });

    it('keeps the link out of the tab order and stops a primary mousedown from focusing it', () => {
      const root = new PageTool(createOptions({ config: { href: (id) => `/p/${id}` } })).render();
      const link = anchorOf(root);
      const press = (button: number): MouseEvent => {
        const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button });

        link.dispatchEvent(event);

        return event;
      };

      expect(link.tabIndex).toBe(-1);
      expect(press(0).defaultPrevented).toBe(true);
      expect(press(1).defaultPrevented).toBe(false);
    });
  });

  describe('click', () => {
    it('opens the authorized page through the host on a plain left click', async () => {
      const open = vi.fn();
      const root = await renderResolved(new PageTool(createOptions({
        config: { resolve: () => ({}), open, href: (id) => `/p/${id}` },
      })));
      const event = click(anchorOf(root));

      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith('p1', { event });
      expect(event.defaultPrevented).toBe(true);
    });

    it.each([
      ['meta', { metaKey: true }],
      ['ctrl', { ctrlKey: true }],
      ['shift', { shiftKey: true }],
      ['alt', { altKey: true }],
      ['non-primary button', { button: 1 }],
    ])('leaves a %s click to the browser', async (_name, init) => {
      const open = vi.fn();
      const root = await renderResolved(new PageTool(createOptions({
        config: { resolve: () => ({}), open, href: (id) => `/p/${id}` },
      })));
      const event = click(anchorOf(root), init);

      expect(open).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it('lets an authorized link navigate when the host gives no open()', async () => {
      const root = await renderResolved(new PageTool(createOptions({
        config: { resolve: () => ({}), href: (id) => `/p/${id}` },
      })));
      const event = click(anchorOf(root));

      expect(event.defaultPrevented).toBe(false);
    });
  });

  describe('context menu actions', () => {
    it('marks the page link as a block-menu surface', () => {
      const root = new PageTool(createOptions({
        config: { href: (id) => `/pages/${id}` },
      })).render();

      expect(anchorOf(root).hasAttribute('data-blok-block-context-menu')).toBe(true);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('opens a page URL in a new tab', async () => {
      const open = vi.spyOn(window, 'open').mockImplementation(() => null);
      const tool = new PageTool(createOptions({
        config: { resolve: () => ({}), href: (id) => `https://workspace.test/pages/${id}` },
      }));

      tool.render();
      tool.rendered();
      await flush();
      const settings = tool.renderSettings() as Array<{ name?: string; title?: string; onActivate?: () => void }>;
      const action = settings.find((item) => item.name === 'page-open-new-tab');

      expect(action?.title).toBe('tools.file.previewOpenInNewTab');
      action?.onActivate?.();
      expect(open).toHaveBeenCalledWith('https://workspace.test/pages/p1', '_blank', 'noopener,noreferrer');
    });

    it('does not open a stale settings action after access is denied', async () => {
      const opened = vi.spyOn(window, 'open').mockReturnValue(null);
      let denied = false;
      let notify: (() => void) | undefined;
      const tool = new PageTool(createOptions({
        config: {
          resolve: () => denied ? { access: 'none' } : { title: 'Allowed' },
          subscribe: (_id, onChange) => { notify = onChange; },
          href: () => 'https://workspace.test/pages/p1',
        },
      }));

      tool.render();
      tool.rendered();
      await flush();
      const settings = tool.renderSettings() as Array<{ name?: string; onActivate?: () => void }>;
      const action = settings.find((item) => item.name === 'page-open-new-tab');

      denied = true;
      notify?.();
      await flush();
      action?.onActivate?.();

      expect(opened).not.toHaveBeenCalled();
    });

    it('does not duplicate the built-in copy-link tune', async () => {
      const tool = new PageTool(createOptions({
        config: { resolve: () => ({}), href: (id) => `https://workspace.test/pages/${id}` },
      }));

      tool.render();
      tool.rendered();
      await flush();
      const settings = tool.renderSettings() as Array<{ name?: string }>;

      expect(settings.some((item) => item.name === 'page-copy-url')).toBe(false);
      expect(PageTool.copyAsLink({ pageId: 'p1' }, { href: (id) => `https://workspace.test/pages/${id}` })?.url)
        .toBe('https://workspace.test/pages/p1');
    });

    it('does not copy a link when the host href throws', () => {
      expect(PageTool.copyAsLink({ pageId: 'p1' }, {
        href: () => { throw new Error('URL unavailable'); },
      })).toBeNull();
    });

    it('does not offer a new-tab action when the host href later throws', async () => {
      let failHref = false;
      const tool = new PageTool(createOptions({
        config: {
          resolve: () => ({ title: 'Roadmap' }),
          href: () => {
            if (failHref) {
              throw new Error('URL unavailable');
            }

            return '/pages/p1';
          },
        },
      }));

      await renderResolved(tool);
      failHref = true;
      const settings = tool.renderSettings() as Array<{ name?: string }>;

      expect(settings.some((item) => item.name === 'page-open-new-tab')).toBe(false);
    });

    it('does not offer navigation for a missing page or unsafe URL', async () => {
      const missing = new PageTool(createOptions({
        config: { href: () => 'https://workspace.test/pages/p1', resolve: () => null },
      }));
      missing.render();
      missing.rendered();
      await flush();
      const missingSettings = missing.renderSettings() as Array<{ name?: string }>;
      const unsafe = new PageTool(createOptions({
        config: { resolve: () => ({}), href: () => 'javascript:alert(1)' },
      }));

      unsafe.render();
      unsafe.rendered();
      await flush();
      const unsafeSettings = unsafe.renderSettings() as Array<{ name?: string }>;

      expect(missingSettings.some((item) => item.name === 'page-open-new-tab')).toBe(false);
      expect(unsafeSettings.some((item) => item.name === 'page-open-new-tab')).toBe(false);
    });
  });

  describe('onNavigationActivate (Cmd+Enter on the selected block)', () => {
    const enter = (init: KeyboardEventInit = {}): KeyboardEvent =>
      new KeyboardEvent('keydown', { key: 'Enter', ...init });

    it('opens the authorized page through the host', async () => {
      const open = vi.fn();
      const tool = new PageTool(createOptions({ config: { resolve: () => ({}), open, href: (id) => `/p/${id}` } }));

      await renderResolved(tool);
      const event = enter({ metaKey: true });

      expect(tool.onNavigationActivate(event)).toBe(true);
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith('p1', { event });
    });

    it('opens an authorized untitled page too', async () => {
      const open = vi.fn();
      const tool = new PageTool(createOptions({ config: { resolve: () => ({}), open } }));

      await renderResolved(tool);

      expect(tool.onNavigationActivate(enter())).toBe(true);
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('opens the authorized page in read-only mode', async () => {
      const open = vi.fn();
      const tool = new PageTool(createOptions({ config: { resolve: () => ({}), open }, readOnly: true }));

      await renderResolved(tool);

      expect(tool.onNavigationActivate(enter())).toBe(true);
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('follows the link like a click when the host gives no open()', async () => {
      const tool = new PageTool(createOptions({ config: { resolve: () => ({}), href: (id) => `/p/${id}` } }));
      const root = await renderResolved(tool);
      const clicks: MouseEvent[] = [];

      anchorOf(root).addEventListener('click', (event) => {
        clicks.push(event);
        // jsdom has no navigation.
        event.preventDefault();
      });

      expect(tool.onNavigationActivate(enter())).toBe(true);
      expect(clicks).toHaveLength(1);
    });

    it.each([
      ['meta', { metaKey: true, shiftKey: true }],
      ['ctrl', { ctrlKey: true, shiftKey: true }],
    ])('opens a new tab on %s+Shift+Enter when the host gives no open()', async (_name, init) => {
      const opened = vi.spyOn(window, 'open').mockReturnValue(null);
      const tool = new PageTool(createOptions({ config: { resolve: () => ({}), href: (id) => `/p/${id}` } }));
      const root = await renderResolved(tool);
      const clicks = vi.fn();

      anchorOf(root).addEventListener('click', clicks);

      expect(tool.onNavigationActivate(enter(init))).toBe(true);
      expect(opened).toHaveBeenCalledWith('http://localhost:3000/p/p1', '_blank', 'noopener,noreferrer');
      expect(clicks).not.toHaveBeenCalled();
    });

    it('does nothing when there is no open() and no href', async () => {
      const tool = new PageTool(createOptions({ config: { resolve: () => ({}) } }));

      await renderResolved(tool);

      expect(tool.onNavigationActivate(enter())).toBe(false);
    });

    it.each([
      ['missing', (): Promise<null> => Promise.resolve(null)],
      ['no-access', (): { access: 'none' } => ({ access: 'none' })],
    ])('does not open a %s page', async (_name, resolve) => {
      const open = vi.fn();
      const tool = new PageTool(createOptions({
        config: { resolve, open, href: (id) => `/p/${id}` },
      }));

      await renderResolved(tool);

      expect(tool.onNavigationActivate(enter())).toBe(_name === 'no-access');
      expect(open).not.toHaveBeenCalled();
      tool.removed();
    });
  });

  describe('resolve', () => {
    it('shows a newer authorized title without writing to the document', async () => {
      const dispatchChange = vi.fn();
      const resolve = vi.fn().mockResolvedValue({ title: 'New' });
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Old' } },
        config: { resolve },
        dispatchChange,
      }));
      const root = tool.render();

      tool.rendered();
      await flush();

      expect(resolve).toHaveBeenCalledTimes(1);
      expect(resolve).toHaveBeenCalledWith('p1');
      expect(dispatchChange).not.toHaveBeenCalled();
      expect(tool.save()).toEqual({ pageId: 'p1' });
      expect(titleOf(root).textContent).toBe('New');
    });

    it('accepts a synchronous resolve result', async () => {
      const dispatchChange = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1' },
        config: { resolve: () => ({ title: 'Sync', icon: { type: 'emoji', value: '📄' } }) },
        dispatchChange,
      }));

      const root = await renderResolved(tool);

      expect(titleOf(root).textContent).toBe('Sync');
      expect(root.querySelector('[data-blok-testid="page-icon"]')?.textContent).toBe('📄');
      expect(tool.save()).toEqual({ pageId: 'p1' });
      expect(dispatchChange).not.toHaveBeenCalled();
    });

    it('does not write resolved metadata even when it matches the old cache', async () => {
      const dispatchChange = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Same', icon: { type: 'emoji', value: '📄' } } },
        config: { resolve: () => Promise.resolve({ icon: { type: 'emoji', value: '📄' }, title: 'Same' }) },
        dispatchChange,
      }));

      tool.render();
      tool.rendered();
      await flush();

      expect(dispatchChange).not.toHaveBeenCalled();
    });

    it('writes nothing when the host knows nothing (undefined)', async () => {
      const dispatchChange = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Kept' } },
        config: { resolve: () => undefined },
        dispatchChange,
      }));
      const root = tool.render();

      tool.rendered();
      await flush();

      expect(dispatchChange).not.toHaveBeenCalled();
      expect(titleOf(root).textContent).toBe('tools.page.unresolved');
    });

    it('resolves only once, even when rendered() runs again after a move', async () => {
      const resolve = vi.fn().mockResolvedValue({ title: 'T' });
      const tool = new PageTool(createOptions({ config: { resolve } }));

      tool.render();
      tool.rendered();
      tool.rendered();
      await flush();

      expect(resolve).toHaveBeenCalledTimes(1);
    });

    it('shows the missing state and keeps the block when the page does not exist', async () => {
      const open = vi.fn();
      const dispatchChange = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Gone' } },
        config: { resolve: () => Promise.resolve(null), open, href: (id) => `/p/${id}` },
        dispatchChange,
      }));
      const root = tool.render();

      tool.rendered();
      await flush();

      const anchor = anchorOf(root);

      expect(anchor.getAttribute('data-blok-page-state')).toBe('missing');
      expect(anchor.className).not.toMatch(/(^|\s)text-text!?(\s|$)/);
      expect(anchor.className).not.toMatch(/(^|\s)can-hover:hover:bg-fill-row-hover-overlay(\s|$)/);
      expect(anchor.hasAttribute('href')).toBe(false);
      expect(anchor.getAttribute('aria-disabled')).toBe('true');
      expect(titleOf(root).textContent).toBe('tools.page.missing');

      click(anchor);

      expect(open).not.toHaveBeenCalled();
      expect(dispatchChange).not.toHaveBeenCalled();
      expect(tool.save()).toEqual({ pageId: 'p1' });
    });

    it('shows no access and hides the cached title', async () => {
      const open = vi.fn();
      const dispatchChange = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Secret plans' } },
        config: { resolve: () => ({ access: 'none' }), open, href: (id) => `/p/${id}` },
        dispatchChange,
      }));
      const root = tool.render();

      tool.rendered();
      await flush();

      const anchor = anchorOf(root);

      expect(anchor.getAttribute('data-blok-page-state')).toBe('no-access');
      expect(anchor.hasAttribute('href')).toBe(false);
      expect(anchor.getAttribute('role')).toBe('button');
      expect(anchor.getAttribute('aria-haspopup')).toBe('dialog');
      expect(root.textContent).not.toContain('Secret plans');
      expect(titleOf(root).textContent).toBe('tools.page.noAccess');

      click(anchor);

      expect(open).not.toHaveBeenCalled();
      expect(dispatchChange).not.toHaveBeenCalled();
      tool.removed();
    });

    it('shows a fresh title in read-only mode but never writes it', async () => {
      const dispatchChange = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Old' } },
        config: { resolve: () => Promise.resolve({ title: 'New' }) },
        readOnly: true,
        dispatchChange,
      }));
      const root = tool.render();

      tool.rendered();
      await flush();

      expect(titleOf(root).textContent).toBe('New');
      expect(dispatchChange).not.toHaveBeenCalled();
      expect(tool.save()).toEqual({ pageId: 'p1' });
    });

    it('resolves again without saving metadata when the host says the page changed', async () => {
      const dispatchChange = vi.fn();
      let title = 'Old';
      let changed: (() => void) | undefined;
      const subscribe = vi.fn((_id: string, onChange: () => void) => {
        changed = onChange;
      });
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Old' } },
        config: { resolve: () => ({ title }), subscribe },
        dispatchChange,
      }));
      const root = tool.render();

      tool.rendered();
      await flush();
      title = 'Renamed in another tab';
      changed?.();
      await flush();

      expect(titleOf(root).textContent).toBe('Renamed in another tab');
      expect(tool.save()).toEqual({ pageId: 'p1' });
      expect(dispatchChange).not.toHaveBeenCalled();
      expect(subscribe).toHaveBeenCalledTimes(1);
      expect(subscribe).toHaveBeenCalledWith('p1', expect.any(Function));
    });

    it('stops listening when the block is removed or destroyed', () => {
      const unsubscribe = vi.fn();
      const removed = new PageTool(createOptions({ config: { subscribe: () => unsubscribe } }));
      const destroyed = new PageTool(createOptions({ config: { subscribe: () => unsubscribe } }));

      removed.render();
      removed.rendered();
      removed.removed();
      destroyed.render();
      destroyed.rendered();
      destroyed.destroy();

      expect(unsubscribe).toHaveBeenCalledTimes(2);
    });

    it('listens to the new page when undo or a peer points the block elsewhere', () => {
      const unsubscribe = vi.fn();
      const subscribe = vi.fn(() => unsubscribe);
      const tool = new PageTool(createOptions({ config: { subscribe } }));

      tool.render();
      tool.rendered();
      tool.setData({ pageId: 'p2' });

      expect(unsubscribe).toHaveBeenCalledTimes(1);
      expect(subscribe).toHaveBeenLastCalledWith('p2', expect.any(Function));
    });

    it('a probe block never listens', () => {
      const subscribe = vi.fn();
      const tool = new PageTool(createOptions({ origin: 'probe', config: { subscribe } }));

      tool.render();
      tool.rendered();

      expect(subscribe).not.toHaveBeenCalled();
    });

    it('ignores a resolve that lands after the block was removed', async () => {
      const dispatchChange = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Old' } },
        config: { resolve: () => Promise.resolve({ title: 'New' }) },
        dispatchChange,
      }));

      tool.render();
      tool.rendered();
      tool.removed();
      await flush();

      expect(dispatchChange).not.toHaveBeenCalled();
    });

    it('logs nothing and stays neutral when resolve throws', async () => {
      const dispatchChange = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Kept' } },
        config: { resolve: () => Promise.reject(new Error('offline')) },
        dispatchChange,
      }));
      const root = tool.render();

      tool.rendered();
      await flush();

      expect(dispatchChange).not.toHaveBeenCalled();
      expect(titleOf(root).textContent).toBe('tools.page.unresolved');
    });
  });

  describe('save and data', () => {
    it('saves only pageId from legacy input', () => {
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Roadmap', icon: { type: 'emoji', value: '🗺' } } },
      }));
      const saved = tool.save();

      expect(Object.keys(saved)).toEqual(['pageId']);
      expect(saved).toEqual({ pageId: 'p1' });
    });

    it('keeps trashed on load and save', () => {
      const trashed = { at: 1700000999000, by: 'u9', formerParentId: 'toggle-1', formerIndex: 2 };
      const tool = new PageTool(createOptions({ data: { pageId: 'p1', trashed } }));

      expect(tool.save()).toEqual({ pageId: 'p1', trashed });
    });

    it('keeps trashed with a null by and a root former parent', () => {
      const trashed = { at: 7, by: null, formerParentId: null, formerIndex: 0 };
      const tool = new PageTool(createOptions({ data: { pageId: 'p1', trashed } }));

      expect(tool.save()).toEqual({ pageId: 'p1', trashed });
    });

    it('takes trashed from setData and drops it when setData has none', () => {
      const trashed = { at: 5, by: 'u1', formerParentId: null, formerIndex: 1 };
      const tool = new PageTool(createOptions({ data: { pageId: 'p1' } }));

      tool.setData({ pageId: 'p1', trashed });
      expect(tool.save()).toEqual({ pageId: 'p1', trashed });

      tool.setData({ pageId: 'p1' });
      expect(tool.save()).toEqual({ pageId: 'p1' });
    });

    it('drops a malformed trashed', () => {
      const bad = [
        'yes',
        { by: 'u1', formerParentId: null, formerIndex: 0 },
        { at: Number.NaN, by: 'u1', formerParentId: null, formerIndex: 0 },
        { at: 1, by: 3, formerParentId: null, formerIndex: 0 },
        { at: 1, by: 'u1', formerParentId: 4, formerIndex: 0 },
        { at: 1, by: 'u1', formerParentId: null, formerIndex: -1 },
        { at: 1, by: 'u1', formerParentId: null, formerIndex: 0.5 },
      ];

      for (const trashed of bad) {
        const tool = new PageTool(createOptions({ data: { pageId: 'p1', trashed } as unknown as PageData }));

        expect(tool.save()).toEqual({ pageId: 'p1' });
      }
    });

    it('omits an empty cache', () => {
      expect(new PageTool(createOptions({ data: { pageId: 'p1' } })).save()).toEqual({ pageId: 'p1' });
    });

    it('validates only a non-empty pageId', () => {
      const tool = new PageTool(createOptions());

      expect(tool.validate({ pageId: 'p1' })).toBe(true);
      expect(tool.validate({ pageId: '' })).toBe(false);
      expect(tool.validate({} as PageData)).toBe(false);
    });

    it('keeps cached text byte-identical through the sanitizer', () => {
      const title = 'A <b>bold</b> & "plain" </p> title';
      const [cleaned] = sanitizeBlocks(
        [{ tool: 'page', data: { pageId: 'p1', cache: { title, icon: { type: 'image', url: 'https://x.test/a?b=1&c=2' } } } }],
        () => PageTool.sanitize,
        { b: true, a: { href: true } }
      );

      expect(cleaned.data).toEqual({ pageId: 'p1', cache: { title, icon: { type: 'image', url: 'https://x.test/a?b=1&c=2' } } });
    });

    it('does not export legacy cached text when turned into text', () => {
      const exported = convertBlockDataToString(
        { pageId: 'p1', cache: { title: '<i>x</i> & y' } },
        PageTool.conversionConfig
      );

      expect(exported).toBe('Page');
      expect(convertBlockDataToString({ pageId: 'p1' }, PageTool.conversionConfig)).toBe('Page');
    });
  });

  describe('new page from the toolbox', () => {
    it('mints an id, creates the page once, saves the id, then opens it', async () => {
      const calls: string[] = [];
      const dispatchChange = vi.fn(() => calls.push('dispatch'));
      const create = vi.fn(() => {
        calls.push('create');

        return Promise.resolve();
      });
      const open = vi.fn(() => calls.push('open'));
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: { create, open },
        origin: 'user',
        dispatchChange,
      }));

      const minted = tool.save().pageId;

      expect(minted).toMatch(/^[A-Za-z0-9_-]{10}$/);

      tool.render();
      tool.rendered();
      tool.rendered();
      await flush();

      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith({ pageId: minted });
      expect(dispatchChange).toHaveBeenCalledWith({ derived: true });
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith(minted, {});
      expect(calls.slice(0, 3)).toEqual(['dispatch', 'create', 'open']);
      expect(tool.save().pageId).toBe(minted);
    });

    it('does not create a page after its pointer changes during insertion', async () => {
      const create = vi.fn();
      const dispatchChange = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: { create },
        origin: 'user',
        dispatchChange,
      }));

      tool.render();
      tool.rendered();
      tool.setData({ pageId: 'replacement' });
      await flush();

      expect(create).not.toHaveBeenCalled();
      expect(dispatchChange).not.toHaveBeenCalled();
      expect(tool.save().pageId).toBe('replacement');
    });

    it('keeps the id and does not open when create fails', async () => {
      const open = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: { create: () => Promise.reject(new Error('no')), open },
        origin: 'user',
      }));
      const minted = tool.save().pageId;

      tool.render();
      tool.rendered();
      await flush();

      expect(open).not.toHaveBeenCalled();
      expect(tool.save().pageId).toBe(minted);
    });

    it('keeps a failed creation visibly missing when resolve has no answer', async () => {
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: {
          create: () => Promise.reject(new Error('creation failed')),
          resolve: () => undefined,
        },
        origin: 'user',
      }));
      const root = tool.render();

      tool.rendered();
      await flush();

      expect(anchorOf(root).getAttribute('data-blok-page-state')).toBe('missing');
      expect(titleOf(root).textContent).toBe('tools.page.missing');
    });

    it('shows a busy creating state while create runs, and keeps its saved id', async () => {
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: { create: () => new Promise<void>(() => undefined) },
        origin: 'api',
      }));
      const root = tool.render();

      tool.rendered();
      await flush();

      expect(anchorOf(root).getAttribute('data-blok-page-state')).toBe('creating');
      expect(anchorOf(root).getAttribute('aria-busy')).toBe('true');
      expect(anchorOf(root).getAttribute('aria-disabled')).toBe('true');
      expect(titleOf(root).textContent).toBe('tools.page.creating');
      expect(tool.validate(tool.save())).toBe(true);
    });

    it('leaves the creating state once create answers', async () => {
      let answer: () => void = () => undefined;
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: {
          create: () => new Promise<void>((resolve) => {
            answer = resolve;
          }),
          resolve: () => ({ title: 'Plans' }),
        },
        origin: 'api',
      }));
      const root = tool.render();

      tool.rendered();
      await flush();
      answer();
      await flush();

      expect(anchorOf(root).getAttribute('data-blok-page-state')).toBe('normal');
      expect(anchorOf(root).hasAttribute('aria-busy')).toBe(false);
      expect(titleOf(root).textContent).toBe('Plans');
    });

    it('leaves the creating state when create fails', async () => {
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: { create: () => Promise.reject(new Error('no')) },
        origin: 'api',
      }));
      const root = tool.render();

      tool.rendered();
      await flush();

      expect(anchorOf(root).getAttribute('data-blok-page-state')).toBe('missing');
      expect(anchorOf(root).hasAttribute('aria-busy')).toBe(false);
    });

    it('never shows the creating state when the host has no create', async () => {
      const tool = new PageTool(createOptions({ data: { pageId: '' }, config: {}, origin: 'api' }));
      const root = tool.render();

      tool.rendered();

      expect(anchorOf(root).getAttribute('data-blok-page-state')).not.toBe('creating');
      await flush();
      expect(anchorOf(root).getAttribute('data-blok-page-state')).not.toBe('creating');
    });

    it('drops the creating state when undo or a peer points the block at another page', async () => {
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: { create: () => new Promise<void>(() => undefined) },
        origin: 'api',
      }));
      const root = tool.render();

      tool.rendered();
      await flush();
      tool.setData({ pageId: 'other' });

      expect(anchorOf(root).getAttribute('data-blok-page-state')).not.toBe('creating');
      expect(anchorOf(root).hasAttribute('aria-busy')).toBe(false);
    });

    it('does not open a page whose block was removed while it was being created', async () => {
      const open = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: { create: () => Promise.resolve(), open },
        origin: 'user',
      }));

      tool.render();
      tool.rendered();
      tool.removed();
      await flush();

      expect(open).not.toHaveBeenCalled();
    });

    it('creates but does not open a page inserted through the API', async () => {
      const create = vi.fn().mockResolvedValue(undefined);
      const open = vi.fn();
      const tool = new PageTool(createOptions({ data: { pageId: '' }, config: { create, open }, origin: 'api' }));

      tool.render();
      tool.rendered();
      await flush();

      expect(create).toHaveBeenCalledTimes(1);
      expect(open).not.toHaveBeenCalled();
    });

    it('keeps its own id and warns when create answers an API insert with another id', async () => {
      const create = vi.fn().mockResolvedValue({ pageId: 'server-1' });
      const tool = new PageTool(createOptions({ data: { pageId: '' }, config: { create }, origin: 'api' }));
      const minted = tool.save().pageId;

      tool.render();
      tool.rendered();
      await flush();

      expect(tool.save().pageId).toBe(minted);
      expect(log).toHaveBeenCalledWith(expect.stringContaining('server-1'), 'warn');
    });

    it('resolves the new page only after it was created', async () => {
      const calls: string[] = [];
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: {
          create: () => {
            calls.push('create');
          },
          resolve: () => {
            calls.push('resolve');

            return { title: 'T' };
          },
        },
        origin: 'user',
      }));

      tool.render();
      tool.rendered();
      await flush();

      expect(calls).toEqual(['create', 'resolve']);
    });

    it('a pasted entry point to an existing page never creates or copies a page', async () => {
      const create = vi.fn();
      const resolve = vi.fn(() => ({ title: 'Plans' }));
      const tool = new PageTool(createOptions({ data: { pageId: 'p1' }, config: { create, resolve }, origin: 'paste' }));

      tool.render();
      tool.rendered();
      await flush();

      expect(tool.save().pageId).toBe('p1');
      expect(create).not.toHaveBeenCalled();
      expect(resolve).toHaveBeenCalledWith('p1');
    });

    it.each<[string, Pick<Setup, 'origin' | 'replaySource'>]>([
      ['load', { origin: 'load' }],
      ['own undo/redo', { origin: 'replay', replaySource: 'history' }],
      ['remote change', { origin: 'replay', replaySource: 'remote' }],
      ['paste', { origin: 'paste' }],
      ['probe', { origin: 'probe' }],
      ['convert', { origin: 'convert' }],
    ])('never mints, creates, opens or resolves on %s', async (_name, setup) => {
      const create = vi.fn();
      const open = vi.fn();
      const resolve = vi.fn();
      const href = vi.fn(() => '/p');
      const dispatchChange = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: { create, open, resolve, href },
        dispatchChange,
        ...setup,
      }));

      tool.render();
      tool.rendered();
      await flush();

      expect(tool.save().pageId).toBe('');
      expect(create).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
      expect(resolve).not.toHaveBeenCalled();
      expect(href).not.toHaveBeenCalled();
      expect(dispatchChange).not.toHaveBeenCalled();
    });

    it('does not create or open an existing page on undo/redo or a peer change', async () => {
      const create = vi.fn();
      const open = vi.fn();

      for (const replaySource of ['history', 'remote'] as const) {
        const tool = new PageTool(createOptions({
          data: { pageId: 'p1' },
          config: { create, open },
          origin: 'replay',
          replaySource,
        }));

        tool.render();
        tool.rendered();
      }
      await flush();

      expect(create).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
    });
  });

  describe('prepareInsert (the toolbox asks before it inserts)', () => {
    it('uses the id create returns', async () => {
      const create = vi.fn().mockResolvedValue({ pageId: 'server-1' });

      await expect(PageTool.prepareInsert({ create })).resolves.toEqual({ pageId: 'server-1' });
      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith({ pageId: expect.stringMatching(/^[A-Za-z0-9_-]{10}$/) });
    });

    it.each([
      ['nothing', undefined],
      ['an empty id', { pageId: '' }],
      ['a non-string id', { pageId: 7 }],
    ])('keeps the id it passed when create returns %s', async (_name, answer) => {
      const create = vi.fn().mockResolvedValue(answer);

      const data = await PageTool.prepareInsert({ create: create as PageConfig['create'] });

      expect(data).toEqual({ pageId: create.mock.calls[0]?.[0].pageId });
    });

    it('creates a database page from the "Database - Full page" entry', async () => {
      const create = vi.fn().mockResolvedValue(undefined);

      const data = await PageTool.prepareInsert({ create }, { kind: 'database' });

      expect(data).toEqual({ pageId: create.mock.calls[0]?.[0].pageId, kind: 'database' });
      expect(create).toHaveBeenCalledWith({
        pageId: data.pageId,
        document: {
          blocks: [{ id: expect.stringMatching(/^[A-Za-z0-9_-]{10}$/), type: 'database', data: { initialView: 'table', fullPage: true } }],
        },
      });
    });

    it('mints an id without a create hook', async () => {
      await expect(PageTool.prepareInsert({})).resolves.toEqual({ pageId: expect.stringMatching(/^[A-Za-z0-9_-]{10}$/) });
    });

    it('rejects when create fails, so nothing is inserted', async () => {
      await expect(PageTool.prepareInsert({ create: () => Promise.reject(new Error('down')) })).rejects.toThrow('down');
    });

    it('opens the inserted page once, without creating it again', async () => {
      const create = vi.fn().mockResolvedValue({ pageId: 'server-2' });
      const open = vi.fn();
      const resolve = vi.fn().mockResolvedValue({ title: 'New' });
      const config = { create, open, resolve };
      const data = await PageTool.prepareInsert(config);
      const tool = new PageTool(createOptions({ data, config, origin: 'user' }));

      tool.render();
      tool.rendered();
      tool.rendered();
      await flush();

      expect(create).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith('server-2', {});
      expect(resolve).toHaveBeenCalledWith('server-2');
      expect(tool.save().pageId).toBe('server-2');
    });

    it('does not open a page a later block points at', async () => {
      const open = vi.fn();
      const config = { create: vi.fn().mockResolvedValue({ pageId: 'server-3' }), open };
      const data = await PageTool.prepareInsert(config);
      const first = new PageTool(createOptions({ data, config, origin: 'user' }));
      const second = new PageTool(createOptions({ data, config, origin: 'user' }));

      first.render();
      first.rendered();
      second.render();
      second.rendered();
      await flush();

      expect(open).toHaveBeenCalledTimes(1);
    });
  });

  describe('a failed create', () => {
    it('shows the page as missing, with no link to follow', async () => {
      const open = vi.fn();
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: { create: () => Promise.reject(new Error('no')), open, href: (id) => `/p/${id}` },
        origin: 'user',
      }));
      const root = tool.render();

      tool.rendered();
      await flush();

      expect(anchorOf(root).getAttribute('data-blok-page-state')).toBe('missing');
      expect(anchorOf(root).hasAttribute('href')).toBe(false);
      click(anchorOf(root));
      expect(open).not.toHaveBeenCalled();
    });

    it('still asks resolve, so a page the host made after all comes back', async () => {
      const resolve = vi.fn().mockResolvedValue({ title: 'Made anyway' });
      const tool = new PageTool(createOptions({
        data: { pageId: '' },
        config: { create: () => Promise.reject(new Error('timeout')), resolve },
        origin: 'user',
      }));
      const root = tool.render();

      tool.rendered();
      await flush();

      expect(resolve).toHaveBeenCalledTimes(1);
      expect(anchorOf(root).getAttribute('data-blok-page-state')).toBe('normal');
      expect(titleOf(root).textContent).toBe('Made anyway');
    });
  });

  describe('draft status', () => {
    const badgeOf = (root: HTMLElement): HTMLElement | null =>
      root.querySelector<HTMLElement>('[data-blok-testid="page-draft-badge"]');

    it('shows a draft badge for a page the host marks as a draft', async () => {
      const root = await renderResolved(new PageTool(createOptions({
        config: { resolve: () => ({ title: 'Plans', status: 'draft' }) },
      })));

      expect(anchorOf(root).getAttribute('data-blok-page-status')).toBe('draft');
      expect(badgeOf(root)?.textContent).toBe('tools.page.draft');
      expect(titleOf(root).textContent).toBe('Plans');
    });

    it.each([
      ['a published page', { title: 'Plans', status: 'published' as const }],
      ['a page with no status', { title: 'Plans' }],
      ['a denied draft', { access: 'none' as const, status: 'draft' as const }],
    ])('shows no badge for %s', async (_name, info) => {
      const root = await renderResolved(new PageTool(createOptions({ config: { resolve: () => info } })));

      expect(anchorOf(root).hasAttribute('data-blok-page-status')).toBe(false);
      expect(badgeOf(root)).toBeNull();
    });

    it('drops the badge when the host publishes the page', async () => {
      const state = { status: 'draft' as 'draft' | 'published' };
      const listeners: Array<() => void> = [];
      const root = await renderResolved(new PageTool(createOptions({
        config: {
          resolve: () => ({ title: 'Plans', status: state.status }),
          subscribe: (_id, onChange) => {
            listeners.push(onChange);
          },
        },
      })));

      expect(badgeOf(root)).not.toBeNull();
      state.status = 'published';
      listeners.forEach((notify) => notify());
      await flush();

      expect(badgeOf(root)).toBeNull();
    });
  });

  describe('setData (undo/redo and peers)', () => {
    it('ignores a same-page legacy cache without resolving or writing', async () => {
      const dispatchChange = vi.fn();
      const resolve = vi.fn().mockResolvedValue({ title: 'Mine' });
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Old' } },
        config: { resolve },
        dispatchChange,
      }));
      const root = await renderResolved(tool);

      resolve.mockClear();
      expect(tool.setData({ pageId: 'p1', cache: { title: 'Theirs' } })).toBe(true);
      await flush();

      expect(resolve).not.toHaveBeenCalled();
      expect(dispatchChange).not.toHaveBeenCalled();
      expect(titleOf(root).textContent).toBe('Mine');
      expect(tool.save()).toEqual({ pageId: 'p1' });
    });

    it('drops a missing verdict and rechecks access when the block points elsewhere', async () => {
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1' },
        config: {
          resolve: (id) => id === 'p1' ? null : { title: 'Other' },
          href: (id) => `/p/${id}`,
        },
      }));
      const root = await renderResolved(tool);

      expect(anchorOf(root).getAttribute('data-blok-page-state')).toBe('missing');
      tool.setData({ pageId: 'p2', cache: { title: 'Legacy other' } });
      expect(anchorOf(root).getAttribute('data-blok-page-state')).toBe('unresolved');
      expect(anchorOf(root).hasAttribute('href')).toBe(false);
      await flush();

      expect(anchorOf(root).getAttribute('data-blok-page-state')).toBe('normal');
      expect(anchorOf(root).getAttribute('href')).toBe('/p/p2');
      expect(titleOf(root).textContent).toBe('Other');
    });

    it('ignores a resolve for the old page that lands after the page changed', async () => {
      const dispatchChange = vi.fn();
      const pending: Array<(info: { title: string }) => void> = [];
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'One' } },
        config: { resolve: () => new Promise((resolve) => pending.push(resolve)) },
        dispatchChange,
      }));
      const root = tool.render();

      tool.rendered();
      await flush();
      tool.setData({ pageId: 'p2', cache: { title: 'Two' } });
      await flush();
      pending[0]?.({ title: 'Stale one' });
      await flush();

      expect(dispatchChange).not.toHaveBeenCalled();
      expect(titleOf(root).textContent).toBe('tools.page.unresolved');
      pending[1]?.({ title: 'Fresh two' });
      await flush();
      expect(titleOf(root).textContent).toBe('Fresh two');
      expect(tool.save()).toEqual({ pageId: 'p2' });
    });

    it('discards incoming legacy cache data', () => {
      const tool = new PageTool(createOptions());
      const root = tool.render();

      tool.setData({ pageId: 'p1', cache: { title: 'T', icon: { type: 'emoji' } as never } });

      expect(root.textContent).not.toContain('T');
      expect(tool.save()).toEqual({ pageId: 'p1' });
    });
  });

  describe('read-only, then editable', () => {
    it('keeps resolved metadata ephemeral when editing turns on', async () => {
      const dispatchChange = vi.fn();
      const resolve = vi.fn().mockResolvedValue({ title: 'New' });
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Old' } },
        config: { resolve },
        readOnly: true,
        dispatchChange,
      }));
      const root = await renderResolved(tool);

      tool.setReadOnly(false);
      tool.setReadOnly(true);
      tool.setReadOnly(false);
      await flush();

      expect(dispatchChange).not.toHaveBeenCalled();
      expect(tool.save()).toEqual({ pageId: 'p1' });
      expect(titleOf(root).textContent).toBe('New');
      expect(resolve).toHaveBeenCalledTimes(1);
    });

    it('shows a page the host reports untitled as untitled, not the old cached title', async () => {
      const tool = new PageTool(createOptions({
        data: { pageId: 'p1', cache: { title: 'Old' } },
        config: { resolve: () => ({}) },
        readOnly: true,
      }));
      const root = await renderResolved(tool);

      expect(titleOf(root).textContent).toBe('tools.page.untitled');
    });
  });

  describe('hover preview', () => {
    const preview = (): HTMLElement | null => document.querySelector('[data-blok-testid="page-hover-preview"]');

    const hoverOver = (link: HTMLElement): void => {
      link.dispatchEvent(new MouseEvent('mouseenter'));
    };

    const mount = async (setup: Setup): Promise<{ tool: PageTool; root: HTMLElement }> => {
      const tool = new PageTool(createOptions(setup));
      const root = tool.render();

      document.body.appendChild(root);
      tool.rendered();
      await flush();

      return { tool, root };
    };

    afterEach(() => {
      vi.useRealTimers();
      document.body.innerHTML = '';
    });

    it('owns its link, so Blok shows no link card for it', async () => {
      const { root } = await mount({ config: { resolve: () => ({ title: 'Roadmap' }) } });

      expect(anchorOf(root).closest('[data-blok-link-owner]')).not.toBeNull();
    });

    it('shows the page icon, its path and its title after a hover pause', async () => {
      const { root } = await mount({
        data: { pageId: 'p1', cache: { title: 'Roadmap' } },
        config: { resolve: () => ({ title: 'Roadmap', icon: { type: 'emoji', value: '🚀' }, path: ['Home', 'Plans'] }) },
      });

      vi.useFakeTimers();
      hoverOver(anchorOf(root));
      vi.advanceTimersByTime(300);
      expect(preview()).toBeNull();

      vi.advanceTimersByTime(200);
      const card = preview();

      expect(card?.querySelector('[data-blok-testid="page-hover-preview-title"]')?.textContent).toBe('Roadmap');
      expect(card?.querySelector('[data-blok-testid="page-hover-preview-path"]')?.textContent).toBe('Home / Plans');
      expect(card?.querySelector('[data-blok-testid="page-hover-preview-icon"]')?.textContent).toBe('🚀');
      expect(card?.hasAttribute('data-blok-top-layer')).toBe(true);
      // Blok's utilities and tokens apply only inside an interface root.
      expect(card?.getAttribute('data-blok-interface')).toBe('page-hover-preview');
      expect(card?.style.boxSizing).toBe('border-box');
    });

    it('shows no card while a block is dragged over the page, as Notion', async () => {
      const editor = document.createElement('div');
      const { root } = await mount({
        data: { pageId: 'p1', cache: { title: 'Roadmap' } },
        config: { resolve: () => ({ title: 'Roadmap' }) },
      });

      editor.setAttribute('data-blok-dragging', 'true');
      document.body.appendChild(editor);
      editor.appendChild(root);
      vi.useFakeTimers();
      hoverOver(anchorOf(root));
      vi.advanceTimersByTime(600);

      expect(preview()).toBeNull();
    });

    it('shows the start of the page content, as plain lines', async () => {
      const preview = vi.fn(() => Promise.resolve([
        { type: 'header', data: { text: 'Goals', level: 2 } },
        { type: 'paragraph', data: { text: 'Ship <b>fast</b> &amp; safe' } },
        { type: 'paragraph', data: { text: '' } },
        { type: 'list', data: { text: 'First', style: 'unordered' } },
        { type: 'image', data: { url: 'x.png' } },
      ]));
      const { root } = await mount({ config: { resolve: () => ({ title: 'Roadmap' }), preview } });

      vi.useFakeTimers();
      hoverOver(anchorOf(root));
      await vi.advanceTimersByTimeAsync(500);

      const lines = [...document.querySelectorAll('[data-blok-testid="page-hover-preview-line"]')];

      expect(lines.map((line) => line.textContent)).toEqual(['Goals', 'Ship fast & safe', '• First']);
      expect(lines[0].getAttribute('data-blok-preview-heading')).toBe('true');
      expect(lines.every((line) => line.classList.contains('pl-1'))).toBe(true);
      expect(preview).toHaveBeenCalledWith('p1');
      expect(document.querySelector('[data-blok-testid="page-hover-preview-content"] script, [data-blok-testid="page-hover-preview-content"] b')).toBeNull();
    });

    it('shows the lines of a page stored as segments', async () => {
      const preview = vi.fn(() => Promise.resolve([
        { type: 'header', data: { text: [{ text: 'Goals' }], level: 2 } },
        { type: 'paragraph', data: { text: [{ text: 'Ship ' }, { text: 'fast', marks: { bold: true } }, { text: ' & safe' }] } },
        { type: 'list', data: { text: [{ text: 'First' }], style: 'unordered' } },
      ]));
      const { root } = await mount({ config: { resolve: () => ({ title: 'Roadmap' }), preview } });

      vi.useFakeTimers();
      hoverOver(anchorOf(root));
      await vi.advanceTimersByTimeAsync(500);

      const lines = [...document.querySelectorAll('[data-blok-testid="page-hover-preview-line"]')];

      expect(lines.map((line) => line.textContent)).toEqual(['Goals', 'Ship fast & safe', '• First']);
      expect(lines[0].getAttribute('data-blok-preview-heading')).toBe('true');
    });

    it('reads an installed tool\'s fields from the tool, not from the built-in table', async () => {
      const preview = vi.fn(() => Promise.resolve([
        { type: 'paragraph', data: { text: [{ text: 'Shown' }] } },
        // An installed `quote` that declares no rich fields: its array is not text.
        { type: 'quote', data: { text: ['x', 'y'] } },
        // A custom installed tool that declares one.
        { type: 'note', data: { text: [{ text: 'Note' }] } },
      ]));
      const options = createOptions({ config: { resolve: () => ({ title: 'Roadmap' }), preview } });
      const installed = [
        { name: 'paragraph', constructable: class { public static get richTextFields(): string[] { return ['text']; } } },
        { name: 'quote', constructable: class {} },
        { name: 'note', constructable: class { public static get richTextFields(): string[] { return ['text']; } } },
      ];

      Object.assign(options.api, { tools: { ...options.api.tools, getBlockTools: () => installed } });
      const tool = new PageTool(options);
      const root = tool.render();

      document.body.appendChild(root);
      tool.rendered();
      await flush();

      vi.useFakeTimers();
      hoverOver(anchorOf(root));
      await vi.advanceTimersByTimeAsync(500);

      const lines = [...document.querySelectorAll('[data-blok-testid="page-hover-preview-line"]')];

      expect(lines.map((line) => line.textContent)).toEqual(['Shown', 'Note']);
    });

    it('numbers ordered items, restarting after other blocks, and marks to-dos', () => {
      expect(previewLines([
        { type: 'list', data: { text: 'a', style: 'ordered' } },
        { type: 'list', data: { text: 'b', style: 'ordered' } },
        { type: 'paragraph', data: { text: 'break' } },
        { type: 'list', data: { text: 'c', style: 'ordered' } },
        { type: 'list', data: { text: 'done', style: 'checklist', checked: true } },
        { type: 'list', data: { text: 'todo', style: 'checklist' } },
      ]).map((line) => line.text)).toEqual(['1. a', '2. b', 'break', '1. c', '☑ done', '☐ todo']);
    });

    it('asks for the content once per hover, and still shows the card when it fails', async () => {
      const preview = vi.fn(() => Promise.reject(new Error('offline')));
      const { root } = await mount({ config: { resolve: () => ({ title: 'Roadmap' }), preview } });

      vi.useFakeTimers();
      hoverOver(anchorOf(root));
      await vi.advanceTimersByTimeAsync(500);

      expect(preview).toHaveBeenCalledTimes(1);
      expect(document.querySelector('[data-blok-testid="page-hover-preview"]')).not.toBeNull();
      expect(document.querySelector('[data-blok-testid="page-hover-preview-content"]')).toBeNull();
    });

    it('names an untitled page and leaves out an empty path', async () => {
      const { root } = await mount({ config: { resolve: () => ({}) } });

      vi.useFakeTimers();
      hoverOver(anchorOf(root));
      vi.advanceTimersByTime(500);

      expect(preview()?.querySelector('[data-blok-testid="page-hover-preview-title"]')?.textContent).toBe('tools.page.untitled');
      expect(preview()?.querySelector('[data-blok-testid="page-hover-preview-path"]')).toBeNull();
    });

    it('goes as soon as the pointer leaves the page block, even onto the card', async () => {
      const { root } = await mount({ config: { resolve: () => ({ title: 'Roadmap' }) } });
      const link = anchorOf(root);

      vi.useFakeTimers();
      hoverOver(link);
      vi.advanceTimersByTime(500);

      const card = preview();

      expect(card).not.toBeNull();
      link.dispatchEvent(new MouseEvent('mouseleave'));
      card?.dispatchEvent(new MouseEvent('mouseenter'));
      expect(preview()).toBeNull();
      vi.advanceTimersByTime(1000);
      expect(preview()).toBeNull();
    });

    it('lets the pointer pass through the card, so it never holds a hover', async () => {
      const { root } = await mount({ config: { resolve: () => ({ title: 'Roadmap' }) } });

      vi.useFakeTimers();
      hoverOver(anchorOf(root));
      vi.advanceTimersByTime(500);

      expect(preview()?.style.pointerEvents).toBe('none');
    });

    it('never shows for a page that is missing', async () => {
      const { root } = await mount({ data: { pageId: 'p1' }, config: { resolve: () => null } });

      vi.useFakeTimers();
      hoverOver(anchorOf(root));
      vi.advanceTimersByTime(1000);

      expect(preview()).toBeNull();
    });

    it('goes away when the block is removed or the link is pressed', async () => {
      const { tool, root } = await mount({ config: { resolve: () => ({ title: 'Roadmap' }) } });

      vi.useFakeTimers();
      hoverOver(anchorOf(root));
      vi.advanceTimersByTime(500);
      anchorOf(root).dispatchEvent(new MouseEvent('mousedown', { button: 0, cancelable: true }));
      vi.advanceTimersByTime(500);
      expect(preview()).toBeNull();

      hoverOver(anchorOf(root));
      vi.advanceTimersByTime(500);
      tool.removed();
      vi.advanceTimersByTime(500);
      expect(preview()).toBeNull();
    });
  });

  describe('database page link', () => {
    it('saves the database kind and draws the table glyph while the page has no icon', async () => {
      const tool = new PageTool(createOptions({
        data: { pageId: 'db1', kind: 'database' },
        config: { resolve: () => ({ title: 'Tasks' }) },
      }));
      const root = await renderResolved(tool);
      const link = anchorOf(root);

      expect(tool.save()).toEqual({ pageId: 'db1', kind: 'database' });
      expect(link.getAttribute('data-blok-page-kind')).toBe('database');
      const glyph = document.createElement('span');

      glyph.innerHTML = IconTable20;
      expect(root.querySelector('[data-blok-testid="page-icon"]')?.innerHTML).toBe(glyph.innerHTML);
    });

    it('shows the page icon over the table glyph', async () => {
      const tool = new PageTool(createOptions({
        data: { pageId: 'db1', kind: 'database' },
        config: { resolve: () => ({ title: 'Tasks', icon: { type: 'emoji', value: '📋' } }) },
      }));
      const root = await renderResolved(tool);

      expect(root.querySelector('[data-blok-testid="page-icon"]')?.textContent).toBe('📋');
    });

    it('drops an unknown kind', () => {
      const tool = new PageTool(createOptions({ data: { pageId: 'p1', kind: 'bogus' } as unknown as PageData }));

      expect(tool.save()).toEqual({ pageId: 'p1' });
      tool.setData({ pageId: 'p1', kind: 'database' });
      expect(tool.save()).toEqual({ pageId: 'p1', kind: 'database' });
    });
  });

  describe('static surface', () => {
    it('declares a basic page entry and a "Database - Full page" entry', () => {
      const toolbox = PageTool.toolbox;

      if (!Array.isArray(toolbox)) {
        throw new Error('expected two entries');
      }
      const [page, database] = toolbox;

      expect(toolbox).toHaveLength(2);
      expect(page).toMatchObject({
        titleKey: 'page',
        section: 'basic',
        preview: { render: renderPagePreview, descriptionKey: 'toolbox.preview.page' },
      });
      expect(page).toHaveProperty('searchTerms', expect.arrayContaining(['page', 'subpage', 'document']));
      expect(page).not.toHaveProperty('data');
      expect(database).toMatchObject({
        name: 'databaseFullPage',
        titleKey: 'databaseFullPage',
        section: 'database',
        data: { kind: 'database' },
        preview: { descriptionKey: 'toolbox.preview.databaseFullPage' },
      });
      expect(database).toHaveProperty('searchTerms', expect.arrayContaining(['database', 'full page']));
    });

    it('offers "Database - Full page" only to a host that opts in with databasePages', () => {
      const entries = Array.isArray(PageTool.toolbox) ? PageTool.toolbox : [PageTool.toolbox];

      expect(PageTool.filterToolbox(entries, {}).map(entry => entry.name ?? 'page')).toEqual(['page']);
      expect(PageTool.filterToolbox(entries, { databasePages: true }).map(entry => entry.name ?? 'page')).toEqual(['page', 'databaseFullPage']);
    });

    it('supports read-only mode in place', () => {
      const tool = new PageTool(createOptions());

      expect(PageTool.isReadOnlySupported).toBe(true);
      expect(() => tool.setReadOnly(true)).not.toThrow();
    });
  });

  describe('copyAsLink (copy, duplicate and paste carry a link, not a second block)', () => {
    it('links to the absolute page url without leaking a legacy cached title', () => {
      const link = PageTool.copyAsLink(
        { pageId: 'p1', cache: { title: 'Plans' } },
        { href: (pageId) => `/editor/page/${pageId}` }
      );

      expect(link).toEqual({ url: new URL('/editor/page/p1', document.baseURI).href, text: 'Page' });
      expect(link?.url.startsWith('http')).toBe(true);
    });

    it('uses neutral text for an untitled page', () => {
      expect(PageTool.copyAsLink({ pageId: 'p1' }, { href: () => 'https://x.test/p1' })).toEqual({
        url: 'https://x.test/p1',
        text: 'Page',
      });
    });

    it('returns null without an href config', () => {
      expect(PageTool.copyAsLink({ pageId: 'p1' }, {})).toBeNull();
    });

    it('returns null for an unsafe href or an empty page id', () => {
      expect(PageTool.copyAsLink({ pageId: 'p1' }, { href: () => 'javascript:alert(1)' })).toBeNull();
      expect(PageTool.copyAsLink({ pageId: '' }, { href: () => 'https://x.test/' })).toBeNull();
    });
  });
});
