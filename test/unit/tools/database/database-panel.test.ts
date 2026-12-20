import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DatabasePanel, panelReorderList, panelRow, panelSwitch } from '../../../../src/tools/database/database-panel';
import type { PanelPage } from '../../../../src/tools/database/database-panel';
import { IconArrowLeftSmall16 } from '../../../../src/components/icons';
import { menuWidth } from '../../../../src/components/utils/popover/menu-width';
import { HINT_DELAY, destroy as destroyTooltip, onHover } from '../../../../src/components/utils/tooltip';

const byTestId = (id: string): HTMLElement | null => document.querySelector(`[data-blok-testid="${id}"]`);

describe('DatabasePanel', () => {
  let anchor: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    anchor = document.createElement('button');
    document.body.appendChild(anchor);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  const open = (root: PanelPage, onClose = vi.fn()): DatabasePanel => {
    const panel = new DatabasePanel({ anchor, root, testId: 'panel', width: 290, backLabel: 'Back', onClose });

    panel.open();

    return panel;
  };

  // A hint must not outlive its trigger: paging replaces the trigger, so no mouseleave ever comes.
  it.each(['push', 'back', 'refresh'] as const)('hides a shown hint when the panel pages (%s)', (step) => {
    vi.useFakeTimers();
    try {
      const shown = (): boolean => document.querySelector('[data-blok-testid="tooltip"]')?.getAttribute('data-blok-shown') === 'true';
      const hinted = (): HTMLElement => {
        const info = document.createElement('span');

        info.setAttribute('data-blok-testid', 'hinted');
        onHover(info, 'A hint');

        return info;
      };
      const second: PanelPage = { title: 'Second', build: () => [hinted()] };
      const panel = open({ title: 'First', build: () => [hinted()] });

      if (step === 'back') panel.push(second);
      byTestId('hinted')?.dispatchEvent(new MouseEvent('mouseenter'));
      vi.advanceTimersByTime(HINT_DELAY);

      expect(shown()).toBe(true);
      if (step === 'push') panel.push(second);
      if (step === 'back') panel.back();
      if (step === 'refresh') panel.refresh();

      expect(shown()).toBe(false);
      panel.close();
    } finally {
      destroyTooltip();
      vi.useRealTimers();
    }
  });

  it('hands its scrolling to the popover thumb, which stays out of the rounded corners', () => {
    open({ build: () => [] });

    expect(document.querySelector('[data-blok-database-panel]')?.hasAttribute('data-blok-popover-scroller')).toBe(true);
  });

  it('pages forward on a row and back on Escape, then closes', () => {
    const onClose = vi.fn();
    const second: PanelPage = { title: 'Layout', build: () => [panelRow({ label: 'Board', testId: 'row-board', onClick: vi.fn() })] };
    const panel = open({ title: 'View settings', build: (p) => [panelRow({ label: 'Layout', testId: 'row-layout', opensPage: true, onClick: () => p.push(second) })] }, onClose);

    byTestId('row-layout')?.click();

    expect(panel.depth).toBe(2);
    expect(byTestId('row-board')).not.toBeNull();
    expect(byTestId('database-panel-back')?.getAttribute('aria-label')).toBe('Back');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(panel.depth).toBe(1);
    expect(byTestId('row-layout')).not.toBeNull();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(byTestId('panel')).toBeNull();
  });

  it('rebuilds a page on refresh and keeps focus on the same control', () => {
    const state = { count: 0 };
    const panel = open({ build: () => [panelRow({ label: `Count ${state.count}`, testId: 'row-count', onClick: vi.fn() })] });

    byTestId('row-count')?.focus();
    state.count = 3;
    panel.refresh();

    expect(byTestId('row-count')?.textContent).toBe('Count 3');
    expect(byTestId('row-count')).toHaveFocus();
  });

  it('marks a chosen row with aria-checked, not a fill', () => {
    const row = panelRow({ label: 'Table', testId: 'r', checked: true, onClick: vi.fn() });

    expect(row.getAttribute('aria-checked')).toBe('true');
    expect(row.querySelector('[data-blok-database-panel-check]')).not.toBeNull();
  });

  it('flips a switch and reports the new state', () => {
    const onToggle = vi.fn();
    const toggle = panelSwitch({ label: 'Wrap all', testId: 's', checked: false, onToggle });

    toggle.click();

    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it('moves a list row with Alt+Arrow on its handle', () => {
    const onMove = vi.fn();
    const list = panelReorderList({
      testId: 'list',
      handleLabel: 'Drag',
      items: ['a', 'b', 'c'].map((id) => ({ id, element: document.createElement('span') })),
      onMove,
    });

    document.body.appendChild(list);
    list.querySelector<HTMLElement>('[data-blok-testid="list-handle-a"]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }));
    list.querySelector<HTMLElement>('[data-blok-testid="list-handle-c"]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true }));
    list.querySelector<HTMLElement>('[data-blok-testid="list-handle-b"]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }));

    expect(onMove.mock.calls).toEqual([['a', 'c'], ['c', 'b'], ['b', null]]);
  });

  // dnd lab db-conditional-color-rule-reorder: after the drop Notion shows no ⋮⋮ under the still pointer.
  it('marks its panel at rest after a drop until the pointer moves', () => {
    const panel = document.createElement('div');
    const onMove = vi.fn();
    const list = panelReorderList({
      testId: 'list',
      handleLabel: 'Drag',
      items: ['a', 'b', 'c'].map((id) => ({ id, element: document.createElement('span') })),
      onMove,
      restAfterDrop: true,
    });
    const pointer = (type: string, target: EventTarget, y: number): void => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: 0, clientY: y, button: 0, pointerId: 1 }));
    };

    panel.setAttribute('data-blok-database-panel', '');
    panel.appendChild(list);
    document.body.appendChild(panel);
    pointer('pointerdown', list.querySelector<HTMLElement>('[data-blok-testid="list-handle-a"]') ?? list, 0);
    pointer('pointermove', document, 20);
    pointer('pointerup', document, 20);

    expect(onMove).toHaveBeenCalled();
    expect(panel.hasAttribute('data-resting')).toBe(true);
    pointer('pointermove', document, 21);
    expect(panel.hasAttribute('data-resting')).toBe(false);
  });

  describe('docked placement (research/26 §1a: 290 wide at x 1210 of a 1512 window)', () => {
    const popoverOf = (): HTMLElement | null => document.querySelector('[data-blok-testid="panel"]')?.closest<HTMLElement>('[data-blok-popover-custom-class]') ?? null;

    it('hugs the window\'s end edge, 12px in, at the anchor\'s top, whatever opened it', () => {
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 300, 28, 28));
      const panel = new DatabasePanel({ anchor, root: { build: () => [] }, testId: 'panel', width: 290, backLabel: 'Back', docked: true });

      panel.open();
      const popover = popoverOf();

      expect(popover?.getAttribute('data-blok-popover-custom-class')).toContain('blok-database-docked-panel');
      // jsdom measures the box 0 wide, so its start edge is the end edge.
      expect(popover?.style.left).toBe(`${window.innerWidth - 12}px`);
      expect(popover?.style.top).toBe('300px');
      panel.close();
    });

    it('with a dock gap, opens that far under the anchor', () => {
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 300, 28, 28));
      const panel = new DatabasePanel({ anchor, root: { build: () => [] }, testId: 'panel', width: 290, backLabel: 'Back', docked: true, dockGap: 3 });

      panel.open();

      expect(popoverOf()?.style.top).toBe('331px');
      panel.close();
    });

    // research/35 §2.3, research/27 18.png: on a full-page database it runs from under the toolbar row to the window's bottom, flush with its end edge.
    it('on a full-page database sits flush with the window\'s end edge, under the toolbar row', () => {
      const wrapper = document.createElement('div');
      const row = document.createElement('div');

      wrapper.setAttribute('data-blok-database-wrapper', '');
      wrapper.setAttribute('data-blok-database-page', '');
      row.setAttribute('data-blok-database-title-row', '');
      row.appendChild(anchor);
      wrapper.appendChild(row);
      document.body.appendChild(wrapper);
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(1409, 136, 28, 28));
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(56, 130, 1456, 40));
      const panel = new DatabasePanel({ anchor, root: { build: () => [] }, testId: 'panel', width: 290, backLabel: 'Back', docked: true });

      panel.open();
      const popover = popoverOf();

      expect(popover?.getAttribute('data-blok-popover-custom-class')).toContain('blok-database-docked-page');
      expect(popover?.style.left).toBe(`${window.innerWidth}px`);
      expect(popover?.style.top).toBe('170px');
      expect(document.querySelector<HTMLElement>('[data-blok-testid="panel"]')?.style.height).toBe('calc(100dvh - 170px)');
      panel.close();
    });

    it('on a full-page database docks under the toolbar row when a column header opened it', () => {
      const wrapper = document.createElement('div');
      const row = document.createElement('div');
      const toolbar = document.createElement('div');
      const header = document.createElement('div');

      wrapper.setAttribute('data-blok-database-wrapper', '');
      wrapper.setAttribute('data-blok-database-page', '');
      row.setAttribute('data-blok-database-title-row', '');
      toolbar.setAttribute('data-blok-database-view-toolbar', '');
      row.appendChild(toolbar);
      header.appendChild(anchor);
      wrapper.append(row, header);
      document.body.appendChild(wrapper);
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(400, 180, 200, 36));
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(56, 130, 1456, 40));
      const panel = new DatabasePanel({ anchor, root: { build: () => [] }, testId: 'panel', width: 290, backLabel: 'Back', docked: true });

      panel.open();

      expect(popoverOf()?.getAttribute('data-blok-popover-custom-class')).toContain('blok-database-docked-page');
      expect(popoverOf()?.style.top).toBe('170px');
      panel.close();
    });

    it('keeps the floating dock on an inline database', () => {
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 300, 28, 28));
      const panel = new DatabasePanel({ anchor, root: { build: () => [] }, testId: 'panel', width: 290, backLabel: 'Back', docked: true });

      panel.open();

      expect(popoverOf()?.getAttribute('data-blok-popover-custom-class')).not.toContain('blok-database-docked-page');
      panel.close();
    });

    it('opens under its anchor when not docked', () => {
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 300, 28, 28));
      open({ build: () => [] });

      expect(popoverOf()?.getAttribute('data-blok-popover-custom-class')).not.toContain('blok-database-docked-panel');
      expect(popoverOf()?.style.left).toBe('40px');
    });
  });

  // findings V25 (11-notion-layout.png): every docked sub-page has Back, its title and ×.
  describe('docked sub-page header', () => {
    const second: PanelPage = { title: 'Layout', build: () => [] };

    it('shows a × that closes the whole panel, and a left arrow for Back', () => {
      const onClose = vi.fn();
      const panel = new DatabasePanel({ anchor, root: { title: 'Root', build: () => [] }, testId: 'panel', width: 290, backLabel: 'Back', docked: true, closeLabel: 'Close', onClose });

      panel.open();
      panel.push(second);
      const header = document.querySelector('[data-blok-database-panel-header]');

      const html = (svg: string): string => Object.assign(document.createElement('span'), { innerHTML: svg }).innerHTML;

      expect(header?.querySelector('[data-blok-database-panel-back]')?.innerHTML).toBe(html(IconArrowLeftSmall16));
      byTestId('database-panel-close')?.click();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('does not add a × to a panel that is not docked', () => {
      const panel = open({ title: 'Root', build: () => [] });

      panel.push(second);
      expect(byTestId('database-panel-close')).toBeNull();
    });
  });

  describe('pointer drag (Notion\'s sortable list: 6px start, follow, slide)', () => {
    /** Notion's measured sort list: 32px rows, 40px apart, list top 133. */
    const dragList = (ids: string[], onMove = vi.fn()): { list: HTMLElement; row: (id: string) => HTMLElement; onMove: typeof onMove } => {
      const list = panelReorderList({
        testId: 'list',
        handleLabel: 'Drag',
        items: ids.map((id) => ({ id, element: document.createElement('span') })),
        onMove,
      });

      document.body.appendChild(list);
      const row = (id: string): HTMLElement => {
        const found = list.querySelector<HTMLElement>(`[data-item-id="${id}"]`);

        if (!found) throw new Error(`no row ${id}`);

        return found;
      };

      ids.forEach((id, index) => {
        const top = 133 + index * 40;

        vi.spyOn(row(id), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 290, 32));
      });

      return { list, row, onMove };
    };
    const down = (list: HTMLElement, id: string, clientY: number): void => {
      list.querySelector<HTMLElement>(`[data-blok-testid="list-handle-${id}"]`)
        ?.dispatchEvent(new PointerEvent('pointerdown', { clientY, button: 0, bubbles: true, cancelable: true }));
    };
    const move = (clientY: number): void => {
      document.dispatchEvent(new PointerEvent('pointermove', { clientY, bubbles: true }));
    };
    const up = (clientY: number): void => {
      document.dispatchEvent(new PointerEvent('pointerup', { clientY, bubbles: true }));
    };

    it('follows the pointer past the threshold, jumps the neighbour one slot, and drops in the shown order', () => {
      const { list, row, onMove } = dragList(['f', 'num']);

      down(list, 'num', 189);
      move(186);
      move(183);
      expect(row('num').style.transform).toBe('');
      expect(row('num').hasAttribute('data-dragging')).toBe(false);

      move(170);
      expect(row('num').style.transform).toBe('translateY(-19px)');
      expect(row('num').hasAttribute('data-dragging')).toBe(true);
      expect(row('f').style.transform).toBe('');

      move(160);
      expect(row('num').style.transform).toBe('translateY(-29px)');
      expect(row('f').style.transform).toBe('translateY(40px)');

      move(150);
      expect(row('num').style.transform).toBe('translateY(-39px)');
      move(144);
      expect(row('num').style.transform).toBe('translateY(-40px)');
      expect(row('f').style.transform).toBe('translateY(40px)');

      up(144);
      expect(onMove.mock.calls).toEqual([['num', 'f']]);
      expect(row('num').style.transform).toBe('');
      expect(row('f').style.transform).toBe('');
      expect(row('num').hasAttribute('data-dragging')).toBe(false);
    });

    // notion-motion.md Round 91 §1 #6 (r91-n-sort-ruledrag.raw), grabbed at the handle centre: the row follows from +8
    // (not at +6); the next row swaps at +18, when the pointer crosses into its slot (its 8 gap, then its box), and is
    // back at +16. The pointer rule is R91's hypothesis from one sample each way.
    it('follows from 8px and passes the next row when the pointer enters its slot', () => {
      const { list, row } = dragList(['a', 'b']);

      down(list, 'a', 149);
      move(155);
      expect(row('a').hasAttribute('data-dragging')).toBe(false);

      move(157);
      expect(row('a').style.transform).toBe('translateY(8px)');

      move(165);
      expect(row('b').style.transform).toBe('');
      move(167);
      expect(row('b').style.transform).toBe('translateY(-40px)');
      move(165);
      expect(row('b').style.transform).toBe('');
    });

    // notion-motion.md Round 92 §1 #9 (r92-n-sort-ruledrag-up.raw): going up, the row above swaps once the pointer
    // reaches its bottom (390.2), one 2px step before Blok did. Going down, that same point does not swap yet.
    it('passes the row above once the pointer reaches its bottom', () => {
      const { list, row } = dragList(['a', 'b']);

      down(list, 'b', 189);
      move(167);
      expect(row('a').style.transform).toBe('');
      move(165);
      expect(row('a').style.transform).toBe('translateY(40px)');
    });

    it('clamps at the list end and passes every row it crosses', () => {
      const { list, row, onMove } = dragList(['a', 'b', 'c']);

      down(list, 'a', 149);
      move(400);
      expect(row('a').style.transform).toBe('translateY(80px)');
      expect(row('b').style.transform).toBe('translateY(-40px)');
      expect(row('c').style.transform).toBe('translateY(-40px)');

      up(400);
      expect(onMove.mock.calls).toEqual([['a', null]]);
    });

    it('puts a neighbour back when the row returns over it', () => {
      const { list, row, onMove } = dragList(['a', 'b', 'c']);

      down(list, 'a', 149);
      move(185);
      expect(row('b').style.transform).toBe('translateY(-40px)');
      move(150);
      expect(row('b').style.transform).toBe('');

      up(150);
      expect(onMove).not.toHaveBeenCalled();
    });

    it('jumps a passed row by the dragged row height plus the gap', () => {
      const { list, row } = dragList(['a', 'b', 'c']);

      vi.spyOn(row('b'), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 173, 290, 60));
      vi.spyOn(row('c'), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 241, 290, 32));

      down(list, 'b', 200);
      move(150);
      expect(row('a').style.transform).toBe('translateY(68px)');
      move(260);
      expect(row('a').style.transform).toBe('');
      expect(row('c').style.transform).toBe('translateY(-68px)');
    });

    it('does not reorder on a click or a move under the threshold', () => {
      const { list, row, onMove } = dragList(['a', 'b']);

      down(list, 'b', 189);
      move(183);
      up(183);

      expect(onMove).not.toHaveBeenCalled();
      expect(row('b').hasAttribute('data-dragging')).toBe(false);
    });

    it('drops nothing and clears every row on pointercancel', () => {
      const { list, row, onMove } = dragList(['a', 'b']);

      down(list, 'b', 189);
      move(150);
      document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));
      move(100);

      expect(onMove).not.toHaveBeenCalled();
      expect(row('a').style.transform).toBe('');
      expect(row('b').style.transform).toBe('');
      expect(row('b').hasAttribute('data-dragging')).toBe(false);
    });
  });

  // notion-motion.md Round 18 §2 (r18-adv-open.raw): the advanced filter is as wide as its rules.
  it('grows a fitContent page to its rows over a width floor, and gives the width back on leaving it', () => {
    const panel = open({ title: 'First', build: () => [] });

    panel.push({ fitContent: true, build: () => [] });

    expect(panel.root.style.width).toBe('max-content');
    expect(panel.root.style.minWidth).toBe('290px');
    expect(panel.root.hasAttribute('data-fit-content')).toBe(true);

    panel.back();

    expect(panel.root.style.width).toBe('290px');
    expect(panel.root.style.minWidth).toBe('');
    expect(panel.root.hasAttribute('data-fit-content')).toBe(false);
    panel.close();
  });

  // A page with a menu id takes that menu's table width in the panel's locale; others keep the panel's width.
  it('sizes a page by its menu id when the panel has a locale', () => {
    const panel = new DatabasePanel({ anchor, root: { build: () => [] }, testId: 'panel', width: 300, locale: 'ru', backLabel: 'Back' });

    panel.open();
    panel.push({ menu: 'db-view-settings-layout', fitContent: true, build: () => [] });

    expect(panel.root.style.width).toBe(`${menuWidth('db-view-settings-layout', 'ru')}px`);
    expect(panel.root.style.minWidth).toBe('');
    expect(panel.root.hasAttribute('data-fit-content')).toBe(false);
    expect(panel.root.getAttribute('data-blok-database-panel-menu')).toBe('db-view-settings-layout');

    panel.back();

    expect(panel.root.style.width).toBe('300px');
    expect(panel.root.hasAttribute('data-blok-database-panel-menu')).toBe(false);
    // The card measured its first page at show(); a page of another width must still pull it along.
    expect(panel.root.hasAttribute('data-page-width')).toBe(true);
    panel.close();
  });

  it('ignores a page\'s menu id when the panel has no locale', () => {
    const panel = open({ build: () => [] });

    panel.push({ menu: 'db-view-settings-layout', build: () => [] });

    expect(panel.root.style.width).toBe('290px');
    expect(panel.root.hasAttribute('data-blok-database-panel-menu')).toBe(false);
    panel.close();
  });
});
