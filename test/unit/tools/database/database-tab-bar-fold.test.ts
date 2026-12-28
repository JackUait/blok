import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseTabBar } from '../../../../src/tools/database/database-tab-bar';
import type { DatabaseViewConfig } from '../../../../src/tools/database/types';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';

/** notion-spec-2 §26.1: the view bar folds as one row (tabs, icons, New). */

const probes: Array<() => void> = [];
const originalResizeObserver = globalThis.ResizeObserver;

class StubResizeObserver implements ResizeObserver {
  private readonly fire: () => void;

  constructor(callback: ResizeObserverCallback) {
    this.fire = () => callback([], this);
    probes.push(this.fire);
  }

  observe(): void { /* fired by hand */ }
  unobserve(): void { /* no-op */ }
  disconnect(): void {
    const index = probes.indexOf(this.fire);

    if (index !== -1) probes.splice(index, 1);
  }
}

const view = (id: string, name: string, position: string): DatabaseViewConfig => ({
  id, name, type: 'table', position, sorts: [], filters: [], visibleProperties: [],
});

const threeViews = (): DatabaseViewConfig[] => [view('v1', 'Table', 'a0'), view('v2', 'Board', 'a1'), view('v3', 'List', 'a2')];

interface Mounted { tabBar: DatabaseTabBar; viewBar: HTMLElement; el: HTMLElement; toolbar: HTMLElement }

/**
 * A view bar like index.ts builds it, with a toolbar holding the icon group,
 * Settings and New. Tabs are 100 wide, "N more…" 80; the toolbar is 243 wide,
 * 103 without its icons.
 */
const mount = (views = threeViews(), active = 'v1'): Mounted => {
  const tabBar = new DatabaseTabBar({
    views, activeViewId: active, onTabClick: vi.fn(), onAddView: vi.fn(), onRename: vi.fn(),
    onDuplicate: vi.fn(), onDelete: vi.fn(), onReorder: vi.fn(),
  });
  const viewBar = document.createElement('div');
  const toolbar = document.createElement('div');
  const filter = document.createElement('button');
  const settings = document.createElement('button');
  const newButton = document.createElement('span');

  viewBar.setAttribute('data-blok-database-view-bar', '');
  viewBar.style.columnGap = '4px';
  toolbar.setAttribute('data-blok-database-view-toolbar', '');
  filter.setAttribute('data-blok-database-toolbar-foldable', '');
  newButton.setAttribute('data-blok-database-new', '');
  toolbar.append(filter, settings, newButton);
  const el = tabBar.render();

  viewBar.append(el, toolbar);
  document.body.appendChild(viewBar);

  return { tabBar, viewBar, el, toolbar };
};

const layOut = ({ viewBar }: Mounted, width: number): void => {
  Object.defineProperty(viewBar, 'clientWidth', { value: width, configurable: true });
};

const fire = (): void => {
  for (const probe of [...probes]) probe();
};

const shownTabs = (el: HTMLElement): string[] =>
  Array.from(el.querySelectorAll<HTMLElement>('[data-blok-database-tab]'))
    .filter((tab) => tab.style.display !== 'none')
    .map((tab) => tab.getAttribute('data-view-id') ?? '');

describe('DatabaseTabBar — the view bar folds like Notion (notion-spec-2 §26.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    probes.length = 0;
    globalThis.ResizeObserver = StubResizeObserver;
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.hasAttribute('data-blok-database-tab')) return 100;
      if (this.hasAttribute('data-blok-database-tab-more')) return 80;
      if (this.hasAttribute('data-blok-database-view-toolbar')) {
        return this.closest('[data-blok-database-fold-icons]') === null ? 243 : 103;
      }

      return 0;
    });
  });

  afterEach(() => {
    document.body.replaceChildren();
    globalThis.ResizeObserver = originalResizeObserver;
    vi.restoreAllMocks();
  });

  // notion-motion.md Round 101 §1 #2: the hover-only » takes no room, so it shows only where the tabs leave it room.
  // Blok's choice: a tabs row that runs up to the toolbar is unmeasured in Notion.
  describe('room for the hover-only »', () => {
    const place = (el: Element, left: number, width: number): void => {
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, 0, width, 28));
    };

    it('marks the bar when the tabs end less than one icon before the toolbar', () => {
      const mounted = mount();

      place(mounted.toolbar, 959.7, 270);
      place(mounted.el.lastElementChild ?? mounted.el, 920.4, 28);
      layOut(mounted, 1000);
      fire();

      expect(mounted.viewBar.hasAttribute('data-blok-database-fold-minimize')).toBe(true);
    });

    it('leaves the mark off when an icon fits between them', () => {
      const mounted = mount();

      place(mounted.toolbar, 959.7, 270);
      place(mounted.el.lastElementChild ?? mounted.el, 600, 28);
      layOut(mounted, 1000);
      fire();

      expect(mounted.viewBar.hasAttribute('data-blok-database-fold-minimize')).toBe(false);
    });
  });

  // notion-motion.md Round 103 §1 #3 (r103-n-viewbar4-list-room.raw): with no rule Notion folds a tab at rest, so the
  // hover-only » (which takes no room) still has its 28px when the pointer comes.
  describe('room kept for the hover-only » with no rule', () => {
    const addMinimize = ({ toolbar }: Mounted, hoverOnly: string, hidden = false): HTMLButtonElement => {
      const minimize = document.createElement('button');

      minimize.setAttribute('data-blok-database-toolbar-minimize', '');
      minimize.setAttribute('data-blok-database-toolbar-hover-only', hoverOnly);
      minimize.hidden = hidden;
      toolbar.prepend(minimize);

      return minimize;
    };

    // 334 for the tabs: three tabs and "+" fit only without »'s 28.
    it('folds a tab so » fits beside the toolbar', () => {
      const mounted = mount();

      addMinimize(mounted, 'idle');
      layOut(mounted, 581);
      fire();

      expect(shownTabs(mounted.el)).toEqual(['v1', 'v2']);
      expect(mounted.el.querySelector('[data-blok-database-tab-more]')?.textContent).toBe('1 more…');
    });

    it('keeps every tab when » is hidden for good', () => {
      const mounted = mount();

      addMinimize(mounted, 'idle', true);
      layOut(mounted, 581);
      fire();

      expect(shownTabs(mounted.el)).toEqual(['v1', 'v2', 'v3']);
    });

    // A chip bar's » keeps its room in the toolbar's own width (database.css), so it is not counted twice.
    it('does not count a » that already takes its room', () => {
      const mounted = mount();

      addMinimize(mounted, 'bar');
      layOut(mounted, 581);
      fire();

      expect(shownTabs(mounted.el)).toEqual(['v1', 'v2', 'v3']);
    });

    it('refolds when » comes back', async () => {
      const mounted = mount();
      const minimize = addMinimize(mounted, 'idle', true);

      layOut(mounted, 581);
      fire();
      minimize.hidden = false;
      await Promise.resolve();

      expect(shownTabs(mounted.el)).toEqual(['v1', 'v2']);
    });
  });

  it('shows every tab, "+", the icons and New on a wide bar', () => {
    const mounted = mount();

    layOut(mounted, 1000);
    fire();

    expect(shownTabs(mounted.el)).toEqual(['v1', 'v2', 'v3']);
    expect(mounted.el.querySelector('[data-blok-database-tab-more]')).toBeNull();
    expect(mounted.el.hasAttribute('data-blok-database-tab-folded')).toBe(false);
    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-icons')).toBe(false);
    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-new')).toBe(false);
  });

  // notion-motion.md Round 32 §3 Table: on a page-wide editor the toolbar ends at the text column, so its end margin is not room for tabs.
  it('counts the toolbar\'s end margin as taken', () => {
    const mounted = mount();

    mounted.toolbar.style.marginRight = '457px';
    layOut(mounted, 1000);
    fire();

    expect(shownTabs(mounted.el)).toEqual(['v1', 'v2']);
  });

  it('folds tabs beside the full toolbar and drops "+" with the first fold', () => {
    const mounted = mount();

    // 300 for the tabs: three tabs and "+" need 334; two and "1 more…" need 282.
    layOut(mounted, 543);
    fire();

    expect(shownTabs(mounted.el)).toEqual(['v1', 'v2']);
    expect(mounted.el.querySelector('[data-blok-database-tab-more]')?.textContent).toBe('1 more…');
    expect(mounted.el.hasAttribute('data-blok-database-tab-folded')).toBe(true);
    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-icons')).toBe(false);
  });

  it('turns the tabs into one "Table ⌄" button when fewer than two fit, keeping the icons', () => {
    const mounted = mount();

    layOut(mounted, 493);
    fire();

    const compact = mounted.el.querySelector<HTMLElement>('[data-blok-database-tab-compact]');

    expect(shownTabs(mounted.el)).toEqual([]);
    expect(mounted.el.querySelector('[data-blok-database-tab-more]')).toBeNull();
    expect(compact?.textContent).toContain('Table');
    expect(compact?.getAttribute('aria-haspopup')).toBe('listbox');
    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-icons')).toBe(false);
  });

  it('names the current view in "Table ⌄", not the first one', () => {
    const mounted = mount(threeViews(), 'v3');

    layOut(mounted, 493);
    fire();

    expect(mounted.el.querySelector('[data-blok-database-tab-compact]')?.textContent).toContain('List');
  });

  it('folds a renamed tab the way a redrawn bar does: at the next observation, not in the same call', () => {
    const mounted = mount(threeViews(), 'v3');
    const pill = (): string | null | undefined => mounted.el.querySelector('[data-blok-database-tab-compact]')?.textContent;

    layOut(mounted, 300);
    const observe = vi.spyOn(StubResizeObserver.prototype, 'observe');

    expect(mounted.tabBar.setViewName('v3', 'Plan')).toBe(true);
    expect(mounted.el.querySelector('[data-view-id="v3"] [data-blok-database-tab-name]')?.textContent).toBe('Plan');
    expect(pill()).toBeUndefined();
    expect(observe).toHaveBeenCalledWith(mounted.el);

    fire();
    expect(pill()).toContain('Plan');
  });

  it('opens the views list from "Table ⌄"', () => {
    const mounted = mount();

    layOut(mounted, 493);
    fire();
    mounted.el.querySelector<HTMLElement>('[data-blok-database-tab-compact]')?.click();

    expect(document.querySelector('[data-blok-database-tab-overflow-dropdown]')).not.toBeNull();
    mounted.tabBar.destroy();
  });

  it('opens the views list at its table width', () => {
    const mounted = mount();

    layOut(mounted, 493);
    fire();
    mounted.el.querySelector<HTMLElement>('[data-blok-database-tab-compact]')?.click();

    expect(document.querySelector<HTMLElement>('[data-blok-database-tab-overflow-dropdown]')?.style.width).toBe(menuWidthPx('database-view-overflow', 'en'));
    mounted.tabBar.destroy();
  });

  it('hides the icon group, then gives two tabs back', () => {
    const mounted = mount();

    layOut(mounted, 430);
    fire();

    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-icons')).toBe(true);
    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-new')).toBe(false);
    expect(shownTabs(mounted.el)).toEqual(['v1', 'v2']);
  });

  it('drops New last and keeps "Table ⌄"', () => {
    const mounted = mount();

    layOut(mounted, 300);
    fire();

    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-icons')).toBe(true);
    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-new')).toBe(true);
    expect(mounted.el.querySelector('[data-blok-database-tab-compact]')).not.toBeNull();
  });

  it('undoes every fold once the bar is wide again', () => {
    const mounted = mount();

    layOut(mounted, 300);
    fire();
    layOut(mounted, 1000);
    fire();

    expect(shownTabs(mounted.el)).toEqual(['v1', 'v2', 'v3']);
    expect(mounted.el.querySelector('[data-blok-database-tab-compact]')).toBeNull();
    expect(mounted.el.hasAttribute('data-blok-database-tab-folded')).toBe(false);
    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-icons')).toBe(false);
    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-new')).toBe(false);
  });

  it('leaves the view bar alone once destroyed, so a rebuilt bar owns it', () => {
    const mounted = mount();

    mounted.tabBar.destroy();
    layOut(mounted, 300);
    fire();

    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-icons')).toBe(false);
  });

  it('keeps the icons with 220 of room beside the toolbar, though the gap before it takes 4', () => {
    const mounted = mount();

    layOut(mounted, 463);
    fire();

    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-icons')).toBe(false);
  });

  it('keeps New on a 304px bar', () => {
    const mounted = mount();

    layOut(mounted, 304);
    fire();

    expect(mounted.viewBar.hasAttribute('data-blok-database-fold-new')).toBe(false);
  });
  // notion-motion.md Round 99 §1 #8 (r99-n-search-open.raw): with search open, two tabs that fit fold into one "Board" pill.
  // The pill is the "Table ⌄" fold Notion also shows while searching a gallery (Round 24) and with the side peek open (Round 31).
  describe('while the toolbar search is open', () => {
    const twoViews = (): DatabaseViewConfig[] => [view('v1', 'Table', 'a0'), view('v2', 'Board', 'a1')];

    it('folds two tabs that fit into one pill naming the current view', () => {
      const mounted = mount(twoViews(), 'v2');

      mounted.toolbar.setAttribute('data-blok-database-searching', '');
      layOut(mounted, 510);
      fire();

      expect(shownTabs(mounted.el)).toEqual([]);
      expect(mounted.el.querySelector('[data-blok-database-tab-compact]')?.textContent).toContain('Board');
      mounted.tabBar.destroy();
    });

    // notion-motion.md:4360: four tabs while searching showed "Table ⌄", not "N more…".
    it('takes the pill over "N more…"', () => {
      const mounted = mount([...threeViews(), view('v4', 'Gallery', 'a3')]);

      mounted.toolbar.setAttribute('data-blok-database-searching', '');
      layOut(mounted, 543);
      fire();

      expect(mounted.el.querySelector('[data-blok-database-tab-more]')).toBeNull();
      expect(mounted.el.querySelector('[data-blok-database-tab-compact]')).not.toBeNull();
      mounted.tabBar.destroy();
    });

    // With room beside the open field the tabs stay, and fold only as they do without a search.
    it('keeps the tabs that fit when the bar is wide', () => {
      const mounted = mount([...threeViews(), view('v4', 'Gallery', 'a3'), view('v5', 'Calendar', 'a4'), view('v6', 'Timeline', 'a5')]);

      mounted.toolbar.setAttribute('data-blok-database-searching', '');
      layOut(mounted, 800);
      fire();

      expect(shownTabs(mounted.el)).toEqual(['v1', 'v2', 'v3', 'v4']);
      expect(mounted.el.querySelector('[data-blok-database-tab-more]')?.textContent).toContain('2');
      expect(mounted.el.querySelector('[data-blok-database-tab-compact]')).toBeNull();
      mounted.tabBar.destroy();
    });

    it('gives the tabs back once the search closes', () => {
      const mounted = mount(twoViews());

      mounted.toolbar.setAttribute('data-blok-database-searching', '');
      layOut(mounted, 510);
      fire();
      mounted.toolbar.removeAttribute('data-blok-database-searching');
      fire();

      expect(shownTabs(mounted.el)).toEqual(['v1', 'v2']);
      expect(mounted.el.querySelector('[data-blok-database-tab-compact]')).toBeNull();
      mounted.tabBar.destroy();
    });

    // The search mark comes after the field's grow has started (database-view-controls.ts), when no resize may follow.
    it('folds when the mark lands, with no resize', async () => {
      const mounted = mount(twoViews(), 'v2');

      layOut(mounted, 510);
      fire();
      mounted.toolbar.setAttribute('data-blok-database-searching', '');
      await Promise.resolve();

      expect(mounted.el.querySelector('[data-blok-database-tab-compact]')).not.toBeNull();
      mounted.toolbar.removeAttribute('data-blok-database-searching');
      await Promise.resolve();

      expect(shownTabs(mounted.el)).toEqual(['v1', 'v2']);
      mounted.tabBar.destroy();
    });

    // notion-motion.md Round 100 §1 #6 (r100-n-fold-pill-menu.raw): Escape in the pill's list goes back to the search field.
    it('hands the focus back to the search field on Escape in the pill\'s list', () => {
      const mounted = mount(twoViews(), 'v2');
      const search = document.createElement('input');

      search.setAttribute('data-blok-database-search-input', '');
      mounted.toolbar.append(search);
      mounted.toolbar.setAttribute('data-blok-database-searching', '');
      layOut(mounted, 510);
      fire();
      mounted.el.querySelector<HTMLElement>('[data-blok-database-tab-compact]')?.click();
      const input = document.querySelector<HTMLInputElement>('[data-blok-database-tab-overflow-dropdown] input');

      input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

      expect(search).toHaveFocus();
      mounted.tabBar.destroy();
    });

    it('leaves a single tab as it is', () => {
      const mounted = mount([view('v1', 'Table', 'a0')]);

      mounted.toolbar.setAttribute('data-blok-database-searching', '');
      layOut(mounted, 1000);
      fire();

      expect(shownTabs(mounted.el)).toEqual(['v1']);
      expect(mounted.el.querySelector('[data-blok-database-tab-compact]')).toBeNull();
      mounted.tabBar.destroy();
    });
  });

  describe('the pill\'s views list by keyboard', () => {
    const openList = (): { mounted: Mounted; input: HTMLInputElement } => {
      const mounted = mount();

      layOut(mounted, 493);
      fire();
      mounted.el.querySelector<HTMLElement>('[data-blok-database-tab-compact]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      const input = document.querySelector<HTMLInputElement>('[data-blok-database-tab-overflow-dropdown] input');

      if (input === null) throw new Error('no list search');

      return { mounted, input };
    };

    it('puts the focus back on the pill on Escape', () => {
      const { mounted, input } = openList();

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

      expect(mounted.el.querySelector('[data-blok-database-tab-compact]')).toHaveFocus();
      mounted.tabBar.destroy();
    });

    it('lands on the next bar\'s pill after Enter picks a view', async () => {
      const { mounted, input } = openList();

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      mounted.tabBar.destroy();
      document.body.replaceChildren();
      const next = mount(threeViews(), 'v2');

      await Promise.resolve();
      layOut(next, 493);
      fire();

      expect(next.el.querySelector('[data-blok-database-tab-compact]')).toHaveFocus();
      next.tabBar.destroy();
    });

    it('leaves the focus alone after a mouse pick', async () => {
      const { mounted } = openList();

      document.querySelector<HTMLElement>('[data-blok-database-tab-overflow-dropdown] [data-view-id="v2"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      mounted.tabBar.destroy();
      document.body.replaceChildren();
      const next = mount(threeViews(), 'v2');

      await Promise.resolve();
      layOut(next, 493);
      fire();

      expect(next.el.querySelector('[data-blok-database-tab-compact]')).not.toHaveFocus();
      next.tabBar.destroy();
    });
  });

  // A tab that folds away must not drop the focus to the page: a view picked by keyboard lands on its tab first.
  it('moves the focus from a tab that folds to the pill, and back when it unfolds', () => {
    const mounted = mount();
    const active = mounted.el.querySelector<HTMLElement>('[data-view-id="v1"]');

    active?.focus();
    layOut(mounted, 493);
    fire();

    expect(mounted.el.querySelector('[data-blok-database-tab-compact]')).toHaveFocus();
    layOut(mounted, 1000);
    fire();

    expect(active).toHaveFocus();
    mounted.tabBar.destroy();
  });
});
