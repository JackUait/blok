import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BreadcrumbTool, type BreadcrumbData } from '../../../../src/tools/breadcrumb';
import type { PageConfig, PageSearchResult } from '../../../../src/tools/page/types';
import type { API, BlockToolConstructorOptions, ToolboxConfigEntry } from '../../../../types';

const api = { i18n: { t: (key: string, vars?: Record<string, unknown>) => (vars === undefined ? key : `${key}:${JSON.stringify(vars)}`) } } as unknown as API;

const trail = (count: number): PageSearchResult[] =>
  Array.from({ length: count }, (_, index) => ({ pageId: `p${index + 1}`, title: `Page ${index + 1}` }));

const make = (config: PageConfig, extra: Partial<BlockToolConstructorOptions> = {}): BreadcrumbTool =>
  new BreadcrumbTool({ api, config, data: {}, readOnly: false, block: undefined, ...extra } as unknown as BlockToolConstructorOptions<BreadcrumbData, PageConfig>);

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

const crumbTexts = (root: HTMLElement): string[] =>
  Array.from(root.querySelectorAll('[data-blok-crumb]')).map((crumb) => crumb.textContent ?? '');

describe('BreadcrumbTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    // Escape closes a card for real: a bare remove would leave its page lock on.
    document.querySelectorAll('[data-blok-page-menu]').forEach((menu) => menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('is offered in the "/" menu only when the host gives a trail', () => {
    const entries = [{ title: 'Breadcrumb' }] as ToolboxConfigEntry[];

    expect(BreadcrumbTool.filterToolbox(entries, {})).toEqual([]);
    expect(BreadcrumbTool.filterToolbox(entries, { trail: () => [] })).toEqual(entries);
  });

  it('saves nothing, holds no children and copies as nothing', () => {
    const tool = make({ trail: () => trail(2) });

    expect(tool.save()).toEqual({});
    expect(BreadcrumbTool.acceptsChildren).toBe(false);
    expect(BreadcrumbTool.isReadOnlySupported).toBe(true);
    expect(BreadcrumbTool.clipboardHtml()).toBe('');
  });

  it('draws the trail from the host once rendered', async () => {
    const tool = make({ trail: async () => trail(3), href: (id) => `/p/${id}` });
    const root = tool.render();

    document.body.append(root);
    tool.rendered();
    await flush();

    expect(root.getAttribute('aria-label')).toBe('toolNames.breadcrumb');
    expect(crumbTexts(root)).toEqual(['Page 1', 'Page 2', 'Page 3']);
    expect(root.querySelector('a[data-blok-crumb]')?.getAttribute('href')).toBe('/p/p1');
  });

  it('redraws when a page on the trail changes, and stops listening once destroyed', async () => {
    const pages = trail(2);
    const listeners = new Map<string, () => void>();
    const unsubscribe = vi.fn();
    const tool = make({
      trail: () => pages,
      subscribe: (id, onChange) => {
        listeners.set(id, onChange);

        return unsubscribe;
      },
    });
    const root = tool.render();

    tool.rendered();
    await flush();
    pages[0] = { pageId: 'p1', title: 'Renamed' };
    listeners.get('p1')?.();
    await flush();

    expect(crumbTexts(root)).toEqual(['Renamed', 'Page 2']);
    unsubscribe.mockClear();
    tool.destroy();
    expect(unsubscribe).toHaveBeenCalledTimes(2);
  });

  it('opens a page through `open` on a plain click', async () => {
    const open = vi.fn();
    const tool = make({ trail: () => trail(2), open });
    const root = tool.render();

    tool.rendered();
    await flush();
    root.querySelector<HTMLElement>('a[data-blok-crumb]')?.click();

    expect(open).toHaveBeenCalledWith('p1', expect.objectContaining({ event: expect.any(MouseEvent) }));
  });

  it('scrolls the page to its top on a click on the current page', async () => {
    const tool = make({ trail: () => trail(2) });
    const root = tool.render();
    const windowScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

    document.body.append(root);
    tool.rendered();
    await flush();
    root.querySelector<HTMLElement>('[data-blok-crumb-current]')?.click();

    expect(windowScroll).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  });

  it('lists the folded pages under "…", nested ones with an arrow, and opens one', async () => {
    const open = vi.fn();
    const tool = make({ trail: () => trail(7), open });
    const root = tool.render();

    document.body.append(root);
    tool.rendered();
    await flush();
    root.querySelector<HTMLElement>('[data-blok-crumb-more]')?.click();

    const menu = document.querySelector<HTMLElement>('[data-blok-page-menu]');
    const rows = Array.from(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

    expect(rows.map((row) => row.textContent)).toEqual(['Page 2', 'Page 3', 'Page 4']);
    expect(rows.map((row) => row.querySelector('[data-blok-page-menu-arrow]') !== null)).toEqual([false, true, true]);
    expect(root.querySelector('[data-blok-crumb-more]')?.getAttribute('aria-expanded')).toBe('true');

    rows[1].click();

    expect(open).toHaveBeenCalledWith('p3', expect.anything());
    expect(document.querySelector('[data-blok-page-menu]')).toBeNull();
    expect(root.querySelector('[data-blok-crumb-more]')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('draws no "›" in the "…" list, which opens no submenus', async () => {
    const pages = trail(6).map((page) => ({ ...page, hasChildren: true }));
    const tool = make({ trail: () => pages });
    const root = tool.render();

    document.body.append(root);
    tool.rendered();
    await flush();
    root.querySelector<HTMLElement>('[data-blok-crumb-more]')?.click();

    expect(document.querySelectorAll('[data-blok-page-menu] [role="menuitem"]').length).toBeGreaterThan(0);
    expect(document.querySelector('[data-blok-page-menu-chevron]')).toBeNull();
  });

  it('holds the page still while the "…" list is open', async () => {
    const tool = make({ trail: () => trail(6) });
    const root = tool.render();
    const wheel = (): boolean =>
      document.body.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));

    document.body.append(root);
    tool.rendered();
    await flush();
    root.querySelector<HTMLElement>('[data-blok-crumb-more]')?.click();
    document.dispatchEvent(new Event('scroll'));

    expect(document.querySelector('[data-blok-page-menu]')).not.toBeNull();
    expect(wheel()).toBe(false);

    document.querySelector<HTMLElement>('[data-blok-page-menu]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(document.querySelector('[data-blok-page-menu]')).toBeNull();
    expect(wheel()).toBe(true);
  });

  it('closes the "…" list on a press outside it', async () => {
    const tool = make({ trail: () => trail(6) });
    const root = tool.render();

    document.body.append(root);
    tool.rendered();
    await flush();
    root.querySelector<HTMLElement>('[data-blok-crumb-more]')?.click();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));

    expect(document.querySelector('[data-blok-page-menu]')).toBeNull();
  });

  it('does not ask the host while it is only a toolbox preview', async () => {
    const trailHook = vi.fn(() => trail(2));
    const tool = make({ trail: trailHook }, { origin: 'probe' } as Partial<BlockToolConstructorOptions>);

    tool.render();
    tool.rendered();
    await flush();

    expect(trailHook).not.toHaveBeenCalled();
  });
});
